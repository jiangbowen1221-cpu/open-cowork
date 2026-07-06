import { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, FileText, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import type {
  KnowledgeBase,
  KnowledgeDocument,
  KnowledgeOverview,
  KnowledgeSearchResult,
} from '../../../shared/enterprise-types';
import { SettingsContentSection } from './shared';

export function SettingsKnowledge() {
  const [overview, setOverview] = useState<KnowledgeOverview | null>(null);
  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [activeBaseId, setActiveBaseId] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<KnowledgeSearchResult[]>([]);
  const [newBaseName, setNewBaseName] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const activeBase = useMemo(
    () => bases.find((item) => item.id === activeBaseId) || null,
    [activeBaseId, bases]
  );

  const refresh = useCallback(
    async (preferredBaseId?: string) => {
      const [nextOverview, nextBases] = await Promise.all([
        window.electronAPI.knowledge.getOverview(),
        window.electronAPI.knowledge.listBases(),
      ]);
      const nextBaseId = preferredBaseId || activeBaseId || nextBases[0]?.id || '';
      const nextDocuments = await window.electronAPI.knowledge.listDocuments(nextBaseId, 'admin');
      setOverview(nextOverview);
      setBases(nextBases);
      setActiveBaseId(nextBaseId);
      setDocuments(nextDocuments);
    },
    [activeBaseId]
  );

  useEffect(() => {
    void refresh().catch((error) => setStatus(String(error)));
  }, [refresh]);

  const runAction = async (action: () => Promise<void>) => {
    setBusy(true);
    setStatus('');
    try {
      await action();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const createBase = () =>
    runAction(async () => {
      const created = await window.electronAPI.knowledge.createBase({
        name: newBaseName,
        description: '企业知识资产库',
      });
      setNewBaseName('');
      await refresh(created.id);
      setStatus('知识库创建成功。');
    });

  const importDocuments = () =>
    runAction(async () => {
      if (!activeBaseId) throw new Error('请先选择知识库');
      const paths = await window.electronAPI.selectFiles();
      for (const filePath of paths) {
        await window.electronAPI.knowledge.importDocument({
          knowledgeBaseId: activeBaseId,
          filePath,
          version: '1.0',
          source: filePath,
          permissions: ['admin', 'member'],
        });
      }
      await refresh(activeBaseId);
      setStatus(`已解析并索引 ${paths.length} 个文档。`);
    });

  const search = () =>
    runAction(async () => {
      const next = await window.electronAPI.knowledge.search({
        query,
        knowledgeBaseIds: activeBaseId ? [activeBaseId] : undefined,
        role: 'member',
        limit: 10,
      });
      setResults(next);
      setStatus(`检索完成，返回 ${next.length} 条可溯源结果。`);
    });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">企业知识库</h2>
        <p className="mt-1 text-sm text-text-muted">
          管理知识资产、版本、来源与访问权限，并通过混合向量检索提供精确溯源。
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          ['知识库', overview?.knowledgeBaseCount || 0],
          ['文档资产', overview?.documentCount || 0],
          ['向量分块', overview?.chunkCount || 0],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-border-muted bg-surface p-4">
            <div className="text-xs text-text-muted">{label}</div>
            <div className="mt-1 text-2xl font-semibold text-text-primary">{value}</div>
          </div>
        ))}
      </div>

      {status && <div className="rounded-lg bg-accent-muted px-3 py-2 text-xs">{status}</div>}

      <SettingsContentSection
        title="知识库资产"
        description="演示知识已内置。上传文档后系统会保存原始资产、解析文本、分块并生成本地向量索引。"
      >
        <div className="flex gap-2">
          <input
            className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
            value={newBaseName}
            onChange={(event) => setNewBaseName(event.target.value)}
            placeholder="新知识库名称"
          />
          <button
            className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy || !newBaseName.trim()}
            onClick={createBase}
          >
            <Plus className="h-4 w-4" /> 创建
          </button>
        </div>
        <div className="flex gap-2">
          <select
            className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
            value={activeBaseId}
            onChange={(event) => setActiveBaseId(event.target.value)}
          >
            {bases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <button
            className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"
            disabled={busy || !activeBaseId}
            onClick={importDocuments}
          >
            <Upload className="h-4 w-4" /> 上传并索引
          </button>
        </div>
        <div className="space-y-2">
          {documents.map((document) => (
            <div
              key={document.id}
              className="flex items-start gap-3 rounded-xl border border-border-muted bg-surface p-3"
            >
              <FileText className="mt-0.5 h-4 w-4 text-accent" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{document.name}</div>
                <div className="mt-1 text-xs text-text-muted">
                  v{document.version} · {document.chunkCount} 个分块 · 来源：{document.source}
                </div>
                <div className="mt-1 truncate font-mono text-[10px] text-text-muted">
                  SHA-256: {document.contentHash}
                </div>
              </div>
              <button
                title="编辑版本、来源和权限"
                className="rounded p-1 text-text-muted hover:text-accent"
                onClick={() =>
                  runAction(async () => {
                    const version = window.prompt('文档版本', document.version);
                    if (version === null) return;
                    const source = window.prompt('文档来源', document.source);
                    if (source === null) return;
                    const permissions = window.prompt(
                      '访问权限（admin,member,viewer）',
                      document.permissions.join(',')
                    );
                    if (permissions === null) return;
                    await window.electronAPI.knowledge.updateDocument(document.id, {
                      version,
                      source,
                      permissions: permissions
                        .split(',')
                        .map((item) => item.trim())
                        .filter(
                          (item): item is 'admin' | 'member' | 'viewer' =>
                            item === 'admin' || item === 'member' || item === 'viewer'
                        ),
                    });
                    await refresh(activeBaseId);
                  })
                }
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                title="删除文档"
                className="rounded p-1 text-text-muted hover:text-error"
                onClick={() =>
                  runAction(async () => {
                    await window.electronAPI.knowledge.deleteDocument(document.id);
                    await refresh(activeBaseId);
                  })
                }
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="知识问答检索与溯源"
        description={`当前范围：${activeBase?.name || '全部知识库'}。检索同时使用 embedding 向量相似度和关键词相关性。`}
      >
        <div className="flex gap-2">
          <input
            className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && void search()}
            placeholder="例如：支付延迟告警达到什么条件需要升级？"
          />
          <button
            className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy || !query.trim()}
            onClick={search}
          >
            <Search className="h-4 w-4" /> 检索
          </button>
        </div>
        <div className="space-y-3">
          {results.map((result) => (
            <div key={result.citation.chunkId} className="rounded-xl border border-border-muted p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Database className="h-4 w-4 text-accent" />
                {result.citation.documentName} · v{result.citation.version}
                <span className="ml-auto text-xs text-text-muted">
                  相关度 {(result.score * 100).toFixed(1)}%
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-text-secondary">
                {result.citation.excerpt}
              </p>
              <div className="mt-3 rounded-lg bg-background-secondary p-2 font-mono text-[10px] text-text-muted">
                source={result.citation.source} · chunk={result.citation.chunkId} · lines=
                {result.citation.lineStart}-{result.citation.lineEnd} · hash=
                {result.citation.contentHash}
              </div>
            </div>
          ))}
        </div>
      </SettingsContentSection>
    </div>
  );
}
