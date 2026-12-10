import { describe, it, expect } from 'vitest';
import { parseGitLabCI } from '../src/parser.js';

describe('parseGitLabCI', () => {
  it('parses basic stages, global variables, and runnable jobs', () => {
    const yaml = `
stages:
  - build
  - security

variables:
  SCAN_LEVEL: high
  RETRY_COUNT: 2

semgrep_scan:
  stage: security
  image: returntocorp/semgrep:1.95.0
  variables:
    SEMGREP_RULES: p/owasp-top-ten
  before_script:
    - echo "Preparing scan"
  script:
    - semgrep --config auto --json -o gl-sast-report.json
  after_script:
    - echo "Done"
  artifacts:
    paths:
      - gl-sast-report.json
  allow_failure: true
  timeout: 15m
`;

    const result = parseGitLabCI(yaml);

    expect(result.stages).toEqual(['build', 'security']);
    expect(result.variables).toEqual({
      SCAN_LEVEL: 'high',
      RETRY_COUNT: '2',
    });
    expect(result.warnings).toEqual([]);
    expect(result.mergedYaml).toContain('semgrep_scan');
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({
      name: 'semgrep_scan',
      stage: 'security',
      image: { name: 'returntocorp/semgrep:1.95.0' },
      variables: {
        SEMGREP_RULES: 'p/owasp-top-ten',
      },
      beforeScript: ['echo "Preparing scan"'],
      script: ['semgrep --config auto --json -o gl-sast-report.json'],
      afterScript: ['echo "Done"'],
      artifactsPaths: ['gl-sast-report.json'],
      allowFailure: true,
      needs: [],
      timeoutSec: 900,
    });
  });

  it('defaults stage to "test" and supports object image format and needs', () => {
    const yaml = `
build_app:
  image:
    name: node:22-alpine
    entrypoint: [""]
  script:
    - npm ci

lint_app:
  image: node:22-alpine
  needs:
    - build_app
    - job: other_job
      artifacts: true
  script: "npm run lint"
  timeout: 1h 30m
`;

    const result = parseGitLabCI(yaml);

    expect(result.stages).toEqual(['build', 'test', 'deploy']);
    expect(result.jobs).toHaveLength(2);
    expect(result.jobs[0]).toMatchObject({
      name: 'build_app',
      stage: 'test',
      image: { name: 'node:22-alpine', entrypoint: [''] },
      allowFailure: false,
    });
    expect(result.jobs[1]).toMatchObject({
      name: 'lint_app',
      stage: 'test',
      needs: ['build_app', 'other_job'],
      script: ['npm run lint'],
      timeoutSec: 5400,
    });
  });

  it('supports YAML anchors and aliases', () => {
    const yaml = `
.base_script: &base_script
  - echo "init"

.base_vars: &base_vars
  CI_DEBUG: "false"
  APP_ENV: test

test_job:
  image: alpine:3.20
  variables:
    <<: *base_vars
    APP_ENV: security
  before_script: *base_script
  script:
    - echo "running"
`;

    const result = parseGitLabCI(yaml);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].beforeScript).toEqual(['echo "init"']);
    expect(result.jobs[0].variables).toEqual({
      CI_DEBUG: 'false',
      APP_ENV: 'security',
    });
  });

  it('deep-merges default and extends (single, array, and chained hidden jobs)', () => {
    const yaml = `
default:
  image: alpine:3.20
  before_script:
    - echo "default before"
  timeout: 10m

.base_scanner:
  stage: security
  variables:
    BASE_VAR: "1"
    SHARED_VAR: "from_base"
  artifacts:
    paths:
      - reports/base.json

.extra_scanner:
  extends: .base_scanner
  variables:
    SHARED_VAR: "from_extra"
    EXTRA_VAR: "2"
  after_script:
    - echo "cleanup"

.override_image:
  image: aquasec/trivy:0.58.0

trivy_scan:
  extends:
    - .extra_scanner
    - .override_image
  variables:
    JOB_VAR: "3"
  script:
    - trivy fs .
`;

    const result = parseGitLabCI(yaml);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({
      name: 'trivy_scan',
      stage: 'security',
      image: { name: 'aquasec/trivy:0.58.0' },
      beforeScript: ['echo "default before"'],
      script: ['trivy fs .'],
      afterScript: ['echo "cleanup"'],
      artifactsPaths: ['reports/base.json'],
      timeoutSec: 600,
      variables: {
        BASE_VAR: '1',
        SHARED_VAR: 'from_extra',
        EXTRA_VAR: '2',
        JOB_VAR: '3',
      },
    });
  });

  it('resolves include: local for string, object, and array forms', () => {
    const files: Record<string, string> = {
      'ci/base.yml': `
.sast_base:
  stage: security
  image: returntocorp/semgrep:1.95.0
  variables:
    FROM_INCLUDE: "yes"
`,
      'ci/extra.yml': `
secret_scan:
  stage: security
  image: zricethezav/gitleaks:v8.21.0
  script:
    - gitleaks detect
`,
    };

    const mainYaml = `
stages:
  - security

include:
  - ci/base.yml
  - local: ci/extra.yml

sast_job:
  extends: .sast_base
  script:
    - semgrep --config auto
`;

    const result = parseGitLabCI(mainYaml, {
      resolveLocalFile: (p) => files[p] ?? null,
    });

    expect(result.jobs.map((j) => j.name)).toEqual(['secret_scan', 'sast_job']);
    const sastJob = result.jobs.find((j) => j.name === 'sast_job');
    expect(sastJob?.image).toEqual({ name: 'returntocorp/semgrep:1.95.0' });
    expect(sastJob?.variables).toEqual({ FROM_INCLUDE: 'yes' });
  });

  it('rejects include: local paths with directory traversal or absolute root/drive escape', () => {
    const resolver = () => 'job:\n  script: ["echo hi"]';

    expect(() =>
      parseGitLabCI('include: "../secret.yml"', { resolveLocalFile: resolver }),
    ).toThrow(/invalid|traversal|escape|path/i);

    expect(() =>
      parseGitLabCI('include:\n  local: "ci/../../etc/passwd"', {
        resolveLocalFile: resolver,
      }),
    ).toThrow(/invalid|traversal|escape|path/i);

    expect(() =>
      parseGitLabCI('include:\n  local: "/etc/passwd"', {
        resolveLocalFile: resolver,
      }),
    ).toThrow(/invalid|absolute|escape|path/i);

    expect(() =>
      parseGitLabCI('include:\n  local: "C:\\\\Windows\\\\win.ini"', {
        resolveLocalFile: resolver,
      }),
    ).toThrow(/invalid|absolute|escape|path/i);
  });

  it('emits warnings for unsupported GitLab-specific features', () => {
    const yaml = `
include:
  - project: 'my-group/my-project'
    file: '/templates/.gitlab-ci-template.yml'

scan_job:
  image: alpine:3.20
  services:
    - postgres:16
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - echo "scan"

child_pipeline:
  trigger:
    include: child.yml
`;

    const result = parseGitLabCI(yaml);

    expect(result.warnings.some((w) => /include:project/i.test(w))).toBe(true);
    expect(result.warnings.some((w) => /services/i.test(w))).toBe(true);
    expect(result.warnings.some((w) => /rules/i.test(w))).toBe(true);
    expect(result.warnings.some((w) => /trigger/i.test(w))).toBe(true);
  });

  it('throws on circular extends', () => {
    const yaml = `
.a:
  extends: .b
.b:
  extends: .a
job:
  extends: .a
  script:
    - echo "hi"
`;

    expect(() => parseGitLabCI(yaml)).toThrow(/circular/i);
  });
});
