import { useEffect, useState } from 'react';
import { Activity, Play, ShieldAlert } from 'lucide-react';
import type { AlertEvent, AlertRule } from '../../../shared/enterprise-types';
import { SettingsContentSection } from './shared';

const severityStyle: Record<string, string> = {
  critical: 'bg-error text-white',
  high: 'bg-error/15 text-error',
  medium: 'bg-warning/15 text-warning',
  low: 'bg-success/15 text-success',
};

const ALERT_SCENARIOS: Array<{
  label: string;
  input: Parameters<typeof window.electronAPI.alerts.ingest>[0];
}> = [
  {
    label: '模拟支付链路告警',
    input: {
      title: '支付核心链路 P95 延迟持续升高',
      severity: 'high',
      source: 'Prometheus',
      service: '支付核心服务',
      description:
        'P95 延迟达到 1380ms，连接池使用率 96%，请自动关联知识库 SOP 和历史故障进行诊断。',
      labels: { environment: 'production', demo: 'true', scenario: 'payment-latency' },
    },
  },
  {
    label: '模拟数据缺失告警',
    input: {
      title: '日报关键数据源连续两小时未到数',
      severity: 'medium',
      source: 'Data Quality Monitor',
      service: '运维日报数据链路',
      description:
        '告警、工单和监控指标三类输入中，工单明细连续两小时未同步，可能影响日报和周报自动生成。',
      labels: { environment: 'production', demo: 'true', scenario: 'data-completeness' },
    },
  },
  {
    label: '模拟安全风险告警',
    input: {
      title: '堡垒机异常登录失败次数突增',
      severity: 'critical',
      source: 'SIEM',
      service: '统一身份与堡垒机',
      description:
        '同一外部网段 10 分钟内出现 87 次登录失败，涉及 12 个高权限账号，请自动研判风险、隔离建议和升级路径。',
      labels: { environment: 'production', demo: 'true', scenario: 'security-risk' },
    },
  },
];

export function SettingsAlerts() {
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const refresh = async () => {
    const [nextEvents, nextRules] = await Promise.all([
      window.electronAPI.alerts.listEvents(),
      window.electronAPI.alerts.listRules(),
    ]);
    setEvents(nextEvents);
    setRules(nextRules);
  };

  useEffect(() => {
    void refresh().catch((error) => setStatus(String(error)));
  }, []);

  const simulate = async (scenario: (typeof ALERT_SCENARIOS)[number]) => {
    setBusy(true);
    setStatus('');
    try {
      const event = await window.electronAPI.alerts.ingest(scenario.input);
      await refresh();
      setStatus(
        `${scenario.label}已接收，匹配 ${event.matchedRuleIds.length} 条规则，启动 ${event.diagnosisSessionIds.length} 个诊断会话。`
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold">智能应急与告警工作流</h2>
        <p className="mt-1 text-sm text-text-muted">
          告警事件按规则自动触发智能体诊断，并关联企业知识库中的 SOP 与历史复盘。
        </p>
      </div>
      {status && <div className="rounded-lg bg-accent-muted px-3 py-2 text-xs">{status}</div>}

      <SettingsContentSection
        title="演示控制台"
        description="选择不同告警场景，验证事件、规则、知识库和诊断会话的自动闭环。"
      >
        <div className="grid gap-2 md:grid-cols-3">
          {ALERT_SCENARIOS.map((scenario) => (
            <button
              key={scenario.label}
              className="flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm text-white disabled:opacity-50"
              disabled={busy}
              onClick={() => simulate(scenario)}
            >
              <Play className="h-4 w-4" /> {scenario.label}
            </button>
          ))}
        </div>
      </SettingsContentSection>

      <SettingsContentSection title="自动触发规则">
        <div className="space-y-2">
          {rules.map((rule) => (
            <div key={rule.id} className="rounded-xl border border-border-muted bg-surface p-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-accent" />
                <span className="text-sm font-medium">{rule.name}</span>
                <span className="ml-auto text-xs text-success">{rule.enabled ? '已启用' : '已停用'}</span>
              </div>
              <div className="mt-2 text-xs text-text-muted">
                最低级别：{rule.severityAtLeast} · 服务包含：{rule.serviceContains || '任意'}
              </div>
              <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-text-secondary">
                {rule.promptTemplate}
              </p>
            </div>
          ))}
        </div>
      </SettingsContentSection>

      <SettingsContentSection title="最近告警事件">
        <div className="space-y-2">
          {events.map((event) => (
            <div key={event.id} className="rounded-xl border border-border-muted bg-surface p-4">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-accent" />
                <span className="text-sm font-medium">{event.title}</span>
                <span className={`ml-auto rounded px-2 py-0.5 text-[10px] ${severityStyle[event.severity]}`}>
                  {event.severity}
                </span>
              </div>
              <div className="mt-2 text-xs text-text-muted">
                {event.source} · {event.service} · 状态 {event.status}
              </div>
              <p className="mt-2 text-xs leading-5 text-text-secondary">{event.description}</p>
              <div className="mt-2 text-[10px] text-text-muted">
                匹配规则 {event.matchedRuleIds.length} 条 · 诊断会话 {event.diagnosisSessionIds.length} 个
              </div>
            </div>
          ))}
        </div>
      </SettingsContentSection>
    </div>
  );
}
