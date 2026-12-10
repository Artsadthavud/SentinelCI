import { describe, expect, it } from 'vitest';
import {
  extractProjectNameFromUrl,
  normalizeRepoUrl,
  repoUrlMatchKey,
} from './repo-url.js';

describe('normalizeRepoUrl', () => {
  it('strips trailing .git and trailing slashes, keeps path case, lowercases host', () => {
    expect(normalizeRepoUrl('https://github.com/Tichakon/mimi.git')).toBe(
      'https://github.com/Tichakon/mimi',
    );
    expect(normalizeRepoUrl('https://GITHUB.COM/Tichakon/mimi/')).toBe(
      'https://github.com/Tichakon/mimi',
    );
    expect(normalizeRepoUrl('  https://github.com/Tichakon/mimi.git/  ')).toBe(
      'https://github.com/Tichakon/mimi',
    );
  });

  it('normalizes scp-style ssh git URLs', () => {
    expect(normalizeRepoUrl('git@github.com:Tichakon/mimi.git')).toBe(
      'ssh://git@github.com/Tichakon/mimi',
    );
    expect(normalizeRepoUrl('ssh://git@GITHUB.COM/Tichakon/mimi/')).toBe(
      'ssh://git@github.com/Tichakon/mimi',
    );
  });

  it('preserves non-default port when present', () => {
    expect(normalizeRepoUrl('https://gitlab.internal:8443/Sec/App.git')).toBe(
      'https://gitlab.internal:8443/Sec/App',
    );
  });

  it('throws on empty input', () => {
    expect(() => normalizeRepoUrl('   ')).toThrow();
  });
});

describe('repoUrlMatchKey', () => {
  it('treats URLs that differ only by .git, slash, or case as the same key', () => {
    const a = repoUrlMatchKey('https://github.com/Tichakon/mimi.git');
    const b = repoUrlMatchKey('https://github.com/tichakon/mimi/');
    expect(a).toBe(b);
  });

  it('treats scp-style and ssh:// forms of the same repo as the same key', () => {
    expect(repoUrlMatchKey('git@github.com:Tichakon/mimi.git')).toBe(
      repoUrlMatchKey('ssh://git@github.com/tichakon/mimi'),
    );
  });

  it('treats different repositories as different keys', () => {
    expect(repoUrlMatchKey('https://github.com/org/app')).not.toBe(
      repoUrlMatchKey('https://github.com/org/app2'),
    );
  });
});

describe('extractProjectNameFromUrl', () => {
  it('extracts repo name without .git', () => {
    expect(extractProjectNameFromUrl('https://github.com/Tichakon/mimi.git')).toBe('mimi');
    expect(extractProjectNameFromUrl('git@github.com:org/my-service.git')).toBe('my-service');
  });

  it('falls back to original string when path is empty', () => {
    expect(extractProjectNameFromUrl('https://github.com/')).toBe('github.com');
  });
});
