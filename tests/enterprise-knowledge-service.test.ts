import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { KnowledgeService, createEmbedding } from '../src/main/enterprise/knowledge-service';

async function writeZip(filePath: string, entries: Record<string, string>): Promise<void> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(entries)) {
    zip.file(name, content);
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(filePath, buffer);
}

describe('KnowledgeService', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('indexes documents with versioned provenance and enforces permissions', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-service-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root, now: () => 1000 });
    const base = service.createKnowledgeBase({ name: 'Ops' });
    const publicPath = path.join(root, 'public.md');
    const privatePath = path.join(root, 'private.md');
    fs.writeFileSync(publicPath, '支付网关延迟超过 800ms 时启动二级响应，并检查数据库连接池。');
    fs.writeFileSync(privatePath, '仅管理员可见的密钥轮换流程。');

    const publicDocument = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: publicPath,
      version: '2.3',
      source: 'cmdb://ops/sop-18',
      permissions: ['admin', 'member'],
    });
    await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: privatePath,
      permissions: ['admin'],
    });

    const memberResults = service.search({ query: '支付延迟响应阈值', role: 'member' });
    expect(memberResults).toHaveLength(1);
    expect(memberResults[0].citation.documentId).toBe(publicDocument.id);
    expect(memberResults[0].citation.version).toBe('2.3');
    expect(memberResults[0].citation.source).toBe('cmdb://ops/sop-18');
    expect(memberResults[0].citation.lineStart).toBe(1);
    expect(memberResults[0].citation.contentHash).toHaveLength(64);
    expect(service.search({ query: '密钥轮换', role: 'member' })).toHaveLength(0);
    expect(service.search({ query: '密钥轮换', role: 'admin' })).toHaveLength(1);
  });

  it('creates normalized deterministic embeddings and seeds demo assets idempotently', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-demo-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    expect(createEmbedding('same text')).toEqual(createEmbedding('same text'));
    const magnitude = Math.sqrt(
      createEmbedding('支付核心服务').reduce((sum, value) => sum + value * value, 0)
    );
    expect(magnitude).toBeCloseTo(1, 4);
    const first = await service.seedDemoAssets();
    const second = await service.seedDemoAssets();
    expect(first.knowledgeBase.id).toBe(second.knowledgeBase.id);
    expect(service.getOverview()).toMatchObject({ knowledgeBaseCount: 1, documentCount: 3 });
  });

  it('parses structured JSON assets before chunking and retrieval', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-json-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    const base = service.createKnowledgeBase({ name: 'Structured operations data' });
    const filePath = path.join(root, 'weekly-metrics.json');
    fs.writeFileSync(
      filePath,
      JSON.stringify({ service: 'payment-gateway', risk: 'certificate expires in 7 days' })
    );

    const document = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath,
      source: 'cmdb://weekly-metrics',
      permissions: ['admin', 'member'],
    });
    await service.importDocument({
      knowledgeBaseId: base.id,
      filePath,
      version: '2.0',
      source: 'cmdb://weekly-metrics-v2',
      permissions: ['admin', 'member'],
    });
    const results = service.search({ query: 'certificate expires', role: 'member' });

    expect(document.mimeType).toBe('application/json');
    expect(results[0].text).toContain('"risk": "certificate expires in 7 days"');
    expect(results.map((result) => result.citation.source)).toEqual(
      expect.arrayContaining(['cmdb://weekly-metrics', 'cmdb://weekly-metrics-v2'])
    );
    expect(new Set(results.map((result) => result.citation.chunkId)).size).toBe(2);
  });

  it('extracts spreadsheet and presentation text instead of indexing binary noise', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-office-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    const base = service.createKnowledgeBase({ name: 'Office assets' });
    const xlsxPath = path.join(root, 'ops.xlsx');
    const pptxPath = path.join(root, 'briefing.pptx');

    await writeZip(xlsxPath, {
      'xl/sharedStrings.xml':
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>payment-gateway</t></si><si><t>risk trend</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="B2"><f>SUM(C2:C4)</f><v>42</v></c></row></sheetData></worksheet>',
    });
    await writeZip(pptxPath, {
      'ppt/slides/slide1.xml':
        '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><a:t>Executive risk briefing</a:t><a:t>certificate rotation overdue</a:t></p:spTree></p:cSld></p:sld>',
    });

    const xlsxDocument = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: xlsxPath,
      permissions: ['admin', 'member'],
    });
    const pptxDocument = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: pptxPath,
      permissions: ['admin', 'member'],
    });

    expect(xlsxDocument.mimeType).toContain('spreadsheetml');
    expect(pptxDocument.mimeType).toContain('presentationml');
    expect(
      service.search({ query: 'payment gateway risk trend', role: 'member' })[0].text
    ).toContain('payment-gateway');
    expect(
      service.search({ query: 'certificate rotation overdue', role: 'member' })[0].text
    ).toContain('Executive risk briefing');
  });

  it('stores image assets with an explicit extraction limitation note', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-image-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    const base = service.createKnowledgeBase({ name: 'Image assets' });
    const imagePath = path.join(root, 'alarm.png');
    fs.writeFileSync(imagePath, Buffer.from('89504e470d0a1a0a', 'hex'));

    const document = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: imagePath,
      permissions: ['admin', 'member'],
    });
    expect(document.mimeType).toBe('image/png');
    expect(document.extractionHealth).toBe('limited');
    expect(document.extractionWarnings?.join(' ')).toContain('OCR');
    expect(service.search({ query: 'multimodal OCR pipeline', role: 'member' })).toHaveLength(0);
  });

  it('bounds large documents and rejects corrupt PDF indexes', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-bounds-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    const base = service.createKnowledgeBase({ name: 'Bounded assets' });
    const largePath = path.join(root, 'large.txt');
    const brokenPdfPath = path.join(root, 'broken.pdf');
    fs.writeFileSync(largePath, `risk trend\n${'x'.repeat(3_000_000)}`);
    fs.writeFileSync(
      brokenPdfPath,
      Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(16_384, 1)])
    );

    const largeDocument = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: largePath,
      permissions: ['admin', 'member'],
    });
    const rejectedDocument = await service.importDocument({
      knowledgeBaseId: base.id,
      filePath: brokenPdfPath,
      permissions: ['admin', 'member'],
    });

    expect(largeDocument.chunkCount).toBeLessThanOrEqual(2_500);
    expect(largeDocument.extractionMetrics?.extractedBytes).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(rejectedDocument.extractionHealth).toBe('rejected');
    expect(rejectedDocument.chunkCount).toBe(0);
    expect(service.search({ query: 'binary looking text', role: 'member' })).toHaveLength(0);
  });

  it('requires lexical evidence before vector ranking can admit a result', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-lexical-'));
    roots.push(root);
    const service = new KnowledgeService({ storageRoot: root });
    const base = service.createKnowledgeBase({ name: 'Lexical gate' });
    const filePath = path.join(root, 'source.txt');
    fs.writeFileSync(filePath, 'payment gateway certificate rotation overdue');
    await service.importDocument({
      knowledgeBaseId: base.id,
      filePath,
      permissions: ['admin', 'member'],
    });

    expect(service.search({ query: 'unrelated weather forecast', role: 'member' })).toHaveLength(0);
  });
});
