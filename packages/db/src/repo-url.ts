/**
 * Canonicalize a Git repository URL for storage and cloning:
 * - trims whitespace
 * - converts SCP-style SSH URLs (git@host:org/repo.git) to ssh://git@host/org/repo
 * - lowercases scheme and host only (path case is preserved because some Git servers are case-sensitive)
 * - strips trailing slashes and trailing `.git`
 */
export function normalizeRepoUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Repository URL cannot be empty');
  }

  let candidate = trimmed;
  const scpMatch = candidate.match(/^([a-zA-Z0-9._-]+)@([a-zA-Z0-9.-]+):(.+)$/);
  if (scpMatch && !candidate.includes('://')) {
    const [, user, host, pathPart] = scpMatch;
    candidate = `ssh://${user}@${host}/${pathPart.replace(/^\/+/, '')}`;
  }

  const parsed = new URL(candidate);
  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const port = parsed.port ? `:${parsed.port}` : '';
  const auth = parsed.username
    ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ''}@`
    : '';

  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname.toLowerCase().endsWith('.git')) {
    pathname = pathname.slice(0, -4);
  }
  pathname = pathname.replace(/\/+$/, '');

  return `${protocol}//${auth}${hostname}${port}${pathname}`;
}

/**
 * Key used to decide whether two repository URLs belong to the same project.
 * Git hosts are generally case-insensitive for repo lookup, so matching ignores case,
 * while the stored URL keeps its original path case for cloning.
 */
export function repoUrlMatchKey(rawUrl: string): string {
  return normalizeRepoUrl(rawUrl).toLowerCase();
}

/**
 * Derive a sensible default project name from a Git repository URL.
 */
export function extractProjectNameFromUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return 'project';
  }
  try {
    const normalized = normalizeRepoUrl(trimmed);
    const parsed = new URL(normalized);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 0) {
      return segments[segments.length - 1];
    }
    return parsed.hostname || trimmed;
  } catch {
    return trimmed.replace(/\.git$/i, '').split('/').filter(Boolean).pop() || 'project';
  }
}
