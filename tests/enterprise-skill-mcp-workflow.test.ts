import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => os.tmpdir(),
    getVersion: () => '0.0.0',
    getAppPath: () => process.cwd(),
  },
  BrowserWindow: {
    getAllWindows: () => [],
  },
}));

import { ReportTemplateService } from '../src/main/enterprise/report-template-service';
import { MCPManager } from '../src/main/mcp/mcp-manager';
import { SkillsManager } from '../src/main/skills/skills-manager';

type TestManagerInternals = {
  clients: Map<string, unknown>;
  tools: Map<string, unknown>;
};

function asTestManager(manager: MCPManager): MCPManager & TestManagerInternals {
  return manager as MCPManager & TestManagerInternals;
}

describe('enterprise skill, template, and MCP workflow', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  function createTemplateService(): ReportTemplateService {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'enterprise-workflow-'));
    roots.push(root);
    return new ReportTemplateService({ storageRoot: root, now: () => 1_781_760_000_000 });
  }

  it('loads the new Chinese business skills as built-in skills', () => {
    const fakeDb = { prepare: vi.fn() };
    const skillsManager = new SkillsManager(fakeDb as never);
    const skillNames = skillsManager.getAllSkills().map((skill) => skill.name);

    expect(skillNames).toEqual(
      expect.arrayContaining([
        'command-duty-intelligence-analyst',
        'multi-source-ops-data-analyst',
        'readiness-briefing-writer',
        'risk-early-warning-analyst',
        'data-completeness-inspector',
      ])
    );
  });

  it('can read and update a skill prompt document', async () => {
    const skillRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-prompt-edit-'));
    roots.push(skillRoot);
    const skillDir = path.join(skillRoot, 'customer-weekly');
    fs.mkdirSync(skillDir, { recursive: true });
    const skillPath = path.join(skillDir, 'SKILL.md');
    fs.writeFileSync(
      skillPath,
      [
        '---',
        'name: customer-weekly',
        'description: 客户周报技能',
        '---',
        '',
        '# 客户周报技能',
        '',
        '请生成客户周报。',
      ].join('\n'),
      'utf8'
    );

    const fakeDb = { prepare: vi.fn() };
    const skillsManager = new SkillsManager(fakeDb as never, {
      getConfiguredGlobalSkillsPath: () => skillRoot,
      watchStorage: false,
    });

    await skillsManager.loadGlobalSkills();
    const promptDoc = await skillsManager.readSkillPrompt('global-customer-weekly');
    expect(promptDoc.content).toContain('请生成客户周报');

    const updated = await skillsManager.updateSkillPrompt(
      'global-customer-weekly',
      promptDoc.content.replace('请生成客户周报。', '请生成客户周报，并导出 Word/PDF。')
    );

    expect(updated.content).toContain('导出 Word/PDF');
    expect(fs.readFileSync(skillPath, 'utf8')).toContain('导出 Word/PDF');
  });

  it('feeds mock MCP data into a skill-oriented template export', async () => {
    const manager = new MCPManager();
    const mockClient = {
      callTool: vi.fn().mockResolvedValue({
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              reportPeriod: '2026-W25',
              service: '支付网关',
              riskFocus: 'P95 延迟超过 800ms，数据库连接池峰值 92%，备用证书轮换漏检。',
              trendInsight: '告警总量下降 11%，但高优先级告警占比从 14% 上升至 21%。',
              actionItems: ['补齐证书巡检', '扩容只读节点', '复核高峰期慢 SQL'],
            }),
          },
        ],
      }),
    };
    const testManager = asTestManager(manager);
    const toolName = 'mcp__Command_Center__get_realtime_ops_snapshot';
    testManager.clients = new Map([['command-center', mockClient]]);
    testManager.tools = new Map([
      [
        toolName,
        {
          name: toolName,
          description: '获取实时运维态势快照',
          inputSchema: { type: 'object', properties: {} },
          serverId: 'command-center',
          serverName: 'Command_Center',
        },
      ],
    ]);

    const mcpResult = (await manager.callTool(toolName, { window: 'last_7d' })) as {
      content: Array<{ type: string; text: string }>;
    };
    const snapshot = JSON.parse(mcpResult.content[0].text) as Record<string, unknown>;
    const actionItems = snapshot.actionItems as string[];

    const service = createTemplateService();
    const result = await service.generateReport({
      templateId: 'builtin-executive-weekly',
      title: 'MCP 数据驱动的管理层周报',
      outputFormats: ['docx', 'pdf'],
      data: {
        reportPeriod: snapshot.reportPeriod,
        organization: '驭马智能体 MCP 演示',
        author: '管理层运维周报技能',
        executiveSummary: `通过 MCP 接入 ${snapshot.service} 实时态势数据，并按管理层运维周报技能生成风险摘要。`,
        riskFocus: snapshot.riskFocus,
        trendInsight: snapshot.trendInsight,
        actionItems: actionItems.map((item, index) => `${index + 1}. ${item}`).join('\n'),
      },
    });

    expect(mockClient.callTool).toHaveBeenCalledWith({
      name: 'get_realtime_ops_snapshot',
      arguments: { window: 'last_7d' },
    });
    expect(result.renderedText).toContain('支付网关');
    expect(result.artifacts.map((artifact) => artifact.format).sort()).toEqual(['docx', 'pdf']);
    for (const artifact of result.artifacts) {
      expect(fs.existsSync(artifact.path)).toBe(true);
      expect(artifact.size).toBeGreaterThan(100);
    }
  });
});
