import { describe, expect, it } from 'vitest';
import { redactSecrets } from './git-sync.js';

describe('redactSecrets', () => {
  it('masks the full authenticated URL and the raw token', () => {
    const cloneUrl = 'https://oauth2:ghp_SECRET123@github.com/org/repo';
    const text =
      `Command failed: git clone --depth 1 -- ${cloneUrl} /tmp/x\n` +
      `fatal: unable to access '${cloneUrl}/': token ghp_SECRET123 rejected`;

    const result = redactSecrets(text, [cloneUrl, 'ghp_SECRET123']);

    expect(result).not.toContain('ghp_SECRET123');
    expect(result).not.toContain('oauth2:');
    expect(result).toContain('[MASKED]');
  });

  it('masks the URL-encoded form of the token', () => {
    const token = 'abc/def+ghi';
    const encoded = encodeURIComponent(token);
    const text = `remote: auth failed for user:${encoded}@host`;

    const result = redactSecrets(text, [token]);

    expect(result).not.toContain(encoded);
    expect(result).toBe('remote: auth failed for user:[MASKED]@host');
  });

  it('ignores empty or missing secrets and keeps unrelated text intact', () => {
    const text = 'fatal: repository not found';
    expect(redactSecrets(text, [undefined, '', null as unknown as string])).toBe(text);
  });
});
