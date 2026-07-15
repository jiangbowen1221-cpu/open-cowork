import type { SkillApplicationGuide } from '../../renderer/types';

type GuideInput = {
  displayName: string;
  runtimeName?: string;
  description: string;
  category?: string;
  markdown: string;
  configured?: unknown;
};

type MarkdownSection = {
  title: string;
  items: string[];
  paragraphs: string[];
};

const HAS_CHINESE = /[\u3400-\u9fff]/;
const SECTION_MATCHERS = {
  canDo:
    /能帮|能力|功能|用途|适用|capabilit|features?|what it does|overview|purpose|scope|use cases?/i,
  requiredInputs:
    /需要准备|输入|材料|资料|前提|准备工作|data sources?|inputs?|prerequisites?|requirements?|before you|authentication|configuration/i,
  outputs: /交付|输出|成果|报告|结果|outputs?|deliverables?|results?/i,
  steps:
    /使用步骤|步骤\s*\d+|流程|怎么用|操作|快速开始|workflow|steps?\s*\d+|how to use|quick start|getting started|process|setup/i,
  examples: /示例|试试这样问|典型任务|examples?|sample prompts?|commands?/i,
};

function cleanText(value: string): string {
  return value
    .replace(/<!--.*?-->/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_>#|]/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*(?:[-+*]|\d+[.)])\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。；;]+$/, '');
}

function businessText(value: string): string {
  return cleanText(value)
    .replace(/本技能/g, '该能力')
    .replace(/技能/g, '专项能力')
    .replace(/\s*REQUIRED:?\s*/gi, '')
    .trim();
}

function compactChineseTitle(value: string): string {
  let title = cleanText(value)
    .replace(/\s+(?:skill|assistant)$/i, '')
    .trim();
  const pipeParts = title
    .split(/[|｜]/)
    .map((part) => part.trim())
    .filter((part) => HAS_CHINESE.test(part));
  if (pipeParts.length > 1) title = pipeParts.sort((left, right) => right.length - left.length)[0];
  title = title
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[-—–:：]\s*使用说明.*$/, '')
    .trim();
  if (title.length > 32) {
    const parts = title
      .split(/[，。；;:：—–]/)
      .map((part) => part.trim())
      .filter((part) => HAS_CHINESE.test(part));
    title = parts.find((part) => part.length >= 4 && part.length <= 32) || title.slice(0, 32);
  }
  return title;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string')
        .map(cleanText)
        .filter(Boolean)
    : [];
}

function configuredGuide(value: unknown): SkillApplicationGuide | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const item = value as Record<string, unknown>;
  const examples = Array.isArray(item.examples)
    ? item.examples.flatMap((example) => {
        if (!example || typeof example !== 'object') return [];
        const entry = example as Record<string, unknown>;
        return typeof entry.title === 'string' &&
          typeof entry.prompt === 'string' &&
          entry.prompt.trim()
          ? [{ title: entry.title.trim() || '试试这样问', prompt: entry.prompt.trim() }]
          : [];
      })
    : [];
  if (
    typeof item.summary !== 'string' ||
    !item.summary.trim() ||
    typeof item.starterPrompt !== 'string' ||
    !item.starterPrompt.trim() ||
    !Array.isArray(item.canDo) ||
    !Array.isArray(item.requiredInputs) ||
    !Array.isArray(item.outputs) ||
    !Array.isArray(item.steps) ||
    !Array.isArray(item.examples)
  )
    return undefined;
  return {
    summary: item.summary.trim(),
    howToUse: typeof item.howToUse === 'string' ? item.howToUse.trim() : '',
    canDo: strings(item.canDo),
    requiredInputs: strings(item.requiredInputs),
    outputs: strings(item.outputs),
    steps: strings(item.steps),
    examples,
    starterPrompt: item.starterPrompt.trim(),
  };
}

