import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';
import type {
  AlertEvent,
  AlertIngestInput,
  AlertRule,
  AlertSeverity,
} from '../../shared/enterprise-types';

interface AlertState {
  events: AlertEvent[];
  rules: AlertRule[];
}

interface AlertWorkflowServiceOptions {
  storageRoot?: string;
  executeWorkflow?: (event: AlertEvent, rule: AlertRule, prompt: string) => Promise<string>;
  now?: () => number;
}

const SEVERITY_SCORE: Record<AlertSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export class AlertWorkflowService {
  private readonly statePath: string;
  private readonly executeWorkflow?: AlertWorkflowServiceOptions['executeWorkflow'];
  private readonly now: () => number;

  constructor(options: AlertWorkflowServiceOptions = {}) {
    const root = path.resolve(
      options.storageRoot || path.join(app.getPath('userData'), 'enterprise-alerts')
    );
    fs.mkdirSync(root, { recursive: true });
    this.statePath = path.join(root, 'alert-workflows.json');
    this.executeWorkflow = options.executeWorkflow;
    this.now = options.now || (() => Date.now());
    if (!fs.existsSync(this.statePath)) this.writeState({ events: [], rules: [] });
  }

  listEvents(): AlertEvent[] {
    return this.readState().events.sort((a, b) => b.createdAt - a.createdAt);
  }

  listRules(): AlertRule[] {
    return this.readState().rules.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  saveRule(input: Omit<AlertRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): AlertRule {
    const state = this.readState();
    const timestamp = this.now();
    const existing = input.id ? state.rules.find((item) => item.id === input.id) : undefined;
    const rule: AlertRule = {
      ...input,
      id: existing?.id || crypto.randomUUID(),
      createdAt: existing?.createdAt || timestamp,
      updatedAt: timestamp,
    };
    const index = state.rules.findIndex((item) => item.id === rule.id);
    if (index >= 0) state.rules[index] = rule;
    else state.rules.push(rule);
    this.writeState(state);
    return rule;
  }

  async ingest(input: AlertIngestInput): Promise<AlertEvent> {
    const state = this.readState();
    const timestamp = this.now();
    const event: AlertEvent = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      severity: input.severity,
      source: input.source.trim(),
      service: input.service.trim(),
      description: input.description.trim(),
      labels: input.labels || {},
      status: 'received',
      matchedRuleIds: [],
      diagnosisSessionIds: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const matched = state.rules.filter((rule) => this.matches(event, rule));
    event.matchedRuleIds = matched.map((rule) => rule.id);
    event.status = matched.length ? 'triggered' : 'received';
    state.events.push(event);
    this.writeState(state);

    for (const rule of matched) {
      if (!this.executeWorkflow) continue;
      const prompt = this.renderPrompt(rule.promptTemplate, event, rule);
      try {
        const sessionId = await this.executeWorkflow(event, rule, prompt);
        event.diagnosisSessionIds.push(sessionId);
      } catch {
        // The event remains triggered and can be retried manually.
      }
    }
    event.updatedAt = this.now();
    this.replaceEvent(event);
    return event;
  }

  async seedDemo(): Promise<{ rules: AlertRule[]; events: AlertEvent[] }> {
    const existingRuleNames = new Set(this.listRules().map((rule) => rule.name));
    const demoRules: Array<Omit<AlertRule, 'id' | 'createdAt' | 'updatedAt'>> = [
      {
        name: '核心服务高优告警自动诊断',
        enabled: true,
        severityAtLeast: 'high',
        serviceContains: '支付',
        promptTemplate:
          '你是企业运维应急诊断专家。请针对以下告警执行多源关联诊断，检索企业知识库中的 SOP 和历史复盘，给出影响判断、最可能根因、验证步骤、止损建议和升级条件，并对引用逐条溯源。\n\n告警：{{title}}\n级别：{{severity}}\n服务：{{service}}\n来源：{{source}}\n详情：{{description}}',
        knowledgeBaseIds: [],
      },
      {
        name: '数据完备性异常自动巡检',
        enabled: true,
        severityAtLeast: 'medium',
        serviceContains: '数据',
        promptTemplate:
          '你是运维数据完备性检查专家。请针对以下数据缺失告警判断影响范围、缺失数据源、日报/周报风险、补采步骤、负责人协同建议和恢复后的校验清单。\n\n告警：{{title}}\n级别：{{severity}}\n服务：{{service}}\n来源：{{source}}\n详情：{{description}}',
        knowledgeBaseIds: [],
      },
      {
        name: '安全风险告警应急研判',
        enabled: true,
        severityAtLeast: 'high',
        serviceContains: '堡垒机',
        promptTemplate:
          '你是安全应急值班专家。请针对以下安全风险告警判断攻击可能性、涉及账号与资产、应急隔离动作、取证清单、升级条件和管理层汇报要点。\n\n告警：{{title}}\n级别：{{severity}}\n服务：{{service}}\n来源：{{source}}\n详情：{{description}}',
        knowledgeBaseIds: [],
      },
    ];

    for (const rule of demoRules) {
      if (!existingRuleNames.has(rule.name)) {
        this.saveRule(rule);
      }
    }
    if (this.listEvents().length === 0) {
      const state = this.readState();
      const timestamp = this.now();
      state.events.push({
        id: crypto.randomUUID(),
        title: '支付核心链路 P95 延迟持续升高',
        severity: 'high',
        source: 'Prometheus',
        service: '支付核心服务',
        description:
          '最近 12 分钟 P95 延迟从 320ms 升至 1260ms，数据库连接池使用率达到 94%，错误率 1.8%。',
        labels: { environment: 'production', region: 'cn-east-1' },
        status: 'received',
        matchedRuleIds: [],
        diagnosisSessionIds: [],
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      this.writeState(state);
    }
    return { rules: this.listRules(), events: this.listEvents() };
  }

  private matches(event: AlertEvent, rule: AlertRule): boolean {
    if (!rule.enabled) return false;
    if (SEVERITY_SCORE[event.severity] < SEVERITY_SCORE[rule.severityAtLeast]) return false;
    if (rule.sourceContains && !event.source.includes(rule.sourceContains)) return false;
    if (rule.serviceContains && !event.service.includes(rule.serviceContains)) return false;
    return true;
  }

  private renderPrompt(template: string, event: AlertEvent, rule: AlertRule): string {
    const values: Record<string, string> = {
      title: event.title,
      severity: event.severity,
      service: event.service,
      source: event.source,
      description: event.description,
      knowledgeBaseIds: rule.knowledgeBaseIds.join(','),
    };
    return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => values[key] || '');
  }

  private replaceEvent(event: AlertEvent): void {
    const state = this.readState();
    const index = state.events.findIndex((item) => item.id === event.id);
    if (index >= 0) state.events[index] = event;
    else state.events.push(event);
    this.writeState(state);
  }

  private readState(): AlertState {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as AlertState;
      return { events: parsed.events || [], rules: parsed.rules || [] };
    } catch {
      return { events: [], rules: [] };
    }
  }

  private writeState(state: AlertState): void {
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
