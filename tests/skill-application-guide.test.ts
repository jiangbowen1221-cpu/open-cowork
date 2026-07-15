import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectSkillDirectory } from '../src/main/skills/skill-inspector';
import { getBusinessSkillName, localizeBusinessSkillText } from '../src/shared/skill-business';

const roots: string[] = [];

function createSkill(
  skillMarkdown: string,
  manifest?: Record<string, unknown>,
  directoryName = 'business-report'
): string {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-guide-'));
  roots.push(parent);
  const root = path.join(parent, directoryName);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'SKILL.md'), skillMarkdown);
  if (manifest) fs.writeFileSync(path.join(root, 'skill.json'), JSON.stringify(manifest));
  return root;
}

afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('skill application guide', () => {
  it('does not duplicate a brand name already contained in the Chinese application name', () => {
    const skill = {
      name: 'signnow-esignature',
      displayName: 'SignNow',
      applicationDisplayName: 'SignNow电子签名',
    };
    expect(localizeBusinessSkillText('SignNow电子签名可以发送和管理文档', skill)).toBe(
      'SignNow电子签名可以发送和管理文档'
    );
  });

  it('does not leave a duplicated capability suffix after replacing a foreign brand name', () => {
    const skill = {
      name: 'signnow-esignature',
      displayName: 'SignNow',
      applicationDisplayName: '安全高效的电子签名管家',
    };
    expect(localizeBusinessSkillText('基于SignNow电子签名专项能力', skill)).toBe(
      '基于安全高效的电子签名管家专项能力'
    );
  });

  it('uses an explicitly configured business guide', () => {
    const guide = {
      summary: '把经营数据整理成管理层可直接阅读的周报。',
      howToUse: '上传本周经营数据，说明汇报对象和关注重点，再启动任务生成周报。',
      canDo: ['归纳关键经营变化'],
      requiredInputs: ['本周经营数据'],
      outputs: ['管理层周报'],
      steps: ['上传数据', '确认口径', '生成周报'],
      examples: [{ title: '生成周报', prompt: '请根据附件生成本周经营周报。' }],
      starterPrompt: '请说明报告周期、阅读对象和重点关注事项。',
    };
    const root = createSkill(
      '---\nname: business-report\ndescription: Create a business report.\n---\n# 使用说明',
      { displayName: '经营周报', category: '办公', applicationGuide: guide }
    );

    expect(inspectSkillDirectory(root, 'global').applicationGuide).toEqual(guide);
  });

  it('gives every runnable bundled skill a non-empty business guide', () => {
    const skillsRoot = path.resolve(process.cwd(), '.claude/skills');
    const runnable = fs
      .readdirSync(skillsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => inspectSkillDirectory(path.join(skillsRoot, entry.name), 'builtin'))
      .filter((skill) => skill.runtimeStatus === 'ready');
    expect(runnable.length).toBeGreaterThan(300);
    const invalidBusinessNames: string[] = [];
    for (const skill of runnable) {
      const businessName = getBusinessSkillName(skill);
      if (
        !/[\u3400-\u9fff]/.test(businessName) ||
        businessName === '未命名专项能力' ||
        businessName.length > 40
      ) {
        invalidBusinessNames.push(`${skill.runtimeName}: ${businessName}`);
      }
      expect(skill.applicationGuide.summary, skill.runtimeName).toBeTruthy();
      expect(skill.applicationGuide.canDo.length, skill.runtimeName).toBeGreaterThan(0);
      expect(skill.applicationGuide.howToUse, skill.runtimeName).toMatch(/[\u3400-\u9fff]/);
      expect(skill.applicationGuide.starterPrompt, skill.runtimeName).toBeTruthy();
    }
    expect(invalidBusinessNames).toEqual([]);
  });

  it('gives a skill without documented steps a concrete Chinese how-to-use guide', () => {
    const root = createSkill(
      [
        '---',
        'name: registry-lookup',
        'description: 查询奥地利企业注册信息和变更记录。',
        '---',
        '# Firmenbuch Lookup',
        '## Capabilities',
        '- 查询企业注册信息',
      ].join('\n'),
      { category: '法律' },
      'registry-lookup'
    );

    const guide = inspectSkillDirectory(root, 'global').applicationGuide;
    expect(guide.steps).toEqual([]);
    expect(guide.howToUse).toContain('查询企业注册信息');
    expect(guide.howToUse).toContain('任务输入');
    expect(guide.howToUse).toContain('开始专项任务');
  });

  it('uses CocoLoop Chinese source metadata for customer-facing names', () => {
    const root = createSkill(
      [
        '---',
        'name: cocoloop-api-10229',
        'description: Access Pipedrive API with managed OAuth authentication.',
        '---',
        '# Pipedrive',
        '## Quick Start',
        '- Create a connection and list open sales deals.',
      ].join('\n'),
      { category: 'API' },
      'cocoloop-api-10229'
    );
    fs.writeFileSync(
      path.join(root, 'COCOLOOP_SOURCE.json'),
      JSON.stringify({
        title: 'Pipedrive',
        subtitle: 'Pipedrive CRM 智能集成',
        description: '连接销售系统，管理交易、联系人、组织和活动流水线。',
        category: 'API',
      })
    );

    const skill = inspectSkillDirectory(root, 'builtin');
    expect(skill.applicationDisplayName).toBe('Pipedrive CRM 智能集成');
    expect(skill.applicationGuide.summary).toContain('管理交易、联系人、组织和活动流水线');
  });

  it('does not expose long English instructions in any bundled customer guide', () => {
    const skillsRoot = path.resolve(process.cwd(), '.claude/skills');
    const isPredominantlyEnglish = (value: string) => {
      const englishWords = value.match(/\b[A-Za-z]{3,}\b/g)?.length || 0;
      const chineseCharacters = value.match(/[\u3400-\u9fff]/g)?.length || 0;
      return englishWords >= 8 && englishWords > chineseCharacters;
    };
    const leaked: string[] = [];
    const runnable = fs
      .readdirSync(skillsRoot, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && fs.existsSync(path.join(skillsRoot, entry.name, 'SKILL.md'))
      )
      .map((entry) => inspectSkillDirectory(path.join(skillsRoot, entry.name), 'builtin'))
      .filter((skill) => skill.runtimeStatus === 'ready');

    for (const skill of runnable) {
      const guide = skill.applicationGuide;
      const values = [
        guide.summary,
        guide.howToUse,
        ...guide.canDo,
        ...guide.requiredInputs,
        ...guide.outputs,
        ...guide.steps,
        ...guide.examples.flatMap((example) => [example.title, example.prompt]),
      ];
      if (values.some(isPredominantlyEnglish)) leaked.push(skill.runtimeName);
    }
    expect(leaked).toEqual([]);
  });

  it('uses only the examples present in SKILL.md instead of padding to three', () => {
    const root = createSkill(
      [
        '---',
        'name: business-report',
        'description: Analyze uploaded business data and create a concise report.',
        '---',
        '# 经营分析报告',
        '## Examples',
        '- 请分析附件中的经营数据并找出主要变化。',
      ].join('\n'),
      { displayName: '经营分析报告', category: '财务' }
    );

    const guide = inspectSkillDirectory(root, 'global').applicationGuide;
    expect(inspectSkillDirectory(root, 'global').displayName).toBe('经营分析报告');
    expect(guide.summary).toContain('经营分析报告');
    expect(guide.canDo.length).toBeGreaterThan(0);
    expect(guide.requiredInputs).toEqual([]);
    expect(guide.outputs).toEqual([]);
    expect(guide.steps).toEqual([]);
    expect(guide.examples).toHaveLength(1);
    expect(guide.examples[0].prompt).toContain('经营数据');
    expect(guide.starterPrompt).toBeTruthy();
  });

  it('keeps the exact number of documented steps, including zero, one, and ten', () => {
    const counts = [0, 1, 10];
    for (const count of counts) {
      const name = `documented-workflow-${count}`;
      const workflow =
        count === 0
          ? ''
          : [
              '## Workflow',
              ...Array.from(
                { length: count },
                (_, index) => `${index + 1}. 执行真实步骤${index + 1}`
              ),
            ].join('\n');
      const root = createSkill(
        [
          '---',
          `name: ${name}`,
          `description: 用于验证${count}步真实流程。`,
          '---',
          `# 真实流程${count}`,
          workflow,
        ].join('\n'),
        { category: '测试' },
        name
      );
      const guide = inspectSkillDirectory(root, 'global').applicationGuide;
      expect(guide.steps, name).toEqual(
        Array.from({ length: count }, (_, index) => `执行真实步骤${index + 1}`)
      );
    }
  });

  it('does not invent inputs, outputs, or capabilities that are absent from SKILL.md', () => {
    const root = createSkill(
      [
        '---',
        'name: registry-lookup',
        'description: 查询奥地利企业注册信息和变更记录。',
        '---',
        '# Firmenbuch Lookup',
        '## Capabilities',
        '- 查询企业注册信息',
        '## Examples',
        '- 请查询这家公司的注册记录。',
      ].join('\n'),
      { category: '法律' },
      'registry-lookup'
    );
    const guide = inspectSkillDirectory(root, 'global').applicationGuide;
    expect(guide.canDo).toEqual(['查询企业注册信息']);
    expect(guide.requiredInputs).toEqual([]);
    expect(guide.outputs).toEqual([]);
    expect(guide.steps).toEqual([]);
    expect(guide.examples.map((example) => example.prompt)).toEqual(['请查询这家公司的注册记录']);
  });

  it('does not mix nested output or input bullets into documented workflow steps', () => {
    const root = createSkill(
      [
        '---',
        'name: nested-workflow',
        'description: 按真实流程生成审查报告。',
        '---',
        '# 嵌套流程',
        '## Workflow',
        '1. 读取原始材料',
        '2. 完成规则核对',
        '### Inputs',
        '- 原始材料包',
        '### Outputs',
        '- 审查报告',
      ].join('\n'),
      { category: '测试' },
      'nested-workflow'
    );
    const guide = inspectSkillDirectory(root, 'global').applicationGuide;
    expect(guide.steps).toEqual(['读取原始材料', '完成规则核对']);
    expect(guide.requiredInputs).toEqual(['原始材料包']);
    expect(guide.outputs).toEqual(['审查报告']);
  });

  it('turns an English skill title into a specific Chinese capability name', () => {
    const root = createSkill(
      [
        '---',
        'name: contract-review',
        'description: 对合同条款进行风险审查，识别责任、赔偿、终止和争议解决风险，并生成合同风险清单。',
        '---',
        '# Contract Review Assistant',
        '## Capabilities',
        '- 识别高风险合同条款和缺失条款',
        '- 给出逐条修改建议',
        '## Inputs',
        '- 待审查的合同文件',
        '- 交易背景和风险偏好',
        '## Outputs',
        '- 按风险等级排列的合同风险清单',
        '- 可直接用于谈判的条款修改建议',
        '## Workflow',
        '1. 阅读合同与交易背景',
        '2. 逐条识别风险',
        '3. 输出风险清单和修改建议',
        '## Examples',
        '- 请审查附件中的采购合同，重点检查违约责任和赔偿上限。',
      ].join('\n'),
      { category: '法律' },
      'contract-review'
    );

    const skill = inspectSkillDirectory(root, 'global');
    expect(skill.displayName).toBe('Contract Review Assistant');
    expect(skill.applicationDisplayName).toBe('合同风险审查');
    expect(getBusinessSkillName(skill)).toBe('合同风险审查');
    expect(skill.applicationGuide.canDo.join(' ')).toContain('高风险合同条款');
    expect(skill.applicationGuide.requiredInputs.join(' ')).toContain('待审查的合同文件');
    expect(skill.applicationGuide.outputs.join(' ')).toContain('合同风险清单');
    expect(skill.applicationGuide.steps.join(' ')).toContain('逐条识别风险');
    expect(skill.applicationGuide.examples[0].prompt).toContain('采购合同');
  });

  it('keeps the three first-party academic agents distinct in Chinese', () => {
    const skillsRoot = path.resolve(process.cwd(), '.claude/skills');
    const names = ['academic-paper', 'academic-paper-reviewer', 'academic-pipeline'].map(
      (directory) =>
        inspectSkillDirectory(path.join(skillsRoot, directory), 'builtin').applicationDisplayName
    );
    expect(names).toEqual(['学术论文写作', '学术论文评审', '学术研究全流程']);
  });

  it('keeps capabilities in the same category distinct instead of using category templates', () => {
    const contractRoot = createSkill(
      [
        '---',
        'name: contract-review',
        'description: 审查合同条款风险并生成修改建议。',
        '---',
        '# Contract Review',
        '## 能帮你做什么',
        '- 识别合同中的责任和赔偿风险',
        '## 需要准备',
        '- 待审查合同及交易背景',
        '## 会交付什么',
        '- 合同风险清单和条款修改建议',
      ].join('\n'),
      { category: '法律' },
      'contract-review'
    );
    const trademarkRoot = createSkill(
      [
        '---',
        'name: trademark-appeal',
        'description: 分析商标驳回通知，按照证据链生成商标驳回复审方案。',
        '---',
        '# 商标驳回复审推理引擎',
        '## 能帮你做什么',
        '- 分析引证商标、近似理由和驳回依据',
        '## 需要准备',
        '- 商标驳回通知书和申请信息',
        '## 会交付什么',
        '- 商标驳回复审论证方案和证据清单',
      ].join('\n'),
      { category: '法律' },
      'trademark-appeal'
    );

    const contract = inspectSkillDirectory(contractRoot, 'global');
    const trademark = inspectSkillDirectory(trademarkRoot, 'global');
    expect(getBusinessSkillName(contract)).not.toBe(getBusinessSkillName(trademark));
    expect(getBusinessSkillName(contract)).not.toContain('专项助手');
    expect(getBusinessSkillName(trademark)).not.toContain('专项助手');
    expect(contract.applicationGuide.canDo).not.toEqual(trademark.applicationGuide.canDo);
    expect(contract.applicationGuide.requiredInputs).not.toEqual(
      trademark.applicationGuide.requiredInputs
    );
    expect(contract.applicationGuide.outputs).not.toEqual(trademark.applicationGuide.outputs);
    expect(contract.applicationGuide.examples).toEqual([]);
    expect(trademark.applicationGuide.examples).toEqual([]);
  });

  it('shows diverse Chinese names and guides for bundled legal and finance capabilities', () => {
    const skillsRoot = path.resolve(process.cwd(), '.claude/skills');
    for (const category of ['legal', 'finance']) {
      const skills = fs
        .readdirSync(skillsRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.includes(`-${category}-`))
        .map((entry) => inspectSkillDirectory(path.join(skillsRoot, entry.name), 'builtin'))
        .filter((skill) => skill.runtimeStatus === 'ready')
        .slice(0, 10);
      const names = skills.map(getBusinessSkillName);
      const guideSignatures = skills.map((skill) =>
        JSON.stringify({
          canDo: skill.applicationGuide.canDo,
          requiredInputs: skill.applicationGuide.requiredInputs,
          outputs: skill.applicationGuide.outputs,
          examples: skill.applicationGuide.examples,
        })
      );

      expect(skills).toHaveLength(10);
      expect(
        names.every((name) => /[\u3400-\u9fff]/.test(name)),
        category
      ).toBe(true);
      expect(
        names.every((name) => !name.includes('专项助手')),
        category
      ).toBe(true);
      expect(new Set(names).size, category).toBeGreaterThanOrEqual(8);
      expect(new Set(guideSignatures).size, category).toBeGreaterThanOrEqual(8);
    }
  });
});
