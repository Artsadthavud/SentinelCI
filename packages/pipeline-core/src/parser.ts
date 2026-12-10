import { parse, stringify } from 'yaml';
import type { ImageConfig, ParsedJob, ParsedPipeline, ParseOptions } from './types.js';

type PlainObject = Record<string, unknown>;

const RESERVED_TOP_LEVEL_KEYS = new Set([
  'stages',
  'variables',
  'default',
  'include',
  'workflow',
  'image',
  'services',
  'before_script',
  'after_script',
  'cache',
  'artifacts',
  'retry',
  'timeout',
  'interruptible',
  'spec',
  'types',
]);

const LEGACY_DEFAULT_KEYS = [
  'image',
  'services',
  'before_script',
  'after_script',
  'cache',
  'artifacts',
  'retry',
  'timeout',
  'interruptible',
] as const;

const DEFAULT_STAGES = ['build', 'test', 'deploy'];

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepMerge(base: PlainObject, override: PlainObject): PlainObject {
  const result: PlainObject = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) {
      continue;
    }
    const existing = result[key];
    if (isPlainObject(existing) && isPlainObject(value)) {
      result[key] = deepMerge(existing, value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function validateLocalIncludePath(localPath: string): void {
  const trimmed = localPath.trim();
  if (!trimmed) {
    throw new Error('Invalid local include path: path must not be empty');
  }
  if (trimmed.includes('\0')) {
    throw new Error(`Invalid local include path "${localPath}": null byte not allowed`);
  }
  if (/^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    throw new Error(
      `Invalid local include path "${localPath}": absolute drive or root escape is not allowed`,
    );
  }
  const segments = trimmed.split(/[/\\]/);
  if (segments.some((seg) => seg === '..')) {
    throw new Error(
      `Invalid local include path "${localPath}": directory traversal ("..") is not allowed`,
    );
  }
}

function parseYamlDocument(yamlContent: string): PlainObject {
  const parsed = parse(yamlContent, { merge: true });
  if (parsed === null || parsed === undefined) {
    return {};
  }
  if (!isPlainObject(parsed)) {
    throw new Error('Invalid GitLab CI YAML: top-level document must be a mapping');
  }
  return parsed;
}

function resolveIncludes(
  doc: PlainObject,
  options: ParseOptions,
  warnings: string[],
  activeStack: Set<string>,
): PlainObject {
  const rawInclude = doc.include;
  const docWithoutInclude: PlainObject = { ...doc };
  delete docWithoutInclude.include;

  if (rawInclude === undefined || rawInclude === null) {
    return docWithoutInclude;
  }

  const entries = Array.isArray(rawInclude) ? rawInclude : [rawInclude];
  let mergedIncluded: PlainObject = {};

  for (const entry of entries) {
    if (typeof entry === 'string') {
      mergedIncluded = deepMerge(
        mergedIncluded,
        loadLocalInclude(entry, options, warnings, activeStack),
      );
      continue;
    }

    if (!isPlainObject(entry)) {
      warnings.push(`Unsupported include entry ignored: ${String(entry)}`);
      continue;
    }

    if (typeof entry.local === 'string') {
      mergedIncluded = deepMerge(
        mergedIncluded,
        loadLocalInclude(entry.local, options, warnings, activeStack),
      );
    } else if (Array.isArray(entry.local)) {
      for (const localItem of entry.local) {
        if (typeof localItem === 'string') {
          mergedIncluded = deepMerge(
            mergedIncluded,
            loadLocalInclude(localItem, options, warnings, activeStack),
          );
        }
      }
    } else if ('project' in entry) {
      warnings.push(
        `Unsupported GitLab feature: include:project (${String(entry.project)}) is not resolved in standalone mode`,
      );
    } else if ('remote' in entry) {
      warnings.push(
        `Unsupported GitLab feature: include:remote (${String(entry.remote)}) is not resolved in standalone mode`,
      );
    } else if ('template' in entry) {
      warnings.push(
        `Unsupported GitLab feature: include:template (${String(entry.template)}) is not resolved in standalone mode`,
      );
    } else if ('component' in entry) {
      warnings.push(
        `Unsupported GitLab feature: include:component (${String(entry.component)}) is not resolved in standalone mode`,
      );
    } else {
      warnings.push('Unsupported GitLab feature: unknown include format ignored');
    }
  }

  return deepMerge(mergedIncluded, docWithoutInclude);
}

function loadLocalInclude(
  localPath: string,
  options: ParseOptions,
  warnings: string[],
  activeStack: Set<string>,
): PlainObject {
  validateLocalIncludePath(localPath);

  if (activeStack.has(localPath)) {
    throw new Error(`Circular include detected involving "${localPath}"`);
  }

  if (!options.resolveLocalFile) {
    throw new Error(
      `Cannot resolve local include "${localPath}": no resolveLocalFile callback provided`,
    );
  }

  const content = options.resolveLocalFile(localPath);
  if (content === null || content === undefined) {
    throw new Error(`Failed to resolve local include "${localPath}": file not found`);
  }

  activeStack.add(localPath);
  try {
    const includedDoc = parseYamlDocument(content);
    return resolveIncludes(includedDoc, options, warnings, activeStack);
  } finally {
    activeStack.delete(localPath);
  }
}

function normalizeVariables(raw: unknown): Record<string, string> {
  if (!isPlainObject(raw)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (val === null || val === undefined) {
      continue;
    }
    if (isPlainObject(val) && 'value' in val && val.value !== undefined && val.value !== null) {
      result[key] = String(val.value);
    } else {
      result[key] = String(val);
    }
  }
  return result;
}

function normalizeStringList(raw: unknown): string[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (typeof raw === 'string') {
    return [raw];
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        out.push(item);
      } else if (Array.isArray(item)) {
        out.push(...normalizeStringList(item));
      } else if (item !== null && item !== undefined) {
        out.push(String(item));
      }
    }
    return out;
  }
  return [String(raw)];
}

