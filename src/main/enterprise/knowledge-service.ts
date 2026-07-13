import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import type {
  KnowledgeBase,
  KnowledgeChunk,
  KnowledgeDocument,
  KnowledgeImportInput,
  KnowledgeIndexAudit,
  KnowledgeIndexRepairResult,
  KnowledgeOverview,
  KnowledgePermission,
  KnowledgeSearchResult,
} from '../../shared/enterprise-types';
import {
  MAX_EXTRACTED_TEXT_BYTES,
  assessExtractedText,
  extractKnowledgeText,
} from './knowledge-extraction';

interface KnowledgeState {
  knowledgeBases: KnowledgeBase[];
  documents: KnowledgeDocument[];
  chunks: KnowledgeChunk[];
}

interface KnowledgeServiceOptions {
  storageRoot?: string;
  now?: () => number;
}

interface KnowledgeSearchManyInput {
  queries: string[];
  knowledgeBaseIds?: string[];
  role?: KnowledgePermission;
  limit?: number;
}

const EMPTY_STATE: KnowledgeState = { knowledgeBases: [], documents: [], chunks: [] };
const EMBEDDING_DIMENSIONS = 192;
const CHUNK_TARGET_CHARS = 900;
const CHUNK_OVERLAP_LINES = 2;
const MAX_CHUNKS_PER_DOCUMENT = 2_500;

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

