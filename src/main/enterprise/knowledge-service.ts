import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import type {
  KnowledgeBase,
  KnowledgeChunk,
  KnowledgeDocument,
  KnowledgeImportInput,
  KnowledgeOverview,
  KnowledgePermission,
  KnowledgeSearchResult,
} from '../../shared/enterprise-types';

interface KnowledgeState {
  knowledgeBases: KnowledgeBase[];
  documents: KnowledgeDocument[];
  chunks: KnowledgeChunk[];
}

interface KnowledgeServiceOptions {
  storageRoot?: string;
  now?: () => number;
}

const EMPTY_STATE: KnowledgeState = { knowledgeBases: [], documents: [], chunks: [] };
const EMBEDDING_DIMENSIONS = 192;
const CHUNK_TARGET_CHARS = 900;
const CHUNK_OVERLAP_LINES = 2;

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function tokenize(text: string): string[] {
  const normalized = text.toLowerCase();
  const latin = normalized.match(/[a-z0-9_]{2,}/g) || [];
  const cjk = Array.from(normalized.matchAll(/[\u3400-\u9fff]/g)).map((match) => match[0]);
  const cjkPairs = Array.from(normalized.matchAll(/(?=([\u3400-\u9fff]{2}))/g)).map(
    (match) => match[1]
  );
  return [...latin, ...cjk, ...cjkPairs];
}

export function createEmbedding(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const token of tokenize(text)) {
    const digest = crypto.createHash('sha256').update(token).digest();
    const index = digest.readUInt16BE(0) % EMBEDDING_DIMENSIONS;
    const sign = digest[2] % 2 === 0 ? 1 : -1;
    vector[index] += sign * (1 + Math.min(token.length, 8) / 8);
  }
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => Number((value / magnitude).toFixed(6)));
}

function cosineSimilarity(left: number[], right: number[]): number {
  let score = 0;
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    score += left[index] * right[index];
  }
  return score;
}

function lexicalSimilarity(query: string, text: string): number {
  const queryTokens = new Set(tokenize(query));
  if (queryTokens.size === 0) return 0;
  const textTokens = new Set(tokenize(text));
  let matches = 0;
  for (const token of queryTokens) {
    if (textTokens.has(token)) matches += 1;
  }
  return matches / queryTokens.size;
}

function safeJsonParse(content: string): string {
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
}

function extractPdfText(buffer: Buffer): string {
  const latinFragments = buffer
    .toString('latin1')
    .match(/\((?:\\.|[^\\)]){3,}\)/g)
    ?.map((fragment) =>
      fragment
        .slice(1, -1)
        .replace(/\\([()\\])/g, '$1')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\n')
    );
  return latinFragments?.join('\n') || '';
}

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)));
}

