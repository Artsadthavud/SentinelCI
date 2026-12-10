import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface SyncedTemplateFile {
  folderPath: string;
  name: string;
  yamlContent: string;
  commitSha: string;
}

export interface GitSyncCredentials {
  type: 'git_pat' | 'git_ssh';
  token?: string;
  username?: string;
  privateKey?: string;
}

const ALLOWED_GIT_PROTOCOLS = new Set(['https:', 'ssh:']);

export function validateGitUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('-')) {
    throw new Error('Invalid Git URL: must start with https:// or ssh://');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid Git URL: malformed URL');
  }

  if (!ALLOWED_GIT_PROTOCOLS.has(parsed.protocol)) {
    throw new Error('Invalid Git URL: only https:// and ssh:// protocols are allowed');
  }

  if (!parsed.hostname) {
    throw new Error('Invalid Git URL: missing hostname');
  }

  return parsed.toString();
}

function buildAuthenticatedUrl(gitUrl: string, creds?: GitSyncCredentials): string {
  if (!creds || creds.type !== 'git_pat' || !creds.token) {
    return gitUrl;
  }
  const parsed = new URL(gitUrl);
  if (parsed.protocol === 'https:') {
    parsed.username = encodeURIComponent(creds.username ?? 'oauth2');
    parsed.password = encodeURIComponent(creds.token);
  }
  return parsed.toString();
}

async function walkYamlFiles(rootDir: string, currentDir: string): Promise<string[]> {
  const entries = await readdir(currentDir, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    if (entry.name === '.git') {
      continue;
    }
    const fullPath = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      const nested = await walkYamlFiles(rootDir, fullPath);
      results.push(...nested);
    } else if (entry.isFile()) {
      const lower = entry.name.toLowerCase();
      if (lower.endsWith('.yml') || lower.endsWith('.yaml')) {
        results.push(fullPath);
      }
    }
  }

  return results;
}

export async function syncTemplatesFromGit(options: {
  gitUrl: string;
  branch: string;
  credentials?: GitSyncCredentials;
}): Promise<{ commitSha: string; files: SyncedTemplateFile[] }> {
  const safeUrl = validateGitUrl(options.gitUrl);
  const branch = options.branch.trim() || 'main';
  if (branch.startsWith('-')) {
    throw new Error('Invalid branch name');
  }

  const workDir = await mkdtemp(join(tmpdir(), 'scanner-tpl-sync-'));
  const repoDir = join(workDir, 'repo');

  try {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
    };

    if (options.credentials?.type === 'git_ssh' && options.credentials.privateKey) {
      const keyPath = join(workDir, 'id_key');
      await writeFile(keyPath, options.credentials.privateKey, { mode: 0o600 });
      env.GIT_SSH_COMMAND = `ssh -i "${keyPath}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`;
    }

    const cloneUrl = buildAuthenticatedUrl(safeUrl, options.credentials);

    await execFileAsync(
      'git',
      [
        'clone',
        '--depth',
        '1',
        '--no-recurse-submodules',
        '--branch',
        branch,
        '--',
        cloneUrl,
        repoDir,
      ],
      { env, timeout: 60_000 },
    );

    const { stdout: shaOut } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
      cwd: repoDir,
      env,
      timeout: 10_000,
    });
    const commitSha = shaOut.trim();

    const yamlPaths = await walkYamlFiles(repoDir, repoDir);
    const files: SyncedTemplateFile[] = [];

    for (const filePath of yamlPaths) {
      const relPath = relative(repoDir, filePath).replaceAll('\\', '/');
      const parts = relPath.split('/');
      const fileName = parts[parts.length - 1] ?? relPath;
      const folderPath = parts.length > 1 ? parts.slice(0, -1).join('/') : '/';
      const name = fileName.replace(/\.(ya?ml)$/i, '');
      const yamlContent = await readFile(filePath, 'utf8');

      files.push({
        folderPath,
        name,
        yamlContent,
        commitSha,
      });
    }

    return { commitSha, files };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
