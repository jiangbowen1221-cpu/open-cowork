<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Component } from 'vue';
import { withBase } from 'vitepress';
import {
  PhArrowRight as ArrowRight,
  PhBellRinging as Bell,
  PhBrain as Brain,
  PhBrowser as Browser,
  PhCheckCircle as CheckCircle,
  PhCirclesFour as Circles,
  PhCube as Cube,
  PhDatabase as Database,
  PhDesktop as Desktop,
  PhFileDoc as FileDoc,
  PhFileXls as FileXls,
  PhGlobeHemisphereEast as Globe,
  PhGraph as Graph,
  PhLinkSimple as Link,
  PhMagnifyingGlass as Search,
  PhShieldCheck as Shield,
  PhSparkle as Sparkle,
  PhStack as Stack,
  PhTimer as Timer,
} from '@phosphor-icons/vue';

type CaseStep = {
  label: string;
  title: string;
  note: string;
  src: string;
  position?: string;
};

type TaskCase = {
  id: string;
  group: string;
  title: string;
  summary: string;
  outcome: string;
  deliverables: string[];
  icon: Component;
  steps: CaseStep[];
};

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  warm: boolean;
  phase: number;
  depth: number;
};

type TrailPoint = {
  x: number;
  y: number;
  life: number;
  warm: boolean;
};

const root = ref<HTMLElement | null>(null);
const particleCanvas = ref<HTMLCanvasElement | null>(null);
const activeCaseId = ref('document-report');
const activeSection = ref('top');
const activeCapabilityIndex = ref(2);
const activeStoryStep = ref(-1);
const zoomedStory = ref<{ src: string; alt: string } | null>(null);
const caseMotionKey = ref(0);
const cleanup: Array<() => void> = [];
const pointer = { x: .7, y: .28, active: false, screenX: 0, screenY: 0, speed: 0 };

const shot = {
  home: '/media/real/app-home.png',
  run: '/media/aladdin-report-run-real.png',
  workbench: '/media/aladdin-workbench-real.png',
  skills: '/media/aladdin-skills-real.png',
  models: '/media/aladdin-models-real.png',
  permissions: '/media/real/settings-permissions.png',
  sandbox: '/media/real/settings-sandbox.png',
  mcp: '/media/real/settings-mcp.png',
  knowledge: '/media/real/settings-knowledge.png',
  memory: '/media/real/settings-memory.png',
  alerts: '/media/real/settings-alerts.png',
  schedule: '/media/real/settings-schedule.png',
  remote: '/media/real/settings-remote.png',
  operatingBrief: '/media/generated/operating-brief.png',
  contractReview: '/media/generated/contract-review.png',
  researchVerification: '/media/generated/research-verification.png',
  browserAcceptance: '/media/generated/browser-acceptance.png',
  spreadsheetAudit: '/media/generated/spreadsheet-audit.png',
  skillSop: '/media/generated/skill-sop.png',
  meetingActions: '/media/generated/meeting-actions.png',
  situationBrief: '/media/generated/situation-brief.png',
  automationCenter: '/media/generated/automation-center.png',
  knowledgeMemory: '/media/generated/knowledge-memory.png',
};

