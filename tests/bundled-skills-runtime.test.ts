import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSkills, loadSkillsFromDir } from '@mariozechner/pi-coding-agent';
import { inspectSkillDirectory } from '../src/main/skills/skill-inspector';
import { isSkillRunnable } from '../src/main/skills/skill-runtime-readiness';

const skillsRoot = path.resolve(import.meta.dirname, '..', '.claude', 'skills');
const marketplaceManifest = JSON.parse(
  fs.readFileSync(path.join(skillsRoot, 'cocoloop-marketplace-manifest.json'), 'utf8')
) as {
  records: Array<{ id: string; categorySlug: string; directory: string }>;
};

const skillRoots = fs
  .readdirSync(skillsRoot, { withFileTypes: true })
  .filter(
    (entry) => entry.isDirectory() && fs.existsSync(path.join(skillsRoot, entry.name, 'SKILL.md'))
  )
  .map((entry) => path.join(skillsRoot, entry.name))
  .sort();

describe('bundled skill runtime contract', () => {
  it('keeps every marketplace record and every first-party bundled skill', () => {
    expect(marketplaceManifest.records).toHaveLength(310);
    expect(skillRoots).toHaveLength(337);

    for (const record of marketplaceManifest.records) {
      const expectedRuntimeName = `cocoloop-${record.categorySlug}-${record.id}`;
      expect(fs.existsSync(path.join(skillsRoot, expectedRuntimeName, 'SKILL.md'))).toBe(true);
    }
  });

  it('makes every bundled skill runtime-ready and Pi-loadable without diagnostics', () => {
    for (const root of skillRoots) {
      const inspection = inspectSkillDirectory(root, 'builtin');
      const loaded = loadSkillsFromDir({ dir: root, source: 'builtin' });

      expect(inspection.runtimeStatus, root).toBe('ready');
      expect(isSkillRunnable({ ...inspection, enabled: true }), root).toBe(true);
      expect(loaded.skills, root).toHaveLength(1);
      expect(loaded.diagnostics, root).toEqual([]);
    }
  });

  it('does not treat a cached skill as runnable after its SKILL.md disappears', () => {
    expect(
      isSkillRunnable({
        enabled: true,
        runtimeStatus: 'ready',
        rootPath: path.join(skillsRoot, 'missing-skill'),
        validation: { errors: [], warnings: [] },
      })
    ).toBe(false);
  });

  it('creates a collision-free Pi registry for the complete bundled catalog', () => {
    const loaded = loadSkills({ skillPaths: skillRoots, includeDefaults: false });

    expect(loaded.skills).toHaveLength(skillRoots.length);
    expect(loaded.diagnostics).toEqual([]);
  });
});