function extractXmlTextTags(xml: string, tagName = 't'): string[] {
  const pattern = new RegExp(`<[^>]*:${tagName}[^>]*>([\\s\\S]*?)<\\/[^>]*:${tagName}>|<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const values: string[] = [];
  for (const match of xml.matchAll(pattern)) {
    const text = decodeXmlText((match[1] ?? match[2] ?? '').replace(/<[^>]+>/g, ''));
    if (text.trim()) values.push(text.trim());
  }
  return values;
}

async function extractXlsxText(buffer: Buffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const sharedXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  const sharedStrings = sharedXml ? extractXmlTextTags(sharedXml, 't') : [];
  const sheetNames = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  const sections: string[] = [];

  for (const sheetName of sheetNames) {
    const xml = await zip.file(sheetName)?.async('string');
    if (!xml) continue;
    const lines: string[] = [];
    for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
      const cells: string[] = [];
      for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
        const attrs = cellMatch[1];
        const body = cellMatch[2];
        const ref = attrs.match(/\br="([^"]+)"/)?.[1] || '';
        const type = attrs.match(/\bt="([^"]+)"/)?.[1] || '';
        const formula = body.match(/<f[^>]*>([\s\S]*?)<\/f>/i)?.[1];
        const value = body.match(/<v[^>]*>([\s\S]*?)<\/v>/i)?.[1];
        const inline = extractXmlTextTags(body, 't').join(' ');
        let text = '';
        if (formula) {
          text = `=${decodeXmlText(formula)}`;
          if (value) text += ` (cached: ${decodeXmlText(value)})`;
        } else if (type === 's' && value) {
          text = sharedStrings[Number(value)] || '';
        } else {
          text = inline || (value ? decodeXmlText(value) : '');
        }
        if (text.trim()) cells.push(ref ? `${ref}: ${text.trim()}` : text.trim());
      }
      if (cells.length) lines.push(cells.join(' | '));
    }
    if (lines.length) sections.push(`${path.basename(sheetName, '.xml')}\n${lines.join('\n')}`);
  }

  return sections.join('\n\n');
}

async function extractPptxText(buffer: Buffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  const slides: string[] = [];
  for (const slideName of slideNames) {
    const xml = await zip.file(slideName)?.async('string');
    if (!xml) continue;
    const text = extractXmlTextTags(xml, 't').join('\n');
    if (text.trim()) slides.push(`${path.basename(slideName, '.xml')}\n${text}`);
  }
  return slides.join('\n\n');
}

function binaryAssetText(kind: string, filePath: string): string {
  return `[${kind} asset: ${path.basename(filePath)}. The original file is stored in the knowledge asset library. Local text indexing does not yet include ${kind.toLowerCase()} transcription/OCR; use a multimodal/OCR/ASR pipeline for full semantic extraction.]`;
}

async function extractText(filePath: string): Promise<{ text: string; mimeType: string }> {
  const extension = path.extname(filePath).toLowerCase();
  const buffer = fs.readFileSync(filePath);
  if (extension === '.pdf') {
    let text = '';
    try {
      const pdfParseModule = await import('pdf-parse');
      const parsed = await pdfParseModule.default(buffer);
      text = parsed.text;
    } catch {
      text = extractPdfText(buffer);
    }
    return {
      text: text || `[PDF asset: ${path.basename(filePath)}. Text extraction returned no content.]`,
      mimeType: 'application/pdf',
    };
  }
  if (extension === '.docx') {
    const mammoth = await import('mammoth');
    const parsed = await mammoth.extractRawText({ buffer });
    return { text: parsed.value, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }
  if (extension === '.xlsx' || extension === '.xlsm') {
    const text = await extractXlsxText(buffer);
    return {
      text: text || `[Spreadsheet asset: ${path.basename(filePath)}. No textual cells were extracted.]`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
  if (extension === '.pptx') {
    const text = await extractPptxText(buffer);
    return {
      text: text || `[Presentation asset: ${path.basename(filePath)}. No slide text was extracted.]`,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    };
  }
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tif', '.tiff'].includes(extension)) {
    return { text: binaryAssetText('Image', filePath), mimeType: `image/${extension.slice(1).replace('jpg', 'jpeg')}` };
  }
  if (['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'].includes(extension)) {
    return { text: binaryAssetText('Audio', filePath), mimeType: `audio/${extension.slice(1)}` };
  }
  if (['.mp4', '.mov', '.avi', '.mkv', '.webm'].includes(extension)) {
    return { text: binaryAssetText('Video', filePath), mimeType: `video/${extension.slice(1)}` };
  }
  const raw = buffer.toString('utf8').replace(/\0/g, '');
  if (extension === '.json') return { text: safeJsonParse(raw), mimeType: 'application/json' };
  if (extension === '.csv') return { text: raw, mimeType: 'text/csv' };
  if (extension === '.md') return { text: raw, mimeType: 'text/markdown' };
  return { text: raw, mimeType: 'text/plain' };
}

function chunkText(
  knowledgeBaseId: string,
  documentId: string,
  text: string
): KnowledgeChunk[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const chunks: KnowledgeChunk[] = [];
  let start = 0;
  while (start < lines.length) {
    let end = start;
    let length = 0;
    while (end < lines.length && (length < CHUNK_TARGET_CHARS || end === start)) {
      length += lines[end].length + 1;
      end += 1;
    }
    const chunkValue = lines.slice(start, end).join('\n').trim();
    if (chunkValue) {
      const contentHash = sha256(chunkValue);
      const ordinal = chunks.length;
      chunks.push({
        id: `chunk-${sha256(`${documentId}:${ordinal}:${contentHash}`).slice(0, 20)}`,
        documentId,
        knowledgeBaseId,
        ordinal,
        lineStart: start + 1,
        lineEnd: end,
        text: chunkValue,
        contentHash,
        embedding: createEmbedding(chunkValue),
      });
    }
    if (end >= lines.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP_LINES);
  }
  return chunks;
}

export class KnowledgeService {
  private readonly storageRoot: string;
  private readonly statePath: string;
  private readonly assetsRoot: string;
  private readonly now: () => number;

  constructor(options: KnowledgeServiceOptions = {}) {
    this.storageRoot = path.resolve(
      options.storageRoot || path.join(app.getPath('userData'), 'enterprise-knowledge')
    );
    this.statePath = path.join(this.storageRoot, 'knowledge-index.json');
    this.assetsRoot = path.join(this.storageRoot, 'assets');
    this.now = options.now || (() => Date.now());
    fs.mkdirSync(this.assetsRoot, { recursive: true });
    if (!fs.existsSync(this.statePath)) this.writeState(EMPTY_STATE);
  }

  getOverview(): KnowledgeOverview {
    const state = this.readState();
    return {
      knowledgeBaseCount: state.knowledgeBases.length,
      documentCount: state.documents.length,
      chunkCount: state.chunks.length,
      storageRoot: this.storageRoot,
    };
  }

  listKnowledgeBases(): KnowledgeBase[] {
    return this.readState().knowledgeBases.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  createKnowledgeBase(input: {
    name: string;
    description?: string;
    tags?: string[];
  }): KnowledgeBase {
    const state = this.readState();
    const timestamp = this.now();
    const item: KnowledgeBase = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      description: input.description?.trim() || '',
      tags: input.tags || [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    if (!item.name) throw new Error('Knowledge base name is required');
    state.knowledgeBases.push(item);
    this.writeState(state);
    return item;
  }

  listDocuments(knowledgeBaseId?: string, role: KnowledgePermission = 'admin'): KnowledgeDocument[] {
    return this.readState()
      .documents.filter(
        (item) =>
          (!knowledgeBaseId || item.knowledgeBaseId === knowledgeBaseId) &&
          item.permissions.includes(role)
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async importDocument(input: KnowledgeImportInput): Promise<KnowledgeDocument> {
    const state = this.readState();
    const knowledgeBase = state.knowledgeBases.find((item) => item.id === input.knowledgeBaseId);
    if (!knowledgeBase) throw new Error('Knowledge base not found');
    if (!fs.existsSync(input.filePath) || !fs.statSync(input.filePath).isFile()) {
      throw new Error('Document file not found');
    }
    const fileBuffer = fs.readFileSync(input.filePath);
    const contentHash = sha256(fileBuffer);
    const version = input.version?.trim() || '1.0';
    const existing = state.documents.find(
      (item) =>
        item.knowledgeBaseId === input.knowledgeBaseId &&
        item.contentHash === contentHash &&
        item.version === version
    );
    if (existing) return existing;

    const documentId = crypto.randomUUID();
    const safeFilename = `${documentId}-${path.basename(input.filePath).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const assetPath = path.join(this.assetsRoot, safeFilename);
    fs.copyFileSync(input.filePath, assetPath);
    const extracted = await extractText(input.filePath);
    const chunks = chunkText(input.knowledgeBaseId, documentId, extracted.text);
    const timestamp = this.now();
    const document: KnowledgeDocument = {
      id: documentId,
      knowledgeBaseId: input.knowledgeBaseId,
      name: input.name?.trim() || path.basename(input.filePath),
      version,
      source: input.source?.trim() || input.filePath,
      sourceType: input.source?.startsWith('demo://') ? 'demo' : 'upload',
      mimeType: extracted.mimeType,
      assetPath,
      contentHash,
      permissions: input.permissions?.length ? input.permissions : ['admin', 'member'],
      tags: input.tags || [],
      chunkCount: chunks.length,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    state.documents.push(document);
    state.chunks.push(...chunks);
    knowledgeBase.updatedAt = timestamp;
    this.writeState(state);
    return document;
  }

  deleteDocument(documentId: string): boolean {
    const state = this.readState();
    const document = state.documents.find((item) => item.id === documentId);
    if (!document) return false;
    state.documents = state.documents.filter((item) => item.id !== documentId);
    state.chunks = state.chunks.filter((item) => item.documentId !== documentId);
    try {
      fs.rmSync(document.assetPath, { force: true });
    } catch {
      // Metadata deletion remains authoritative if an asset is already unavailable.
    }
    this.writeState(state);
    return true;
  }

  updateDocument(
    documentId: string,
    updates: Partial<
      Pick<KnowledgeDocument, 'name' | 'version' | 'source' | 'permissions' | 'tags'>
    >
  ): KnowledgeDocument {
    const state = this.readState();
    const document = state.documents.find((item) => item.id === documentId);
    if (!document) throw new Error('Knowledge document not found');
    if (updates.name !== undefined && updates.name.trim()) document.name = updates.name.trim();
    if (updates.version !== undefined && updates.version.trim()) {
      document.version = updates.version.trim();
    }
    if (updates.source !== undefined && updates.source.trim()) document.source = updates.source.trim();
    if (updates.permissions?.length) document.permissions = [...new Set(updates.permissions)];
    if (updates.tags) document.tags = [...new Set(updates.tags)];
    document.updatedAt = this.now();
    this.writeState(state);
    return document;
  }

  search(input: {
    query: string;
    knowledgeBaseIds?: string[];
    role?: KnowledgePermission;
    limit?: number;
  }): KnowledgeSearchResult[] {
    const state = this.readState();
    const query = input.query.trim();
    if (!query) return [];
    const role = input.role || 'member';
    const allowedDocuments = new Map(
      state.documents
        .filter(
          (document) =>
            document.permissions.includes(role) &&
            (!input.knowledgeBaseIds?.length ||
              input.knowledgeBaseIds.includes(document.knowledgeBaseId))
        )
        .map((document) => [document.id, document])
    );
    const queryEmbedding = createEmbedding(query);
    return state.chunks
      .filter((chunk) => allowedDocuments.has(chunk.documentId))
      .map((chunk): KnowledgeSearchResult => {
        const document = allowedDocuments.get(chunk.documentId)!;
        const vectorScore = Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding));
        const lexicalScore = lexicalSimilarity(query, chunk.text);
        return {
          score: Number((vectorScore * 0.65 + lexicalScore * 0.35).toFixed(6)),
          text: chunk.text,
          citation: {
            chunkId: chunk.id,
            documentId: document.id,
            documentName: document.name,
            version: document.version,
            source: document.source,
            contentHash: chunk.contentHash,
            page: chunk.page,
            lineStart: chunk.lineStart,
            lineEnd: chunk.lineEnd,
            excerpt: chunk.text.slice(0, 280),
          },
        };
      })
      .filter((item) => item.score >= 0.12)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(Math.max(input.limit || 8, 1), 30));
  }

  async seedDemoAssets(): Promise<{ knowledgeBase: KnowledgeBase; documents: KnowledgeDocument[] }> {
    const existing = this.listKnowledgeBases().find((item) => item.tags.includes('demo'));
    if (existing) {
      return { knowledgeBase: existing, documents: this.listDocuments(existing.id, 'admin') };
    }
    const knowledgeBase = this.createKnowledgeBase({
      name: '企业运维演示知识库',
      description: '用于客户演示的 SOP、故障复盘、指标口径和管理层报告知识资产。',
      tags: ['demo', 'operations'],
    });
    const demoDir = path.join(this.storageRoot, 'demo-source');
    fs.mkdirSync(demoDir, { recursive: true });
    const assets = [
      {
        name: '核心交易系统高延迟应急处置SOP.md',
        version: '2.3',
        content:
          '# 核心交易系统高延迟应急处置 SOP\n\n告警阈值：P95 延迟连续 5 分钟超过 800ms 时启动二级响应。\n\n处置步骤：\n1. 值班负责人在 5 分钟内建立应急群并确认影响范围。\n2. 检查数据库连接池、慢 SQL、下游支付网关和最近变更。\n3. 若连接池使用率超过 90%，先限流非核心查询并扩容只读节点。\n4. 所有诊断结论必须附指标截图、查询语句和时间范围。\n\n升级条件：错误率超过 3% 或持续 15 分钟未恢复，升级为一级响应。',
      },
      {
        name: '2026-05支付网关故障复盘.md',
        version: '1.0',
        content:
          '# 支付网关故障复盘\n\n故障时间：2026-05-18 09:42 至 10:27。\n影响：支付成功率从 99.96% 降至 91.3%。\n根因：证书轮换任务遗漏备用网关，主备切换后 TLS 握手失败。\n改进：证书巡检改为每日自动执行；轮换前后校验全部网关；失败时自动回滚并告警。\n管理层关注：本次故障暴露配置资产台账和变更校验不完整。',
      },
      {
        name: '管理层周报指标口径.md',
        version: '1.4',
        content:
          '# 管理层周报指标口径\n\n风险聚焦：只呈现可能影响收入、客户、合规或核心业务连续性的风险。\n趋势口径：至少比较最近四周，区分偶发波动和持续恶化。\n可用性：按成功请求时长计算，计划内维护单独披露。\n重大故障：影响核心业务超过 10 分钟，或错误率超过 3%。\n周报结构：执行摘要、关键风险、趋势洞察、重大事件、行动项与责任人。',
      },
    ];
    const documents: KnowledgeDocument[] = [];
    for (const asset of assets) {
      const filePath = path.join(demoDir, asset.name);
      fs.writeFileSync(filePath, asset.content, 'utf8');
      documents.push(await this.importDocument({
        knowledgeBaseId: knowledgeBase.id,
        filePath,
        name: asset.name,
        version: asset.version,
        source: `demo://${asset.name}`,
        permissions: ['admin', 'member', 'viewer'],
        tags: ['demo'],
      }));
    }
    return { knowledgeBase, documents };
  }

  private readState(): KnowledgeState {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as KnowledgeState;
      return {
        knowledgeBases: parsed.knowledgeBases || [],
        documents: parsed.documents || [],
        chunks: parsed.chunks || [],
      };
    } catch {
      return { ...EMPTY_STATE, knowledgeBases: [], documents: [], chunks: [] };
    }
  }

  private writeState(state: KnowledgeState): void {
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