const taskCases: TaskCase[] = [
  {
    id: 'document-report', group: '办公交付', title: '多材料经营汇报',
    summary: '读取 Word、PDF、表格和说明材料，统一口径并定位冲突、缺失与待确认项。',
    outcome: '从分散材料直接形成可审阅、可修改、可继续流转的正式汇报。',
    deliverables: ['正式 Word 汇报', '管理层摘要', '问题核验清单'], icon: FileDoc,
    steps: [
      { label: '任务输入', title: '选择工作目录和全部材料', note: '文件、目标和交付要求进入同一任务。', src: shot.home, position: 'center 72%' },
      { label: '持续执行', title: '读取材料并展示处理进度', note: '来源、工具调用和中间判断持续可见。', src: shot.run, position: 'center 30%' },
      { label: '权限核验', title: '高风险动作遵守权限边界', note: '工作区之外的动作不会被静默执行。', src: shot.permissions, position: 'center 48%' },
      { label: '成果交付', title: '经营简报与核验清单同时生成', note: '指标、趋势、管理摘要和正式文件一屏可审阅。', src: shot.operatingBrief, position: 'center top' },
    ],
  },
  {
    id: 'contract-review', group: '办公交付', title: '合同风险审查',
    summary: '对照主合同、补充协议和内部标准，检查责任、付款、授权与终止条件。',
    outcome: '把法务审阅从逐页查找变成带来源、带分级、带修改建议的完整结果。',
    deliverables: ['风险分级报告', '条款修改建议', '谈判要点清单'], icon: Shield,
    steps: [
      { label: '任务输入', title: '导入合同、附件与审查口径', note: '指定材料范围和需要重点关注的条款。', src: shot.home, position: 'center 64%' },
      { label: '知识对照', title: '调用企业知识和标准条款', note: '内部规则与合同原文在同一上下文中核对。', src: shot.knowledge, position: 'center 44%' },
      { label: '逐条审查', title: '保留判断过程和原文证据', note: '每个风险都能回到对应条款。', src: shot.run, position: 'center 42%' },
      { label: '成果交付', title: '风险矩阵与条款修改建议完成', note: '高、中风险逐条回到原文，并附谈判要点。', src: shot.contractReview, position: 'center top' },
    ],
  },
  {
    id: 'meeting-actions', group: '办公交付', title: '会议行动闭环',
    summary: '从会议材料中提取决策、责任人、截止时间、依赖关系和仍未解决的问题。',
    outcome: '会议结束后立即得到可以跟踪的行动清单，并把后续检查变成自动任务。',
    deliverables: ['结构化会议纪要', '责任行动表', '跟踪提醒'], icon: Graph,
    steps: [
      { label: '材料进入', title: '读取转写、议程和背景文件', note: '把口头讨论与已有材料放到一起理解。', src: shot.home, position: 'center 76%' },
      { label: '上下文补全', title: '结合历史约定和项目记忆', note: '避免把已有结论当成新问题重复讨论。', src: shot.memory, position: 'center 42%' },
      { label: '拆解行动', title: '识别决策、责任人和依赖', note: '执行过程与提取依据保持可见。', src: shot.run, position: 'center 48%' },
      { label: '成果交付', title: '行动项进入可持续跟踪结果', note: '责任、截止时间和后续检查形成结构化交付。', src: shot.meetingActions, position: 'center top' },
    ],
  },
  {
    id: 'data-audit', group: '办公交付', title: '表格核对与异常分析',
    summary: '批量处理多份表格，完成字段匹配、差额核对、缺失检查和规则校验。',
    outcome: '不只给出一段分析文字，直接交付可复核的异常明细和处理后的表格。',
    deliverables: ['差异核对表', '异常明细', '可复核结论'], icon: FileXls,
    steps: [
      { label: '批量输入', title: '选择全部表格和核对规则', note: '工作目录限定了文件处理边界。', src: shot.home, position: 'center 72%' },
      { label: '技能执行', title: '调用表格技能处理真实文件', note: '技能把规则、脚本和交付格式组合起来。', src: shot.skills, position: 'center 42%' },
      { label: '过程核对', title: '逐项检查差额和缺失值', note: '处理步骤与中间结论在会话中可追踪。', src: shot.run, position: 'center 34%' },
      { label: '成果交付', title: '差额、缺失与异常明细完成', note: '核对结果、异常热力和复核说明可以直接下载。', src: shot.spreadsheetAudit, position: 'center top' },
    ],
  },
  {
    id: 'market-research', group: '研究核验', title: '市场与竞品研究',
    summary: '组合公开检索、网页阅读和内部资料，区分事实、观点、推断与未知信息。',
    outcome: '形成带来源的研究报告、竞品矩阵和可执行的进入建议。',
    deliverables: ['市场研究报告', '竞品能力矩阵', '进入建议'], icon: Search,
    steps: [
      { label: '定义问题', title: '输入研究范围和关键问题', note: '先明确时间范围、地区和判断口径。', src: shot.home, position: 'center 70%' },
      { label: '工具组合', title: '连接搜索、浏览器与公开数据', note: '不同来源通过 MCP 进入同一任务。', src: shot.mcp, position: 'center 44%' },
      { label: '交叉研判', title: '对比来源并保留引用路径', note: '事实、观点和推断被明确区分。', src: shot.run, position: 'center 40%' },
      { label: '成果交付', title: '研究报告与竞品矩阵完成', note: '事实、推断、待核项和来源索引分层呈现。', src: shot.researchVerification, position: 'center top' },
    ],
  },
  {
    id: 'source-verification', group: '研究核验', title: '来源交叉核验',
    summary: '核对发布时间、来源可信度、相互印证关系以及仍然缺失的关键证据。',
    outcome: '每个重要结论都能回到原始材料，未知信息不会被包装成确定事实。',
    deliverables: ['来源索引', '证据强弱标记', '待核问题表'], icon: CheckCircle,
    steps: [
      { label: '接入来源', title: '把外部工具连接到任务', note: '搜索、网页和数据服务按需组合。', src: shot.mcp, position: 'center 38%' },
      { label: '统一任务', title: '在工作台汇总材料和问题', note: '来源不会散落在多个独立窗口。', src: shot.workbench, position: 'center 44%' },
      { label: '逐项留证', title: '记录读取、判断和引用过程', note: '关键结论对应明确的材料位置。', src: shot.run, position: 'center 53%' },
      { label: '成果交付', title: '证据矩阵与来源索引完成', note: '结论强弱、引用关系和缺失证据一目了然。', src: shot.researchVerification, position: 'center 34%' },
    ],
  },
  {
    id: 'version-compare', group: '研究核验', title: '多版本方案对比',
    summary: '比较合同、制度、方案或数据版本，定位新增、删除、冲突和潜在风险。',
    outcome: '直接得到逐项差异、影响说明和修改建议，不再靠人工来回翻页。',
    deliverables: ['版本差异表', '风险提示', '修改建议'], icon: Stack,
    steps: [
      { label: '版本输入', title: '一次选择全部待比较文件', note: '目标版本和基准版本被明确区分。', src: shot.home, position: 'center 68%' },
      { label: '规则调用', title: '用文档技能统一解析结构', note: '不同格式先被转成可比较的信息。', src: shot.skills, position: 'center 55%' },
      { label: '差异定位', title: '持续展示新增、删除和冲突', note: '每一项差异保留原文位置。', src: shot.run, position: 'center 46%' },
      { label: '成果交付', title: '逐项差异和修改建议完成', note: '新增、删除、冲突及影响被整理为可审阅结果。', src: shot.contractReview, position: 'center 44%' },
    ],
  },
  {
    id: 'situation-brief', group: '研究核验', title: '综合态势简报',
    summary: '汇聚事件、天气、交通、设施状态和处置进展，持续更新风险判断。',
    outcome: '在信息不断变化时，保持一份可回溯、可更新的统一态势与行动清单。',
    deliverables: ['态势简报', '重点风险', '建议行动'], icon: Globe,
    steps: [
      { label: '多源接入', title: '连接公开态势与业务数据', note: '多种来源通过工具连接器统一进入。', src: shot.mcp, position: 'center 52%' },
      { label: '事件触发', title: '告警启动自动诊断流程', note: '符合条件的事件可以主动触发任务。', src: shot.alerts, position: 'center 45%' },
      { label: '动态研判', title: '持续汇总变化和处置进度', note: '任务过程保留版本差异与证据。', src: shot.run, position: 'center 50%' },
      { label: '成果交付', title: '统一态势简报持续更新', note: '关键趋势、风险与建议行动汇聚为一份结果。', src: shot.situationBrief, position: 'center top' },
    ],
  },
  {
    id: 'browser-qa', group: '软件自动化', title: '网站业务流程验收',
    summary: '自动执行网页检索、录入、翻页、下载和状态核对，并保留过程证据。',
    outcome: '把长流程验收变成可复现的执行记录、缺陷清单和复测依据。',
    deliverables: ['验收报告', '过程证据', '缺陷与复测清单'], icon: Browser,
    steps: [
      { label: '流程定义', title: '输入验收步骤和通过条件', note: '任务先明确路径、数据和判定标准。', src: shot.home, position: 'center 74%' },
      { label: '权限确认', title: '关键操作受权限规则约束', note: '提交、下载和外部动作不会静默发生。', src: shot.permissions, position: 'center 52%' },
      { label: '自动执行', title: '操作页面并逐步记录结果', note: '每个关键状态都留在任务执行过程里。', src: shot.run, position: 'center 36%' },
      { label: '成果交付', title: '验收报告、缺陷和证据完成', note: '通过、失败和待复测状态都能回看对应画面。', src: shot.browserAcceptance, position: 'center top' },
    ],
  },
  {
    id: 'desktop-automation', group: '软件自动化', title: '桌面软件自动操作',
    summary: '识别桌面界面，执行点击、输入、等待和结果检查，让 AI 真正操作本地软件。',
    outcome: '把跨软件的重复操作串成一条可观察、可中断、可检查的任务链。',
    deliverables: ['操作结果', '状态记录', '异常反馈'], icon: Desktop,
    steps: [
      { label: '任务发起', title: '在本地工作台描述完整目标', note: '任务上下文保留文件、工具和结果。', src: shot.workbench, position: 'center 55%' },
      { label: '动作授权', title: '按风险级别确认桌面操作', note: '需要确认的动作会明确提示。', src: shot.permissions, position: 'center 62%' },
      { label: '环境隔离', title: '脚本和命令在沙盒中运行', note: '系统操作保持在允许的范围内。', src: shot.sandbox, position: 'center 42%' },
      { label: '成果交付', title: '操作结果与异常状态可核验', note: '每一步动作、截图证据和失败原因集中交付。', src: shot.browserAcceptance, position: 'center 42%' },
    ],
  },
  {
    id: 'scheduled-work', group: '软件自动化', title: '定时报告与例行检查',
    summary: '保存任务要求、工作目录和运行配置，到点自动执行周期报告、巡检与提醒。',
    outcome: '重复工作不再依赖人工记忆，任务按计划运行并留下可继续处理的结果。',
    deliverables: ['周期报告', '巡检记录', '异常提醒'], icon: Timer,
    steps: [
      { label: '计划设置', title: '配置运行时间、频率和任务要求', note: '定时任务保留明确的工作目录。', src: shot.schedule, position: 'center 42%' },
      { label: '材料准备', title: '任务到点读取最新工作文件', note: '每次运行使用当时工作区里的真实资料。', src: shot.home, position: 'center 58%' },
      { label: '自动执行', title: '完整过程进入任务上下文', note: '工具调用、进度和结果持续可见。', src: shot.run, position: 'center 44%' },
      { label: '成果交付', title: '周期报告与异常结果自动沉淀', note: '每次运行留下可下载成果和待确认事项。', src: shot.automationCenter, position: 'center top' },
    ],
  },
  {
    id: 'remote-dispatch', group: '软件自动化', title: '飞书与 Slack 远程调度',
    summary: '从协作平台发起任务，桌面端接收并执行，再把状态和结果回传。',
    outcome: '离开电脑也能安全调度本地工作台，同时保持任务过程和权限边界。',
    deliverables: ['远程任务状态', '执行结果回传', '异常通知'], icon: Link,
    steps: [
      { label: '远程接入', title: '配置飞书或 Slack 机器人', note: '协作平台成为受控的任务入口。', src: shot.remote, position: 'center 45%' },
      { label: '本地接收', title: '桌面工作台承接完整任务', note: '文件和工具仍在本地环境中处理。', src: shot.home, position: 'center 54%' },
      { label: '持续执行', title: '过程与结果在会话中沉淀', note: '远程发起不会丢失任务上下文。', src: shot.run, position: 'center 52%' },
      { label: '成果交付', title: '任务状态、结果和异常安全回传', note: '远程发起也能收到完整执行证据与交付文件。', src: shot.automationCenter, position: 'center 46%' },
    ],
  },
  {
    id: 'skills-sop', group: '组织能力', title: 'Skills 封装组织 SOP',
    summary: '把模板、脚本、规则和验收标准封装为团队可以反复调用的专业技能。',
    outcome: '一次完成的方法不再只属于个人，而是变成可安装、可维护的组织能力。',
    deliverables: ['可安装 Skill', '标准执行流程', '统一交付格式'], icon: Cube,
    steps: [
      { label: '技能管理', title: '安装或管理已有专业技能', note: '技能来源和存储位置清楚可见。', src: shot.skills, position: 'center 46%' },
      { label: '任务调用', title: '在实际任务里选择对应技能', note: '技能与文件、目标一起进入工作台。', src: shot.home, position: 'center 66%' },
      { label: '过程验证', title: '检查技能是否按规则执行', note: '步骤、工具和结果都保留在会话里。', src: shot.run, position: 'center 60%' },
      { label: '成果交付', title: 'SOP 封装为可安装 Skill', note: '规则、模板、脚本和验收标准成为组织资产。', src: shot.skillSop, position: 'center top' },
    ],
  },
  {
    id: 'mcp-orchestration', group: '组织能力', title: 'MCP 外部工具编排',
    summary: '连接浏览器、搜索、天气和业务数据工具，在同一个任务中组合调用。',
    outcome: '智能体从“会回答”扩展到“能连接真实系统并完成跨工具流程”。',
    deliverables: ['工具连接配置', '跨工具工作流', '调用记录'], icon: Circles,
    steps: [
      { label: '工具连接', title: '查看并管理 MCP 服务', note: '每个服务的工具数量和连接状态清晰可见。', src: shot.mcp, position: 'center 46%' },
      { label: '任务选择', title: '把所需工具加入当前任务', note: '工具与材料、目标处于同一上下文。', src: shot.home, position: 'center 48%' },
      { label: '组合执行', title: '按需要连续调用不同工具', note: '调用参数、返回状态和结论保持可查。', src: shot.run, position: 'center 68%' },
      { label: '成果交付', title: '跨工具流程沉淀为标准能力', note: '连接配置、调用链和验证规则可以持续复用。', src: shot.skillSop, position: 'center 36%' },
    ],
  },
  {
    id: 'knowledge-grounding', group: '组织能力', title: '企业知识库与精确溯源',
    summary: '管理知识资产、版本、来源、权限和索引健康，让答案回到真实内部材料。',
    outcome: '内部知识从“放在文件夹里”变成可检索、可引用、可检查和可修复的资产。',
    deliverables: ['知识资产索引', '来源引用', '索引健康检查'], icon: Database,
    steps: [
      { label: '资产管理', title: '查看知识来源和索引状态', note: '文档、来源与访问范围集中管理。', src: shot.knowledge, position: 'center 42%' },
      { label: '任务提问', title: '在工作台发起内部知识任务', note: '问题与业务文件可以同时进入。', src: shot.home, position: 'center 56%' },
      { label: '检索执行', title: '把关键结论回连到材料', note: '执行过程展示检索和引用路径。', src: shot.run, position: 'center 74%' },
      { label: '成果交付', title: '知识索引、引用和健康检查完成', note: '来源、可信度与待核信息统一进入结果。', src: shot.knowledgeMemory, position: 'center top' },
    ],
  },
  {
    id: 'long-memory', group: '组织能力', title: '长期记忆与项目连续性',
    summary: '保存稳定的项目约定、用户偏好和历史线索，在后续任务中继续使用。',
    outcome: '跨会话、跨任务保持项目连续，不必每次从零解释背景和工作方式。',
    deliverables: ['核心记忆条目', '会话摘要', '工作区经验'], icon: Brain,
    steps: [
      { label: '记忆管理', title: '查看核心条目和会话摘要', note: '稳定事实与临时上下文分层保存。', src: shot.memory, position: 'center 40%' },
      { label: '继续任务', title: '在新任务中沿用已有背景', note: '工作台读取相关记忆，减少重复说明。', src: shot.home, position: 'center 60%' },
      { label: '实际执行', title: '历史经验参与当前判断', note: '过程仍以当前材料和任务目标为准。', src: shot.run, position: 'center 80%' },
      { label: '成果交付', title: '项目记忆形成可追溯连续成果', note: '历史决策、来源引用和稳定约定清楚分层。', src: shot.knowledgeMemory, position: 'center 48%' },
    ],
  },
];

