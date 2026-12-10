# Standalone GitLab CI Security Scanner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone TypeScript webapp that accepts any Git repository URL, runs `.gitlab-ci.yml` security scan pipelines (synced from a Git template repository or overridden in Monaco Editor) inside hardened Docker containers with Egress Allowlist, displays real-time logs + read-only findings summary, and pushes scan reports to an external DefectDojo server (with optional local dev profile).

**Architecture:** TypeScript Monorepo (`pnpm` workspaces) with `apps/web` (Next.js + Monaco Editor), `apps/api` (Fastify + SSE + Encrypted Credential Vault), `apps/worker` (BullMQ + Dockerode via Docker Socket Proxy + DefectDojo API client), `packages/pipeline-core` (YAML parser, `include: local`/`extends` resolver, security policy validator), `packages/report-summary` (SARIF/JSON read-only parser + DefectDojo mapper), and `packages/db` (PostgreSQL + Drizzle ORM).

**Tech Stack:** TypeScript 5, pnpm, Next.js 15, Fastify 5, BullMQ + Redis 7, PostgreSQL 16 + Drizzle ORM, Dockerode, Vitest, Monaco Editor, Docker Compose.

---

## File Structure Map

```text
D:\www\security\
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── docker-compose.yml              # Postgres, Redis, Docker Socket Proxy, Egress Proxy (+ dev-dojo profile)
├── infra/
│   └── egress-proxy/squid.conf     # Default egress allowlist proxy config
├── packages/
│   ├── pipeline-core/
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── types.ts            # Pipeline, Job, Policy, ValidationResult types
│   │   │   ├── parser.ts           # Parse YAML + resolve include:local & extends
│   │   │   ├── policy.ts           # Enforce image allowlist, no privileged, resource limits
│   │   │   └── index.ts
│   │   └── test/
│   │       ├── parser.test.ts
│   │       └── policy.test.ts
│   ├── report-summary/
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── types.ts            # NormalizedFinding, SeverityCounts, DojoScanType
│   │   │   ├── sarif.ts            # SARIF 2.1.0 parser
│   │   │   ├── detector.ts         # Auto-detect SARIF / Semgrep / Trivy / Gitleaks
│   │   │   └── index.ts
│   │   └── test/
│   │       └── sarif.test.ts
│   └── db/
│       ├── package.json
│       ├── src/
│       │   ├── schema.ts           # Drizzle schema (users, credentials, templates, scans, scan_jobs, scan_findings, system_policies)
│       │   ├── crypto.ts           # AES-256-GCM encrypt/decrypt for Credential Vault
│       │   ├── client.ts
│       │   └── index.ts
│       └── test/
│           └── crypto.test.ts
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   └── src/
│   │       ├── server.ts
│   │       ├── routes/
│   │       │   ├── auth.ts
│   │       │   ├── credentials.ts
│   │       │   ├── templates.ts
│   │       │   ├── scans.ts        # Trigger scan, list, detail, SSE log stream, retry DefectDojo
│   │       │   └── settings.ts     # Admin policies, DefectDojo URL/Token
│   │       └── services/
│   │           ├── queue.ts        # BullMQ producer + Redis Pub/Sub subscriber
│   │           └── git-sync.ts     # Sync folder-structured .gitlab-ci.yml templates from Git
│   ├── worker/
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts            # BullMQ worker entry + cleanup scheduler
│   │       ├── clone.ts            # Safe git clone (--depth 1 --no-recurse-submodules -- <url>)
│   │       ├── runner.ts           # Hardened Dockerode container runner + log masking
│   │       ├── artifacts.ts        # Safe artifact extraction (path traversal & symlink guard)
│   │       └── defectdojo.ts       # DefectDojo /api/v2/import-scan/ client
│   └── web/
│       ├── package.json
│       └── src/app/
│           ├── page.tsx            # Dashboard + recent scans
│           ├── scans/new/page.tsx  # URL input, branch, credential, template selector, YAML override
│           ├── scans/[id]/page.tsx # Pipeline stages, SSE live logs, read-only findings, DefectDojo/Sonar links
│           ├── templates/page.tsx  # Git template sync, folder tree, Monaco YAML Editor
│           └── settings/page.tsx   # Credentials vault, allowlists, DefectDojo config
```

---

### Task 1: Monorepo & Infrastructure Bootstrap

**Files:**
- Create: `package.json`
- Create: `pnpm-workspace.yaml`
- Create: `tsconfig.base.json`
- Create: `docker-compose.yml`
- Create: `infra/egress-proxy/squid.conf`
- Create: `.env.example`

- [ ] **Step 1: Initialize git repository and root workspace files**

Run:
```bash
git init
```

Create `pnpm-workspace.yaml`:
```yaml
packages:
  - "apps/*"
  - "packages/*"
```

