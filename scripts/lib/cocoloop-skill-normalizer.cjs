'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_RUNTIME_NAME_LENGTH = 64;
const SOURCE_FILE_NAME = 'COCOLOOP_SOURCE.json';
const SKILL_FILE_NAME = 'SKILL.md';
const MANIFEST_FILE_NAME = 'skill.json';
const ORIGINAL_SKILL_FILE_NAME = 'COCOLOOP_ORIGINAL_SKILL.md';
const ORIGINAL_MANIFEST_FILE_NAME = 'COCOLOOP_ORIGINAL_SKILL.json';

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function normalizeRuntimeToken(value, label) {
  const normalized = String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized) {
    throw new Error(`CocoLoop ${label} must contain at least one lowercase letter or number`);
  }
  return normalized;
}

/**
 * Build the stable runtime ID shared by CocoLoop import and migration paths.
 * The source title intentionally never participates in this identifier because
 * titles can change, collide, and contain characters invalid in Agent Skills IDs.
 */
function buildCocoloopRuntimeName(source) {
  if (!isRecord(source)) {
    throw new Error('CocoLoop source metadata must be an object');
  }
  const categorySlug = normalizeRuntimeToken(source.categorySlug, 'categorySlug');
  const sourceId = normalizeRuntimeToken(source.id, 'source id');
  const runtimeName = `cocoloop-${categorySlug}-${sourceId}`;
  if (runtimeName.length > MAX_RUNTIME_NAME_LENGTH) {
    throw new Error(
      `CocoLoop runtime name exceeds ${MAX_RUNTIME_NAME_LENGTH} characters: ${runtimeName}`
    );
  }
  return runtimeName;
}

function readJsonObject(filePath, label) {
  const raw = fs.readFileSync(filePath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${label} is not valid JSON: ${message}`);
  }
  if (!isRecord(parsed)) {
    throw new Error(`${label} must contain a JSON object`);
  }
  return { raw, value: parsed };
}

function readOptionalManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    return { manifest: {}, raw: undefined, invalidRaw: undefined };
  }
  const raw = fs.readFileSync(manifestPath, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return { manifest: {}, raw, invalidRaw: raw };
    }
    return { manifest: parsed, raw, invalidRaw: undefined };
  } catch {
    return { manifest: {}, raw, invalidRaw: raw };
  }
}

function findSkillDocumentPath(rootPath) {
  const exactPath = path.join(rootPath, SKILL_FILE_NAME);
  if (!fs.existsSync(exactPath)) {
    return exactPath;
  }
  const entry = fs
    .readdirSync(rootPath, { withFileTypes: true })
    .find((candidate) => candidate.isFile() && candidate.name.toLowerCase() === 'skill.md');
  return entry ? path.join(rootPath, entry.name) : exactPath;
}

function ensureCanonicalSkillDocumentName(rootPath) {
  const actualPath = findSkillDocumentPath(rootPath);
  const canonicalPath = path.join(rootPath, SKILL_FILE_NAME);
  if (path.basename(actualPath) === SKILL_FILE_NAME) {
    return canonicalPath;
  }

  const temporaryPath = path.join(rootPath, `.yuma-skill-normalizing-${process.pid}.tmp`);
  fs.renameSync(actualPath, temporaryPath);
  fs.renameSync(temporaryPath, canonicalPath);
  return canonicalPath;
}

function getFrontMatterName(content) {
  const match = content.match(/^---\r?\n[\s\S]*?^name:\s*["']?([^"'\r\n]+)["']?\s*$/m);
  return match?.[1]?.trim();
}

function extractOriginalBody(content) {
  const frontMatter = content.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n)?/);
  if (!frontMatter) return content;
  return content.slice(frontMatter[0].length);
}

function isNonMarkdownPayload(buffer, body) {
  return buffer.includes(0) || body.trimStart().startsWith('%PDF-');
}

function limitDescription(value) {
  const description = nonEmptyString(value) || 'CocoLoop marketplace skill.';
  return description.length <= 1024 ? description : `${description.slice(0, 1021)}...`;
}

function makeFrontMatter(runtimeName, description, category) {
  return [
    '---',
    `name: ${JSON.stringify(runtimeName)}`,
    `description: ${JSON.stringify(description)}`,
    ...(category ? [`category: ${JSON.stringify(category)}`] : []),
    '---',
  ].join('\n');
}

function makeNonMarkdownWrapper(source, displayName, description) {
  const sourceUrl = nonEmptyString(source.sourceUrl);
  return [
    `# ${displayName}`,
    '',
    description,
    '',
    'The marketplace package did not provide a plain Markdown SKILL.md. Its original payload is preserved in COCOLOOP_ORIGINAL_SKILL.md for audit and manual reconstruction.',
    ...(sourceUrl ? ['', `- Source: ${sourceUrl}`] : []),
    '',
  ].join('\n');
}

function uniqueStrings(values) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    const normalized = nonEmptyString(value);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

function manifestAliases(manifest) {
  return Array.isArray(manifest.aliases) ? manifest.aliases : [];
}