const groups = ['办公交付', '研究核验', '软件自动化', '组织能力'];
const casesByGroup = computed(() => groups.map((group) => ({ group, items: taskCases.filter((item) => item.group === group) })));
const activeCase = computed(() => taskCases.find((item) => item.id === activeCaseId.value) || taskCases[0]);

const capabilities = [
  { icon: Circles, title: '多模型接入', text: '在工作空间内配置模型服务与密钥。', primary: shot.models, secondary: shot.home },
  { icon: Cube, title: 'Skills 技能系统', text: '调用专业技能，也能封装自己的 SOP。', primary: shot.skills, secondary: shot.workbench },
  { icon: Link, title: 'MCP 工具连接', text: '组合搜索、浏览器、数据和业务工具。', primary: shot.mcp, secondary: shot.run },
  { icon: Desktop, title: 'GUI 自动化', text: '识别并操作浏览器和桌面软件。', primary: shot.workbench, secondary: shot.permissions },
  { icon: Database, title: '企业知识库', text: '管理来源、版本、权限与精确溯源。', primary: shot.knowledge, secondary: shot.run },
  { icon: Brain, title: '长期记忆', text: '延续项目约定、会话摘要和工作经验。', primary: shot.memory, secondary: shot.home },
  { icon: Bell, title: '告警与定时任务', text: '由事件或计划主动启动重复工作。', primary: shot.alerts, secondary: shot.schedule },
  { icon: Shield, title: '本地工作区与沙盒', text: '约束文件边界，并提供隔离执行环境。', primary: shot.sandbox, secondary: shot.permissions },
];

