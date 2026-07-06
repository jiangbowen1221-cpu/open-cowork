#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');

const ROOT = path.resolve(__dirname, '..');
const SKILLS_ROOT = path.join(ROOT, '.claude', 'skills');
const MANIFEST_PATH = path.join(SKILLS_ROOT, 'cocoloop-marketplace-manifest.json');
const SOURCE_BASE = 'https://hub.cocoloop.cn';
const FETCH_SKILLS_ACTION_ID_FALLBACK = '409583c3f6973e2732f7bb740584da9ab7aeb779de';
const DEFAULT_LIMIT_PER_CATEGORY = 10;
const DEFAULT_CONCURRENCY = 6;

const CATEGORIES = [
  { tag: 'api', label: 'API', slug: 'api' },
  { tag: 'office', label: '\u529e\u516c', slug: 'office' },
  { tag: 'design', label: '\u8bbe\u8ba1', slug: 'design' },
  { tag: 'productivity', label: '\u6548\u7387', slug: 'productivity' },
  { tag: 'content-media', label: '\u5185\u5bb9\u548c\u5a92\u4f53', slug: 'content-media' },
  { tag: 'docs', label: '\u6587\u6863\u5904\u7406', slug: 'documents' },
  { tag: 'development-engineering', label: '\u5f00\u53d1', slug: 'development' },
  { tag: 'education-research', label: '\u6559\u80b2\u79d1\u7814', slug: 'research' },
  { tag: 'chart', label: '\u56fe\u8868', slug: 'charts' },
  { tag: 'customer-support', label: '\u5ba2\u670d', slug: 'customer-service' },
  { tag: 'backend', label: '\u540e\u7aef', slug: 'backend' },
  { tag: 'data-analytics', label: '\u6570\u636e\u5206\u6790', slug: 'data-analysis' },
  { tag: 'database', label: '\u6570\u636e\u5e93', slug: 'database' },
  { tag: 'product-management', label: '\u4ea7\u54c1\u7ba1\u7406', slug: 'product-management' },
  { tag: 'devops', label: '\u8fd0\u7ef4', slug: 'operations' },
  { tag: 'finance-accounting', label: '\u8d22\u52a1', slug: 'finance' },
  { tag: 'healthcare-life-sciences', label: '\u5065\u5eb7', slug: 'health' },
  { tag: 'frontend', label: '\u524d\u7aef', slug: 'frontend' },
  { tag: 'git', label: 'Git', slug: 'git' },
  { tag: 'human-resources', label: '\u4eba\u529b\u8d44\u6e90', slug: 'hr' },
  { tag: 'image-gen', label: '\u56fe\u7247\u751f\u6210', slug: 'image-generation' },
  { tag: 'legal', label: '\u6cd5\u5f8b', slug: 'legal' },
  { tag: 'marketing', label: '\u5e02\u573a', slug: 'marketing' },
  { tag: 'mobile', label: '\u79fb\u52a8\u7aef', slug: 'mobile' },
  { tag: 'operations', label: '\u8fd0\u8425', slug: 'business-operations' },
  { tag: 'pay', label: '\u652f\u4ed8', slug: 'payments' },
  { tag: 'project-program-management', label: '\u9879\u76ee\u7ba1\u7406', slug: 'project-management' },
  { tag: 'react', label: 'React', slug: 'react' },
  { tag: 'real-estate', label: '\u623f\u4ea7', slug: 'real-estate' },
  { tag: 'sales', label: '\u9500\u552e', slug: 'sales' },
  { tag: 'testing', label: '\u6d4b\u8bd5', slug: 'testing' },
];