Create `package.json`:
```json
{
  "name": "gitlab-ci-scanner",
  "private": true,
  "scripts": {
    "test": "pnpm -r test",
    "typecheck": "pnpm -r typecheck",
    "dev:api": "pnpm --filter @scanner/api dev",
    "dev:worker": "pnpm --filter @scanner/worker dev",
    "dev:web": "pnpm --filter @scanner/web dev"
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^3.0.0"
  }
}
```

Create `tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "declaration": true,
    "resolveJsonModule": true
  }
}
```

- [ ] **Step 2: Create `docker-compose.yml` and `infra/egress-proxy/squid.conf`**

Create `docker-compose.yml` with PostgreSQL 16, Redis 7, `tecnativa/docker-socket-proxy` (CONTAINERS=1, IMAGES=1, NETWORKS=1, VOLUMES=1, POST=1, EXEC=0, SWARM=0), Squid egress allowlist proxy, and an optional `profiles: ["dev-dojo"]` service for local DefectDojo testing.

Create `infra/egress-proxy/squid.conf` allowing only approved scanner domains (e.g., `.semgrep.dev`, `.aquasecurity.github.io`, `ghcr.io`) and explicitly denying RFC1918 + `169.254.169.254`.

- [ ] **Step 3: Install dependencies and verify workspace**

Run: `pnpm install`
Expected: Workspace links cleanly with exit code 0.

- [ ] **Step 4: Commit**

```bash
git add package.json pnpm-workspace.yaml tsconfig.base.json docker-compose.yml infra/ .env.example
git commit -m "chore: bootstrap monorepo and docker-compose infrastructure"
```

---

### Task 2: `packages/pipeline-core` — YAML Parser, Resolver & Security Policy Validator

**Files:**
- Create: `packages/pipeline-core/package.json`
- Create: `packages/pipeline-core/src/types.ts`
- Create: `packages/pipeline-core/src/parser.ts`
- Create: `packages/pipeline-core/src/policy.ts`
- Create: `packages/pipeline-core/src/index.ts`
- Test: `packages/pipeline-core/test/parser.test.ts`
- Test: `packages/pipeline-core/test/policy.test.ts`

- [ ] **Step 1: Write failing tests for YAML parsing, `include: local`, and `extends`**

Create `packages/pipeline-core/test/parser.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { parseGitLabCI } from "../src/parser.js";

describe("parseGitLabCI", () => {
  it("resolves extends and hidden jobs into runnable jobs", () => {
    const yaml = `
stages:
  - test
.base_scan:
  image: returntocorp/semgrep:latest
  before_script:
    - echo "init"
semgrep_sast:
  extends: .base_scan
  stage: test
  script:
    - semgrep --config=auto --sarif -o semgrep.sarif
  artifacts:
    paths:
      - semgrep.sarif
`;
    const result = parseGitLabCI(yaml);
    expect(result.stages).toEqual(["test"]);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].name).toBe("semgrep_sast");
    expect(result.jobs[0].image).toBe("returntocorp/semgrep:latest");
    expect(result.jobs[0].beforeScript).toEqual(['echo "init"']);
    expect(result.jobs[0].artifactsPaths).toEqual(["semgrep.sarif"]);
  });

  it("warns on unsupported GitLab-specific keywords like include:project", () => {
    const yaml = `
include:
  - project: "my-group/my-templates"
    file: "/sast.yml"
stages: [test]
job1:
  stage: test
  image: alpine:3.20
  script: ["echo hi"]
`;
    const result = parseGitLabCI(yaml);
    expect(result.warnings.some((w) => w.includes("include:project"))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @scanner/pipeline-core test`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `types.ts` and `parser.ts`**

Implement `parseGitLabCI(yamlContent, localFileResolver?)` using `yaml` package to:
- Parse YAML with anchors/aliases
- Resolve `include: local` via `localFileResolver` (rejecting any `..` path traversal)
- Deep-merge `extends` (single string or array) and `default`
- Filter out hidden jobs starting with `.`
- Collect structured `warnings` for unsupported directives (`include:project`, `rules`, `services`)

- [ ] **Step 4: Write failing tests for Security Policy Validator**

Create `packages/pipeline-core/test/policy.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { validatePipelinePolicy } from "../src/policy.js";
import { parseGitLabCI } from "../src/parser.js";

describe("validatePipelinePolicy", () => {
  it("rejects images not in allowlist", () => {
    const pipeline = parseGitLabCI(`
stages: [test]
bad_job:
  stage: test
  image: evil-registry.io/miner:latest
  script: ["echo hi"]
`);
    const check = validatePipelinePolicy(pipeline, {
      imageAllowlist: ["returntocorp/semgrep:*", "aquasec/trivy:*"],
      maxJobTimeoutSec: 1800,
    });
    expect(check.allowed).toBe(false);
    expect(check.violations[0]).toMatch(/image.*allowlist/i);
  });
});
```