const activeCapability = computed(() => capabilities[activeCapabilityIndex.value] || capabilities[0]);

const interfaceShots = [
  { title: '任务执行工作台', text: '读取材料、调用工具、展示过程并沉淀产物', src: shot.run, wide: true },
  { title: '统一任务首页', text: '普通对话、精准模式与专项应用', src: shot.home },
  { title: 'Skills 管理', text: '安装技能，把方法封装成可复用能力', src: shot.skills },
  { title: '模型配置', text: '按工作空间管理模型服务与本地密钥', src: shot.models, wide: true },
  { title: '企业知识库', text: '知识资产、来源、权限与索引健康', src: shot.knowledge },
  { title: 'MCP 连接器', text: '连接浏览器、搜索和业务数据工具', src: shot.mcp },
  { title: '长期记忆', text: '核心条目、会话摘要与工作区经验', src: shot.memory, wide: true },
  { title: '智能告警', text: '由事件触发自动诊断工作流', src: shot.alerts },
  { title: '定时任务', text: '按计划自动执行任务要求与工作流', src: shot.schedule },
];

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function selectCase(id: string) {
  if (activeCaseId.value === id) return;
  activeCaseId.value = id;
  activeStoryStep.value = -1;
  caseMotionKey.value += 1;
  await nextTick();
  if (matchMedia('(max-width: 900px)').matches) scrollTo('task-detail');
}

