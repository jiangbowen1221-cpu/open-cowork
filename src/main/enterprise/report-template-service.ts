import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import JSZip from 'jszip';
import type {
  ReportArtifact,
  ReportGenerationInput,
  ReportGenerationResult,
  ReportTemplate,
  ReportTemplateFormat,
  ReportTemplateImportInput,
  ReportTemplateKind,
  ReportTemplateOverview,
} from '../../shared/enterprise-types';

interface ReportTemplateState {
  templates: ReportTemplate[];
}

interface ReportTemplateServiceOptions {
  storageRoot?: string;
  now?: () => number;
  pdfRenderer?: (html: string, outputPath: string) => Promise<void>;
}

const EMPTY_STATE: ReportTemplateState = { templates: [] };

const DEFAULT_REPORT_DATA: Record<string, unknown> = {
  reportPeriod: '2026-W25',
  generatedAt: '2026-06-18 08:30',
  organization: '阿拉丁智能系统演示客户',
  author: '智能运维工作台',
  executiveSummary:
    '本周期核心业务整体可用性维持在 99.96%，但支付网关、数据库连接池和证书轮换链路出现连续风险信号。系统建议将支付核心服务列为下周最高优先级治理对象，并把证书巡检、容量扩容和变更复核纳入管理层行动清单。',
  riskFocus:
    '支付核心服务 P95 延迟在 6 月 16 日晚高峰连续 7 分钟超过 800ms，数据库连接池使用率峰值达到 92%，证书轮换任务存在备用网关漏检。三类风险共同指向高峰容量、变更校验和自动化巡检的协同不足。',
  trendInsight:
    '过去四周告警总量下降 11%，但高优先级告警占比从 14% 上升到 21%。延迟类问题由偶发波动转为晚高峰集中出现，说明用户流量增长和只读节点容量之间已经形成稳定缺口。',
  businessImpact:
    '如果不在两周内完成连接池隔离和证书轮换校验，预计支付成功率在下一次大促峰值期间可能下降 1.8-2.4 个百分点，管理层需要提前确认容量预算和跨团队应急联系人。',
  actionItems:
    '1. SRE 在 6 月 20 日前完成支付核心服务连接池隔离和慢 SQL 白名单复核。\n2. 数据库团队在 6 月 21 日前补齐只读节点容量并完成压测。\n3. 网关团队在 6 月 22 日前把证书轮换校验扩展到全部主备网关。\n4. 运维负责人每周一向管理层同步风险收敛状态。',
  incidentTimeline:
    '09:42 监控发现支付成功率从 99.96% 降至 94.2%。\n09:47 值班同学确认备用网关 TLS 握手失败。\n09:55 临时下线异常网关并切换流量。\n10:13 支付成功率恢复到 99.91%。\n10:27 完成初步复盘并创建永久修复任务。',
  rootCause:
    '证书轮换自动化只覆盖主网关，备用网关未执行同等校验。变更发布单缺少主备一致性检查项，监控规则也没有对 TLS 握手失败建立独立告警。',
  metrics:
    '可用性 99.96%；支付成功率最低 94.2%；P95 延迟峰值 1320ms；连接池峰值 92%；严重告警 3 起；平均恢复时间 18 分钟。',
  recommendations:
    '建议建立模板化周报和故障复盘流程，将知识库检索、指标解释、风险分级、行动项跟踪统一纳入报告生成链路。对于高风险服务，应优先引入自动巡检和定时报告任务。',
};

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeFilename(value: string): string {
  const normalized = value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return normalized.replace(/-/g, '').trim() ? normalized : 'report';
}

function detectTemplateFormat(filePath: string): ReportTemplateFormat {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.html' || extension === '.htm') return 'html';
  if (extension === '.docx') return 'docx';
  if (extension === '.pdf') return 'pdf';
  if (extension === '.md' || extension === '.markdown') return 'markdown';
  return 'text';
}

function extractPlaceholders(content: string): string[] {
  const values = new Set<string>();
  for (const match of content.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)) {
    values.add(match[1]);
  }
  return [...values].sort();
}

function valueToText(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => `- ${valueToText(item)}`).join('\n');
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
  if (value === undefined || value === null) return '';
  return String(value);
}

