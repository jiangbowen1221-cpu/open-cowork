import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileDown, FileText, RefreshCw, Upload } from 'lucide-react';
import type {
  ReportArtifact,
  ReportExportFormat,
  ReportTemplate,
  ReportTemplateOverview,
} from '../../../shared/enterprise-types';
import { SettingsContentSection } from './shared';

const DEFAULT_MOCK_DATA = {
  reportPeriod: '2026-W25',
  organization: '阿拉丁智能系统演示客户',
  author: '智能运维工作台',
  executiveSummary:
    '本周期核心业务整体可用性维持在 99.96%，但支付网关、数据库连接池和证书轮换链路出现连续风险信号。系统建议将支付核心服务列为下周最高优先级治理对象，并把证书巡检、容量扩容和变更复核纳入管理层行动清单。',
  riskFocus:
    '支付核心服务 P95 延迟在 6 月 16 日晚高峰连续 7 分钟超过 800ms，数据库连接池使用率峰值达到 92%，证书轮换任务存在备用网关漏检。',
  trendInsight:
    '过去四周告警总量下降 11%，但高优先级告警占比从 14% 上升到 21%。延迟类问题由偶发波动转为晚高峰集中出现。',
  businessImpact:
    '如果不在两周内完成连接池隔离和证书轮换校验，预计支付成功率在下一次大促峰值期间可能下降 1.8-2.4 个百分点。',
  metrics:
    '可用性 99.96%；支付成功率最低 94.2%；P95 延迟峰值 1320ms；连接池峰值 92%；严重告警 3 起；平均恢复时间 18 分钟。',
  incidentTimeline:
    '09:42 监控发现支付成功率下降。\n09:47 确认备用网关 TLS 握手失败。\n09:55 临时下线异常网关。\n10:13 支付成功率恢复。\n10:27 完成初步复盘。',
  rootCause:
    '证书轮换自动化只覆盖主网关，备用网关未执行同等校验。变更发布单缺少主备一致性检查项。',
  actionItems:
    '1. SRE 完成支付核心服务连接池隔离。\n2. 数据库团队补齐只读节点容量。\n3. 网关团队把证书轮换校验扩展到全部主备网关。\n4. 运维负责人每周同步风险收敛状态。',
  recommendations:
    '建议建立模板化周报和故障复盘流程，将知识库检索、指标解释、风险分级、行动项跟踪统一纳入报告生成链路。',
};

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function getTemplateBadge(template: ReportTemplate): string {
  return template.sourceType === 'builtin' ? '内置模板' : '客户上传';
}

