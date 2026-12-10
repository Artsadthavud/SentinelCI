import { describe, expect, it, vi } from 'vitest';
import {
  fetchProviderRepos,
  mapGitHubRepo,
  mapGitLabRepo,
  validateProviderBaseUrl,
} from './git-provider.js';

describe('validateProviderBaseUrl', () => {
  it('returns default API URLs when baseUrl is omitted', () => {
    expect(validateProviderBaseUrl('github')).toBe('https://api.github.com');
    expect(validateProviderBaseUrl('gitlab')).toBe('https://gitlab.com');
  });

  it('normalizes trailing slashes for valid self-hosted URLs', () => {
    expect(validateProviderBaseUrl('gitlab', 'https://git.company.internal///')).toBe(
      'https://git.company.internal',
    );
  });

  it('rejects non-http(s) schemes and metadata SSRF hosts', () => {
    expect(() => validateProviderBaseUrl('gitlab', 'file:///etc/passwd')).toThrow();
    expect(() => validateProviderBaseUrl('gitlab', 'http://169.254.169.254/latest')).toThrow();
    expect(() => validateProviderBaseUrl('github', 'https://user:pass@github.com')).toThrow();
  });
});

describe('repo mappers', () => {
  it('maps GitHub repository payload', () => {
    const mapped = mapGitHubRepo({
      id: 123,
      name: 'web-app',
      full_name: 'acme-org/web-app',
      owner: { login: 'acme-org' },
      clone_url: 'https://github.com/acme-org/web-app.git',
      html_url: 'https://github.com/acme-org/web-app',
      default_branch: 'main',
      private: true,
      description: 'Frontend app',
    });

    expect(mapped).toEqual({
      id: '123',
      name: 'web-app',
      fullName: 'acme-org/web-app',
      namespace: 'acme-org',
      cloneUrl: 'https://github.com/acme-org/web-app.git',
      webUrl: 'https://github.com/acme-org/web-app',
      defaultBranch: 'main',
      visibility: 'private',
      description: 'Frontend app',
    });
  });

  it('maps GitLab repository payload including nested subgroup namespace', () => {
    const mapped = mapGitLabRepo({
      id: 456,
      name: 'billing-api',
      path_with_namespace: 'acme/payments/billing-api',
      namespace: { full_path: 'acme/payments' },
      http_url_to_repo: 'https://gitlab.company.com/acme/payments/billing-api.git',
      web_url: 'https://gitlab.company.com/acme/payments/billing-api',
      default_branch: 'develop',
      visibility: 'internal',
      description: null,
    });

    expect(mapped).toEqual({
      id: '456',
      name: 'billing-api',
      fullName: 'acme/payments/billing-api',
      namespace: 'acme/payments',
      cloneUrl: 'https://gitlab.company.com/acme/payments/billing-api.git',
      webUrl: 'https://gitlab.company.com/acme/payments/billing-api',
      defaultBranch: 'develop',
      visibility: 'internal',
      description: null,
    });
  });
});

describe('fetchProviderRepos', () => {
  it('fetches and filters GitHub repos using Bearer token', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ link: '' }),
      json: async () => [
        {
          id: 1,
          name: 'api-service',
          full_name: 'team-a/api-service',
          owner: { login: 'team-a' },
          clone_url: 'https://github.com/team-a/api-service.git',
          html_url: 'https://github.com/team-a/api-service',
          default_branch: 'main',
          private: true,
        },
        {
          id: 2,
          name: 'docs',
          full_name: 'team-a/docs',
          owner: { login: 'team-a' },
          clone_url: 'https://github.com/team-a/docs.git',
          html_url: 'https://github.com/team-a/docs',
          default_branch: 'main',
          private: false,
        },
      ],
    });

    const result = await fetchProviderRepos({
      provider: 'github',
      token: 'ghp_test_token',
      search: 'api',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(result.repos).toHaveLength(1);
    expect(result.repos[0]?.name).toBe('api-service');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('fetches GitLab repos using PRIVATE-TOKEN header', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'x-next-page': '2' }),
      json: async () => [
        {
          id: 9,
          name: 'mobile',
          path_with_namespace: 'org/mobile',
          namespace: { full_path: 'org' },
          http_url_to_repo: 'https://gitlab.com/org/mobile.git',
          web_url: 'https://gitlab.com/org/mobile',
          default_branch: 'main',
          visibility: 'private',
        },
      ],
    });

    const result = await fetchProviderRepos({
      provider: 'gitlab',
      token: 'glpat_test',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(result.repos).toHaveLength(1);
    expect(result.hasMore).toBe(true);
    expect(result.repos[0]?.namespace).toBe('org');
  });
});