function renderTemplate(content: string, inputData?: Record<string, unknown>): string {
  const data: Record<string, unknown> = {
    ...DEFAULT_REPORT_DATA,
    ...(inputData || {}),
    generatedAt: inputData?.generatedAt || new Date().toLocaleString('zh-CN', { hour12: false }),
  };
  return content.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) =>
    valueToText(data[key])
  );
}

function renderHtmlDocument(title: string, body: string): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let listOpen = false;
  const closeList = () => {
    if (listOpen) {
      html.push('</ul>');
      listOpen = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    if (line.startsWith('# ')) {
      closeList();
      html.push(`<h1>${escapeHtml(line.slice(2).trim())}</h1>`);
      continue;
    }
    if (line.startsWith('## ')) {
      closeList();
      html.push(`<h2>${escapeHtml(line.slice(3).trim())}</h2>`);
      continue;
    }
    if (line.startsWith('### ')) {
      closeList();
      html.push(`<h3>${escapeHtml(line.slice(4).trim())}</h3>`);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (!listOpen) {
        html.push('<ul>');
        listOpen = true;
      }
      html.push(`<li>${escapeHtml(line.replace(/^[-*]\s+/, ''))}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${escapeHtml(line)}</p>`);
  }
  closeList();

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif; color: #1f2937; margin: 40px; line-height: 1.72; }
    h1 { font-size: 26px; color: #111827; border-bottom: 2px solid #2563eb; padding-bottom: 12px; }
    h2 { font-size: 20px; margin-top: 28px; color: #1d4ed8; }
    h3 { font-size: 16px; margin-top: 20px; color: #374151; }
    p, li { font-size: 13px; }
    ul { padding-left: 22px; }
    .footer { margin-top: 36px; color: #6b7280; font-size: 11px; border-top: 1px solid #e5e7eb; padding-top: 12px; }
  </style>
</head>
<body>
${html.join('\n')}
<div class="footer">由阿拉丁智能系统模板中心生成</div>
</body>
</html>`;
}

function buildDocumentXml(body: string): string {
  const paragraphs = body.replace(/\r\n/g, '\n').split('\n');
  const xmlParagraphs = paragraphs
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '<w:p/>';
      const heading = trimmed.startsWith('# ')
        ? 'Heading1'
        : trimmed.startsWith('## ')
          ? 'Heading2'
          : trimmed.startsWith('### ')
            ? 'Heading3'
            : '';
      const text = trimmed.replace(/^#{1,3}\s+/, '');
      const style = heading ? `<w:pPr><w:pStyle w:val="${heading}"/></w:pPr>` : '';
      return `<w:p>${style}<w:r><w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:eastAsia="Microsoft YaHei"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${xmlParagraphs}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;
}

async function writeDocx(outputPath: string, body: string): Promise<void> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`
  );
  zip.folder('_rels')?.file(
    '.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.folder('word')?.file(
    '_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`
  );
  zip.folder('word')?.file(
    'styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:eastAsia="Microsoft YaHei"/><w:sz w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="34"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="220" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="180" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>`
  );
  zip.folder('word')?.file('document.xml', buildDocumentXml(body));
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(outputPath, buffer);
}

function writeFallbackPdf(outputPath: string, title: string, body: string): void {
  const asciiBody = Array.from(`${title}\n\n${body}`)
    .map((char) => {
      const code = char.charCodeAt(0);
      return code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 126) ? char : '?';
    })
    .join('');
  const lines = asciiBody.split('\n').slice(0, 48);
  const stream = ['BT', '/F1 12 Tf', '50 780 Td'];
  for (const line of lines) {
    stream.push(`(${line.replace(/[()\\]/g, '\\$&').slice(0, 100)}) Tj`, '0 -16 Td');
  }
  stream.push('ET');
  const content = stream.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(content)} >> stream\n${content}\nendstream endobj\n`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += object;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  fs.writeFileSync(outputPath, pdf, 'binary');
}

function builtinTemplate(
  id: string,
  name: string,
  description: string,
  kind: ReportTemplateKind,
  tags: string[],
  content: string
): ReportTemplate {
  const timestamp = 1;
  return {
    id,
    name,
    description,
    kind,
    sourceType: 'builtin',
    templateFormat: 'markdown',
    content,
    placeholders: extractPlaceholders(content),
    tags,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

const BUILTIN_TEMPLATES: ReportTemplate[] = [
  builtinTemplate(
    'builtin-executive-weekly',
    '管理层运维周报长模板',
    '面向管理层的风险、趋势、影响和行动项周报。',
    'executive-weekly',
    ['管理层', '周报', '风险'],
    `# {{organization}} 管理层运维周报

## 一、执行摘要
报告周期：{{reportPeriod}}
生成时间：{{generatedAt}}
撰写角色：{{author}}

{{executiveSummary}}

## 二、风险聚焦
{{riskFocus}}

本周建议管理层重点关注三件事：第一，核心支付链路延迟是否已经从偶发波动演变为容量缺口；第二，证书、网关、数据库等基础资产是否存在主备不一致；第三，行动项是否有明确责任人和截止日期。周报不追求堆指标，而要把指标翻译成业务风险、预算优先级和治理动作。

## 三、趋势洞察
{{trendInsight}}

## 四、业务影响
{{businessImpact}}

## 五、关键指标
{{metrics}}

## 六、行动项
{{actionItems}}

## 七、管理建议
{{recommendations}}`
  ),
  builtinTemplate(
    'builtin-ops-daily',
    '运维日报模板',
    '用于每日值班、容量、变更、告警和待办同步。',
    'ops-daily',
    ['日报', '值班', '告警'],
    `# 运维日报

## 今日概览
周期：{{reportPeriod}}
系统：{{organization}}

{{executiveSummary}}

## 重点告警
{{riskFocus}}

## 运行趋势
{{trendInsight}}

## 容量与性能
{{metrics}}

## 今日处置记录
{{incidentTimeline}}

## 明日待办
{{actionItems}}

## 值班结论
{{recommendations}}`
  ),
  builtinTemplate(
    'builtin-incident-postmortem',
    '故障复盘正式模板',
    '用于生成无责复盘、根因、影响、时间线和永久修复计划。',
    'incident-postmortem',
    ['故障', '复盘', 'RCA'],
    `# 故障复盘报告

## 1. 事件摘要
{{executiveSummary}}

## 2. 影响范围
{{businessImpact}}

## 3. 时间线
{{incidentTimeline}}

## 4. 根因分析
{{rootCause}}

## 5. 监控与发现
{{riskFocus}}

## 6. 修复动作
{{actionItems}}

## 7. 预防措施
{{recommendations}}

## 8. 管理层关注点
本次复盘关注系统性改进，不归因个人。需要确认流程缺口、自动化覆盖、变更复核、知识库沉淀四类问题是否已经闭环。`
  ),
  builtinTemplate(
    'builtin-emergency-brief',
    '应急指挥简报模板',
    '适合故障进行中向指挥群同步影响、判断、处置和下一步。',
    'emergency-brief',
    ['应急', '告警', '指挥'],
    `# 应急指挥简报

## 当前判断
{{riskFocus}}

## 业务影响
{{businessImpact}}

## 已知指标
{{metrics}}

## 已执行动作
{{incidentTimeline}}

## 下一步计划
{{actionItems}}

## 需要管理层决策
{{recommendations}}`
  ),
  builtinTemplate(
    'builtin-risk-trend',
    '风险趋势分析模板',
    '把混乱指标整理为风险等级、趋势解释和治理建议。',
    'risk-trend',
    ['趋势', '风险', '洞察'],
    `# 风险趋势分析报告

## 结论先行
{{executiveSummary}}

## 趋势解释
{{trendInsight}}

## 风险聚类
{{riskFocus}}

## 业务后果推演
{{businessImpact}}

## 指标依据
{{metrics}}

## 治理建议
{{recommendations}}

## 行动清单
{{actionItems}}`
  ),
  builtinTemplate(
    'builtin-capacity-review',
    '容量评审报告模板',
    '用于容量水位、瓶颈、扩容计划和预算沟通。',
    'capacity-review',
    ['容量', '评审', '预算'],
    `# 容量评审报告

## 背景
{{executiveSummary}}

## 当前容量水位
{{metrics}}

## 瓶颈识别
{{riskFocus}}

## 趋势与预测
{{trendInsight}}

## 业务风险
{{businessImpact}}

## 扩容与优化计划
{{actionItems}}

## 管理建议
{{recommendations}}`
  ),
  builtinTemplate(
    'builtin-change-review',
    '变更复核报告模板',
    '用于评估变更风险、回滚、验证和发布后巡检。',
    'change-review',
    ['变更', '复核', '发布'],
    `# 变更复核报告

## 变更摘要
{{executiveSummary}}

## 风险识别
{{riskFocus}}

## 验证结果
{{metrics}}

## 异常与影响
{{businessImpact}}

## 时间线
{{incidentTimeline}}

## 后续动作
{{actionItems}}

## 经验沉淀
{{recommendations}}`
  ),
  builtinTemplate(
    'builtin-knowledge-inspection',
    '知识库巡检报告模板',
    '检查知识库资产覆盖、陈旧版本、缺口和可问答性。',
    'knowledge-inspection',
    ['知识库', '巡检', '治理'],
    `# 知识库巡检报告

## 巡检结论
{{executiveSummary}}

## 覆盖情况
{{metrics}}

## 知识缺口
{{riskFocus}}

## 使用趋势
{{trendInsight}}

## 对业务的影响
{{businessImpact}}

## 整改计划
{{actionItems}}

## 建议
{{recommendations}}`
  ),
];

export class ReportTemplateService {
  private readonly storageRoot: string;
  private readonly statePath: string;
  private readonly assetsRoot: string;
  private readonly exportsRoot: string;
  private readonly now: () => number;
  private readonly pdfRenderer?: (html: string, outputPath: string) => Promise<void>;

  constructor(options: ReportTemplateServiceOptions = {}) {
    this.storageRoot = path.resolve(
      options.storageRoot || path.join(app.getPath('userData'), 'report-templates')
    );
    this.statePath = path.join(this.storageRoot, 'report-templates.json');
    this.assetsRoot = path.join(this.storageRoot, 'assets');
    this.exportsRoot = path.join(this.storageRoot, 'exports');
    this.now = options.now || (() => Date.now());
    this.pdfRenderer = options.pdfRenderer;
    fs.mkdirSync(this.assetsRoot, { recursive: true });
    fs.mkdirSync(this.exportsRoot, { recursive: true });
    if (!fs.existsSync(this.statePath)) this.writeState(EMPTY_STATE);
    this.seedBuiltinTemplates();
  }

  getOverview(): ReportTemplateOverview {
    const state = this.readState();
    const exportCount = fs.existsSync(this.exportsRoot)
      ? fs.readdirSync(this.exportsRoot).filter((name) => /\.(html|docx|pdf)$/i.test(name)).length
      : 0;
    return {
      templateCount: state.templates.length,
      builtinCount: state.templates.filter((item) => item.sourceType === 'builtin').length,
      customCount: state.templates.filter((item) => item.sourceType === 'upload').length,
      exportCount,
      storageRoot: this.storageRoot,
    };
  }

  listTemplates(): ReportTemplate[] {
    return this.readState().templates.sort((a, b) => {
      if (a.sourceType !== b.sourceType) return a.sourceType === 'builtin' ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
  }

  seedBuiltinTemplates(): ReportTemplate[] {
    const state = this.readState();
    const customTemplates = state.templates.filter((item) => item.sourceType !== 'builtin');
    const nextTemplates = [...BUILTIN_TEMPLATES, ...customTemplates];
    this.writeState({ templates: nextTemplates });
    return BUILTIN_TEMPLATES;
  }

  async importTemplate(input: ReportTemplateImportInput): Promise<ReportTemplate> {
    if (!fs.existsSync(input.filePath) || !fs.statSync(input.filePath).isFile()) {
      throw new Error('Template file not found');
    }
    const templateFormat = detectTemplateFormat(input.filePath);
    const content = await this.extractTemplateContent(input.filePath, templateFormat);
    const timestamp = this.now();
    const fileBuffer = fs.readFileSync(input.filePath);
    const id = `tpl-${sha256(fileBuffer).slice(0, 16)}-${timestamp}`;
    const safeName = path.basename(input.filePath).replace(/[^a-zA-Z0-9._-]/g, '_');
    const assetPath = path.join(this.assetsRoot, `${id}-${safeName}`);
    fs.copyFileSync(input.filePath, assetPath);
    const template: ReportTemplate = {
      id,
      name: input.name?.trim() || path.basename(input.filePath, path.extname(input.filePath)),
      description: input.description?.trim() || '客户上传的报告模板',
      kind: input.kind || 'custom',
      sourceType: 'upload',
      templateFormat,
      content,
      placeholders: extractPlaceholders(content),
      sourcePath: input.filePath,
      assetPath,
      tags: input.tags || ['upload'],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const state = this.readState();
    state.templates = state.templates.filter(
      (item) => !(item.sourceType === 'upload' && item.assetPath === assetPath)
    );
    state.templates.push(template);
    this.writeState(state);
    return template;
  }

  async generateReport(input: ReportGenerationInput): Promise<ReportGenerationResult> {
    const state = this.readState();
    const template = state.templates.find((item) => item.id === input.templateId);
    if (!template) throw new Error('Report template not found');
    const formats = [...new Set(input.outputFormats)];
    if (formats.length === 0) throw new Error('At least one output format is required');

    const renderedText = renderTemplate(template.content, input.data);
    const title = input.title?.trim() || `${template.name}-${DEFAULT_REPORT_DATA.reportPeriod}`;
    const baseName = `${safeFilename(title)}-${new Date(this.now()).toISOString().replace(/[:.]/g, '-')}`;
    const html = renderHtmlDocument(title, renderedText);
    const artifacts: ReportArtifact[] = [];

    for (const format of formats) {
      const outputPath = path.join(this.exportsRoot, `${baseName}.${format}`);
      if (format === 'html') {
        fs.writeFileSync(outputPath, html, 'utf8');
      } else if (format === 'docx') {
        await writeDocx(outputPath, renderedText);
      } else if (format === 'pdf') {
        if (this.pdfRenderer) {
          await this.pdfRenderer(html, outputPath);
        } else {
          writeFallbackPdf(outputPath, title, renderedText);
        }
      } else {
        throw new Error(`Unsupported export format: ${format}`);
      }
      const stat = fs.statSync(outputPath);
      artifacts.push({
        format,
        name: path.basename(outputPath),
        path: outputPath,
        size: stat.size,
        createdAt: stat.mtimeMs,
      });
    }

    return { template, renderedText, artifacts };
  }

  private async extractTemplateContent(
    filePath: string,
    templateFormat: ReportTemplateFormat
  ): Promise<string> {
    const buffer = fs.readFileSync(filePath);
    if (templateFormat === 'docx') {
      const mammoth = await import('mammoth');
      const parsed = await mammoth.extractRawText({ buffer });
      return parsed.value.trim() || `# ${path.basename(filePath)}\n\n{{executiveSummary}}`;
    }
    if (templateFormat === 'pdf') {
      try {
        const pdfParseModule = await import('pdf-parse');
        const parsed = await pdfParseModule.default(buffer);
        return parsed.text.trim() || `# ${path.basename(filePath)}\n\n{{executiveSummary}}`;
      } catch {
        return `# ${path.basename(filePath)}\n\n{{executiveSummary}}\n\n{{riskFocus}}\n\n{{actionItems}}`;
      }
    }
    return buffer.toString('utf8').replace(/\0/g, '').trim();
  }

  private readState(): ReportTemplateState {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as ReportTemplateState;
      return { templates: parsed.templates || [] };
    } catch {
      return { ...EMPTY_STATE, templates: [] };
    }
  }

  private writeState(state: ReportTemplateState): void {
    fs.mkdirSync(this.storageRoot, { recursive: true });
    const tempPath = `${this.statePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
    try {
      fs.renameSync(tempPath, this.statePath);
    } catch {
      fs.copyFileSync(tempPath, this.statePath);
      fs.rmSync(tempPath, { force: true });
    }
  }
}
