import { useState } from 'react';
import { CheckCircle2, ClipboardList, Copy, FileJson, FolderOpen, ShieldAlert } from 'lucide-react';
import { SettingsContentSection } from './shared';

const DEMO_PROMPT = `使用“西安爱生作战计划JSON生成”技能。

请基于我上传的作战文书、装备池、情报态势材料，生成 aisheng-operational-json/v1 格式的作战计划 JSON。

要求：
1. 输出 operation_plan、operation_tasks、task_templates 三类结果；
2. 严格按 Schema 生成，不要编造没有依据的字段；
3. 缺失的信息写入 missing_fields；
4. 最后输出 validation_report，说明哪些字段完整、哪些字段需要人工确认；
5. 当前只生成可审查 JSON 草案，不要调用外部系统下发。`;

const DEMO_INPUT = `演示输入可以这样说：

作战文书：对某区域执行持续监视任务，重点关注目标A周边活动，高度范围 200-1000 米。
情报态势：目标A为不明属性设施目标，威胁等级中，坐标未提供。
装备池：M350-002，无人机，最大速度 83km/h，续航 55min，作战半径 8km，可挂载轻型侦察载荷。`;

export function SettingsAishengDecision() {
  const [copied, setCopied] = useState(false);

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(DEMO_PROMPT);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-accent/20 bg-accent/5 p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-accent/10 p-2 text-accent">
            <ClipboardList className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-text-primary">西安爱生智能决策专板</h2>
            <p className="mt-2 text-sm leading-6 text-text-secondary">
              这个入口用于演示“作战文书、装备池、情报态势 → 可校验作战计划 JSON”的流程。
              现在已经内置生成规则、Schema、样例和提示词，适合现场给客户演示第一版能力。
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-3 md:grid-cols-3">
        {[
          { title: '已内置技能', desc: '西安爱生作战计划JSON生成', Icon: CheckCircle2 },
          { title: '已固化规则', desc: '字段映射、缺失字段、校验报告', Icon: FileJson },
          { title: '可演示路径', desc: '上传资料后直接让模型生成 JSON', Icon: FolderOpen },
        ].map(({ title, desc, Icon }) => (
          <div key={title} className="rounded-xl border border-border-muted bg-surface p-4">
            <Icon className="h-5 w-5 text-accent" />
            <div className="mt-3 text-sm font-semibold text-text-primary">{title}</div>
            <div className="mt-1 text-xs leading-5 text-text-muted">{desc}</div>
          </div>
        ))}
      </div>

      <SettingsContentSection
        title="一、现场怎么演示"
        description="按下面四步走，客户能看懂这不是固定样例，而是根据输入资料生成结构化结果。"
      >
        <ol className="space-y-3 text-sm leading-6 text-text-secondary">
          <li className="rounded-xl border border-border-muted bg-background-secondary p-3">
            <strong>1. 准备材料：</strong>
            选择或拖入作战文书、装备池、情报态势，也可以先用下面的演示输入。
          </li>
          <li className="rounded-xl border border-border-muted bg-background-secondary p-3">
            <strong>2. 复制提示词：</strong>点击“复制演示提示词”，回到首页输入框粘贴。
          </li>
          <li className="rounded-xl border border-border-muted bg-background-secondary p-3">
            <strong>3. 运行生成：</strong>让系统调用“西安爱生作战计划JSON生成”技能，输出标准 JSON。
          </li>
          <li className="rounded-xl border border-border-muted bg-background-secondary p-3">
            <strong>4. 讲解结果：</strong>重点看 operation_plan、operation_tasks、task_templates、
            missing_fields、validation_report。
          </li>
        </ol>
      </SettingsContentSection>

      <SettingsContentSection
        title="二、演示提示词"
        description="这段话可以直接复制到首页对话框使用。"
      >
        <div className="rounded-xl border border-border-muted bg-background p-4">
          <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-6 text-text-secondary">
            {DEMO_PROMPT}
          </pre>
          <button
            type="button"
            onClick={copyPrompt}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-white hover:bg-accent-hover"
          >
            <Copy className="h-4 w-4" />
            {copied ? '已复制' : '复制演示提示词'}
          </button>
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="三、没有真实资料时怎么演"
        description="如果现场暂时不上传文件，可以把下面这段演示输入和提示词一起发给模型。"
      >
        <pre className="rounded-xl border border-border-muted bg-background-secondary p-4 whitespace-pre-wrap break-words font-mono text-xs leading-6 text-text-secondary">
          {DEMO_INPUT}
        </pre>
      </SettingsContentSection>

      <SettingsContentSection
        title="四、客户应该看到什么效果"
        description="输出不是一篇普通说明文，而是一份后续系统可读取、可校验、可人工补全的 JSON。"
      >
        <div className="grid gap-3 md:grid-cols-2">
          {[
            ['operation_plan', '作战名称、阶段、区域、目标、环境等计划表结构'],
            ['operation_tasks', '任务基本信息、空域、目标区、装备需求和装备分配'],
            ['task_templates', '区域侦察、点侦察、线段侦察等任务模板'],
            ['missing_fields', '把坐标、时间、通信主题等缺失项单独列出'],
            ['validation_report', '说明哪些字段通过、哪些字段需要人工确认'],
            ['source_summary', '说明输出依据来自哪些文书、情报、装备池'],
          ].map(([name, desc]) => (
            <div key={name} className="rounded-xl border border-border-muted bg-surface p-4">
              <div className="font-mono text-sm font-semibold text-text-primary">{name}</div>
              <div className="mt-1 text-xs leading-5 text-text-muted">{desc}</div>
            </div>
          ))}
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="五、当前边界"
        description="这里我把真实边界也放在界面上，避免演示时讲过头。"
      >
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm leading-6 text-text-secondary">
          <div className="mb-2 flex items-center gap-2 font-semibold text-text-primary">
            <ShieldAlert className="h-4 w-4 text-warning" />
            第一版只生成“可审查 JSON 草案”
          </div>
          目前不会自动向天驭系统、MQTT 或 UDP 设备下发。后续如果要真实对接，可在 validation_report
          通过后，再增加“人工确认后推送”的接口层。
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="六、内置文件位置"
        description="这些文件会随安装包一起带上，客户不需要自己找 GitHub。"
      >
        <div className="space-y-2 font-mono text-xs text-text-secondary">
          {[
            '.claude/skills/aisheng-operational-plan-json/SKILL.md',
            '.claude/skills/aisheng-operational-plan-json/references/json-generation-rules.md',
            '.claude/skills/aisheng-operational-plan-json/schemas/aisheng-operational-output.schema.json',
            '.claude/skills/aisheng-operational-plan-json/examples/sample-output.json',
          ].map((path) => (
            <div
              key={path}
              className="rounded-lg border border-border-muted bg-background px-3 py-2"
            >
              {path}
            </div>
          ))}
        </div>
      </SettingsContentSection>
    </div>
  );
}