- [ ] **Step 5: Implement `policy.ts` and verify all tests pass**

Run: `pnpm --filter @scanner/pipeline-core test`
Expected: PASS (all parser & policy tests pass).

- [ ] **Step 6: Commit**

```bash
git add packages/pipeline-core
git commit -m "feat(pipeline-core): add GitLab CI parser, resolver, and security policy validator"
```

---

### Task 3: `packages/report-summary` — SARIF & Scanner JSON Light Parser + DefectDojo Mapper

**Files:**
- Create: `packages/report-summary/package.json`
- Create: `packages/report-summary/src/types.ts`
- Create: `packages/report-summary/src/sarif.ts`
- Create: `packages/report-summary/src/detector.ts`
- Create: `packages/report-summary/src/index.ts`
- Test: `packages/report-summary/test/sarif.test.ts`

- [ ] **Step 1: Write failing test for SARIF 2.1.0 parsing and severity counts**

Create `packages/report-summary/test/sarif.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { parseSarifSummary } from "../src/sarif.js";

describe("parseSarifSummary", () => {
  it("extracts findings and severity counts from SARIF 2.1.0", () => {
    const sample = JSON.stringify({
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "Semgrep" } },
          results: [
            {
              ruleId: "js.sql-injection",
              level: "error",
              message: { text: "Possible SQL injection" },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: "src/db.ts" },
                    region: { startLine: 42 },
                  },
                },
              ],
            },
          ],
        },
      ],
    });
    const parsed = parseSarifSummary(sample);
    expect(parsed.defectDojoScanType).toBe("SARIF");
    expect(parsed.counts.high).toBe(1);
    expect(parsed.findings[0]).toMatchObject({
      tool: "Semgrep",
      severity: "high",
      filePath: "src/db.ts",
      line: 42,
      ruleId: "js.sql-injection",
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @scanner/report-summary test`
Expected: FAIL.

- [ ] **Step 3: Implement `sarif.ts` and `detector.ts` (auto-detect SARIF, Semgrep JSON, Trivy JSON, Gitleaks JSON → DefectDojo `scan_type`)**

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @scanner/report-summary test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/report-summary
git commit -m "feat(report-summary): add SARIF/JSON read-only parser and DefectDojo scan_type mapper"
```

---

### Task 4: `packages/db` — PostgreSQL Schema (Drizzle ORM) & Credential Vault Crypto

**Files:**
- Create: `packages/db/package.json`
- Create: `packages/db/src/schema.ts`
- Create: `packages/db/src/crypto.ts`
- Create: `packages/db/src/client.ts`
- Create: `packages/db/src/index.ts`
- Test: `packages/db/test/crypto.test.ts`

- [ ] **Step 1: Write failing test for AES-256-GCM encryption/decryption**

Create `packages/db/test/crypto.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { encryptSecret, decryptSecret } from "../src/crypto.js";

