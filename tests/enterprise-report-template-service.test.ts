import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir(),
  },
}));

import { ReportTemplateService } from '../src/main/enterprise/report-template-service';

describe('ReportTemplateService', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  function createService(): ReportTemplateService {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'report-template-service-'));
    roots.push(root);
    return new ReportTemplateService({ storageRoot: root, now: () => 1_781_760_000_000 });
  }

  it('seeds builtin report templates and exports Word, PDF, and HTML artifacts', async () => {
    const service = createService();
    const templates = service.listTemplates();
    expect(templates.filter((template) => template.sourceType === 'builtin')).toHaveLength(8);

    const executiveWeekly = templates.find((template) => template.id === 'builtin-executive-weekly');
    expect(executiveWeekly).toBeTruthy();
    expect(executiveWeekly?.placeholders).toEqual(
      expect.arrayContaining(['executiveSummary', 'riskFocus', 'actionItems'])
    );

    const result = await service.generateReport({
      templateId: executiveWeekly!.id,
      title: '支付核心链路管理层周报',
      outputFormats: ['docx', 'pdf', 'html'],
      data: {
        reportPeriod: '2026-W25',
        executiveSummary: '支付核心链路本周风险集中在晚高峰容量和证书轮换。',
        riskFocus: 'P95 延迟连续 7 分钟超过 800ms，连接池峰值 92%。',
        actionItems: '1. 扩容只读节点。\n2. 补齐证书巡检。\n3. 完成管理层周报同步。',
      },
    });

    expect(result.renderedText).toContain('支付核心链路本周风险');
    expect(result.artifacts.map((artifact) => artifact.format).sort()).toEqual([
      'docx',
      'html',
      'pdf',
    ]);

    const docxPath = result.artifacts.find((artifact) => artifact.format === 'docx')!.path;
    const pdfPath = result.artifacts.find((artifact) => artifact.format === 'pdf')!.path;
    const htmlPath = result.artifacts.find((artifact) => artifact.format === 'html')!.path;
    expect(fs.readFileSync(docxPath).subarray(0, 2).toString()).toBe('PK');
    expect(fs.readFileSync(pdfPath, 'utf8').startsWith('%PDF')).toBe(true);
    expect(fs.readFileSync(htmlPath, 'utf8')).toContain('支付核心链路管理层周报');
  });

  it('imports a customer template and renders placeholders into exports', async () => {
    const service = createService();
    const sourcePath = path.join(roots[0], 'customer-template.md');
    fs.writeFileSync(
      sourcePath,
      '# 客户自定义周报\n\n摘要：{{executiveSummary}}\n\n风险：{{riskFocus}}\n\n行动：{{actionItems}}',
      'utf8'
    );

    const template = await service.importTemplate({
      filePath: sourcePath,
      name: '客户自定义周报模板',
      kind: 'custom',
    });
    expect(template.sourceType).toBe('upload');
    expect(template.placeholders).toEqual(
      expect.arrayContaining(['executiveSummary', 'riskFocus', 'actionItems'])
    );

    const result = await service.generateReport({
      templateId: template.id,
      title: '客户模板导出测试',
      outputFormats: ['docx', 'pdf'],
      data: {
        executiveSummary: '这是客户上传模板生成的摘要。',
        riskFocus: '模板占位符已经被替换。',
        actionItems: '生成 Word 与 PDF。',
      },
    });

    expect(result.renderedText).toContain('这是客户上传模板生成的摘要');
    for (const artifact of result.artifacts) {
      expect(fs.existsSync(artifact.path)).toBe(true);
      expect(artifact.size).toBeGreaterThan(100);
    }
  });
});
