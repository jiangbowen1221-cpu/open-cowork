import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSkillsFromDir } from '@mariozechner/pi-coding-agent';
import { inspectSkillDirectory } from '../src/main/skills/skill-inspector';

const tempRoots: string[] = [];
const requireCjs = createRequire(import.meta.url);

function createMalformedCocoloopSkill(): { parent: string; root: string; original: string } {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-cocoloop-normalizer-'));
  tempRoots.push(parent);
  const root = path.join(parent, 'cocoloop-api-monday-com-10240');
  fs.mkdirSync(root, { recursive: true });

  const original = [
    '---',
    'name: "Monday.com"',
    'description: "A marketplace description copied by the legacy importer."',
    '  This dangling continuation makes the YAML frontmatter invalid.',
    'category: "API"',
    '---',
    '',
    '# Monday.com workflow',
    '',
    'Keep this original document body intact.',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(root, 'SKILL.md'), original, 'utf8');
  fs.writeFileSync(
    path.join(root, 'COCOLOOP_SOURCE.json'),
    JSON.stringify(
      {
        id: '10240',
        directory: 'cocoloop-api-monday-com-10240',
        category: 'API',
        categorySlug: 'api',
        sourceTag: 'api',
        sourceUrl: 'https://hub.cocoloop.cn/skills/10240',
        title: 'Monday.com',
        subtitle: 'Project management automation',
        description:
          'Manage Monday.com boards, items, and automations through a repeatable workflow.',
        creator: 'CocoLoop author',
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(
    path.join(root, 'skill.json'),
    JSON.stringify(
      {
        displayName: 'Legacy Monday label',
        aliases: ['legacy-monday'],
        resourceDescriptions: { 'references/api.md': 'Original API notes' },
        retainedMarketplaceField: { version: 3 },
      },
      null,
      2
    ),
    'utf8'
  );
  fs.mkdirSync(path.join(root, 'references'), { recursive: true });
  fs.writeFileSync(path.join(root, 'references', 'api.md'), '# API notes\n', 'utf8');

  return { parent, root, original };
}

afterEach(() => {
  while (tempRoots.length > 0) {
    fs.rmSync(tempRoots.pop()!, { recursive: true, force: true });
  }
});

describe('CocoLoop skill normalizer', () => {
  it('rebuilds malformed marketplace frontmatter into a Pi-loadable canonical skill', () => {
    const fixture = createMalformedCocoloopSkill();

    const before = loadSkillsFromDir({ dir: fixture.parent, source: 'test' });
    expect(before.skills).toHaveLength(0);
    expect(before.diagnostics.length).toBeGreaterThan(0);

    // This require intentionally fails in the RED phase before the production helper exists.
    const { buildCocoloopRuntimeName, normalizeCocoloopSkillDirectory } = requireCjs(
      '../scripts/lib/cocoloop-skill-normalizer.cjs'
    ) as {
      buildCocoloopRuntimeName(source: { id: string; categorySlug: string }): string;
      normalizeCocoloopSkillDirectory(rootPath: string): {
        sourceId: string;
        oldPath: string;
        rootPath: string;
        runtimeName: string;
        changedPaths: string[];
        preservedOriginalMetadata: {
          source: { id: string; title: string };
          manifest: { retainedMarketplaceField: { version: number } };
        };
      };
    };

    expect(buildCocoloopRuntimeName({ id: '10240', categorySlug: 'api' })).toBe(
      'cocoloop-api-10240'
    );

    const normalized = normalizeCocoloopSkillDirectory(fixture.root);
    const normalizedRoot = path.join(fixture.parent, 'cocoloop-api-10240');
    expect(normalized).toMatchObject({
      sourceId: '10240',
      oldPath: fixture.root,
      rootPath: normalizedRoot,
      runtimeName: 'cocoloop-api-10240',
      preservedOriginalMetadata: {
        source: { id: '10240', title: 'Monday.com' },
        manifest: { retainedMarketplaceField: { version: 3 } },
      },
    });
    expect(normalized.changedPaths).toEqual(
      expect.arrayContaining([
        normalizedRoot,
        path.join(normalizedRoot, 'SKILL.md'),
        path.join(normalizedRoot, 'skill.json'),
        path.join(normalizedRoot, 'COCOLOOP_ORIGINAL_SKILL.md'),
      ])
    );
    expect(fs.existsSync(fixture.root)).toBe(false);
    expect(fs.readFileSync(path.join(normalizedRoot, 'COCOLOOP_ORIGINAL_SKILL.md'), 'utf8')).toBe(
      fixture.original
    );

    const inspection = inspectSkillDirectory(normalizedRoot, 'builtin');
    expect(inspection).toMatchObject({
      runtimeStatus: 'ready',
      runtimeName: 'cocoloop-api-10240',
      displayName: 'Monday.com',
      category: 'API',
    });
    expect(inspection.aliases).toEqual(
      expect.arrayContaining(['Monday.com', 'Legacy Monday label', 'legacy-monday'])
    );
    expect(inspection.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relativePath: 'references/api.md',
          description: 'Original API notes',
        }),
      ])
    );

    const after = loadSkillsFromDir({ dir: fixture.parent, source: 'test' });
    expect(after.diagnostics).toEqual([]);
    expect(after.skills).toEqual([
      expect.objectContaining({
        name: 'cocoloop-api-10240',
        baseDir: normalizedRoot,
      }),
    ]);
    expect(fs.readFileSync(path.join(normalizedRoot, 'SKILL.md'), 'utf8')).toContain(
      'Keep this original document body intact.'
    );
  });

  it('canonicalizes a lowercase skill filename before Pi scans the root', () => {
    const fixture = createMalformedCocoloopSkill();
    const lowercaseSkillPath = path.join(fixture.root, 'skill.md');
    fs.renameSync(path.join(fixture.root, 'SKILL.md'), lowercaseSkillPath);
    const { normalizeCocoloopSkillDirectory } = requireCjs(
      '../scripts/lib/cocoloop-skill-normalizer.cjs'
    ) as {
      normalizeCocoloopSkillDirectory(rootPath: string): { rootPath: string };
    };

    const normalized = normalizeCocoloopSkillDirectory(fixture.root);
    const loaded = loadSkillsFromDir({ dir: normalized.rootPath, source: 'test' });

    expect(fs.readdirSync(normalized.rootPath)).toContain('SKILL.md');
    expect(loaded.skills).toHaveLength(1);
    expect(loaded.diagnostics).toEqual([]);
  });
});