const FIRST_PARTY_PURPOSES: Record<string, string> = {
  'academic-paper': '引导完成论文选题、资料检索、结构设计、正文写作、引文检查和成稿输出',
  'academic-paper-reviewer': '从编辑和同行评审等多个视角审阅论文，给出问题清单、审稿意见和修改路线',
  'academic-pipeline': '组织从研究、写作、完整性检查到复审定稿的学术成果全流程',
  cad: '根据自然语言、图片或图纸创建、修改并校验三维零件和装配体',
  'cad-viewer': '打开三维模型、机器人描述、二维图纸或打印程序并提供可视化审查',
  'deep-research': '围绕研究问题开展资料检索、来源核验、证据综合和研究报告编写',
  docx: '创建、读取、修改和整理 Word 文档，并保留专业排版、批注和修订信息',
  dxf: '根据尺寸和轮廓要求生成、修改并校验二维 DXF 图纸',
  gcode: '把三维网格模型切片为匹配打印机配置的打印程序，并完成静态校验',
  'implicit-cad': '使用隐式几何方法创建、编辑和查看可参数化的三维模型',
  pdf: '读取、创建、拆分、合并和填写 PDF 文档，并检查最终版面',
  pptx: '创建、读取和修改演示文稿，包括模板、版式、备注和页面整理',
  sdf: '创建和校验机器人仿真模型、场景、传感器及物理配置',
  'skill-creator': '把专业流程、知识和工具整理成可复用、可运行的专项能力',
  srdf: '创建和校验机器人运动规划分组、末端执行器和碰撞语义配置',
  'step-parts': '从标准零件目录检索、核对并获取可用于设计的 STEP 模型',
  urdf: '创建和校验机器人连杆、关节、惯量、碰撞体和网格引用描述',
  xlsx: '创建、读取、清洗和分析表格数据，并生成公式、格式和图表',
};

const CATEGORY_LABELS: Record<string, string> = {
  api: '系统接口',
  office: '办公',
  finance: '财务',
  testing: '测试',
  test: '测试',
  'product-management': '产品管理',
  product: '产品管理',
  documents: '文档处理',
  'data-analysis': '数据分析',
  operations: '运营',
  marketing: '市场',
  sales: '销售',
  hr: '人力资源',
  legal: '法律',
  research: '研究',
  development: '开发',
};

function isPredominantlyEnglish(value: string): boolean {
  const englishWords = value.match(/\b[A-Za-z]{3,}\b/g)?.length || 0;
  const chineseCharacters = value.match(/[\u3400-\u9fff]/g)?.length || 0;
  return englishWords >= 8 && englishWords > chineseCharacters;
}

function chineseClauses(value: string): string[] {
  return unique(
    cleanText(value)
      .split(/[，。；;]|\s+-\s+/)
      .filter((part) => HAS_CHINESE.test(part) && !isPredominantlyEnglish(part))
  );
}

function purposeFor(input: GuideInput, name: string): string {
  const predefined = input.runtimeName ? FIRST_PARTY_PURPOSES[input.runtimeName] : undefined;
  if (predefined) return predefined;
  const clauses = chineseClauses(input.description);
  if (clauses.length) return clauses.join('，');
  const category =
    CATEGORY_LABELS[(input.category || '').toLowerCase()] || input.category || '专业业务';
  return `面向${category}场景完成与“${name}”相关的资料处理、分析和结果交付`;
}

function translateEnglishStep(value: string, index: number, name: string): string {
  const text = cleanText(value);
  if (/interview|scope|requirements?|paper type|discipline/i.test(text))
    return '明确任务范围、关键要求和执行方案';
  if (/auth|connect|credential|permission|install|setup|config/i.test(text))
    return '完成必要的账号授权、连接或运行配置';
  if (/collect|load|read|input|source|material|document/i.test(text))
    return `读取并整理${name}任务所需的资料`;
  if (/search|research|literature|discover|screen/i.test(text))
    return '检索并筛选完成任务所需的信息和依据';
  if (/plan|architect|outline|design|scope|interview/i.test(text))
    return '明确任务范围、关键要求和执行方案';
  if (/analy|identify|assess|review|audit|inspect|diagnos|compare/i.test(text))
    return '分析资料并识别需要处理的关键问题';
  if (/draft|write|generate|create|build|implement|construct/i.test(text))
    return '根据分析结果生成本阶段所需内容';
  if (/test|verify|validat|check|quality|compliance/i.test(text))
    return '检查结果的准确性、完整性和合规性';
  if (/format|export|output|deliver|final/i.test(text)) return '整理并输出可直接使用的交付结果';
  return `按照${name}的专业流程完成第${index + 1}个操作环节`;
}

