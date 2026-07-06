import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertWorkflowService } from '../src/main/enterprise/alert-workflow-service';

describe('AlertWorkflowService', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('matches rules and closes the event-to-agent-session loop', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-workflow-'));
    roots.push(root);
    const executeWorkflow = vi.fn().mockResolvedValue('session-1');
    const service = new AlertWorkflowService({ storageRoot: root, executeWorkflow });
    const rule = service.saveRule({
      name: 'payment high severity',
      enabled: true,
      severityAtLeast: 'high',
      serviceContains: '支付',
      promptTemplate: '诊断 {{service}}: {{description}}',
      knowledgeBaseIds: ['kb-1'],
    });
    const event = await service.ingest({
      title: 'P95 high',
      severity: 'critical',
      source: 'Prometheus',
      service: '支付核心服务',
      description: 'P95 1500ms',
    });
    expect(event.status).toBe('triggered');
    expect(event.matchedRuleIds).toEqual([rule.id]);
    expect(event.diagnosisSessionIds).toEqual(['session-1']);
    expect(executeWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({ id: event.id }),
      expect.objectContaining({ id: rule.id }),
      expect.stringContaining('诊断 支付核心服务')
    );
  });

  it('does not trigger below the configured severity', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-workflow-low-'));
    roots.push(root);
    const executeWorkflow = vi.fn();
    const service = new AlertWorkflowService({ storageRoot: root, executeWorkflow });
    service.saveRule({
      name: 'critical only',
      enabled: true,
      severityAtLeast: 'critical',
      promptTemplate: '{{title}}',
      knowledgeBaseIds: [],
    });
    const event = await service.ingest({
      title: 'warning',
      severity: 'medium',
      source: 'monitor',
      service: 'api',
      description: 'minor',
    });
    expect(event.status).toBe('received');
    expect(executeWorkflow).not.toHaveBeenCalled();
  });

  it('seeds multiple default alert scenarios for customer demos', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-workflow-seed-'));
    roots.push(root);
    const service = new AlertWorkflowService({ storageRoot: root });

    const seeded = await service.seedDemo();
    const names = seeded.rules.map((rule) => rule.name);

    expect(names).toContain('核心服务高优告警自动诊断');
    expect(names).toContain('数据完备性异常自动巡检');
    expect(names).toContain('安全风险告警应急研判');
  });
});