function normalizeImage(raw: unknown): ImageConfig | undefined {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return { name: raw.trim() };
  }
  if (isPlainObject(raw) && typeof raw.name === 'string' && raw.name.trim().length > 0) {
    const config: ImageConfig = { name: raw.name.trim() };
    if (Array.isArray(raw.entrypoint)) {
      config.entrypoint = raw.entrypoint.map((e) => String(e));
    } else if (typeof raw.entrypoint === 'string') {
      config.entrypoint = [raw.entrypoint];
    }
    return config;
  }
  return undefined;
}

function normalizeServices(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const services: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim().length > 0) {
      services.push(entry.trim());
    } else if (isPlainObject(entry) && typeof entry.name === 'string' && entry.name.trim().length > 0) {
      services.push(entry.name.trim());
    }
  }
  return services.length > 0 ? services : undefined;
}

function normalizeNeeds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const needs: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      needs.push(entry);
    } else if (isPlainObject(entry) && typeof entry.job === 'string') {
      needs.push(entry.job);
    }
  }
  return needs;
}

function normalizeArtifactsPaths(raw: unknown): string[] {
  if (!isPlainObject(raw)) {
    return [];
  }
  return normalizeStringList(raw.paths);
}

function parseTimeoutSec(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  if (typeof raw !== 'string') {
    return undefined;
  }

  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return undefined;
  }

  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }

  const tokenRegex = /(\d+)\s*(days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|m|seconds?|secs?|sec|s)/g;
  let totalSec = 0;
  let matched = false;

  for (const match of trimmed.matchAll(tokenRegex)) {
    matched = true;
    const amount = Number.parseInt(match[1], 10);
    const unit = match[2];
    if (unit.startsWith('d')) {
      totalSec += amount * 86400;
    } else if (unit.startsWith('h')) {
      totalSec += amount * 3600;
    } else if (unit.startsWith('m')) {
      totalSec += amount * 60;
    } else if (unit.startsWith('s')) {
      totalSec += amount;
    }
  }

  return matched ? totalSec : undefined;
}

function resolveExtends(
  jobName: string,
  allJobDefs: Record<string, PlainObject>,
  resolvingStack: Set<string>,
  resolvedCache: Map<string, PlainObject>,
): PlainObject {
  const cached = resolvedCache.get(jobName);
  if (cached) {
    return cached;
  }

  if (resolvingStack.has(jobName)) {
    throw new Error(`Circular extends detected involving "${jobName}"`);
  }

  const rawJob = allJobDefs[jobName];
  if (!rawJob) {
    throw new Error(`Job "${jobName}" extends unknown template or job`);
  }

  resolvingStack.add(jobName);
  try {
    const rawExtends = rawJob.extends;
    const parents: string[] =
      typeof rawExtends === 'string'
        ? [rawExtends]
        : Array.isArray(rawExtends)
          ? rawExtends.filter((x): x is string => typeof x === 'string')
          : [];

    let merged: PlainObject = {};
    for (const parentName of parents) {
      if (!(parentName in allJobDefs)) {
        throw new Error(`Job "${jobName}" extends unknown template "${parentName}"`);
      }
      const resolvedParent = resolveExtends(parentName, allJobDefs, resolvingStack, resolvedCache);
      merged = deepMerge(merged, resolvedParent);
    }

    const ownProps: PlainObject = { ...rawJob };
    delete ownProps.extends;

    const finalJob = deepMerge(merged, ownProps);
    resolvedCache.set(jobName, finalJob);
    return finalJob;
  } finally {
    resolvingStack.delete(jobName);
  }
}

