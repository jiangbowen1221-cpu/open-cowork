#!/usr/bin/env node

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  buildCocoloopRuntimeName,
  normalizeCocoloopSkillDirectory,
} = require('./lib/cocoloop-skill-normalizer.cjs');

const REPOSITORY_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const options = {
    root: path.join(REPOSITORY_ROOT, '.claude', 'skills'),
    dryRun: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--root') {
      options.root = path.resolve(argv[++index] || '');
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/migrate-cocoloop-skills.js [--root <skills-dir>] [--dry-run]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function isCocoloopSkillDirectory(rootPath) {
  return fs.existsSync(path.join(rootPath, 'SKILL.md')) &&
    fs.existsSync(path.join(rootPath, 'COCOLOOP_SOURCE.json'));
}

function collectCocoloopSkillDirectories(skillsRoot) {
  return fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(skillsRoot, entry.name))
    .filter(isCocoloopSkillDirectory)
    .sort();
}

function updateMarketplaceManifest(skillsRoot, dryRun) {
  const manifestPath = path.join(skillsRoot, 'cocoloop-marketplace-manifest.json');
  if (!fs.existsSync(manifestPath)) return false;

  const manifest = readJson(manifestPath);
  if (!Array.isArray(manifest.records)) {
    throw new Error('cocoloop-marketplace-manifest.json is missing records');
  }

  let changed = false;
  const records = manifest.records.map((record) => {
    const directory = buildCocoloopRuntimeName(record);
    if (record.directory === directory) return record;
    changed = true;
    return { ...record, directory };
  });

  if (changed && !dryRun) {
    fs.writeFileSync(
      manifestPath,
      `${JSON.stringify({ ...manifest, records }, null, 2)}\n`,
      'utf8'
    );
  }
  return changed;
}

function migrateCocoloopSkills(options) {
  if (!fs.existsSync(options.root) || !fs.statSync(options.root).isDirectory()) {
    throw new Error(`Skills root does not exist: ${options.root}`);
  }

  const roots = collectCocoloopSkillDirectories(options.root);
  const planned = roots.map((rootPath) => {
    const source = readJson(path.join(rootPath, 'COCOLOOP_SOURCE.json'));
    return {
      rootPath,
      runtimeName: buildCocoloopRuntimeName(source),
      source,
    };
  });
  const runtimeNames = new Set();
  for (const item of planned) {
    if (runtimeNames.has(item.runtimeName)) {
      throw new Error(`Duplicate CocoLoop runtime name: ${item.runtimeName}`);
    }
    runtimeNames.add(item.runtimeName);
  }

  if (options.dryRun) {
    return {
      root: options.root,
      discovered: planned.length,
      migrated: planned.filter((item) => path.basename(item.rootPath) !== item.runtimeName).length,
      manifestUpdated: updateMarketplaceManifest(options.root, true),
      dryRun: true,
    };
  }

  const results = planned.map((item) => normalizeCocoloopSkillDirectory(item.rootPath));
  const manifestUpdated = updateMarketplaceManifest(options.root, false);
  return {
    root: options.root,
    discovered: results.length,
    migrated: results.filter((result) => result.oldPath !== result.rootPath).length,
    manifestUpdated,
    dryRun: false,
  };
}

function main() {
  const result = migrateCocoloopSkills(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

module.exports = {
  collectCocoloopSkillDirectories,
  migrateCocoloopSkills,
  parseArgs,
};
