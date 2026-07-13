import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectSkillDirectory } from '../src/main/skills/skill-inspector';

const tempRoots: string[] = [];

function createSkill(
  files: Record<string, string | Buffer>,
  folderName = 'skill-under-test'
): string {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-skill-inspector-'));
  tempRoots.push(tempRoot);
  const root = path.join(tempRoot, folderName);
  fs.mkdirSync(root, { recursive: true });
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    fs.rmSync(tempRoots.pop()!, { recursive: true, force: true });
  }
});

describe('inspectSkillDirectory', () => {
  it('separates a runtime-safe id from the customer-facing display name', () => {
    const root = createSkill(
      {
        'SKILL.md': [
          '---',
          'name: operations-weekly-report',
          'description: Generate a management operations report.',
          '---',
          '',
          '# Workflow',
        ].join('\n'),
        'skill.json': JSON.stringify({
          displayName: '管理层运维周报',
          aliases: ['运维周报', '管理层周报'],
          category: '运维管理',
        }),
      },
      'operations-weekly-report'
    );

    const result = inspectSkillDirectory(root, 'global');

    expect(result.runtimeName).toBe('operations-weekly-report');
    expect(result.displayName).toBe('管理层运维周报');
    expect(result.aliases).toEqual(['运维周报', '管理层周报']);
    expect(result.category).toBe('运维管理');
    expect(result.runtimeStatus).toBe('ready');
    expect(result.validation.errors).toEqual([]);
  });

  it('keeps a malformed skill inspectable but marks it unavailable to the runtime', () => {
    const root = createSkill(
      {
        'SKILL.md': [
          '---',
          'name: 西安爱生作战计划JSON生成',
          'description: Generate operational planning JSON.',
          '---',
        ].join('\n'),
      },
      'aisheng-operational-plan-json'
    );

    const result = inspectSkillDirectory(root, 'builtin');

    expect(result.displayName).toBe('西安爱生作战计划JSON生成');
    expect(result.runtimeStatus).toBe('invalid');
    expect(result.validation.errors).toContain(
      'name must use lowercase letters, numbers, and hyphens'
    );
    expect(result.resources.some((resource) => resource.relativePath === 'SKILL.md')).toBe(true);
  });

  it('inventories prompt, schema, script, reference, and binary support files', () => {
    const root = createSkill(
      {
        'SKILL.md': [
          '---',
          'name: complete-skill',
          'description: Demonstrate a complete skill package.',
          '---',
        ].join('\n'),
        'schemas/output.schema.json': '{"type":"object"}',
        'scripts/validate.mjs': 'export const validate = () => true;',
        'references/rules.md': '# Rules',
        'examples/preview.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      },
      'complete-skill'
    );

    const result = inspectSkillDirectory(root, 'project');
    const resources = new Map(
      result.resources.map((resource) => [resource.relativePath, resource])
    );

    expect(resources.get('SKILL.md')).toMatchObject({ kind: 'prompt', editable: true });
    expect(resources.get('schemas/output.schema.json')).toMatchObject({
      kind: 'schema',
      editable: true,
    });
    expect(resources.get('scripts/validate.mjs')).toMatchObject({
      kind: 'script',
      editable: true,
    });
    expect(resources.get('references/rules.md')).toMatchObject({
      kind: 'reference',
      editable: true,
    });
    expect(resources.get('examples/preview.png')).toMatchObject({
      kind: 'binary',
      editable: false,
      size: 4,
    });
  });
});