function translateEnglishItem(
  value: string,
  index: number,
  kind: 'capability' | 'input' | 'output' | 'step' | 'example',
  name: string,
  purpose: string
): string {
  const text = cleanText(value);
  if (HAS_CHINESE.test(text) && !isPredominantlyEnglish(text)) return text;
  if (kind === 'step') return translateEnglishStep(text, index, name);
  if (kind === 'input') {
    if (/contract|agreement|license/i.test(text)) return '相关合同、协议或许可材料';
    if (/data|spreadsheet|csv|record|metric/i.test(text)) return '需要处理的原始数据和统计口径';
    if (/document|file|pdf|word|image|drawing/i.test(text)) return '需要处理的原始文件和参考资料';
    if (/account|credential|api|token|connection/i.test(text))
      return '必要的账号连接、授权信息和操作范围';
    return `${name}任务所需的业务背景和原始材料`;
  }
  if (kind === 'output') {
    if (/report|review|assessment|analysis/i.test(text)) return `${name}生成的分析报告或审查结论`;
    if (/file|document|pdf|word|spreadsheet|presentation/i.test(text))
      return `${name}生成的可交付文件`;
    if (/code|script|model|drawing|json|data/i.test(text))
      return `${name}生成的结构化成果和校验结果`;
    return `${name}处理后的专业结果`;
  }
  if (kind === 'example') return `请使用${name}帮我${purpose}。`;
  return purpose;
}

function localizedItems(
  values: string[],
  kind: 'capability' | 'input' | 'output' | 'step' | 'example',
  name: string,
  purpose: string
): string[] {
  return unique(
    values.map((value, index) => translateEnglishItem(value, index, kind, name, purpose))
  );
}

function buildHowToUse(
  explicit: string,
  name: string,
  canDo: string[],
  requiredInputs: string[],
  outputs: string[]
): string {
  if (explicit && HAS_CHINESE.test(explicit) && !isPredominantlyEnglish(explicit))
    return cleanText(explicit);
  const task = canDo[0] || `完成与${name}相关的专业工作`;
  const preparation = requiredInputs.length
    ? `先准备${requiredInputs.slice(0, 3).join('、')}`
    : '先明确业务目标、处理对象、范围和完成标准';
  const delivery =
    outputs[0] && outputs[0] !== `${name}处理后的专业结果`
      ? `，并在任务描述中说明希望获得的${outputs[0]}`
      : '';
  return `当你需要${task}时，${preparation}${delivery}。在下方“任务输入”中写清具体要求，有文件、数据或参考材料时一并添加，确认后点击“开始专项任务”。进入会话后可继续补充信息，系统会始终使用${name}处理这项工作。`;
}