function selectCapability(index: number) {
  activeCapabilityIndex.value = index;
}

function openStoryImage(step: CaseStep) {
  zoomedStory.value = { src: step.src, alt: `${activeCase.value.title}：${step.title}` };
}

function closeStoryImage() {
  zoomedStory.value = null;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeStoryImage();
}

function setupReveal() {
  const nodes = Array.from(root.value?.querySelectorAll<HTMLElement>('[data-reveal]') || []);
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: .12, rootMargin: '0px 0px -7% 0px' });
  nodes.forEach((node) => observer.observe(node));
  return () => observer.disconnect();
}

function setupSectionTracking() {
  const sections = ['top', 'tasks', 'interfaces', 'capabilities']
    .map((id) => document.getElementById(id))
    .filter((node): node is HTMLElement => Boolean(node));
  const observer = new IntersectionObserver((entries) => {
    const visible = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (visible?.target.id) activeSection.value = visible.target.id;
  }, { threshold: [0.18, 0.36, 0.62], rootMargin: '-18% 0px -52% 0px' });
  sections.forEach((section) => observer.observe(section));
  return () => observer.disconnect();
}

function onPointerMove(event: PointerEvent) {
  if (!root.value) return;
  const dx = event.clientX - pointer.screenX;
  const dy = event.clientY - pointer.screenY;
  pointer.speed = Math.min(30, Math.hypot(dx, dy));
  pointer.screenX = event.clientX;
  pointer.screenY = event.clientY;
  pointer.x = event.clientX / Math.max(1, innerWidth);
  pointer.y = event.clientY / Math.max(1, innerHeight);
  pointer.active = true;
  root.value.style.setProperty('--pointer-x', `${event.clientX}px`);
  root.value.style.setProperty('--pointer-y', `${event.clientY}px`);
  root.value.style.setProperty('--hero-tilt-x', `${((event.clientY / Math.max(1, innerHeight)) - .5) * -1.5}deg`);
  root.value.style.setProperty('--hero-tilt-y', `${((event.clientX / Math.max(1, innerWidth)) - .5) * 1.8}deg`);
}

