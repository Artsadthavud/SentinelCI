import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ALLOWED_PROTOCOLS = new Set(['https:', 'ssh:']);

export interface SafeCloneResult {
  commitSha: string;
}

export function validateCloneUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('-')) {
    throw new Error('Invalid repository URL: must start with https:// or ssh://');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid repository URL: malformed URL');
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(
      'Invalid repository URL: only https:// and ssh:// protocols are allowed',
    );
  }

  if (!parsed.hostname) {
    throw new Error('Invalid repository URL: missing hostname');
  }

  // Strip any pre-existing embedded credentials from the canonical URL
  parsed.username = '';
  parsed.password = '';
  return parsed.toString();
}

function injectHttpsToken(sanitizedUrl: string, gitToken?: string): string {
  if (!gitToken) {
    return sanitizedUrl;
  }
  const parsed = new URL(sanitizedUrl);
  if (parsed.protocol === 'https:') {
    parsed.username = 'oauth2';
    parsed.password = encodeURIComponent(gitToken);
  }
  return parsed.toString();
}

function redactToken(message: string, gitToken?: string): string {
  if (!gitToken) {
    return message;
  }
  const encoded = encodeURIComponent(gitToken);
  return message
    .split(gitToken)
    .join('[MASKED]')
    .split(encoded)
    .join('[MASKED]');
}

async function stripEmbeddedTokenFromGitConfig(
  targetDir: string,
  sanitizedUrl: string,
  gitToken?: string,
): Promise<void> {
  // First update remote origin via git CLI
  try {
    await execFileAsync('git', ['remote', 'set-url', 'origin', sanitizedUrl], {
      cwd: targetDir,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 15_000,
    });
  } catch {
    // Fall through to direct .git/config scrubbing
  }

  // Double-check and scrub .git/config directly so no token remains on disk
  const gitConfigPath = join(targetDir, '.git', 'config');
  try {
    const rawConfig = await readFile(gitConfigPath, 'utf8');
    let cleaned = rawConfig.replace(
      /(https?:\/\/)([^/\s@:]+(?::[^/\s@]+)?@)/gi,
      '$1',
    );
    if (gitToken) {
      cleaned = redactToken(cleaned, gitToken);
    }
    if (cleaned !== rawConfig) {
      await writeFile(gitConfigPath, cleaned, 'utf8');
    }
  } catch {
    // Ignore if .git/config does not exist
  }
}

export async function safeGitClone(
  repoUrl: string,
  branch: string,
  targetDir: string,
  gitToken?: string,
): Promise<SafeCloneResult> {
  const sanitizedUrl = validateCloneUrl(repoUrl);
  const safeBranch = branch.trim();
  if (!safeBranch || safeBranch.startsWith('-')) {
    throw new Error('Invalid branch name');
  }

  const cloneUrl = injectHttpsToken(sanitizedUrl, gitToken);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
  };

  try {
    await execFileAsync(
      'git',
      [
        'clone',
        '--depth',
        '1',
        '--no-recurse-submodules',
        '--branch',
        safeBranch,
        '--',
        cloneUrl,
        targetDir,
      ],
      {
        env,
        timeout: 120_000,
        maxBuffer: 10 * 1024 * 1024,
      },
    );
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new Error(`Git clone failed: ${redactToken(rawMsg, gitToken)}`);
  } finally {
    // Always attempt to scrub any embedded token from .git/config
    await stripEmbeddedTokenFromGitConfig(targetDir, sanitizedUrl, gitToken);
  }

  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
    cwd: targetDir,
    env,
    timeout: 15_000,
  });

  return {
    commitSha: stdout.trim(),
  };
}