function parseArgs(argv) {
  const options = {
    dryRun: false,
    limitPerCategory: DEFAULT_LIMIT_PER_CATEGORY,
    concurrency: DEFAULT_CONCURRENCY,
    categories: CATEGORIES,
    force: false,
  };

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--limit') {
      options.limitPerCategory = Number(argv[++index] || DEFAULT_LIMIT_PER_CATEGORY);
    } else if (arg === '--concurrency') {
      options.concurrency = Number(argv[++index] || DEFAULT_CONCURRENCY);
    } else if (arg === '--category') {
      const requested = (argv[++index] || '').split(',').map((item) => item.trim()).filter(Boolean);
      options.categories = CATEGORIES.filter((category) =>
        requested.includes(category.tag) ||
        requested.includes(category.label) ||
        requested.includes(category.slug)
      );
      if (options.categories.length === 0) {
        throw new Error(`No known CocoLoop categories matched: ${requested.join(', ')}`);
      }
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!Number.isFinite(options.limitPerCategory) || options.limitPerCategory < 1) {
    throw new Error('--limit must be a positive number');
  }
  if (!Number.isFinite(options.concurrency) || options.concurrency < 1) {
    throw new Error('--concurrency must be a positive number');
  }

  return options;
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runNext() {
    const index = nextIndex;
    nextIndex += 1;
    if (index >= items.length) {
      return;
    }
    results[index] = await worker(items[index], index);
    await runNext();
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runNext());
  await Promise.all(workers);
  return results;
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 CocoLoopSkillImporter/1.0',
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return response.text();
}

async function fetchBuffer(url) {
  const response = await fetch(url, {
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 CocoLoopSkillImporter/1.0',
      accept: 'application/zip,application/octet-stream,*/*',
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

let cachedFetchSkillsActionId;

async function discoverFetchSkillsActionId() {
  if (cachedFetchSkillsActionId) return cachedFetchSkillsActionId;

  try {
    const html = await fetchText(`${SOURCE_BASE}/search`);
    const scripts = [...html.matchAll(/src="([^"]+app\/search\/page-[^"]+\.js)"/g)].map((match) => match[1]);
    for (const script of scripts) {
      const scriptUrl = script.startsWith('http') ? script : `${SOURCE_BASE}${script}`;
      const js = await fetchText(scriptUrl);
      const match = js.match(/"([a-f0-9]{40})"[^)]*"fetchSkillsAction"/);
      if (match) {
        cachedFetchSkillsActionId = match[1];
        return cachedFetchSkillsActionId;
      }
    }
  } catch (error) {
    console.warn(`[warn] Failed to discover CocoLoop action id, using fallback: ${error.message}`);
  }

  cachedFetchSkillsActionId = FETCH_SKILLS_ACTION_ID_FALLBACK;
  return cachedFetchSkillsActionId;
}

function parseActionResponse(text) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const jsonText = line.replace(/^\d+:/, '').trim();
    if (!jsonText.includes('"items"')) continue;
    try {
      const parsed = JSON.parse(jsonText);
      if (Array.isArray(parsed.items)) {
        return parsed;
      }
    } catch {
      // Continue scanning RSC lines.
    }
  }
  throw new Error('CocoLoop search action did not return an items payload');
}