function runParticles(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 0;
  let height = 0;
  let frame = 0;
  let running = !document.hidden;
  let particles: Particle[] = [];
  let trail: TrailPoint[] = [];

  const resize = () => {
    const ratio = Math.min(devicePixelRatio || 1, 1.6);
    width = innerWidth;
    height = innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const mobile = width <= 720;
    const count = mobile
      ? Math.min(64, Math.max(30, Math.round(width * height / 17000)))
      : Math.min(190, Math.max(82, Math.round(width * height / 10500)));
    particles = Array.from({ length: count }, (_, index) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - .5) * (.08 + (index % 3) * .08),
      vy: .03 + Math.random() * (.1 + (index % 3) * .07),
      radius: index % 29 === 0
        ? 8 + Math.random() * 8
        : index % 11 === 0
          ? 3.2 + Math.random() * 4.8
          : .9 + Math.random() * 2.5,
      alpha: .22 + Math.random() * .68,
      warm: index % 13 === 0,
      phase: Math.random() * Math.PI * 2,
      depth: .28 + (index % 3) * .34,
    }));
  };

  const draw = (stamp = 0) => {
    const time = stamp * .001;
    ctx.clearRect(0, 0, width, height);

    const px = pointer.x * width;
    const py = pointer.y * height;
    const glow = ctx.createRadialGradient(px, py, 0, px, py, Math.max(390, width * .34));
    glow.addColorStop(0, 'rgba(100,169,255,.19)');
    glow.addColorStop(.36, 'rgba(57,116,226,.075)');
    glow.addColorStop(1, 'rgba(25,66,156,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    if (!reduced && pointer.active && pointer.speed > 2.5) {
      trail.push({ x: px, y: py, life: 1, warm: trail.length % 7 === 0 });
      if (trail.length > 34) trail.shift();
    }
    trail.forEach((point, index) => {
      point.life *= .9;
      const next = trail[index + 1];
      if (!next || point.life < .04) return;
      ctx.beginPath();
      ctx.moveTo(point.x, point.y);
      ctx.lineTo(next.x, next.y);
      ctx.lineWidth = 2 + point.life * 5.6;
      ctx.strokeStyle = point.warm
        ? `rgba(229,126,78,${point.life * .32})`
        : `rgba(102,166,255,${point.life * .42})`;
      ctx.shadowBlur = 28;
      ctx.shadowColor = ctx.strokeStyle;
      ctx.stroke();
    });
    trail = trail.filter((point) => point.life > .04);

    particles.forEach((particle, index) => {
      if (!reduced && pointer.active) {
        const dx = px - particle.x;
        const dy = py - particle.y;
        const distance = Math.max(32, Math.hypot(dx, dy));
        if (distance < 380) {
          const force = (1 - distance / 380) * .021;
          particle.vx += dx / distance * force - dy / distance * .004;
          particle.vy += dy / distance * force + dx / distance * .004;
        }
      }
      if (!reduced) {
        particle.vx *= .993;
        particle.vy *= .996;
        particle.x += particle.vx;
        particle.y += particle.vy;
        if (particle.x < -10) particle.x = width + 10;
        if (particle.x > width + 10) particle.x = -10;
        if (particle.y > height + 10) particle.y = -10;
      }
      const rgb = particle.warm ? '229,126,78' : '102,166,255';
      const pulse = reduced ? 1 : .72 + Math.sin(time * 2.4 + particle.phase) * .28;
      const parallaxX = reduced ? 0 : (pointer.x - .5) * particle.depth * 30;
      const parallaxY = reduced ? 0 : (pointer.y - .5) * particle.depth * 22;
      const drawX = particle.x + parallaxX;
      const drawY = particle.y + parallaxY;
      const drawRadius = particle.radius * pulse * (.76 + particle.depth * .56);

      if (particle.radius > 3) {
        const halo = ctx.createRadialGradient(drawX, drawY, 0, drawX, drawY, drawRadius * 5.4);
        halo.addColorStop(0, `rgba(${rgb},${particle.alpha * .24})`);
        halo.addColorStop(.28, `rgba(${rgb},${particle.alpha * .11})`);
        halo.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = halo;
        ctx.fillRect(drawX - drawRadius * 5.4, drawY - drawRadius * 5.4, drawRadius * 10.8, drawRadius * 10.8);

        ctx.beginPath();
        ctx.moveTo(drawX - particle.vx * 120, drawY - particle.vy * 120);
        ctx.lineTo(drawX, drawY);
        ctx.lineWidth = Math.max(1.2, drawRadius * .32);
        ctx.strokeStyle = `rgba(${rgb},${particle.alpha * .28})`;
        ctx.shadowBlur = drawRadius * 2.8;
        ctx.shadowColor = `rgba(${rgb},.72)`;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(drawX, drawY, drawRadius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb},${particle.alpha * pulse * (.64 + particle.depth * .5)})`;
      ctx.shadowBlur = Math.max(16, particle.radius * (12 + particle.depth * 18));
      ctx.shadowColor = `rgba(${rgb},.76)`;
      ctx.fill();

      if (particle.radius > 7) {
        ctx.beginPath();
        ctx.arc(drawX, drawY, drawRadius * 2.35, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb},${particle.alpha * .2})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      if (particle.depth > .55 && index % 7 === 0) {
        const next = particles[(index + 31) % particles.length];
        const distance = Math.hypot(particle.x - next.x, particle.y - next.y);
        if (distance < 210) {
          ctx.beginPath();
          ctx.moveTo(particle.x + parallaxX, particle.y + parallaxY);
          ctx.lineTo(next.x + parallaxX, next.y + parallaxY);
          ctx.strokeStyle = `rgba(92,153,242,${.26 * (1 - distance / 210)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    });

    if (!reduced && running) frame = requestAnimationFrame(draw);
  };

  const onVisibility = () => {
    running = !document.hidden;
    if (running && !reduced) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    }
  };

  resize();
  draw();
  addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

onMounted(() => {
  cleanup.push(setupReveal());
  cleanup.push(setupSectionTracking());
  if (particleCanvas.value) cleanup.push(runParticles(particleCanvas.value));
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    addEventListener('pointermove', onPointerMove, { passive: true });
    cleanup.push(() => removeEventListener('pointermove', onPointerMove));
  }
  addEventListener('keydown', onKeydown);
  cleanup.push(() => removeEventListener('keydown', onKeydown));
});