export function parseGitLabCI(yamlContent: string, options: ParseOptions = {}): ParsedPipeline {
  const warnings: string[] = [];
  const rootDoc = parseYamlDocument(yamlContent);
  const mergedDoc = resolveIncludes(rootDoc, options, warnings, new Set());

  const stages = Array.isArray(mergedDoc.stages)
    ? mergedDoc.stages.map((s) => String(s))
    : [...DEFAULT_STAGES];

  const globalVariables = normalizeVariables(mergedDoc.variables);

  // Build effective defaults from legacy top-level keys + `default` block
  let effectiveDefault: PlainObject = {};
  for (const key of LEGACY_DEFAULT_KEYS) {
    if (mergedDoc[key] !== undefined) {
      effectiveDefault[key] = mergedDoc[key];
    }
  }
  if (isPlainObject(mergedDoc.default)) {
    effectiveDefault = deepMerge(effectiveDefault, mergedDoc.default);
  }

  if (mergedDoc.workflow !== undefined) {
    warnings.push('Unsupported GitLab feature: top-level workflow rules are ignored');
  }
  if (effectiveDefault.services !== undefined) {
    warnings.push('Unsupported GitLab feature: default/global services are not started in standalone mode');
  }

  // Collect all job-like definitions (both hidden `.foo` and runnable jobs)
  const allJobDefs: Record<string, PlainObject> = {};
  const runnableJobNames: string[] = [];

  for (const [key, value] of Object.entries(mergedDoc)) {
    if (RESERVED_TOP_LEVEL_KEYS.has(key)) {
      continue;
    }
    if (!isPlainObject(value)) {
      continue;
    }
    allJobDefs[key] = value;
    if (!key.startsWith('.')) {
      runnableJobNames.push(key);
    }
  }

  const resolvedCache = new Map<string, PlainObject>();
  const jobs: ParsedJob[] = [];

  for (const jobName of runnableJobNames) {
    const resolvedFromExtends = resolveExtends(jobName, allJobDefs, new Set(), resolvedCache);
    const finalJobObj = deepMerge(effectiveDefault, resolvedFromExtends);

    if (finalJobObj.rules !== undefined) {
      warnings.push(`Unsupported GitLab feature: job "${jobName}" uses rules which are not evaluated`);
    }
    if (finalJobObj.services !== undefined) {
      warnings.push(`Unsupported GitLab feature: job "${jobName}" uses services which are not started`);
    }
    if (finalJobObj.trigger !== undefined) {
      warnings.push(`Unsupported GitLab feature: job "${jobName}" uses trigger (downstream pipelines are unsupported)`);
    }

    const stage = typeof finalJobObj.stage === 'string' && finalJobObj.stage.trim()
      ? finalJobObj.stage.trim()
      : 'test';

    const image = normalizeImage(finalJobObj.image);
    const variables = normalizeVariables(finalJobObj.variables);
    const beforeScript = normalizeStringList(finalJobObj.before_script);
    const script = normalizeStringList(finalJobObj.script);
    const afterScript = normalizeStringList(finalJobObj.after_script);
    const artifactsPaths = normalizeArtifactsPaths(finalJobObj.artifacts);
    const allowFailure =
      typeof finalJobObj.allow_failure === 'boolean'
        ? finalJobObj.allow_failure
        : isPlainObject(finalJobObj.allow_failure);
    const needs = normalizeNeeds(finalJobObj.needs);
    const timeoutSec = parseTimeoutSec(finalJobObj.timeout);
    const services = normalizeServices(finalJobObj.services);

    const parsedJob: ParsedJob = {
      name: jobName,
      stage,
      image,
      variables,
      beforeScript,
      script,
      afterScript,
      artifactsPaths,
      allowFailure,
      needs,
      timeoutSec,
      ...(services ? { services } : {}),
    };

    jobs.push(parsedJob);
  }

  return {
    stages,
    variables: globalVariables,
    jobs,
    warnings,
    mergedYaml: stringify(mergedDoc),
  };
}
