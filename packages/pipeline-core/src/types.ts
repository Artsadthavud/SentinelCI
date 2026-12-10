export interface ImageConfig {
  name: string;
  entrypoint?: string[];
}

export interface ParsedJob {
  name: string;
  stage: string;
  image?: ImageConfig;
  variables: Record<string, string>;
  beforeScript: string[];
  script: string[];
  afterScript: string[];
  artifactsPaths: string[];
  allowFailure: boolean;
  needs: string[];
  timeoutSec?: number;
  services?: string[];
}

export interface ParseOptions {
  resolveLocalFile?: (localPath: string) => string | null;
}

export interface ParsedPipeline {
  stages: string[];
  variables: Record<string, string>;
  jobs: ParsedJob[];
  warnings: string[];
  mergedYaml: string;
}

export interface SecurityPolicy {
  imageAllowlist: string[];
  maxJobTimeoutSec: number;
  allowPrivileged?: boolean;
}

export interface PolicyValidationResult {
  allowed: boolean;
  violations: string[];
}
