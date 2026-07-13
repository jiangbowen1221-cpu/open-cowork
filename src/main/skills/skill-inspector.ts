import fs from 'node:fs';
import path from 'node:path';
import type {
  SkillResource,
  SkillRuntimeStatus,
  SkillSource,
  SkillValidation,
} from '../../renderer/types';

const RUNTIME_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EDITABLE_EXTENSIONS = new Set([
  '.cjs',
  '.css',
  '.csv',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.md',
  '.mjs',
  '.py',
  '.sh',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.yaml',
  '.yml',
]);
const IGNORED_DIRECTORIES = new Set(['.git', 'node_modules', 'dist', 'build', 'release']);

interface SkillManifestFile {
  displayName?: unknown;
  aliases?: unknown;
  category?: unknown;
  resourceDescriptions?: unknown;
}

export interface SkillInspection {
  runtimeName: string;
  displayName: string;
  description: string;
  category?: string;
  aliases: string[];
  source: SkillSource;
  rootPath: string;
  runtimeStatus: SkillRuntimeStatus;
  validation: SkillValidation;
  resources: SkillResource[];
}

function parseFrontMatter(content: string): Record<string, string> {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const block = match?.[1] || '';
  const result: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const field = line.match(/^([A-Za-z][A-Za-z0-9_-]*):\s*(.*?)\s*$/);
    if (!field) continue;
    const value = field[2].replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, '$1$2').trim();
    result[field[1]] = value;
  }
  return result;
}

function readManifest(rootPath: string, warnings: string[]): SkillManifestFile {
  const manifestPath = path.join(rootPath, 'skill.json');
  if (!fs.existsSync(manifestPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SkillManifestFile;
  } catch {
    warnings.push('skill.json is not valid JSON');
    return {};
  }
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ];
}

function classifyResource(relativePath: string): SkillResource['kind'] {
  const normalized = relativePath.replace(/\\/g, '/').toLowerCase();
  if (normalized === 'skill.md') return 'prompt';
  if (normalized === 'skill.json') return 'manifest';
  if (normalized.includes('/schemas/') || normalized.endsWith('.schema.json')) return 'schema';
  if (normalized.startsWith('schemas/')) return 'schema';
  if (normalized.startsWith('scripts/')) return 'script';
  if (normalized.startsWith('references/')) return 'reference';
  if (normalized.startsWith('examples/')) {
    return EDITABLE_EXTENSIONS.has(path.extname(normalized)) ? 'example' : 'binary';
  }
  return EDITABLE_EXTENSIONS.has(path.extname(normalized)) ? 'text' : 'binary';
}

function inventoryResources(
  rootPath: string,
  descriptions: Record<string, string>
): SkillResource[] {
  const resources: SkillResource[] = [];
  const walk = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) continue;
      const absolutePath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(absolutePath);
        continue;
      }
      if (!entry.isFile()) continue;
      const relativePath = path.relative(rootPath, absolutePath).replace(/\\/g, '/');
      const kind = classifyResource(relativePath);
      resources.push({
        relativePath,
        kind,
        size: fs.statSync(absolutePath).size,
        editable: kind !== 'binary',
        ...(descriptions[relativePath] ? { description: descriptions[relativePath] } : {}),
      });
    }
  };
  walk(rootPath);
  return resources.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

export function inspectSkillDirectory(rootPath: string, source: SkillSource): SkillInspection {
  const resolvedRoot = path.resolve(rootPath);
  const errors: string[] = [];
  const warnings: string[] = [];
  const skillPath = path.join(resolvedRoot, 'SKILL.md');
  let metadata: Record<string, string> = {};

  if (!fs.existsSync(skillPath)) {
    errors.push('SKILL.md not found');
  } else {
    metadata = parseFrontMatter(fs.readFileSync(skillPath, 'utf8'));
  }

  const runtimeName = metadata.name?.trim() || path.basename(resolvedRoot);
  const description = metadata.description?.trim() || '';
  if (!metadata.name) errors.push('SKILL.md missing "name" in frontmatter');
  if (!description) errors.push('SKILL.md missing "description" in frontmatter');
  if (!RUNTIME_NAME_PATTERN.test(runtimeName)) {
    errors.push('name must use lowercase letters, numbers, and hyphens');
  }
  if (RUNTIME_NAME_PATTERN.test(runtimeName) && path.basename(resolvedRoot) !== runtimeName) {
    errors.push('name must match the parent directory');
  }

  const manifest = readManifest(resolvedRoot, warnings);
  const descriptions =
    manifest.resourceDescriptions && typeof manifest.resourceDescriptions === 'object'
      ? (manifest.resourceDescriptions as Record<string, string>)
      : {};
  const displayName = stringValue(manifest.displayName) || runtimeName;
  const category = stringValue(manifest.category) || metadata.category?.trim() || undefined;

  return {
    runtimeName,
    displayName,
    description,
    ...(category ? { category } : {}),
    aliases: stringArray(manifest.aliases),
    source,
    rootPath: resolvedRoot,
    runtimeStatus: errors.length === 0 ? 'ready' : 'invalid',
    validation: { errors, warnings },
    resources: fs.existsSync(resolvedRoot) ? inventoryResources(resolvedRoot, descriptions) : [],
  };
}