async function fetchSkillsPage(category, page, pageSize) {
  const actionId = await discoverFetchSkillsActionId();
  const url = `${SOURCE_BASE}/search?tag=${encodeURIComponent(category.tag)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 CocoLoopSkillImporter/1.0',
      accept: 'text/x-component',
      'content-type': 'text/plain;charset=UTF-8',
      'next-action': actionId,
    },
    body: JSON.stringify([
      {
        page,
        pageSize,
        keyword: '',
        tags: [category.tag],
        securityLevels: [],
        sourceCredibility: [],
        sort: 'downloads',
      },
    ]),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for CocoLoop search action ${category.tag}`);
  }
  return parseActionResponse(await response.text());
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function stripTags(value) {
  return decodeHtml(String(value || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(value) {
  const ascii = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (ascii) return ascii;
  return Buffer.from(String(value || 'skill')).toString('hex').slice(0, 40);
}

function quoteYaml(value) {
  return JSON.stringify(String(value || '').replace(/\r?\n/g, ' ').trim());
}

function safeSkillName(value, fallback) {
  const normalized = String(value || fallback || 'cocoloop-skill')
    .replace(/[/\\]+/g, ' - ')
    .replace(/["']/g, '')
    .replace(/\.\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
    .trim();
  return normalized || fallback || 'cocoloop-skill';
}

function parseSearchCards(html) {
  const cards = [];
  const cardRegex = /<a\b[^>]*class="[^"]*SkillCard_card__[^"]*"[^>]*href="(\/skills\/(\d+))"[^>]*>([\s\S]*?)<\/a>/g;
  let match;
  while ((match = cardRegex.exec(html))) {
    cards.push({
      id: match[2],
      href: match[1],
      detailUrl: `${SOURCE_BASE}${match[1]}`,
      cardText: stripTags(match[3]),
    });
  }
  return cards;
}

function matchMetaContent(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(new RegExp(`<meta[^>]+name="${escaped}"[^>]+content="([^"]*)"`, 'i'));
  return match ? decodeHtml(match[1]) : '';
}

function parseDetailPage(html, detailUrl) {
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const subtitleMatch = html.match(/<p[^>]*class="[^"]*page_subtitle[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const downloadMatch = html.match(/href="(https:\/\/dl\.cocoloop\.cn\/bss\/skills\/[^"]+\.zip)"/i);
  const assetNameMatch = html.match(/"assetName":"([^"]+\.zip)"/i);
  const fileSizeMatch = html.match(/"fileSize":(\d+)/i);
  const versionMatch = html.match(/"version":"([^"]+)"/i);
  const bssMatch = html.match(/"bssLevel":"([^"]*)"/i);
  const trustMatch = html.match(/"sourceTrust":"([^"]*)"/i);
  const creatorMatch = html.match(/"creator":"([^"]+)"/i);

  return {
    detailUrl,
    title: h1Match ? stripTags(h1Match[1]) : '',
    subtitle: subtitleMatch ? stripTags(subtitleMatch[1]) : '',
    description: matchMetaContent(html, 'description'),
    downloadUrl: downloadMatch ? decodeHtml(downloadMatch[1]) : '',
    assetName: assetNameMatch ? decodeHtml(assetNameMatch[1]) : '',
    fileSize: fileSizeMatch ? Number(fileSizeMatch[1]) : undefined,
    version: versionMatch ? decodeHtml(versionMatch[1]) : '',
    bssLevel: bssMatch ? decodeHtml(bssMatch[1]) : '',
    sourceTrust: trustMatch ? decodeHtml(trustMatch[1]) : '',
    creator: creatorMatch ? decodeHtml(creatorMatch[1]) : '',
  };
}

function isSafeZipPath(entryName) {
  const normalized = String(entryName || '').replace(/\\/g, '/');
  return normalized && !normalized.startsWith('/') && !normalized.includes('../');
}

async function extractZip(buffer, targetDir) {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files).filter((entry) => isSafeZipPath(entry.name));
  for (const entry of entries) {
    const targetPath = path.join(targetDir, entry.name);
    if (entry.dir) {
      fs.mkdirSync(targetPath, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, Buffer.from(await entry.async('uint8array')));
  }
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

function copyDir(source, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const sourcePath = path.join(source, entry.name);
    const targetPath = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyDir(sourcePath, targetPath);
    } else if (entry.isFile()) {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.copyFileSync(sourcePath, targetPath);
    }
  }
}

function normalizeExtractedSkill(tempDir, targetDir) {
  const skillFiles = walkFiles(tempDir).filter((file) => path.basename(file).toLowerCase() === 'skill.md');
  if (skillFiles.length === 0) {
    return false;
  }

  const skillRoot = path.dirname(skillFiles[0]);
  fs.rmSync(targetDir, { recursive: true, force: true });
  copyDir(skillRoot, targetDir);
  return true;
}

function applyFrontMatter(content, updates) {
  const normalizedContent = content.replace(/\r\n?/g, '\n');
  const frontMatterMatch = normalizedContent.match(/^---\n([\s\S]*?)\n---/);
  let body = normalizedContent;
  let frontMatter = '';
  if (frontMatterMatch) {
    frontMatter = frontMatterMatch[1];
    body = normalizedContent.slice(frontMatterMatch[0].length).replace(/^\n/, '');
  }

  for (const [key, value] of Object.entries(updates)) {
    if (!value) continue;
    const line = `${key}: ${quoteYaml(value)}`;
    const pattern = new RegExp(`^${key}:.*$`, 'm');
    frontMatter = pattern.test(frontMatter) ? frontMatter.replace(pattern, line) : `${frontMatter}\n${line}`;
  }

  return `---\n${frontMatter.trim()}\n---\n\n${body}`;
}

