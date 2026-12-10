import { describe, expect, it } from 'vitest';
import { parseLsRemoteHeads } from './git-sync.js';

const sha = (c: string) => c.repeat(40);

describe('parseLsRemoteHeads', () => {
  it('extracts branch names from git ls-remote --heads output', () => {
    const stdout = [
      `${sha('1')}\trefs/heads/feature/login`,
      `${sha('2')}\trefs/heads/main`,
      `${sha('3')}\trefs/heads/develop`,
      '',
    ].join('\n');

    expect(parseLsRemoteHeads(stdout)).toEqual(['main', 'develop', 'feature/login']);
  });

  it('puts main and master first, then sorts the rest alphabetically', () => {
    const stdout = [
      `${sha('a')}\trefs/heads/zeta`,
      `${sha('b')}\trefs/heads/master`,
      `${sha('c')}\trefs/heads/alpha`,
      `${sha('d')}\trefs/heads/main`,
    ].join('\n');

    expect(parseLsRemoteHeads(stdout)).toEqual(['main', 'master', 'alpha', 'zeta']);
  });

  it('ignores non-branch refs and malformed lines and removes duplicates', () => {
    const stdout = [
      `${sha('a')}\trefs/tags/v1.0.0`,
      `${sha('b')}\trefs/heads/main`,
      'garbage line',
      `${sha('c')}\trefs/heads/main`,
      '',
    ].join('\n');

    expect(parseLsRemoteHeads(stdout)).toEqual(['main']);
  });

  it('returns an empty list for empty output', () => {
    expect(parseLsRemoteHeads('')).toEqual([]);
  });
});
