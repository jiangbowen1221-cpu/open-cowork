import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KnowledgeService } from '../src/main/enterprise/knowledge-service';

describe('enterprise knowledge multi-query retrieval', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('aggregates and deduplicates evidence from independent sub-questions', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-multi-query-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    const base = service.createKnowledgeBase({ name: '项目资料' });
    const mission = path.join(root, 'mission.txt');
    const equipment = path.join(root, 'equipment.txt');
    fs.writeFileSync(mission, '任务区域为A区，任务目标是持续监视，基准时间为08:00。');
    fs.writeFileSync(equipment, '装备编号UAV-07，续航时间6小时，通信距离120公里，载荷为光电吊舱。');
    await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: mission,
      permissions: ['member'],
    });
    await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: equipment,
      permissions: ['member'],
    });

    const results = service.searchMany({
      queries: ['任务区域和目标', '装备续航通信距离载荷'],
      role: 'member',
      limit: 8,
    });

    expect(results.map((result) => result.citation.documentName)).toEqual(
      expect.arrayContaining(['mission.txt', 'equipment.txt'])
    );
    expect(new Set(results.map((result) => result.citation.chunkId)).size).toBe(results.length);
  });

  it('exposes multi-query retrieval guidance through the agent tool', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/main/enterprise/knowledge-extension.ts'),
      'utf8'
    );
    expect(source).toContain('queries: Type.Optional(');
    expect(source).toContain('Type.Array(Type.String({ minLength: 1 })');
    expect(source).toContain('this.knowledgeService.searchMany');
    expect(source).toContain('拆成 2 到 4 个独立检索问题');
  });
});