describe("Credential Vault Crypto", () => {
  const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  it("encrypts and decrypts secret payload cleanly", () => {
    const cipher = encryptSecret("glpat-super-secret-token", key);
    expect(cipher).not.toContain("glpat-super-secret-token");
    expect(decryptSecret(cipher, key)).toBe("glpat-super-secret-token");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @scanner/db test`
Expected: FAIL.

- [ ] **Step 3: Implement `crypto.ts` (AES-256-GCM with random 12-byte IV + authTag) and `schema.ts`**

Define Drizzle tables matching Section 6 of the Design Spec: `users`, `credentials`, `template_sources`, `templates`, `scans`, `scan_jobs`, `scan_findings`, `system_policies`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @scanner/db test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): add PostgreSQL Drizzle schema and AES-256-GCM credential vault"
```

---

### Task 5: `apps/api` — Fastify API, Template Git Sync, Scan Queue & SSE Streaming

**Files:**
- Create: `apps/api/package.json`
- Create: `apps/api/src/server.ts`
- Create: `apps/api/src/routes/auth.ts`
- Create: `apps/api/src/routes/credentials.ts`
- Create: `apps/api/src/routes/templates.ts`
- Create: `apps/api/src/routes/scans.ts`
- Create: `apps/api/src/routes/settings.ts`
- Create: `apps/api/src/services/queue.ts`
- Create: `apps/api/src/services/git-sync.ts`

- [ ] **Step 1: Scaffold Fastify server with Auth (JWT + Admin/Member RBAC) and Health endpoint**
- [ ] **Step 2: Implement Credentials Vault endpoints (`POST/GET/DELETE /api/credentials` — never returning plaintext secrets)**
- [ ] **Step 3: Implement Git Template Sync service (`POST /api/template-sources/:id/sync`) that clones the template repo, walks folder structure for `*.yml`/`*.yaml`, stores `folder_path` + `commit_sha`, and exposes `POST /api/templates/validate` using `@scanner/pipeline-core`**
- [ ] **Step 4: Implement Scans endpoints (`POST /api/scans`, `GET /api/scans`, `GET /api/scans/:id`, `POST /api/scans/:id/cancel`, `POST /api/scans/:id/retry-dojo`, and `GET /api/scans/:id/logs/stream` via SSE + Redis Pub/Sub)**
- [ ] **Step 5: Verify typecheck and smoke-test API routes**

Run: `pnpm --filter @scanner/api typecheck`
Expected: PASS with 0 errors.

- [ ] **Step 6: Commit**

```bash
git add apps/api
git commit -m "feat(api): add Fastify API, template git sync, credential vault, and SSE log streaming"
```

---

### Task 6: `apps/worker` — Hardened Dockerode Runner, Safe Clone & DefectDojo Client

**Files:**
- Create: `apps/worker/package.json`
- Create: `apps/worker/src/index.ts`
- Create: `apps/worker/src/clone.ts`
- Create: `apps/worker/src/runner.ts`
- Create: `apps/worker/src/artifacts.ts`
- Create: `apps/worker/src/defectdojo.ts`

- [ ] **Step 1: Implement `clone.ts`** — validate URL scheme (`https://` or `ssh://` only), run `git clone --depth 1 --no-recurse-submodules -- <url>` inside isolated workspace, strip credentials immediately after clone.
- [ ] **Step 2: Implement `runner.ts`** — connect to Docker Socket Proxy via Dockerode, enforce `Privileged: false`, `CapDrop: ['ALL']`, `SecurityOpt: ['no-new-privileges:true']`, `ReadonlyRootfs: true`, `Tmpfs`, `Memory`, `NanoCpus`, `PidsLimit`, `HTTP_PROXY`/`HTTPS_PROXY` pointing to Egress Allowlist Proxy, stream logs to Redis Pub/Sub with `[MASKED]` secret scrubbing, and label every container with `scanner.scan-id=<id>`.
- [ ] **Step 3: Implement `artifacts.ts`** — extract declared `artifacts.paths` with path-traversal and symlink checks, save raw files to Artifact Storage, parse read-only summary via `@scanner/report-summary` into `scan_findings`.
- [ ] **Step 4: Implement `defectdojo.ts`** — push artifacts to external `DEFECTDOJO_URL/api/v2/import-scan/` with API Token and mapped `scan_type`, saving the returned Engagement/Test URL on `scans.defectdojo_engagement_url`.
- [ ] **Step 5: Wire `index.ts`** — BullMQ worker with configurable concurrency, `try/finally` workspace cleanup, and 5-minute orphan container cleanup job.
- [ ] **Step 6: Verify typecheck and commit**

Run: `pnpm --filter @scanner/worker typecheck`
Expected: PASS with 0 errors.

```bash
git add apps/worker
git commit -m "feat(worker): add hardened Dockerode pipeline runner, artifact extractor, and DefectDojo sync"
```

---

### Task 7: `apps/web` — Next.js UI, Monaco YAML Editor & Read-only Report View

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/src/app/layout.tsx`
- Create: `apps/web/src/app/page.tsx`
- Create: `apps/web/src/app/scans/new/page.tsx`
- Create: `apps/web/src/app/scans/[id]/page.tsx`
- Create: `apps/web/src/app/templates/page.tsx`
- Create: `apps/web/src/app/settings/page.tsx`

- [ ] **Step 1: Scaffold Next.js App Router + Tailwind CSS + API client**
- [ ] **Step 2: Build Templates page** — Git Template Source sync button, folder tree browser, and Monaco Editor with live validation against `/api/templates/validate`
- [ ] **Step 3: Build New Scan page** — Git URL, Branch, Credential selector, Template picker, optional YAML override in Monaco Editor, and "Preview Merged YAML"
- [ ] **Step 4: Build Scan Detail page** — Stage/Job status pipeline view, SSE Real-time Log Viewer (plain text, XSS-safe), Read-only Report Summary (Severity cards + filterable findings table + download raw artifacts), and external action links to **DefectDojo** and **SonarQube**
- [ ] **Step 5: Build Admin Settings page** — Credentials Vault, Image/Egress Allowlist policy editor, and DefectDojo URL/Token configuration
- [ ] **Step 6: Verify typecheck and build**

Run: `pnpm --filter @scanner/web typecheck`
Expected: PASS with 0 errors.

- [ ] **Step 7: Commit**

```bash
git add apps/web
git commit -m "feat(web): add Next.js UI with Monaco YAML editor, live logs, and read-only report summary"
```
