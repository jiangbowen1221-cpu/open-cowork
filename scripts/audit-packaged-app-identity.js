const fs = require('node:fs');
const path = require('node:path');
const asar = require('@electron/asar');

const TEXT_EXTENSIONS = new Set(['.cjs', '.css', '.html', '.js', '.json', '.mjs']);
const PACKAGED_RUNTIME_ROOTS = ['/dist/', '/dist-electron/'];
const FORBIDDEN_PATTERNS = [
  { label: 'prohibited reference model identity', regex: /\bgrok(?:[-_/]|\b)/gi },
  { label: 'prohibited reference provider identity', regex: /\bxAI\b/g },
  { label: 'prohibited reference organization identity', regex: /\bSpaceXAI\b/g },
  { label: 'prohibited reference revision marker', regex: /\bSOURCE_REV\b/g },
  { label: 'original GitHub organization', regex: /YumaAgentAI|OpenCoworkAI/gi },
  {
    label: 'original GitHub repository URL',
    regex: /github\.com\/(?:YumaAgentAI\/yuma-agent|OpenCoworkAI\/open-cowork)/gi,
  },
];

function lineNumberAt(text, offset) {
  return text.slice(0, offset).split(/\r?\n/).length;
}

function isPackagedRuntimeTextFile(file) {
  const normalized = file.replace(/\\/g, '/');
  return (
    PACKAGED_RUNTIME_ROOTS.some((root) => normalized.startsWith(root)) &&
    TEXT_EXTENSIONS.has(path.posix.extname(normalized).toLowerCase())
  );
}

function main() {
  const archivePath = path.resolve(
    process.argv[2] || path.join('release', 'win-unpacked', 'resources', 'app.asar')
  );
  if (!fs.existsSync(archivePath)) {
    console.error(`Packaged application archive not found: ${archivePath}`);
    process.exitCode = 1;
    return;
  }

  const files = asar.listPackage(archivePath).filter(isPackagedRuntimeTextFile);
  const findings = [];
  for (const listedFile of files) {
    const archiveRelativePath = listedFile.replace(/^[/\\]+/, '');
    const text = asar.extractFile(archivePath, archiveRelativePath).toString('utf8');
    for (const { label, regex } of FORBIDDEN_PATTERNS) {
      regex.lastIndex = 0;
      for (const match of text.matchAll(regex)) {
        findings.push({
          file: archiveRelativePath,
          line: lineNumberAt(text, match.index || 0),
          label,
          value: match[0],
        });
      }
    }
  }

  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(`${finding.file}:${finding.line} [${finding.label}] ${finding.value}`);
    }
    console.error(`Packaged application identity audit failed with ${findings.length} finding(s).`);
    process.exitCode = 1;
    return;
  }

  console.log(`Packaged application identity audit passed (${files.length} files scanned).`);
}

main();