onBeforeUnmount(() => cleanup.splice(0).forEach((fn) => fn()));
</script>

<template>
  <div ref="root" class="product-site">
    <canvas ref="particleCanvas" class="product-particles" aria-hidden="true"></canvas>
    <div class="pointer-aura" aria-hidden="true"></div>
    <div class="pointer-rings" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="ambient-orbits" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="energy-fields" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="energy-spine" aria-hidden="true"><i></i></div>
    <div class="scroll-progress" aria-hidden="true"></div>

    <header class="product-nav" :class="{ 'is-scrolled': activeSection !== 'top' }">
      <a class="product-brand" href="#top">
        <img :src="withBase('/logo.png')" alt="阿拉丁智能系统" />
        <span><strong>阿拉丁智能系统</strong><small>LOCAL AI AGENT DESKTOP</small></span>
      </a>
      <nav aria-label="官网导航">
        <button :class="{ active: activeSection === 'tasks' }" @click="scrollTo('tasks')">16 类任务</button>
        <button :class="{ active: activeSection === 'interfaces' }" @click="scrollTo('interfaces')">真实界面</button>
        <button :class="{ active: activeSection === 'capabilities' }" @click="scrollTo('capabilities')">产品能力</button>
      </nav>
      <span class="local-status"><i></i>本地桌面工作台</span>
    </header>

    <main id="top">
      <section class="product-hero">
        <div class="hero-copy">
          <h1><span>不只回答问题。</span><strong>把任务真正交付。</strong></h1>
          <p>把本地文件、Skills、MCP 和桌面软件连成一条可核验的任务链，直接交付可用成果。</p>
          <div class="hero-actions">
            <button @click="scrollTo('tasks')">查看 16 类任务 <ArrowRight :size="18" /></button>
            <button @click="scrollTo('interfaces')">真实界面</button>
          </div>
        </div>

        <figure class="hero-screen">
          <span class="hero-energy-rail" aria-hidden="true"></span>
          <div class="window-bar"><span><i></i><i></i><i></i></span><em>阿拉丁智能系统工作台</em><small>真实产品界面</small></div>
          <img :src="withBase('/media/real/app-home.png')" alt="阿拉丁智能系统真实工作台首页" width="1401" height="901" fetchpriority="high" decoding="async" />
          <figcaption>目标、文件、工具、执行过程和成果，都在同一个本地工作台里。</figcaption>
        </figure>
      </section>

      <section id="product-first" class="proof-section">
        <div class="proof-copy" data-reveal>
          <h2>它不是一个只会聊天的窗口</h2>
          <p>复杂任务会在真实工作目录中持续执行。你可以看到材料读取、工具调用、进度、权限确认和最终产物。</p>
          <div class="proof-lines">
            <span><FileDoc :size="21" /><strong>读取真实材料</strong><small>Word、PDF、表格、代码与工作目录</small></span>
            <span><Circles :size="21" /><strong>调用真实工具</strong><small>Skills、MCP、浏览器和桌面软件</small></span>
            <span><Shield :size="21" /><strong>保留核验过程</strong><small>来源、权限、状态和中间判断可追踪</small></span>
            <span><CheckCircle :size="21" /><strong>交付真实成果</strong><small>文档、表格、代码和可继续使用的结果</small></span>
          </div>
        </div>
        <figure class="proof-screen" data-reveal>
          <img :src="withBase('/media/aladdin-report-run-real.png')" alt="阿拉丁智能系统真实任务执行界面" loading="lazy" />
          <figcaption><strong>任务执行工作台</strong><span>过程持续可见，成果保留在任务上下文中。</span></figcaption>
        </figure>
      </section>

      <section id="tasks" class="task-section">
        <span id="cases" class="anchor-alias" aria-hidden="true"></span>
        <span id="what" class="anchor-alias" aria-hidden="true"></span>
        <span id="workflow" class="anchor-alias" aria-hidden="true"></span>
        <header class="section-heading" data-reveal>
          <h2>16 类任务，一类一条完整工作链</h2>
          <p>点击任意任务，查看它如何从输入材料走到执行、核验和成果沉淀。前三步使用真实产品界面，第四步展示对应任务的成果状态。</p>
        </header>

        <div class="task-directory" data-reveal>
          <section v-for="column in casesByGroup" :key="column.group" class="task-group">
            <h3>{{ column.group }}<small>4 类任务</small></h3>
            <button
              v-for="item in column.items"
              :key="item.id"
              :class="{ active: activeCaseId === item.id }"
              :aria-pressed="activeCaseId === item.id"
              @click="selectCase(item.id)"
            >
              <component :is="item.icon" :size="22" />
              <span><strong>{{ item.title }}</strong><small>{{ item.summary }}</small></span>
              <ArrowRight :size="16" />
            </button>
          </section>
        </div>
        <div class="task-link-flow" aria-hidden="true"><i></i></div>

        <article id="task-detail" class="task-detail" data-reveal>
          <div :key="caseMotionKey" class="case-motion-shell">
            <header class="task-detail-head">
              <div>
                <span class="task-category">{{ activeCase.group }}</span>
                <h3>{{ activeCase.title }}</h3>
                <p>{{ activeCase.summary }}</p>
              </div>
              <aside>
                <small>交付成果</small>
                <strong>{{ activeCase.outcome }}</strong>
                <ul><li v-for="item in activeCase.deliverables" :key="item"><CheckCircle :size="16" />{{ item }}</li></ul>
              </aside>
            </header>

            <div class="task-storyboard" :class="{ 'has-focus': activeStoryStep >= 0 }">
              <figure
                v-for="(step, index) in activeCase.steps"
                :key="`${activeCase.id}-${step.label}`"
                :class="{ focused: activeStoryStep === index }"
                :style="{ '--story-index': index }"
                @pointerenter="activeStoryStep = index"
                @pointerleave="activeStoryStep = -1"
                @focusin="activeStoryStep = index"
                @focusout="activeStoryStep = -1"
              >
                <i class="story-node" aria-hidden="true"></i>
                <button type="button" class="story-media" :aria-label="`放大查看：${step.title}`" @click="openStoryImage(step)"><img :src="withBase(step.src)" :alt="`${activeCase.title}：${step.title}`" :style="{ objectPosition: step.position || 'center top' }" loading="lazy" /></button>
                <figcaption><span>{{ step.label }}</span><strong>{{ step.title }}</strong><small>{{ step.note }}</small></figcaption>
              </figure>
            </div>
          </div>
        </article>
      </section>

      <section id="interfaces" class="interfaces-section">
        <header class="section-heading" data-reveal>
          <h2>所有重要画面，都来自产品本身</h2>
          <p>从任务执行到 Skills、MCP、知识库、记忆、告警和定时任务，直接看当前工作台的真实界面。</p>
        </header>
        <div class="interface-wall">
          <figure
            v-for="(item, index) in interfaceShots"
            :key="item.title"
            :class="{ wide: item.wide }"
            :style="{ '--item-index': index, '--parallax-depth': `${8 + (index % 4) * 3}px` }"
            data-reveal
          >
            <div><img :src="withBase(item.src)" :alt="`${item.title}真实产品界面`" loading="lazy" /></div>
            <figcaption><strong>{{ item.title }}</strong><span>{{ item.text }}</span></figcaption>
          </figure>
        </div>
      </section>

      <section id="capabilities" class="capabilities-section">
        <header class="section-heading" data-reveal>
          <h2>为什么它可以把任务做到交付</h2>
          <p>这些不是宣传概念。每项能力都能在工作台、任务上下文或设置页面里找到真实入口。</p>
        </header>
        <div class="capability-layout">
          <div class="capability-list" data-reveal>
            <button
              v-for="(item, index) in capabilities"
              :key="item.title"
              class="capability-item"
              :class="{ active: activeCapabilityIndex === index }"
              :aria-pressed="activeCapabilityIndex === index"
              @click="selectCapability(index)"
              @pointerenter="selectCapability(index)"
              @focus="selectCapability(index)"
            >
              <component :is="item.icon" :size="22" />
              <span><strong>{{ item.title }}</strong><small>{{ item.text }}</small></span>
            </button>
          </div>
          <div class="capability-link-field" aria-hidden="true"><i></i><i></i><i></i></div>
          <div class="capability-screens" data-reveal aria-live="polite">
            <div :key="activeCapability.title" class="capability-screen-motion">
              <figure><img :src="withBase(activeCapability.primary)" :alt="`阿拉丁智能系统${activeCapability.title}真实界面`" loading="lazy" /></figure>
              <figure><img :src="withBase(activeCapability.secondary)" :alt="`阿拉丁智能系统${activeCapability.title}关联界面`" loading="lazy" /></figure>
            </div>
          </div>
        </div>
      </section>

      <section class="closing-section" data-reveal>
        <Sparkle :size="31" />
        <div><h2>从一句任务，到一个可以继续使用的成果</h2><p>模型负责理解，工具负责行动，工作台负责把材料、过程、权限和结果留在一起。</p></div>
        <div class="closing-flow"><span>材料</span><i></i><span>执行</span><i></i><span>核验</span><i></i><strong>成果</strong></div>
      </section>
    </main>

    <footer class="product-footer">
      <div><img :src="withBase('/logo.png')" alt="" /><span><strong>阿拉丁智能系统</strong><small>本地 AI 智能体桌面工作台</small></span></div>
      <p>真实产品界面，真实能力说明，不提供试用入口。</p>
    </footer>

    <Teleport to="body">
      <div v-if="zoomedStory" class="product-image-lightbox" role="dialog" aria-modal="true" :aria-label="zoomedStory.alt" @click.self="closeStoryImage">
        <button type="button" class="product-image-lightbox-close" aria-label="关闭大图" @click="closeStoryImage">×</button>
        <figure>
          <img :src="withBase(zoomedStory.src)" :alt="zoomedStory.alt" />
          <figcaption>{{ zoomedStory.alt }}</figcaption>
        </figure>
      </div>
    </Teleport>
  </div>
</template>