function frontMatterBody(content) {
  const normalizedContent = content.replace(/\r\n?/g, '\n');
  const frontMatterMatch = normalizedContent.match(/^---\n([\s\S]*?)\n---/);
  if (!frontMatterMatch) {
    return normalizedContent;
  }
  return normalizedContent.slice(frontMatterMatch[0].length).replace(/^\n/, '');
}

function looksLikeNonMarkdownSkill(buffer, content) {
  if (buffer.includes(0)) {
    return true;
  }
  const body = frontMatterBody(content).trimStart();
  return body.startsWith('%PDF-');
}

function buildSkillWrapper(detail, categoryLabel, originalFileName) {
  const name = safeSkillName(detail.title, 'cocoloop-skill');
  const description = detail.description || detail.subtitle || `CocoLoop ${categoryLabel} function package.`;
  const sourceUrl = detail.detailUrl || '';
  return [
    '---',
    `name: ${quoteYaml(name)}`,
    `description: ${quoteYaml(description)}`,
    `category: ${quoteYaml(categoryLabel)}`,
    '---',
    '',
    `# ${name}`,
    '',
    description,
    '',
    'This CocoLoop package did not provide a plain Markdown SKILL.md payload. The original downloaded payload is preserved for audit and later manual reconstruction.',
    '',
    `- Source: ${sourceUrl || 'CocoLoop'}`,
    `- Preserved original: ${originalFileName}`,
    '',
  ].join('\n');
}

function ensureSkillMetadata(skillDir, detail, categoryLabel) {
  const skillMd = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(skillMd)) {
    return { ok: false, wrapped: false };
  }
  const originalBuffer = fs.readFileSync(skillMd);
  const original = originalBuffer.toString('utf8');
  const preservedOriginal = 'COCOLOOP_ORIGINAL_SKILL.md';
  const isNonMarkdown = looksLikeNonMarkdownSkill(originalBuffer, original);
  if (isNonMarkdown) {
    fs.writeFileSync(path.join(skillDir, preservedOriginal), originalBuffer);
    fs.writeFileSync(skillMd, buildSkillWrapper(detail, categoryLabel, preservedOriginal), 'utf8');
    return { ok: true, wrapped: true };
  }

  const next = applyFrontMatter(original, {
    name: safeSkillName(detail.title, path.basename(skillDir)),
    description: detail.description || detail.subtitle || `CocoLoop ${categoryLabel} function package.`,
    category: categoryLabel,
  });
  fs.writeFileSync(skillMd, next, 'utf8');
  return { ok: true, wrapped: false };
}

function writeSourceMetadata(skillDir, record) {
  fs.writeFileSync(
    path.join(skillDir, 'COCOLOOP_SOURCE.json'),
    `${JSON.stringify(record, null, 2)}\n`,
    'utf8'
  );
}

function cardFromActionItem(item) {
  const id = String(item.id || '');
  const downloadUrl = item.downloadUrl || item.download_url || '';
  return {
    id,
    href: `/skills/${id}`,
    detailUrl: `${SOURCE_BASE}/skills/${id}`,
    cardText: [item.creator, item.title, item.titleCn, item.description].filter(Boolean).join(' '),
    detail: {
      detailUrl: `${SOURCE_BASE}/skills/${id}`,
      title: item.title || '',
      subtitle: item.titleCn || '',
      description: item.description || '',
      downloadUrl,
      assetName: downloadUrl ? path.basename(new URL(downloadUrl).pathname) : '',
      fileSize: item.fileSize,
      version: item.version || '',
      bssLevel: item.bssLevel || '',
      sourceTrust: item.sourceTrust || '',
      creator: item.creator || '',
    },
  };
}

async function collectCategory(category, limit) {
  const url = `${SOURCE_BASE}/search?tag=${encodeURIComponent(category.tag)}`;
  const cards = [];
  const seenIds = new Set();
  const pageSize = Math.max(20, limit);
  let page = 1;
  let pages = 1;

  while (cards.length < limit && page <= pages) {
    const payload = await fetchSkillsPage(category, page, pageSize);
    pages = payload.pages || pages;
    for (const item of payload.items || []) {
      const card = cardFromActionItem(item);
      if (!card.id || seenIds.has(card.id)) continue;
      seenIds.add(card.id);
      cards.push(card);
      if (cards.length >= limit) break;
    }
    page += 1;
    if (!payload.items || payload.items.length === 0) break;
  }

  return { ...category, url, cards, pages };
}