function chunkText(knowledgeBaseId: string, documentId: string, text: string): KnowledgeChunk[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const chunks: KnowledgeChunk[] = [];
  let start = 0;
  while (start < lines.length && chunks.length < MAX_CHUNKS_PER_DOCUMENT) {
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

  listDocuments(
    knowledgeBaseId?: string,
    role: KnowledgePermission = 'admin'
  ): KnowledgeDocument[] {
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
    const extracted = await extractKnowledgeText(input.filePath);
    const chunks =
      extracted.health === 'ready'
        ? chunkText(input.knowledgeBaseId, documentId, extracted.text)
        : [];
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
      extractionHealth: extracted.health,
      extractionWarnings: extracted.warnings,
      extractionMetrics: extracted.metrics,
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
    if (updates.source !== undefined && updates.source.trim())
      document.source = updates.source.trim();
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
            (document.extractionHealth === undefined || document.extractionHealth === 'ready') &&
            (!input.knowledgeBaseIds?.length ||
              input.knowledgeBaseIds.includes(document.knowledgeBaseId))
        )
        .map((document) => [document.id, document])
    );
    const queryEmbedding = createEmbedding(query);
    return state.chunks
      .filter((chunk) => allowedDocuments.has(chunk.documentId))
      .map((chunk): KnowledgeSearchResult | null => {
        const document = allowedDocuments.get(chunk.documentId)!;
        const vectorScore = Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding));
        const lexicalScore = lexicalSimilarity(query, chunk.text);
        if (lexicalScore <= 0) return null;
        return {
          score: Number((vectorScore * 0.35 + lexicalScore * 0.65).toFixed(6)),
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
      .filter((item): item is KnowledgeSearchResult => item !== null && item.score >= 0.08)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(Math.max(input.limit || 8, 1), 30));
  }

  searchMany(input: KnowledgeSearchManyInput): KnowledgeSearchResult[] {
    const queries = [...new Set(input.queries.map((query) => query.trim()).filter(Boolean))].slice(
      0,
      4
    );
    if (queries.length === 0) return [];

    const limit = Math.min(Math.max(input.limit || 8, 1), 30);
    const candidates = new Map<
      string,
      { result: KnowledgeSearchResult; reciprocalRank: number; queryHits: number }
    >();

    for (const query of queries) {
      const results = this.search({
        query,
        knowledgeBaseIds: input.knowledgeBaseIds,
        role: input.role,
        limit: Math.min(Math.max(limit * 2, 8), 30),
      });
      results.forEach((result, index) => {
        const key = result.citation.chunkId;
        const existing = candidates.get(key);
        const reciprocalRank = 1 / (60 + index + 1);
        if (existing) {
          existing.reciprocalRank += reciprocalRank;
          existing.queryHits += 1;
          if (result.score > existing.result.score) existing.result = result;
        } else {
          candidates.set(key, { result, reciprocalRank, queryHits: 1 });
        }
      });
    }

    const ranked = [...candidates.values()]
      .map(({ result, reciprocalRank, queryHits }) => ({
        ...result,
        score: Number((result.score + reciprocalRank + (queryHits - 1) * 0.03).toFixed(6)),
      }))
      .sort((left, right) => right.score - left.score);

    const perDocument = new Map<string, number>();
    const selected: KnowledgeSearchResult[] = [];
    for (const result of ranked) {
      const documentId = result.citation.documentId;
      const count = perDocument.get(documentId) || 0;
      if (count >= 3) continue;
      selected.push(result);
      perDocument.set(documentId, count + 1);
      if (selected.length >= limit) break;
    }
    return selected;
  }

  auditIndex(): KnowledgeIndexAudit {
    return this.auditState(this.readState());
  }

  async repairIndex(): Promise<KnowledgeIndexRepairResult> {
    const state = this.readState();
    const auditBefore = this.auditState(state);
    const backupPath = path.join(
      this.storageRoot,
      `knowledge-index.backup-${this.now()}-${crypto.randomUUID().slice(0, 8)}.json`
    );
    fs.copyFileSync(this.statePath, backupPath);

    const documentIds = new Set(state.documents.map((document) => document.id));
    state.chunks = state.chunks.filter((chunk) => documentIds.has(chunk.documentId));
    const repairIds = new Set(auditBefore.unhealthyDocumentIds);
    const repairedDocumentIds: string[] = [];
    const failedDocuments: KnowledgeIndexRepairResult['failedDocuments'] = [];

    for (const document of state.documents) {
      if (!repairIds.has(document.id)) continue;
      state.chunks = state.chunks.filter((chunk) => chunk.documentId !== document.id);

      if (!fs.existsSync(document.assetPath) || !fs.statSync(document.assetPath).isFile()) {
        document.chunkCount = 0;
        document.extractionHealth = 'rejected';
        document.extractionWarnings = ['原始知识资产不存在，无法重建索引。'];
        document.extractionMetrics = {
          sourceBytes: 0,
          rawExtractedBytes: 0,
          extractedBytes: 0,
          characterCount: 0,
          controlCharacterRatio: 0,
          replacementCharacterRatio: 0,
          usefulCharacterRatio: 0,
          truncated: false,
        };
        document.updatedAt = this.now();
        failedDocuments.push({
          documentId: document.id,
          documentName: document.name,
          error: '原始知识资产不存在',
        });
        continue;
      }

      try {
        const extracted = await extractKnowledgeText(document.assetPath);
        const chunks =
          extracted.health === 'ready'
            ? chunkText(document.knowledgeBaseId, document.id, extracted.text)
            : [];
        state.chunks.push(...chunks);
        document.mimeType = extracted.mimeType;
        document.chunkCount = chunks.length;
        document.extractionHealth = extracted.health;
        document.extractionWarnings = extracted.warnings;
        document.extractionMetrics = extracted.metrics;
        document.updatedAt = this.now();
        if (extracted.health === 'rejected') {
          failedDocuments.push({
            documentId: document.id,
            documentName: document.name,
            error: extracted.warnings.join('；') || '文档抽取结果未通过质量检查',
          });
        } else {
          repairedDocumentIds.push(document.id);
        }
      } catch (error) {
        document.chunkCount = 0;
        document.extractionHealth = 'rejected';
        document.extractionWarnings = [error instanceof Error ? error.message : String(error)];
        document.updatedAt = this.now();
        failedDocuments.push({
          documentId: document.id,
          documentName: document.name,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    this.writeState(state);
    return {
      backupPath,
      repairedDocumentIds,
      failedDocuments,
      auditBefore,
      auditAfter: this.auditState(state),
    };
  }

  private auditState(state: KnowledgeState): KnowledgeIndexAudit {
    const chunksByDocument = new Map<string, KnowledgeChunk[]>();
    const documentIds = new Set(state.documents.map((document) => document.id));
    let orphanChunkCount = 0;
    for (const chunk of state.chunks) {
      if (!documentIds.has(chunk.documentId)) {
        orphanChunkCount += 1;
        continue;
      }
      const chunks = chunksByDocument.get(chunk.documentId) || [];
      chunks.push(chunk);
      chunksByDocument.set(chunk.documentId, chunks);
    }

    const legacyDocumentIds: string[] = [];
    const unhealthyDocumentIds = new Set<string>();
    const oversizedDocumentIds: string[] = [];
    const missingAssetDocumentIds: string[] = [];
    let readyDocumentCount = 0;
    let limitedDocumentCount = 0;
    let rejectedDocumentCount = 0;

    for (const document of state.documents) {
      const chunks = chunksByDocument.get(document.id) || [];
      if (document.extractionHealth === 'ready') readyDocumentCount += 1;
      if (document.extractionHealth === 'limited') limitedDocumentCount += 1;
      if (document.extractionHealth === 'rejected') rejectedDocumentCount += 1;

      if (!document.extractionHealth) {
        legacyDocumentIds.push(document.id);
        unhealthyDocumentIds.add(document.id);
      }
      if (chunks.length > MAX_CHUNKS_PER_DOCUMENT) {
        oversizedDocumentIds.push(document.id);
        unhealthyDocumentIds.add(document.id);
      }
      if (document.chunkCount !== chunks.length) unhealthyDocumentIds.add(document.id);
      if (!fs.existsSync(document.assetPath)) {
        missingAssetDocumentIds.push(document.id);
        unhealthyDocumentIds.add(document.id);
      }
      if (document.extractionHealth === 'rejected') unhealthyDocumentIds.add(document.id);
      if (document.extractionHealth === 'ready' && chunks.length === 0) {
        unhealthyDocumentIds.add(document.id);
      }

      if (chunks.length > 0) {
        const sampleParts: string[] = [];
        let remainingBytes = MAX_EXTRACTED_TEXT_BYTES;
        for (const chunk of chunks) {
          if (remainingBytes <= 0) break;
          const chunkBuffer = Buffer.from(`${chunk.text}\n`, 'utf8');
          if (chunkBuffer.length <= remainingBytes) {
            sampleParts.push(chunk.text);
            remainingBytes -= chunkBuffer.length;
          } else {
            sampleParts.push(chunkBuffer.subarray(0, remainingBytes).toString('utf8'));
            remainingBytes = 0;
          }
        }
        const sample = sampleParts.join('\n');
        const assessment = assessExtractedText(
          sample,
          fs.existsSync(document.assetPath) ? fs.statSync(document.assetPath).size : 0
        );
        if (assessment.health === 'rejected') unhealthyDocumentIds.add(document.id);
      }
    }

    return {
      totalDocuments: state.documents.length,
      totalChunks: state.chunks.length,
      readyDocumentCount,
      limitedDocumentCount,
      rejectedDocumentCount,
      legacyDocumentIds,
      unhealthyDocumentIds: [...unhealthyDocumentIds],
      orphanChunkCount,
      oversizedDocumentIds,
      missingAssetDocumentIds,
    };
  }

  async seedDemoAssets(): Promise<{
    knowledgeBase: KnowledgeBase;
    documents: KnowledgeDocument[];
  }> {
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
      documents.push(
        await this.importDocument({
          knowledgeBaseId: knowledgeBase.id,
          filePath,
          name: asset.name,
          version: asset.version,
          source: `demo://${asset.name}`,
          permissions: ['admin', 'member', 'viewer'],
          tags: ['demo'],
        })
      );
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
