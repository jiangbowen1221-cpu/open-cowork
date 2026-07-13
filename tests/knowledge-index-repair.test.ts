import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KnowledgeService } from '../src/main/enterprise/knowledge-service';

describe('knowledge index audit and repair', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('repairs legacy control-heavy chunks while preserving document identity and source asset', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-repair-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root, now: () => 2_000 });
    const base = service.createKnowledgeBase({ name: 'Repair test' });
    const sourcePath = path.join(root, 'source.md');
    fs.writeFileSync(sourcePath, '# 应急规则\n支付网关错误率超过 3% 时升级一级响应。', 'utf8');
    const original = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: sourcePath,
      permissions: ['admin', 'member'],
      tags: ['critical', 'sop'],
      version: '2.3',
      source: 'cmdb://sop/payment',
    });
    const indexPath = path.join(root, 'knowledge-index.json');
    const legacy = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as {
      documents: Array<Record<string, unknown>>;
      chunks: Array<Record<string, unknown>>;
    };
    delete legacy.documents[0].extractionHealth;
    delete legacy.documents[0].extractionWarnings;
    delete legacy.documents[0].extractionMetrics;
    legacy.documents[0].chunkCount = 2;
    legacy.chunks = [
      {
        id: 'bad-1',
        documentId: original.id,
        knowledgeBaseId: base.id,
        ordinal: 0,
        lineStart: 1,
        lineEnd: 1,
        text: `PDF${String.fromCharCode(1).repeat(2_000)}`,
        contentHash: 'bad',
        embedding: [],
      },
      {
        id: 'bad-2',
        documentId: original.id,
        knowledgeBaseId: base.id,
        ordinal: 1,
        lineStart: 2,
        lineEnd: 2,
        text: 'binary garbage',
        contentHash: 'bad',
        embedding: [],
      },
    ];
    fs.writeFileSync(indexPath, JSON.stringify(legacy), 'utf8');

    const audit = service.auditIndex();
    expect(audit.unhealthyDocumentIds).toContain(original.id);
    expect(audit.legacyDocumentIds).toContain(original.id);

    const repaired = await service.repairIndex();
    const document = service.listDocuments(base.id, 'admin')[0];
    const results = service.search({ query: '支付网关 错误率 一级响应', role: 'member' });

    expect(repaired.repairedDocumentIds).toContain(original.id);
    expect(fs.existsSync(repaired.backupPath)).toBe(true);
    expect(document).toMatchObject({
      id: original.id,
      version: '2.3',
      source: 'cmdb://sop/payment',
      permissions: ['admin', 'member'],
      tags: ['critical', 'sop'],
      extractionHealth: 'ready',
    });
    expect(fs.existsSync(document.assetPath)).toBe(true);
    expect(results[0].text).toContain('错误率超过 3%');
    expect(repaired.auditAfter.unhealthyDocumentIds).not.toContain(original.id);
  });

  it('isolates missing assets and removes orphan chunks during repair', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-repair-missing-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    const base = service.createKnowledgeBase({ name: 'Missing asset' });
    const sourcePath = path.join(root, 'source.md');
    fs.writeFileSync(sourcePath, 'valid source text');
    const document = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: sourcePath,
    });
    fs.rmSync(document.assetPath);
    const indexPath = path.join(root, 'knowledge-index.json');
    const state = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as {
      documents: Array<Record<string, unknown>>;
      chunks: Array<Record<string, unknown>>;
    };
    delete state.documents[0].extractionHealth;
    state.chunks.push({
      id: 'orphan',
      documentId: 'missing-document',
      knowledgeBaseId: base.id,
      ordinal: 0,
      lineStart: 1,
      lineEnd: 1,
      text: 'orphan',
      contentHash: 'orphan',
      embedding: [],
    });
    fs.writeFileSync(indexPath, JSON.stringify(state), 'utf8');

    const result = await service.repairIndex();
    const repairedDocument = service.listDocuments(base.id, 'admin')[0];

    expect(result.failedDocuments[0]).toMatchObject({ documentId: document.id });
    expect(result.auditBefore.orphanChunkCount).toBe(1);
    expect(result.auditAfter.orphanChunkCount).toBe(0);
    expect(repairedDocument.extractionHealth).toBe('rejected');
    expect(repairedDocument.chunkCount).toBe(0);
  });
});