function parseSections(markdown: string): MarkdownSection[] {
  const sections: MarkdownSection[] = [];
  let current: MarkdownSection = { title: '', items: [], paragraphs: [] };
  sections.push(current);
  let inFence = false;

  for (const rawLine of markdown.replace(/^---\r?\n[\s\S]*?\r?\n---/, '').split(/\r?\n/)) {
    if (/^\s*```/.test(rawLine)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = rawLine.match(/^(#{2,4})\s+(.+?)\s*$/);
    if (heading) {
      current = { title: cleanText(heading[2]), items: [], paragraphs: [] };
      sections.push(current);
      continue;
    }
    const listItem = rawLine.match(/^\s*(?:[-+*]|\d+[.)])\s+(.+?)\s*$/);
    if (listItem) {
      const cleaned = cleanText(listItem[1]);
      if (cleaned.length >= 3 && cleaned.length <= 180) current.items.push(cleaned);
      continue;
    }
    const paragraph = cleanText(rawLine);
    if (
      paragraph.length >= 8 &&
      paragraph.length <= 220 &&
      !/^(name|description|category):/i.test(paragraph)
    ) {
      current.paragraphs.push(paragraph);
    }
  }
  return sections;
}

function unique(items: string[], maximum = Number.POSITIVE_INFINITY): string[] {
  return [...new Set(items.map(cleanText).filter((item) => item.length >= 3))].slice(0, maximum);
}

function sectionItems(sections: MarkdownSection[], matcher: RegExp): string[] {
  const matched = sections.filter((section) => matcher.test(section.title));
  return unique(matched.flatMap((section) => section.items));
}

function descriptionClauses(description: string): string[] {
  return unique(
    cleanText(description)
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .split(/[，。；;]|\s+-\s+/)
      .map((part) =>
        part.replace(/^(它|该技能|本技能|这个技能|可以|能够|用于|支持|提供)/, '').trim()
      )
      .filter((part) => part.length >= 4)
  );
}

const titleTranslations: Array<[RegExp, string]> = [
  [/academic.*paper.*review/i, '学术论文评审'],
  [/academic.*pipeline/i, '学术研究全流程'],
  [/academic.*paper/i, '学术论文写作'],
  [/deep.*research/i, '深度研究'],
  [/cad.*viewer/i, '三维模型查看'],
  [/\bcad\b/i, '三维零件设计'],
  [/\bdxf\b/i, '二维图纸生成'],
  [/\bdocx\b/i, 'Word文档处理'],
  [/pdf.*form.*fill|form.*fill.*pdf/i, 'PDF表单填写'],
  [/\bpdf\b/i, 'PDF文档处理'],
  [/\bpptx\b/i, '演示文稿制作'],
  [/\bxlsx\b/i, '表格数据处理'],
  [/imagegen|image generation/i, '图片生成与编辑'],
  [/computer.*use/i, '桌面软件操作'],
  [/youtube.*clipper/i, '视频智能剪辑'],
  [/last.*30.*days/i, '近30天热点研究'],
  [/executive.*ops.*weekly.*report/i, '经营管理周报'],
  [/failure.*postmortem/i, '失败复盘分析'],
  [/incident.*response/i, '事件应急响应'],
  [/skill.*creator/i, '专项能力创建'],
  [/\bgcode\b/i, '3D打印程序生成'],
  [/\bsrdf\b/i, '机器人运动语义配置'],
  [/\burdf\b/i, '机器人模型描述生成'],
  [/\bsdf\b/i, '机器人仿真场景生成'],
  [/contract.*review|review.*contract/i, '合同审查'],
  [/trademark.*appeal/i, '商标驳回复审'],
  [/us.*stock.*analysis/i, '美股分析'],
  [/stock.*analysis/i, '股票分析'],
  [/software.*licen[sc]e/i, '软件许可证审计'],
  [/email.*best.*practice/i, '邮件系统开发规范'],
  [/legal.*doc/i, '法律文档自动化'],
  [/audit.*case.*rag/i, '审计案例检索分析'],
  [/relational.*permission/i, '关系权限分析'],
  [/incident.*pcn|pcn.*incident/i, '英国PCN事故处理'],
  [/crypto.*payment/i, '加密货币支付'],
  [/quickbooks/i, 'QuickBooks财务管理'],
  [/investment.*partner|vc.*workflow|village global|vc.*自动化|投资合伙人/i, 'VC投资工作流'],
  [/prediction.*market|moltguess/i, '预测市场分析'],
  [/ipo.*alert/i, '新股上市提醒'],
  [/nft|mintgarden/i, '数字藏品分析'],
  [/robotics|ros2|peaq/i, '机器人链上集成'],
  [/signnow/i, 'SignNow电子签名'],
  [/firmenbuch/i, '奥地利企业注册查询'],
  [/tushare/i, 'Tushare金融数据分析'],
];

const FIRST_PARTY_NAMES: Record<string, string> = {
  'academic-paper': '学术论文写作',
  'academic-paper-reviewer': '学术论文评审',
  'academic-pipeline': '学术研究全流程',
  cad: '三维零件设计',
  'cad-viewer': '三维模型查看',
  'deep-research': '深度研究',
  docx: 'Word文档处理',
  dxf: '二维图纸生成',
  gcode: '3D打印程序生成',
  'implicit-cad': '隐式三维建模',
  pdf: 'PDF文档处理',
  pptx: '演示文稿制作',
  sdf: '机器人仿真场景生成',
  'skill-creator': '专项能力创建',
  srdf: '机器人运动语义配置',
  'step-parts': '标准三维零件检索',
  urdf: '机器人模型描述生成',
  xlsx: '表格数据处理',
};

function translatedTitle(...values: Array<string | undefined>): string | undefined {
  const source = values.filter(Boolean).join(' ');
  for (const [matcher, title] of titleTranslations) if (matcher.test(source)) return title;
  return undefined;
}

function titleFromDescription(description: string): string | undefined {
  const text = cleanText(description).replace(/^["'“”]+|["'“”]+$/g, '');
  const review = text.match(/对(.{2,16}?)进行(.{2,12}?)(?:，|。|并|$)/);
  if (review) {
    const target = review[1].replace(/条款$/, '');
    return cleanText(`${target}${review[2]}`);
  }

  const suffixes = [
    ...text.matchAll(
      /([^，。；]{2,32}?)(?:技能|工具|系统|引擎|框架|指南|方案|工作流|组件|模板|服务)/g
    ),
  ];
  for (const match of suffixes.reverse()) {
    let candidate = match[1]
      .replace(/^.*?(?:基于|来自|通过|使用)/, '')
      .replace(/^.*?的/, '')
      .replace(/^(专业|智能|自动化的)/, '')
      .trim();
    const chineseStart = candidate.search(/[\u3400-\u9fff]/);
    if (chineseStart > 0 && chineseStart < candidate.length - 1)
      candidate = candidate.slice(chineseStart);
    if (HAS_CHINESE.test(candidate) && candidate.length >= 3 && candidate.length <= 24)
      return candidate;
  }

  const firstClause = descriptionClauses(text)[0];
  if (!firstClause) return undefined;
  const action = firstClause.match(/(?:用于|支持|提供|实现|完成|自动)(.{3,18})/);
  if (action?.[1]) return action[1];
  return firstClause.length <= 18 ? firstClause : firstClause.slice(0, 18);
}

export function buildSkillBusinessName(
  input: Pick<GuideInput, 'displayName' | 'runtimeName' | 'description' | 'markdown'>
): string {
  const configured = compactChineseTitle(input.displayName);
  if (configured && HAS_CHINESE.test(configured)) return configured;
  const firstPartyName = input.runtimeName ? FIRST_PARTY_NAMES[input.runtimeName] : undefined;
  if (firstPartyName) return firstPartyName;
  const markdownTitle = compactChineseTitle(input.markdown.match(/^#\s+(.+?)\s*$/m)?.[1] || '');
  if (markdownTitle && HAS_CHINESE.test(markdownTitle)) return markdownTitle;

  const translation = translatedTitle(
    markdownTitle,
    configured,
    input.runtimeName,
    input.description
  );
  const fromDescription = titleFromDescription(input.description);
  if (translation === '合同审查' && /风险/.test(input.description)) return '合同风险审查';
  return (
    translation ||
    (fromDescription && HAS_CHINESE.test(fromDescription) ? fromDescription : undefined) ||
    '未命名专项能力'
  );
}

export function buildSkillApplicationGuide(input: GuideInput): SkillApplicationGuide {
  const explicit = configuredGuide(input.configured);
  const name = input.displayName;
  const purpose = purposeFor(input, name);
  if (explicit) {
    const configuredValues = [
      explicit.summary,
      explicit.howToUse,
      explicit.starterPrompt,
      ...explicit.canDo,
      ...explicit.requiredInputs,
      ...explicit.outputs,
      ...explicit.steps,
      ...explicit.examples.flatMap((example) => [example.title, example.prompt]),
    ];
    if (explicit.howToUse && configuredValues.every((value) => !isPredominantlyEnglish(value))) {
      return explicit;
    }
    const canDo = localizedItems(explicit.canDo, 'capability', name, purpose);
    const requiredInputs = localizedItems(explicit.requiredInputs, 'input', name, purpose);
    const outputs = localizedItems(explicit.outputs, 'output', name, purpose);
    const steps = localizedItems(explicit.steps, 'step', name, purpose);
    const examplePrompts = localizedItems(
      explicit.examples.map((example) => example.prompt),
      'example',
      name,
      purpose
    );
    const examples = explicit.examples.map((example, index) => ({
      title:
        HAS_CHINESE.test(example.title) && !isPredominantlyEnglish(example.title)
          ? cleanText(example.title)
          : `示例 ${index + 1}`,
      prompt: examplePrompts[index] || `请使用${name}帮我${purpose}。`,
    }));
    const summary =
      HAS_CHINESE.test(explicit.summary) && !isPredominantlyEnglish(explicit.summary)
        ? cleanText(explicit.summary)
        : `${name}：${purpose}`;
    return {
      summary,
      howToUse: buildHowToUse(explicit.howToUse, name, canDo, requiredInputs, outputs),
      canDo: canDo.length ? canDo : [purpose],
      requiredInputs,
      outputs,
      steps,
      examples,
      starterPrompt:
        HAS_CHINESE.test(explicit.starterPrompt) && !isPredominantlyEnglish(explicit.starterPrompt)
          ? cleanText(explicit.starterPrompt)
          : `请说明你想用${name}完成的具体任务、业务背景、相关资料和期望结果。`,
    };
  }

  const sections = parseSections(input.markdown);
  const documentedCapabilities = sectionItems(sections, SECTION_MATCHERS.canDo)
    .map(businessText)
    .filter(Boolean);
  const rawCanDo =
    documentedCapabilities.length > 0
      ? documentedCapabilities
      : descriptionClauses(input.description).map(businessText);
  const canDo = localizedItems(rawCanDo, 'capability', name, purpose);
  const requiredInputs = localizedItems(
    sectionItems(sections, SECTION_MATCHERS.requiredInputs).map(businessText).filter(Boolean),
    'input',
    name,
    purpose
  );
  const outputs = localizedItems(
    sectionItems(sections, SECTION_MATCHERS.outputs).map(businessText).filter(Boolean),
    'output',
    name,
    purpose
  );
  const steps = localizedItems(
    sectionItems(sections, SECTION_MATCHERS.steps).map(businessText).filter(Boolean),
    'step',
    name,
    purpose
  );
  const rawExamples = sectionItems(sections, SECTION_MATCHERS.examples)
    .map(businessText)
    .filter(Boolean);
  const examples = localizedItems(rawExamples, 'example', name, purpose);
  const description = businessText(input.description);
  const summary =
    HAS_CHINESE.test(description) && !isPredominantlyEnglish(description)
      ? `${name}：${description}`
      : `${name}：${purpose}`;

  return {
    summary,
    howToUse: buildHowToUse('', name, canDo.length ? canDo : [purpose], requiredInputs, outputs),
    canDo: canDo.length ? canDo : [purpose],
    requiredInputs,
    outputs,
    steps,
    examples: examples.map((prompt, index) => ({ title: `示例 ${index + 1}`, prompt })),
    starterPrompt:
      requiredInputs.length > 0
        ? `请描述要用“${name}”完成的任务，并提供：${requiredInputs.join('、')}。`
        : `请描述要用“${name}”完成的具体任务。`,
  };
}
