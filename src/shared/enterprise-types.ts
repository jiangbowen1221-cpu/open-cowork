export type KnowledgePermission = 'admin' | 'member' | 'viewer';
export type KnowledgeExtractionHealth = 'ready' | 'limited' | 'rejected';

export interface KnowledgeExtractionMetrics {
  sourceBytes: number;
  rawExtractedBytes: number;
  extractedBytes: number;
  characterCount: number;
  controlCharacterRatio: number;
  replacementCharacterRatio: number;
  usefulCharacterRatio: number;
  truncated: boolean;
}

export interface KnowledgeBase {
  id: string;
  name: string;
  description: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeDocument {
  id: string;
  knowledgeBaseId: string;
  name: string;
  version: string;
  source: string;
  sourceType: 'upload' | 'demo' | 'integration';
  mimeType: string;
  assetPath: string;
  contentHash: string;
  permissions: KnowledgePermission[];
  tags: string[];
  chunkCount: number;
  extractionHealth?: KnowledgeExtractionHealth;
  extractionWarnings?: string[];
  extractionMetrics?: KnowledgeExtractionMetrics;
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeChunk {
  id: string;
  documentId: string;
  knowledgeBaseId: string;
  ordinal: number;
  page?: number;
  lineStart: number;
  lineEnd: number;
  text: string;
  contentHash: string;
  embedding: number[];
}

export interface KnowledgeCitation {
  chunkId: string;
  documentId: string;
  documentName: string;
  version: string;
  source: string;
  contentHash: string;
  page?: number;
  lineStart: number;
  lineEnd: number;
  excerpt: string;
}

export interface KnowledgeSearchResult {
  score: number;
  text: string;
  citation: KnowledgeCitation;
}

export interface KnowledgeOverview {
  knowledgeBaseCount: number;
  documentCount: number;
  chunkCount: number;
  storageRoot: string;
}

export interface KnowledgeIndexAudit {
  totalDocuments: number;
  totalChunks: number;
  readyDocumentCount: number;
  limitedDocumentCount: number;
  rejectedDocumentCount: number;
  legacyDocumentIds: string[];
  unhealthyDocumentIds: string[];
  orphanChunkCount: number;
  oversizedDocumentIds: string[];
  missingAssetDocumentIds: string[];
}

export interface KnowledgeIndexRepairFailure {
  documentId: string;
  documentName: string;
  error: string;
}

export interface KnowledgeIndexRepairResult {
  backupPath: string;
  repairedDocumentIds: string[];
  failedDocuments: KnowledgeIndexRepairFailure[];
  auditBefore: KnowledgeIndexAudit;
  auditAfter: KnowledgeIndexAudit;
}

export interface KnowledgeImportInput {
  knowledgeBaseId: string;
  filePath: string;
  name?: string;
  version?: string;
  source?: string;
  permissions?: KnowledgePermission[];
  tags?: string[];
}

export type ReportTemplateKind =
  | 'executive-weekly'
  | 'ops-daily'
  | 'incident-postmortem'
  | 'emergency-brief'
  | 'risk-trend'
  | 'capacity-review'
  | 'change-review'
  | 'knowledge-inspection'
  | 'custom';

export type ReportTemplateSourceType = 'builtin' | 'upload';
export type ReportTemplateFormat = 'markdown' | 'html' | 'text' | 'docx' | 'pdf';
export type ReportExportFormat = 'html' | 'docx' | 'pdf';

export interface ReportTemplate {
  id: string;
  name: string;
  description: string;
  kind: ReportTemplateKind;
  sourceType: ReportTemplateSourceType;
  templateFormat: ReportTemplateFormat;
  content: string;
  placeholders: string[];
  sourcePath?: string;
  assetPath?: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ReportTemplateOverview {
  templateCount: number;
  builtinCount: number;
  customCount: number;
  exportCount: number;
  storageRoot: string;
}

export interface ReportTemplateImportInput {
  filePath: string;
  name?: string;
  description?: string;
  kind?: ReportTemplateKind;
  tags?: string[];
}

export interface ReportGenerationInput {
  templateId: string;
  title?: string;
  data?: Record<string, unknown>;
  outputFormats: ReportExportFormat[];
}

export interface ReportArtifact {
  format: ReportExportFormat;
  name: string;
  path: string;
  size: number;
  createdAt: number;
}

export interface ReportGenerationResult {
  template: ReportTemplate;
  renderedText: string;
  artifacts: ReportArtifact[];
}

export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low';
export type AlertStatus = 'received' | 'triggered' | 'resolved' | 'ignored';

export interface AlertEvent {
  id: string;
  title: string;
  severity: AlertSeverity;
  source: string;
  service: string;
  description: string;
  labels: Record<string, string>;
  status: AlertStatus;
  matchedRuleIds: string[];
  diagnosisSessionIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface AlertRule {
  id: string;
  name: string;
  enabled: boolean;
  severityAtLeast: AlertSeverity;
  sourceContains?: string;
  serviceContains?: string;
  promptTemplate: string;
  knowledgeBaseIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface AlertIngestInput {
  title: string;
  severity: AlertSeverity;
  source: string;
  service: string;
  description: string;
  labels?: Record<string, string>;
}