export function SettingsReportTemplates() {
  const [overview, setOverview] = useState<ReportTemplateOverview | null>(null);
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [activeTemplateId, setActiveTemplateId] = useState('');
  const [mockData, setMockData] = useState(JSON.stringify(DEFAULT_MOCK_DATA, null, 2));
  const [artifacts, setArtifacts] = useState<ReportArtifact[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const activeTemplate = useMemo(
    () => templates.find((template) => template.id === activeTemplateId) || null,
    [activeTemplateId, templates]
  );

  const refresh = useCallback(
    async (preferredTemplateId?: string) => {
      const [nextOverview, nextTemplates] = await Promise.all([
        window.electronAPI.reportTemplates.getOverview(),
        window.electronAPI.reportTemplates.list(),
      ]);
      setOverview(nextOverview);
      setTemplates(nextTemplates);
      setActiveTemplateId(preferredTemplateId || activeTemplateId || nextTemplates[0]?.id || '');
    },
    [activeTemplateId]
  );

  useEffect(() => {
    void refresh().catch((error) => setStatus(error instanceof Error ? error.message : String(error)));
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

  const uploadTemplate = () =>
    runAction(async () => {
      const paths = await window.electronAPI.selectFiles();
      if (paths.length === 0) return;
      let lastTemplate: ReportTemplate | null = null;
      for (const filePath of paths) {
        lastTemplate = await window.electronAPI.reportTemplates.importTemplate({
          filePath,
          name: filePath.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, ''),
          description: '客户上传模板，可使用 {{executiveSummary}}、{{riskFocus}}、{{actionItems}} 等占位符。',
          kind: 'custom',
          tags: ['upload', 'customer'],
        });
      }
      await refresh(lastTemplate?.id);
      setStatus(`已上传 ${paths.length} 个模板。`);
    });

  const generate = (formats: ReportExportFormat[]) =>
    runAction(async () => {
      if (!activeTemplate) throw new Error('请先选择模板');
      let parsedData: Record<string, unknown>;
      try {
        parsedData = JSON.parse(mockData) as Record<string, unknown>;
      } catch {
        throw new Error('Mock 数据不是合法 JSON，请检查逗号和引号。');
      }
      const result = await window.electronAPI.reportTemplates.generate({
        templateId: activeTemplate.id,
        title: `${activeTemplate.name}-${parsedData.reportPeriod || '报告'}`,
        data: parsedData,
        outputFormats: formats,
      });
      setArtifacts(result.artifacts);
      await refresh(activeTemplate.id);
      setStatus(`生成完成：${result.artifacts.map((item) => item.name).join('、')}`);
    });

  const reseedBuiltins = () =>
    runAction(async () => {
      await window.electronAPI.reportTemplates.seedBuiltins();
      await refresh(activeTemplateId);
      setStatus('内置模板已刷新。');
    });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">模板中心</h2>
        <p className="mt-1 text-sm text-text-muted">
          管理报告模板，支持客户上传模板，并稳定导出 Word / PDF / HTML 报告产物。
        </p>
      </div>

      <div className="grid grid-cols-4 gap-3">
        {[
          ['模板总数', overview?.templateCount || 0],
          ['内置模板', overview?.builtinCount || 0],
          ['客户模板', overview?.customCount || 0],
          ['导出产物', overview?.exportCount || 0],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-border-muted bg-surface p-4">
            <div className="text-xs text-text-muted">{label}</div>
            <div className="mt-1 text-2xl font-semibold text-text-primary">{value}</div>
          </div>
        ))}
      </div>

      {status && <div className="rounded-lg bg-accent-muted px-3 py-2 text-xs">{status}</div>}

      <SettingsContentSection
        title="模板资产"
        description="内置模板覆盖周报、日报、故障复盘、应急简报、风险趋势、容量评审、变更复核和知识库巡检。客户也可以上传自己的模板。"
      >
        <div className="flex flex-wrap gap-2">
          <button
            className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy}
            onClick={uploadTemplate}
          >
            <Upload className="h-4 w-4" /> 上传模板
          </button>
          <button
            className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
            disabled={busy}
            onClick={reseedBuiltins}
          >
            <RefreshCw className="h-4 w-4" /> 刷新内置模板
          </button>
        </div>

        <div className="grid gap-3">
          {templates.map((template) => (
            <button
              key={template.id}
              className={`rounded-xl border p-4 text-left transition-colors ${
                template.id === activeTemplateId
                  ? 'border-accent bg-accent/5'
                  : 'border-border-muted bg-surface hover:bg-surface-hover'
              }`}
              onClick={() => setActiveTemplateId(template.id)}
            >
              <div className="flex items-start gap-3">
                <FileText className="mt-0.5 h-4 w-4 text-accent" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{template.name}</span>
                    <span className="rounded-full bg-background-secondary px-2 py-0.5 text-[10px] text-text-muted">
                      {getTemplateBadge(template)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-text-muted">{template.description}</p>
                  <p className="mt-2 text-[10px] text-text-muted">
                    类型：{template.kind} · 格式：{template.templateFormat} · 占位符：
                    {template.placeholders.length ? template.placeholders.join(', ') : '无'}
                  </p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="生成与导出"
        description="这里用 mock 数据模拟模型生成后的结构化内容。后续接入知识库和模型时，只需要把模型输出写成同样的 JSON。"
      >
        <textarea
          className="h-72 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs leading-5"
          value={mockData}
          onChange={(event) => setMockData(event.target.value)}
          spellCheck={false}
        />
        <div className="flex flex-wrap gap-2">
          <button
            className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy || !activeTemplate}
            onClick={() => generate(['docx', 'pdf'])}
          >
            <FileDown className="h-4 w-4" /> 生成 Word + PDF
          </button>
          <button
            className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
            disabled={busy || !activeTemplate}
            onClick={() => generate(['html'])}
          >
            生成 HTML
          </button>
        </div>

        {artifacts.length > 0 && (
          <div className="space-y-2">
            {artifacts.map((artifact) => (
              <div
                key={artifact.path}
                className="flex items-center gap-3 rounded-xl border border-border-muted bg-surface p-3"
              >
                <FileDown className="h-4 w-4 text-accent" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{artifact.name}</div>
                  <div className="mt-1 text-xs text-text-muted">
                    {artifact.format.toUpperCase()} · {formatFileSize(artifact.size)}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] text-text-muted">
                    {artifact.path}
                  </div>
                </div>
                <button
                  className="rounded-lg border border-border px-3 py-1.5 text-xs"
                  onClick={() => window.electronAPI.showItemInFolder(artifact.path)}
                >
                  打开位置
                </button>
              </div>
            ))}
          </div>
        )}
      </SettingsContentSection>
    </div>
  );
}
