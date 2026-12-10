#!/usr/bin/env node
/**
 * End-to-end check for the Credentials Vault -> Scan clone path.
 *
 * Flow:
 *   1. Login to the SentinelCI API
 *   2. Either use an existing credential (E2E_CREDENTIAL_ID) or create a temporary
 *      git_pat credential from E2E_PAT (deleted again at the end)
 *   3. Test the credential against the repo (POST /api/credentials/test)
 *   4. Start a scan bound to that credential (POST /api/scans)
 *   5. Poll until the scan finishes and assert that the clone succeeded
 *
 * Secrets are read from env vars only and are never printed.
 *
 * Required env:
 *   E2E_EMAIL, E2E_PASSWORD
 *   E2E_CREDENTIAL_ID            (use existing credential), OR
 *   E2E_PAT                      (create temporary git_pat credential)
 *
 * Optional env:
 *   E2E_API_BASE       default http://localhost:4000
 *   E2E_REPO_URL       default https://github.com/Tichakon/mimi.git
 *   E2E_BRANCH         default main
 *   E2E_PAT_USERNAME   default oauth2
 *   E2E_TIMEOUT_SEC    default 900
 */

const API_BASE = (process.env.E2E_API_BASE ?? 'http://localhost:4000').replace(/\/+$/, '');
const REPO_URL = process.env.E2E_REPO_URL ?? 'https://github.com/Tichakon/mimi.git';
const BRANCH = process.env.E2E_BRANCH ?? 'main';
const PAT_USERNAME = process.env.E2E_PAT_USERNAME ?? 'oauth2';
const TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_SEC ?? 900) * 1000;
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled']);

const results = [];

function step(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(2);
  }
  return value;
}

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const email = requireEnv('E2E_EMAIL');
  const password = requireEnv('E2E_PASSWORD');
  const existingCredentialId = process.env.E2E_CREDENTIAL_ID;
  const pat = process.env.E2E_PAT;

  if (!existingCredentialId && !pat) {
    console.error('Set either E2E_CREDENTIAL_ID or E2E_PAT');
    process.exit(2);
  }

  // 1. Login
  const login = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  if (!step('login', login.status === 200 && login.data?.token, `HTTP ${login.status}`)) {
    return finish();
  }
  const token = login.data.token;

  // 2. Credential
  let credentialId = existingCredentialId;
  let createdTemp = false;
  if (!credentialId) {
    const create = await api('/api/credentials', {
      method: 'POST',
      token,
      body: {
        name: `e2e-temp-${Date.now()}`,
        type: 'git_pat',
        description: 'Temporary credential created by verify-credential-scan.mjs',
        payload: { username: PAT_USERNAME, token: pat },
      },
    });
    if (!step('create temp git_pat credential', create.status === 201, `HTTP ${create.status}`)) {
      return finish();
    }
    credentialId = create.data.credential.id;
    createdTemp = true;
  }

  // 3. Test the credential against the repo
  const testRes = await api('/api/credentials/test', {
    method: 'POST',
    token,
    body: { credentialId, testUrl: REPO_URL },
  });
  step(
    'credential test (ls-remote)',
    testRes.status === 200 && testRes.data?.ok === true,
    testRes.data?.message ?? `HTTP ${testRes.status}`,
  );

  // 4. Start scan bound to the credential (and optional templateId)
  const templateId = process.env.E2E_TEMPLATE_ID || undefined;
  const scanRes = await api('/api/scans', {
    method: 'POST',
    token,
    body: {
      repoUrl: REPO_URL,
      branch: BRANCH,
      credentialId,
      ...(templateId ? { templateId } : {}),
    },
  });
  if (!step('create scan with credentialId', scanRes.status === 201, `HTTP ${scanRes.status}`)) {
    await cleanup(token, createdTemp, credentialId);
    return finish();
  }
  const scanId = scanRes.data.scan.id;
  step(
    'scan stores credentialId',
    scanRes.data.scan.credentialId === credentialId,
    scanRes.data.scan.credentialId ? 'stored' : 'null',
  );

  // 5. Poll until terminal state
  const deadline = Date.now() + TIMEOUT_MS;
  let scan = null;
  let jobs = [];
  while (Date.now() < deadline) {
    const res = await api(`/api/scans/${scanId}`, { token });
    scan = res.data?.scan ?? null;
    jobs = res.data?.jobs ?? [];
    if (scan && TERMINAL_STATUSES.has(scan.status)) break;
    await sleep(3000);
  }

  if (!scan || !TERMINAL_STATUSES.has(scan.status)) {
    step('scan reaches terminal state', false, `timeout after ${TIMEOUT_MS / 1000}s`);
  } else {
    step('scan reaches terminal state', true, `status=${scan.status}`);
    const cloneOk = Boolean(scan.commitSha);
    const authErr = /could not read Username|Authentication failed|403|401/.test(
      scan.errorMessage ?? '',
    );
    step(
      'clone succeeded with credential',
      cloneOk && !authErr,
      cloneOk ? `commit=${scan.commitSha.slice(0, 12)}` : (scan.errorMessage ?? 'no commit sha'),
    );

    if (templateId) {
      step(
        'pipeline completed with template',
        scan.status === 'completed',
        scan.status === 'completed' ? `jobs=${jobs.length}` : (scan.errorMessage ?? scan.status),
      );
      if (jobs.length > 0) {
        const firstJob = jobs[0];
        const logRes = await api(
          `/api/scans/${scanId}/jobs/${encodeURIComponent(firstJob.jobName)}/logs`,
          { token },
        );
        step(
          'saved job log readable via API',
          logRes.status === 200 && typeof logRes.data?.log === 'string',
          logRes.status === 200 ? `${logRes.data.log.length} bytes` : `HTTP ${logRes.status}`,
        );
      }
    }
  }

  await cleanup(token, createdTemp, credentialId);
  return finish();
}

async function cleanup(token, createdTemp, credentialId) {
  if (!createdTemp) return;
  const del = await api(`/api/credentials/${credentialId}`, { method: 'DELETE', token });
  step('cleanup temp credential', del.status === 204, `HTTP ${del.status}`);
}

function finish() {
  const failed = results.filter((r) => !r.ok);
  console.log('');
  console.log(
    failed.length === 0
      ? `ALL ${results.length} CHECKS PASSED`
      : `${failed.length} of ${results.length} CHECKS FAILED`,
  );
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Unexpected error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