function buildManifest({ manifest, displayName, originalFrontMatterName, category }) {
  const aliases = uniqueStrings([
    ...manifestAliases(manifest),
    nonEmptyString(manifest.displayName),
    displayName,
    originalFrontMatterName,
  ]);
  return {
    ...manifest,
    displayName,
    aliases,
    ...(category ? { category } : {}),
  };
}

function writeIfChanged(filePath, content) {
  const next = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  if (fs.existsSync(filePath)) {
    const current = fs.readFileSync(filePath);
    if (Buffer.compare(current, next) === 0) return false;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, next);
  return true;
}

/**
 * Rehabilitate one locally installed CocoLoop skill without touching its
 * original body. The skill directory becomes its canonical runtime name and
 * the previous document is saved once for audit before frontmatter is rebuilt.
 */
function normalizeCocoloopSkillDirectory(rootPath) {
  const oldPath = path.resolve(rootPath);
  const sourcePath = path.join(oldPath, SOURCE_FILE_NAME);
  const skillPath = findSkillDocumentPath(oldPath);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`CocoLoop source metadata not found: ${sourcePath}`);
  }
  if (!fs.existsSync(skillPath)) {
    throw new Error(`CocoLoop skill document not found: ${skillPath}`);
  }

  const sourceResult = readJsonObject(sourcePath, SOURCE_FILE_NAME);
  const source = sourceResult.value;
  const sourceId = String(source.id ?? '').trim();
  if (!sourceId) {
    throw new Error('COCOLOOP_SOURCE.json is missing id');
  }
  const runtimeName = buildCocoloopRuntimeName(source);
  const normalizedRoot = path.join(path.dirname(oldPath), runtimeName);
  if (normalizedRoot !== oldPath && fs.existsSync(normalizedRoot)) {
    throw new Error(`Canonical CocoLoop skill directory already exists: ${normalizedRoot}`);
  }

  const originalBuffer = fs.readFileSync(skillPath);
  const originalContent = originalBuffer.toString('utf8');
  const originalBody = extractOriginalBody(originalContent);
  const originalFrontMatterName = getFrontMatterName(originalContent);
  const existingManifestResult = readOptionalManifest(path.join(oldPath, MANIFEST_FILE_NAME));
  const displayName =
    nonEmptyString(source.title) ||
    nonEmptyString(existingManifestResult.manifest.displayName) ||
    originalFrontMatterName ||
    runtimeName;
  const description = limitDescription(
    nonEmptyString(source.description) || nonEmptyString(source.subtitle)
  );
  const category =
    nonEmptyString(source.category) || nonEmptyString(existingManifestResult.manifest.category);
  const documentBody = isNonMarkdownPayload(originalBuffer, originalBody)
    ? makeNonMarkdownWrapper(source, displayName, description)
    : originalBody || `# ${displayName}\n`;
  const nextSkillDocument = `${makeFrontMatter(runtimeName, description, category)}\n\n${documentBody.replace(
    /^\r?\n/,
    ''
  )}`;
  const nextManifest = buildManifest({
    manifest: existingManifestResult.manifest,
    displayName,
    originalFrontMatterName,
    category,
  });

  const changedPaths = [];
  if (normalizedRoot !== oldPath) {
    fs.renameSync(oldPath, normalizedRoot);
    changedPaths.push(normalizedRoot);
  }

  const normalizedSkillPath = ensureCanonicalSkillDocumentName(normalizedRoot);
  const normalizedManifestPath = path.join(normalizedRoot, MANIFEST_FILE_NAME);
  const auditSkillPath = path.join(normalizedRoot, ORIGINAL_SKILL_FILE_NAME);
  const auditManifestPath = path.join(normalizedRoot, ORIGINAL_MANIFEST_FILE_NAME);
  if (!fs.existsSync(auditSkillPath) && writeIfChanged(auditSkillPath, originalBuffer)) {
    changedPaths.push(auditSkillPath);
  }
  if (
    existingManifestResult.invalidRaw !== undefined &&
    !fs.existsSync(auditManifestPath) &&
    writeIfChanged(auditManifestPath, existingManifestResult.invalidRaw)
  ) {
    changedPaths.push(auditManifestPath);
  }
  if (writeIfChanged(normalizedSkillPath, nextSkillDocument)) {
    changedPaths.push(normalizedSkillPath);
  }
  const nextManifestDocument = `${JSON.stringify(nextManifest, null, 2)}\n`;
  if (writeIfChanged(normalizedManifestPath, nextManifestDocument)) {
    changedPaths.push(normalizedManifestPath);
  }

  return {
    sourceId,
    oldPath,
    rootPath: normalizedRoot,
    runtimeName,
    changedPaths,
    wrappedNonMarkdownPayload: isNonMarkdownPayload(originalBuffer, originalBody),
    preservedOriginalMetadata: {
      source,
      manifest: existingManifestResult.manifest,
      ...(existingManifestResult.invalidRaw !== undefined
        ? { invalidManifestRaw: existingManifestResult.invalidRaw }
        : {}),
      originalFrontMatterName,
    },
  };
}

module.exports = {
  buildCocoloopRuntimeName,
  normalizeCocoloopSkillDirectory,
};