async function installSkill(card, category, options) {
  let detail = card.detail || {};
  if (!detail.downloadUrl || !detail.title) {
    const detailHtml = await fetchText(card.detailUrl);
    detail = { ...detail, ...parseDetailPage(detailHtml, card.detailUrl) };
  }
  const skillSlug = `cocoloop-${category.slug}-${slugify(detail.title || card.id)}-${card.id}`;
  const targetDir = path.join(SKILLS_ROOT, skillSlug);

  const record = {
    id: card.id,
    directory: skillSlug,
    category: category.label,
    categorySlug: category.slug,
    sourceTag: category.tag,
    sourceUrl: card.detailUrl,
    title: detail.title,
    subtitle: detail.subtitle,
    description: detail.description,
    creator: detail.creator,
    bssLevel: detail.bssLevel,
    sourceTrust: detail.sourceTrust,
    version: detail.version,
    assetName: detail.assetName,
    fileSize: detail.fileSize,
    downloadUrl: detail.downloadUrl,
    redistributionLicenseStatus: 'unverified',
    status: 'pending',
  };

  if (!detail.downloadUrl) {
    record.status = 'missing_download_url';
    return record;
  }

  if (fs.existsSync(targetDir) && !options.force) {
    record.status = fs.existsSync(path.join(targetDir, 'SKILL.md')) ? 'already_installed' : 'existing_invalid';
    return record;
  }

  if (options.dryRun) {
    record.status = 'dry_run';
    return record;
  }

  const tempDir = fs.mkdtempSync(path.join(ROOT, '.tmp-cocoloop-'));
  try {
    const zipBuffer = await fetchBuffer(detail.downloadUrl);
    await extractZip(zipBuffer, tempDir);
    const normalized = normalizeExtractedSkill(tempDir, targetDir);
    if (!normalized) {
      record.status = 'missing_skill_md';
      return record;
    }
    record.status = 'installed';
    const metadataResult = ensureSkillMetadata(targetDir, detail, category.label);
    if (metadataResult.wrapped) {
      record.normalizedSkillWrapper = true;
      record.notes = 'Original SKILL.md was not plain Markdown and is preserved in COCOLOOP_ORIGINAL_SKILL.md.';
    }
    writeSourceMetadata(targetDir, record);
    return record;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const options = parseArgs(process.argv);
  fs.mkdirSync(SKILLS_ROOT, { recursive: true });

  const manifest = {
    source: 'CocoLoop',
    sourceUrl: SOURCE_BASE,
    generatedAt: new Date().toISOString(),
    limitPerCategory: options.limitPerCategory,
    concurrency: options.concurrency,
    dryRun: options.dryRun,
    categories: [],
    records: [],
    summary: {},
  };

  for (const categoryConfig of options.categories) {
    console.log(`\n[category] ${categoryConfig.label} (${categoryConfig.tag})`);
    const category = await collectCategory(categoryConfig, options.limitPerCategory);
    manifest.categories.push({
      tag: category.tag,
      label: category.label,
      slug: category.slug,
      url: category.url,
      discoveredCount: category.cards.length,
      sourcePages: category.pages,
    });

    const records = await mapWithConcurrency(category.cards, options.concurrency, async (card) => {
      try {
        const record = await installSkill(card, category, options);
        console.log(`  ${record.status.padEnd(18)} ${record.directory || card.id} ${record.title || ''}`);
        return record;
      } catch (error) {
        const record = {
          id: card.id,
          category: category.label,
          categorySlug: category.slug,
          sourceTag: category.tag,
          sourceUrl: card.detailUrl,
          status: 'failed',
          error: error instanceof Error ? error.message : String(error),
        };
        console.log(`  failed             ${card.id} ${record.error}`);
        return record;
      }
    });
    manifest.records.push(...records);
  }

  manifest.summary = manifest.records.reduce((acc, record) => {
    acc[record.status] = (acc[record.status] || 0) + 1;
    return acc;
  }, {});

  if (!options.dryRun) {
    fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  console.log('\n[summary]');
  console.log(JSON.stringify(manifest.summary, null, 2));

  const bad = manifest.records.filter(
    (record) => !['installed', 'already_installed', 'dry_run'].includes(record.status)
  );
  if (bad.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
