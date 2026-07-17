const fs = require('node:fs');
const path = require('node:path');

const TEXT_EXTENSIONS = new Set([
  '.cjs', '.css', '.html', '.js', '.json', '.jsx', '.md', '.mjs', '.ps1', '.sh',
  '.ts', '.tsx', '.txt', '.yaml', '.yml',
]);

const SOURCE_TARGETS = [
  '.github', 'electron-builder.yml', 'index.html', 'license-server', 'package.json',
  'public', 'resources', 'scripts', 'src', 'website',
];

const EXCLUDED_SEGMENTS = new Set([
  '.git', '.superpowers', 'data', 'dist', 'dist-electron', 'docs', 'node_modules',
  'release', 'skills', 'tests',
]);

const FORBIDDEN_SOURCE_PATTERNS = [
  { label: 'original GitHub organization', regex: /YumaAgentAI|OpenCoworkAI/gi },
  {
    label: 'original GitHub repository URL',
    regex: /github\.com\/(?:YumaAgentAI\/yuma-agent|OpenCoworkAI\/open-cowork)/gi,
  },
  { label: 'original GitHub Pages URL', regex: /yumaagentai\.github\.io\/yuma-agent/gi },
];

const FORBIDDEN_VISIBLE_PATTERNS = [
  { label: 'historical Chinese product name', regex: /驭马智能体/g },
  { label: 'historical English product name', regex: /\b(?:Yuma Agent|Open Cowork)\b/gi },
  { label: 'prohibited reference model identity', regex: /\bgrok(?:[-_/]|\b)/gi },
  { label: 'prohibited reference provider identity', regex: /\bxAI\b/g },
  { label: 'prohibited reference organization identity', regex: /\bSpaceXAI\b/g },
  { label: 'prohibited reference revision marker', regex: /\bSOURCE_REV\b/g },
];

const VISIBLE_IDENTITY_FILES = [
  /^electron-builder\.yml$/, /^index\.html$/, /^package\.json$/, /^public\//,
  /^src\/renderer\//, /^src\/shared\//, /^website\//,
];

function normalize(relativePath) {
  return relativePath.split(path.sep).join('/');
}

function isExcluded(relativePath) {
  return normalize(relativePath).split('/').some((segment) => EXCLUDED_SEGMENTS.has(segment));
}

function collectTextFiles(root, target, output) {
  const absolutePath = path.join(root, target);
  if (!fs.existsSync(absolutePath)) return;
  const stat = fs.statSync(absolutePath);

  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(absolutePath)) {
      const relativePath = path.join(target, entry);
      if (!isExcluded(relativePath)) collectTextFiles(root, relativePath, output);
    }
    return;
  }

  if (
    normalize(target) !== 'scripts/audit-product-identity.js' &&
    TEXT_EXTENSIONS.has(path.extname(absolutePath).toLowerCase())
  ) {
    output.push(target);
  }
}

function lineNumberAt(text, offset) {
  return text.slice(0, offset).split(/\r?\n/).length;
}

function scanFile(root, relativePath, artifactMode) {
  const normalizedPath = normalize(relativePath);
  const text = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const patterns = [...FORBIDDEN_SOURCE_PATTERNS];
  const isLegacyCleanupHelper = path.basename(normalizedPath).startsWith('阿拉丁智能系统-旧版本清理.');
  if (
    (artifactMode && !isLegacyCleanupHelper) ||
    VISIBLE_IDENTITY_FILES.some((pattern) => pattern.test(normalizedPath))
  ) {
    patterns.push(...FORBIDDEN_VISIBLE_PATTERNS);
  }

  return patterns.flatMap(({ label, regex }) => {
    regex.lastIndex = 0;
    return Array.from(text.matchAll(regex), (match) => ({
      file: normalizedPath,
      line: lineNumberAt(text, match.index || 0),
      label,
      value: match[0],
    }));
  });
}

function parseArgs(argv) {
  const args = { root: process.cwd(), artifact: '', explain: false };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--root') args.root = path.resolve(argv[index + 1]);
    if (argv[index] === '--artifact') args.artifact = path.resolve(argv[index + 1]);
    if (argv[index] === '--explain') args.explain = true;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const scanRoot = args.artifact || args.root;
  const targets = args.artifact ? ['.'] : SOURCE_TARGETS;
  const files = [];
  for (const target of targets) collectTextFiles(scanRoot, target, files);
  const findings = files.flatMap((file) => scanFile(scanRoot, file, Boolean(args.artifact)));
  let scannedFileCount = files.length;

  if (!args.artifact) {
    for (const outputDir of ['dist', 'dist-electron']) {
      const outputRoot = path.join(args.root, outputDir);
      if (!fs.existsSync(outputRoot)) continue;

      const outputFiles = [];
      collectTextFiles(outputRoot, '.', outputFiles);
      scannedFileCount += outputFiles.length;
      findings.push(
        ...outputFiles.flatMap((file) =>
          scanFile(outputRoot, file, true).map((finding) => ({
            ...finding,
            file: `${outputDir}/${finding.file.replace(/^\.\//, '')}`,
          }))
        )
      );
    }
  }

  if (args.explain) {
    console.log('resources/skills/**: excluded');
    console.log('third-party dependencies: excluded');
    console.log(`scanned files: ${scannedFileCount}`);
  }

  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(`${finding.file}:${finding.line} [${finding.label}] ${finding.value}`);
    }
    console.error(`Product identity audit failed with ${findings.length} finding(s).`);
    process.exitCode = 1;
    return;
  }

  console.log(`Product identity audit passed (${scannedFileCount} files scanned).`);
}

main();
