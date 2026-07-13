import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MAX_EXTRACTED_TEXT_BYTES,
  assessExtractedText,
  extractKnowledgeText,
} from '../src/main/enterprise/knowledge-extraction';

describe('safe knowledge extraction', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('extracts text from a valid PDF through the direct parser entrypoint', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-pdf-'));
    roots.push(root);
    const filePath = path.join(root, 'valid.pdf');
    fs.copyFileSync(path.resolve('node_modules/pdf-parse/test/data/01-valid.pdf'), filePath);

    const result = await extractKnowledgeText(filePath);

    expect(result.health).toBe('ready');
    expect(result.mimeType).toBe('application/pdf');
    expect(result.text).toContain('Trace-based Just-in-Time Type Specialization');
    expect(result.metrics.controlCharacterRatio).toBe(0);
  });

  it('rejects malformed PDFs instead of indexing raw binary fragments', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-bad-pdf-'));
    roots.push(root);
    const filePath = path.join(root, 'broken.pdf');
    fs.writeFileSync(
      filePath,
      Buffer.concat([Buffer.from('%PDF-1.4\n(binary-looking-text)'), Buffer.alloc(8192, 0x01)])
    );

    const result = await extractKnowledgeText(filePath);

    expect(result.health).toBe('rejected');
    expect(result.text).toBe('');
    expect(result.warnings.join(' ')).toMatch(/PDF|解析/);
  });

  it('bounds extracted UTF-8 text and records quality metrics', () => {
    const assessment = assessExtractedText(
      `risk trend\n${'有效运维数据'.repeat(500_000)}`,
      8_000_000
    );

    expect(Buffer.byteLength(assessment.text, 'utf8')).toBeLessThanOrEqual(
      MAX_EXTRACTED_TEXT_BYTES
    );
    expect(assessment.metrics.truncated).toBe(true);
    expect(assessment.health).toBe('ready');
  });
});
