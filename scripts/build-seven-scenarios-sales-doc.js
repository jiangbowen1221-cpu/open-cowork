const fs = require('fs');
const path = require('path');
const {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  PageBreak,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} = require('docx');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'deliverables');
const OUT_FILE = path.join(OUT_DIR, '阿拉丁智能系统-七大应用场景与价值说明书.docx');

const COLOR = {
  navy: '0B1F3A',
  blue: '2457E6',
  cyan: '2A78D2',
  orange: 'E8692A',
  orangeLight: 'FCE9DF',
  blueLight: 'EAF1FF',
  ink: '152033',
  body: '354052',
  muted: '6B7280',
  line: 'D9E0EA',
  soft: 'F5F7FA',
  green: '17845B',
  greenLight: 'E9F7F1',
  white: 'FFFFFF',
};

const FONT = 'Microsoft YaHei';
const A4_WIDTH = 11906;
const A4_HEIGHT = 16838;
const MARGIN_X = 960;
const MARGIN_TOP = 900;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

const img = (...parts) => path.join(ROOT, 'website', 'public', 'media', ...parts);
const logo = path.join(ROOT, 'website', 'public', 'logo.png');

function text(value, options = {}) {
  return new TextRun({
    text: value,
    font: FONT,
    color: options.color || COLOR.body,
    size: options.size || 21,
    bold: options.bold || false,
    italics: options.italics || false,
    break: options.break,
  });
}

function p(value, options = {}) {
  const children = Array.isArray(value) ? value : [text(value, options)];
  return new Paragraph({
    children,
    alignment: options.alignment || AlignmentType.JUSTIFIED,
    spacing: {
      before: options.before ?? 0,
      after: options.after ?? 130,
      line: options.line ?? 330,
    },
    indent: options.indent === false ? undefined : { firstLine: options.firstLine ?? 420 },
    keepNext: options.keepNext,
    pageBreakBefore: options.pageBreakBefore,
  });
}

function heading(value, level = 1, options = {}) {
  return new Paragraph({
    heading: level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
    children: [text(value, {
      bold: true,
      size: level === 1 ? 34 : level === 2 ? 28 : 23,
      color: options.color || (level === 1 ? COLOR.navy : COLOR.ink),
    })],
    spacing: { before: options.before ?? (level === 1 ? 260 : 190), after: options.after ?? 130 },
    keepNext: true,
  });
}

function bullet(value, level = 0, reference = 'body-bullets') {
  return new Paragraph({
    numbering: { reference, level },
    children: [text(value, { size: 20 })],
    spacing: { after: 80, line: 300 },
  });
}

function numbered(value, reference = 'body-numbers') {
  return new Paragraph({
    numbering: { reference, level: 0 },
    children: [text(value, { size: 20 })],
    spacing: { after: 90, line: 300 },
  });
}

function pageBreak() {
  return new Paragraph({ children: [new PageBreak()] });
}

function imageParagraph(filePath, width = 660, caption = '', options = {}) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing image: ${filePath}`);
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const ratio = options.ratio || 0.645;
  const result = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: options.before ?? 80, after: 70 },
      children: [
        new ImageRun({
          type: ext === 'jpg' ? 'jpeg' : ext,
          data: fs.readFileSync(filePath),
          transformation: { width, height: Math.round(width * ratio) },
          altText: {
            title: caption || path.basename(filePath),
            description: caption || path.basename(filePath),
            name: path.basename(filePath),
          },
        }),
      ],
    }),
  ];
  if (caption) {
    result.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: options.after ?? 150 },
      children: [text(caption, { size: 17, color: COLOR.muted, italics: true })],
    }));
  }
  return result;
}

const thinBorder = { style: BorderStyle.SINGLE, size: 1, color: COLOR.line };
const borders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

function cell(content, width, options = {}) {
  const children = Array.isArray(content) ? content : [p(content, { indent: false, after: 0, line: 290 })];
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders: options.borders || borders,
    shading: { fill: options.fill || COLOR.white, type: ShadingType.CLEAR },
    verticalAlign: options.verticalAlign || VerticalAlign.CENTER,
    margins: { top: 110, bottom: 110, left: 150, right: 150 },
    children,
  });
}

function table(rows, widths, options = {}) {
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map((row, rowIndex) => new TableRow({
      cantSplit: true,
      children: row.map((item, colIndex) => {
        if (item && item.__cell) return item.value;
        const isHeader = options.header && rowIndex === 0;
        const content = Array.isArray(item) ? item : [new Paragraph({
          children: [text(String(item), {
            bold: isHeader,
            size: isHeader ? 19 : 18,
            color: isHeader ? COLOR.white : COLOR.body,
          })],
          spacing: { after: 0, line: 270 },
          alignment: isHeader ? AlignmentType.CENTER : AlignmentType.LEFT,
        })];
        return cell(content, widths[colIndex], { fill: isHeader ? COLOR.navy : rowIndex % 2 === 0 ? COLOR.soft : COLOR.white });
      }),
    })),
  });
}

function customCell(content, width, options = {}) {
  return { __cell: true, value: cell(content, width, options) };
}

function callout(title, body, options = {}) {
  const w1 = 1650;
  const w2 = CONTENT_WIDTH - w1;
  return table([[
    customCell([new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [text(title, { bold: true, color: COLOR.white, size: 21 })],
      spacing: { after: 0 },
    })], w1, { fill: options.color || COLOR.orange }),
    customCell([p(body, { indent: false, after: 0, line: 310 })], w2, { fill: options.fill || COLOR.orangeLight }),
  ]], [w1, w2]);
}

function kpiStrip(items) {
  const width = Math.floor(CONTENT_WIDTH / items.length);
  return table([
    items.map((item) => customCell([
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [text(item.title, { bold: true, size: 25, color: item.color || COLOR.blue })],
        spacing: { after: 50 },
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [text(item.note, { size: 17, color: COLOR.muted })],
        spacing: { after: 0, line: 250 },
      }),
    ], width, { fill: item.fill || COLOR.soft })),
  ], items.map(() => width));
}

function workflow(items) {
  const width = Math.floor(CONTENT_WIDTH / items.length);
  return table([
    items.map((item, index) => customCell([
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [text(String(index + 1).padStart(2, '0'), { bold: true, size: 28, color: COLOR.orange })],
        spacing: { after: 45 },
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [text(item.title, { bold: true, size: 19, color: COLOR.navy })],
        spacing: { after: 45 },
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [text(item.note, { size: 16, color: COLOR.muted })],
        spacing: { after: 0, line: 245 },
      }),
    ], width, { fill: index % 2 ? COLOR.soft : COLOR.blueLight })),
  ], items.map(() => width));
}

function chapterBanner(number, title, subtitle) {
  return table([[
    customCell([
      new Paragraph({ alignment: AlignmentType.CENTER, children: [text(number, { bold: true, color: COLOR.white, size: 44 })], spacing: { after: 0 } }),
    ], 1500, { fill: COLOR.orange }),
    customCell([
      new Paragraph({ children: [text(title, { bold: true, color: COLOR.white, size: 34 })], spacing: { after: 75 } }),
      new Paragraph({ children: [text(subtitle, { color: 'DDE8FA', size: 19 })], spacing: { after: 0 } }),
    ], CONTENT_WIDTH - 1500, { fill: COLOR.navy }),
  ]], [1500, CONTENT_WIDTH - 1500]);
}

function sectionImagePair(left, right, leftCaption, rightCaption) {
  const width = Math.floor(CONTENT_WIDTH / 2);
  const imageW = 315;
  const imageH = 217;
  const mk = (filePath, caption) => customCell([
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new ImageRun({
        type: 'png',
        data: fs.readFileSync(filePath),
        transformation: { width: imageW, height: imageH },
        altText: { title: caption, description: caption, name: path.basename(filePath) },
      })],
      spacing: { after: 60 },
    }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [text(caption, { size: 16, color: COLOR.muted, italics: true })], spacing: { after: 0 } }),
  ], width, { fill: COLOR.white });
  return table([[mk(left, leftCaption), mk(right, rightCaption)]], [width, width]);
}

function chapterSourceNote(paths) {
  return callout('项目依据', `本场景对应当前项目中的 ${paths.join('、')} 等能力与演示材料。正式部署时，可按客户行业规则继续配置数据接口、业务模板和专业 Skill。`, {
    color: COLOR.blue,
    fill: COLOR.blueLight,
  });
}

const children = [];

// Cover
children.push(
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 250, after: 180 },
    children: [new ImageRun({
      type: 'png',
      data: fs.readFileSync(logo),
      transformation: { width: 84, height: 84 },
      altText: { title: '阿拉丁智能系统', description: '阿拉丁智能系统标志', name: 'logo.png' },
    })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 120 },
    children: [text('阿拉丁智能系统', { bold: true, color: COLOR.navy, size: 34 })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 380, after: 120 },
    children: [text('七大应用场景与价值说明书', { bold: true, color: COLOR.navy, size: 50 })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 260 },
    children: [text('从多源信息到可核验交付的智能工作台', { color: COLOR.orange, size: 28, bold: true })],
  }),
  ...imageParagraph(img('mission', 'hero-particle-globe.png'), 675, '场景示意图：让分散的数据、文件、工具和任务汇入同一个智能工作闭环', { ratio: 0.625, after: 220 }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 120, after: 70 },
    children: [text('不只回答问题，把任务真正交付。', { bold: true, color: COLOR.navy, size: 27 })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 20 },
    children: [text('产品场景价值正式稿 · 2026年8月', { color: COLOR.muted, size: 18 })],
  }),
  pageBreak()
);

// Executive summary
children.push(
  heading('一页读懂：客户购买的不是一个聊天框', 1),
  p('企业真正缺少的，往往不是“再多一个能够写几段文字的 AI”，而是一套能进入真实工作目录、连接真实数据和工具、遵循组织方法、持续把任务做到交付的智能工作台。阿拉丁智能系统将本地文件、外部接口、专业 Skills、MCP 工具、企业知识、长期记忆、告警和定时任务连接起来，使复杂任务从一次性问答升级为可执行、可核验、可复用的工作闭环。'),
  callout('核心定位', '面向本地业务资料和外部数据，自主完成“信息汇聚—分析研判—方案筹划—成果生成—持续跟踪—知识沉淀”的企业级智能工作台。'),
  heading('客户最常见的五类困境', 2),
  table([
    ['客户现状', '造成的后果', '阿拉丁带来的变化'],
    ['资料分散在文件夹、表格、网页、系统和聊天记录中', '信息汇总慢，重要线索和冲突容易遗漏', '一次授权工作目录并按需接入外部数据，统一进入任务上下文'],
    ['传统 AI 只给文字答案，后续仍要人工整理', '复制、排版、核对、制作正式文件的工作仍由人承担', '直接生成 Word、Excel、PDF、PPT、JSON 等可继续使用的成果'],
    ['同类任务依靠少数熟练人员和个人经验', '人员变化后质量波动，方法难以复制', '将规则、模板、脚本和验收标准封装为可安装 Skill'],
    ['周期汇报、巡检、核对反复执行', '重复劳动多，容易因为遗忘或忙碌而漏做', '通过定时任务和告警触发主动执行，并留下可追踪结果'],
    ['历史决策与项目背景无法自然延续', '每次任务都要重新解释，经验无法形成组织资产', '长期记忆、用户画像、知识资产和技能迭代共同形成持续成长能力'],
  ], [3000, 3000, CONTENT_WIDTH - 6000], { header: true }),
  heading('从“给建议”升级为“交成果”', 2),
  workflow([
    { title: '接入', note: '读取本地文件，连接 API、MCP 与业务工具' },
    { title: '研判', note: '识别事实、冲突、缺口、风险与待核事项' },
    { title: '执行', note: '调用技能、脚本、浏览器和桌面能力完成任务' },
    { title: '交付', note: '生成正式文件、数据表、行动项和证据索引' },
    { title: '成长', note: '沉淀知识、记忆、模板和可迭代的组织技能' },
  ]),
  pageBreak(),
  heading('七大场景总览', 1),
  table([
    ['序号', '场景', '核心解决问题', '代表性输出物'],
    ['01', '多源情报与态势融合', '把 API、公开数据、内部资料和历史信息汇成可核验态势', '态势简报、证据索引、风险触发条件'],
    ['02', '日常值班与交接班', '从大量日报中快速找出领导最需要关注的问题', '早交班/晚汇报、必读清单、下一班任务'],
    ['03', '突发情况研判与处置筹划', '在信息不完整时控制推断，形成多方案、可复评的处置建议', '事件卡、选项矩阵、资源缺口、处置跟踪'],
    ['04', '专项筹划与方案生成', '把任务目标、约束、能力和历史案例转成结构化可执行方案', '总体方案、备选方案、任务分解、实施计划'],
    ['05', '专题研究与决策支撑', '融合公开资料和内部知识，形成带来源的研究结论', '研究报告、竞品矩阵、证据等级、进入建议'],
    ['06', '综合办公与业务材料处理', '批量处理发票、合同、会议、表格和经营材料', '核验表、风险报告、会议行动项、经营简报'],
    ['07', '组织知识积累与能力迭代', '让经验、偏好、SOP 和成功方法持续沉淀并受控升级', '知识资产、长期记忆、Skill 候选、版本审计'],
  ], [700, 2500, 3500, CONTENT_WIDTH - 6700], { header: true }),
  ...imageParagraph(img('mission', 'capability-reactor.png'), 650, '场景示意图：文件、知识、工具、任务和交付物在同一能力中枢汇聚', { ratio: 0.667 }),
  ...imageParagraph(img('real', 'app-home.png'), 665, '当前系统真实界面：从一个任务入口调度工作目录、模型、技能和执行过程', { ratio: 0.643 }),
  kpiStrip([
    { title: '工作目录', note: '真实业务资料进入任务', fill: COLOR.blueLight },
    { title: 'Skills', note: '专业方法与交付标准', fill: COLOR.orangeLight, color: COLOR.orange },
    { title: 'MCP', note: '连接外部数据和工具', fill: COLOR.greenLight, color: COLOR.green },
    { title: '记忆', note: '项目背景与经验延续', fill: COLOR.soft },
  ]),
  pageBreak()
);

// Scene 1
children.push(
  chapterBanner('01', '多源情报与态势融合', '把分散的数据变成有来源、有时效、有风险提示的统一态势'),
  ...imageParagraph(img('mission', 'case-08-regional-situation.png'), 665, '场景示意图：跨区域、多来源、持续变化的态势信息统一汇聚', { ratio: 0.683 }),
  heading('客户为什么需要它', 2),
  p('在情报研究、值班保障、应急管理、市场监测和经营分析中，真正困难的不是“找不到任何信息”，而是信息太多、格式不一、时间口径不同、来源可信度不同。人工人员需要在网页、接口、日报、表格、PDF 和聊天记录之间反复切换，既慢，也难以保证每个结论都能回到原始依据。'),
  kpiStrip([
    { title: '多源', note: 'API、MCP、网页、本地文件和历史资料', fill: COLOR.blueLight },
    { title: '可核', note: '结论对应来源、时间和材料位置', fill: COLOR.orangeLight, color: COLOR.orange },
    { title: '可更', note: '新数据进入后持续更新统一态势', fill: COLOR.greenLight, color: COLOR.green },
  ]),
  heading('系统如何接手这项工作', 2),
  workflow([
    { title: '多源接入', note: '连接公开数据、业务 API、MCP 工具与本地资料' },
    { title: '口径统一', note: '识别时间、地点、单位、版本和字段差异' },
    { title: '证据分层', note: '区分已证实、单源待核、推断、未知和冲突' },
    { title: '融合研判', note: '提取趋势、异常、风险触发条件和信息缺口' },
    { title: '成果交付', note: '形成简报、证据索引、风险清单和更新建议' },
  ]),
  heading('可直接交付的成果', 2),
  table([
    ['输出物', '主要内容', '解决的业务问题'],
    ['统一态势简报', '核心变化、重点事件、趋势判断、风险等级和建议行动', '领导不必逐份阅读来源材料'],
    ['证据与来源索引', '工具名、URL或数据集、查询范围、调用时间、材料定位', '重要结论可回查，避免“结论从哪里来的”说不清'],
    ['信息质量清单', '过期、冲突、缺失、未报、无法判断项', '把不确定性显式暴露，不让未知信息被包装成事实'],
    ['风险触发条件', '若发生何种变化、风险如何升级、何时复查', '从静态汇总升级为持续监测和动态研判'],
  ], [2200, 3900, CONTENT_WIDTH - 6100], { header: true }),
  ...imageParagraph(img('mission', 'case-08-evidence-check.png'), 510, '场景示意图：重要判断沿证据链回到原始数据、时间和来源', { ratio: 0.689 }),
  pageBreak(),
  sectionImagePair(
    img('mission', 'case-08-input-feeds.png'),
    img('mission', 'case-08-tool-fusion.png'),
    '场景示意图：多种输入源进入统一任务',
    '场景示意图：API、MCP、知识与文件组合调用'
  ),
  ...imageParagraph(img('generated', 'situation-brief.png'), 665, '成果界面示意图：事件、环境、资源、风险与建议行动集中呈现', { ratio: 0.644 }),
  ...imageParagraph(img('real', 'settings-mcp.png'), 665, '当前系统真实界面：MCP 连接器管理和外部工具接入能力', { ratio: 0.643 }),
  callout('购买价值', '客户购买的不是一张“态势大屏”，而是一套能持续接入数据、识别矛盾、保留依据并形成正式成果的研判生产线。'),
  chapterSourceNote(['MCP连接器', '公开态势演示', '企业知识检索', '来源引用与精准模式']),
  pageBreak()
);

// Scene 2
children.push(
  chapterBanner('02', '日常值班与交接班', '把“看完所有日报”变成“直接知道最值得关注什么、下一步做什么”'),
  ...imageParagraph(img('cases', 'handover.png'), 665, '场景图：早交班、晚会商和值班汇报是高频、刚需、可标准化的工作', { ratio: 0.563 }),
  heading('典型工作现场', 2),
  p('每天值班人员都要接收多个方向、多个单位、多个席位的日报、通告、台账和临时信息。材料中常同时存在“已经证实的事实、上报待回执、前后矛盾、过期资料、未报单位、资源数量不明”等情况。如果只依靠人工通读，真正重要的问题容易被埋在大量正常描述中，交接班也容易丢失上下文。'),
  callout('场景目标', '在限定时间内遍历当班全部材料，先完成资料质量检查，再形成领导摘要、必读清单、待决事项和下一班任务，并让每一个重要结论都能定位到原始材料。', { color: COLOR.blue, fill: COLOR.blueLight }),
  heading('系统工作流程', 2),
  workflow([
    { title: '接收材料', note: '遍历当班工作目录中的日报、表格、通知和台账' },
    { title: '质量检查', note: '识别未报、冲突、过期、待核和资源无法判断项' },
    { title: '提炼重点', note: '按影响、时限、依赖和不确定性确定优先级' },
    { title: '定位依据', note: '标注文件名、标题或段落以及关键定位引文' },
    { title: '形成闭环', note: '输出汇报、待办、负责人、时限和下一班任务' },
  ]),
  heading('现有演示已经体现的判断能力', 2),
  table([
    ['系统发现', '为什么重要', '系统应如何表达'],
    ['备份通信链路联调尚未完成', '后续联检依赖该链路', '列为高优协调事项，不得写成“已完成”'],
    ['关键备件库存仅够约1.5日', '补给到位时间尚未确认', '形成保障风险和核实补给时间的待办'],
    ['外部协同通报回执未收', '已上报不等于已处置', '保持“待回执”状态并持续跟踪'],
    ['来源之间存在前后矛盾或旧台账', '可能导致错误态势判断', '单列冲突和过期资料，提示人工复核'],
  ], [3000, 3000, CONTENT_WIDTH - 6000], { header: true }),
  ...imageParagraph(img('mission', 'case-02-meeting-actions.png'), 500, '场景示意图：交接班结论进一步转化为责任、时限、依赖和跟踪任务', { ratio: 0.689 }),
  pageBreak(),
  ...imageParagraph(img('mission', 'case-01-document-fusion.png'), 620, '场景示意图：不同方向、不同格式的日报与台账统一进入研判流程', { ratio: 0.689 }),
  ...imageParagraph(img('generated', 'operating-brief.png'), 665, '成果界面示意图：领导摘要、关键指标、趋势、风险和交付文件集中展示', { ratio: 0.644 }),
  sectionImagePair(
    img('real', 'settings-schedule.png'),
    img('generated', 'automation-center.png'),
    '当前系统真实界面：值班简报可配置为定时任务',
    '成果界面示意图：周期任务状态、产物和异常集中管理'
  ),
  heading('对不同岗位的直接价值', 2),
  table([
    ['岗位', '过去的工作方式', '使用后的变化'],
    ['值班员', '逐份阅读、手工摘抄、人工拼接汇报', '系统先完成遍历、归并和质量检查，值班员聚焦确认关键判断'],
    ['指挥/管理席位', '只能听取汇报，难以快速回到原文', '通过必读清单直接定位最关键文件和章节'],
    ['下一班人员', '依赖口头交接，容易丢失未完事项', '获得结构化待办、负责人、时限和证据'],
  ], [1800, 3600, CONTENT_WIDTH - 5400], { header: true }),
  callout('购买价值', '把高频值班工作从“靠人记、靠人翻、靠人拼”升级为“材料全遍历、问题自动显露、重点直接定位、任务持续跟踪”。'),
  chapterSourceNote(['日报指挥研判 Skill', '23份异构材料演示', '定时任务', '长期目标与精准验收']),
  pageBreak()
);

// Scene 3
children.push(
  chapterBanner('03', '突发情况研判与处置筹划', '在事实不完整时保持克制，在时间紧迫时仍然形成可执行选项'),
  ...imageParagraph(img('mission', 'case-06-emergency-timeline.png'), 620, '场景示意图：突发事件沿时间线持续补充事实、行动、风险和待核信息', { ratio: 0.689 }),
  heading('真正的难点不是“快速写一段建议”', 2),
  p('突发情况中最危险的错误，是把单一来源当成已证实事实、把相关性当成因果、把建议写成已经执行，或者在资源数量和授权条件不明时给出过度确定的结论。阿拉丁的价值在于把事实、推断、未知、资源、授权和复评条件同时纳入结构化流程。'),
  heading('系统形成的处置筹划结构', 2),
  table([
    ['环节', '系统处理内容', '控制风险的方式'],
    ['事件建卡', '首次发现时间、范围、来源、现象、影响、已采取措施', '每条信息标记状态，不混淆事实和判断'],
    ['快速核验', '检查时间、位置、来源自洽性，并调用公开或授权数据', '至少提出多个可能解释，分别列支持证据和反证'],
    ['能力盘点', '监测、消防、医疗、通信、交通、专家、公众沟通等资源', '只有有依据的资源才标“可用”，其余保持待确认'],
    ['选项矩阵', '形成由低到高的多个合法处置选项', '写明目标、条件、收益、风险、资源、授权和退出条件'],
    ['动态复评', '根据新事实更新推荐选项和风险等级', '保留历史版本，不覆盖原始记录'],
  ], [1900, 4300, CONTENT_WIDTH - 6200], { header: true }),
  heading('典型输出物', 2),
  kpiStrip([
    { title: '事件卡', note: '事实、时间、来源、影响和未知项', fill: COLOR.blueLight },
    { title: '选项矩阵', note: '多个方案的条件、收益、风险和资源', fill: COLOR.orangeLight, color: COLOR.orange },
    { title: '行动清单', note: '核实、协调、批准、复评和升级条件', fill: COLOR.greenLight, color: COLOR.green },
  ]),
  ...imageParagraph(img('cases', 'emergency.png'), 565, '场景图：应急信息、事件进展、资源状态和处置任务需要在同一流程中持续更新', { ratio: 0.563 }),
  pageBreak(),
  sectionImagePair(
    img('mission', 'case-07-data-quality.png'),
    img('mission', 'case-08-evidence-check.png'),
    '场景示意图：先检查数据质量和矛盾',
    '场景示意图：关键判断进入证据核验链'
  ),
  ...imageParagraph(img('real', 'settings-alerts.png'), 665, '当前系统真实界面：符合规则的事件可触发自动诊断任务', { ratio: 0.643 }),
  ...imageParagraph(img('generated', 'situation-brief.png'), 665, '成果界面示意图：事件、风险、资源状态、时间线和优先行动建议形成统一简报', { ratio: 0.644 }),
  callout('购买价值', '系统不是替代有权人员做最终决策，而是让决策前的材料汇总、事实核验、方案比较、资源盘点和后续跟踪更快、更全、更有依据。'),
  chapterSourceNote(['智能告警', '突发情况处置SOP', '公开态势MCP', '证据状态分类与风险触发条件']),
  pageBreak()
);

// Scene 4
children.push(
  chapterBanner('04', '专项筹划与方案生成', '把目标、条件、资源和经验变成多方案、可比较、可执行的正式成果'),
  ...imageParagraph(img('cases', 'project.png'), 665, '场景图：项目筹划、实施方案、保障计划、售前方案等均可使用同一任务闭环', { ratio: 0.563 }),
  heading('从“帮我写个方案”升级为结构化筹划', 2),
  p('方案工作的价值不在文字多，而在是否真正理解目标、约束、资源、关键节点、责任关系和验收标准。阿拉丁可以将输入材料、历史案例、组织模板、专业 Skill 和外部信息组合起来，先建立事实基线，再形成多套候选方案，比较收益与风险，最后输出可执行、可审阅、可继续修改的正式文件。'),
  heading('适用范围', 2),
  table([
    ['方案类型', '典型输入', '代表性交付物'],
    ['专项行动/保障筹划', '目标、现状、能力清单、限制条件、协同要求', '总体思路、任务分解、资源保障、风险与复评条件'],
    ['项目实施方案', '需求规格、现状访谈、系统边界、进度要求', '总体架构、阶段计划、里程碑、责任矩阵、验收方案'],
    ['售前与投标方案', '招标文件、评分办法、产品能力、案例和资质', '投标判断、响应矩阵、技术方案草稿、缺口与澄清清单'],
    ['经营与管理方案', '经营数据、问题清单、历史复盘、管理目标', '问题诊断、备选措施、行动计划、跟踪指标'],
  ], [2200, 3900, CONTENT_WIDTH - 6100], { header: true }),
  heading('一套完整方案应当包含什么', 2),
  workflow([
    { title: '事实基线', note: '材料台账、已知事实、冲突和信息缺口' },
    { title: '目标约束', note: '目标、边界、时限、资源、授权和验收条件' },
    { title: '多案生成', note: '形成主方案和备选方案，不把单一路径当唯一答案' },
    { title: '比较择优', note: '比较收益、风险、资源消耗、依赖和退出条件' },
    { title: '落地交付', note: '任务分解、责任、节点、正式文档和核验清单' },
  ]),
  ...imageParagraph(img('mission', 'case-13-skills-packaging.png'), 620, '场景示意图：将专业筹划方法、模板、脚本和验收规则封装为组织 Skill', { ratio: 0.689 }),
  sectionImagePair(
    img('generated', 'skill-sop.png'),
    img('generated', 'operating-brief.png'),
    '成果界面示意图：筹划方法沉淀为可复用SOP',
    '成果界面示意图：方案关键指标、判断和交付文件集中呈现'
  ),
  heading('现有售前投标演示可一次形成的成果', 2),
  table([
    ['阶段', '成果'],
    ['材料掌握', '项目材料台账、一页投标判断'],
    ['要求拆解', '招标要求与评分响应矩阵'],
    ['方案形成', '技术方案目录及章节草稿'],
    ['能力匹配', '案例与资质匹配表'],
    ['风险控制', '材料缺口与澄清问题清单'],
    ['证据留存', '证据来源索引与验收摘要'],
  ], [2400, CONTENT_WIDTH - 2400], { header: true }),
  sectionImagePair(
    img('real', 'settings-permissions.png'),
    img('real', 'settings-sandbox.png'),
    '当前系统真实界面：关键操作按风险进行权限确认',
    '当前系统真实界面：脚本和命令保持在受控沙盒范围'
  ),
  callout('购买价值', '客户得到的不只是“更快写方案”，而是更早发现缺口、更少过度承诺、更清楚比较选项，并把成熟方案方法持续复制给整个团队。'),
  chapterSourceNote(['售前解决方案材料工作台 Skill', '报告模板', '企业知识库', '长任务规划与独立验收']),
  pageBreak()
);

// Scene 5
children.push(
  chapterBanner('05', '专题研究与决策支撑', '把网络搜索、内部案例和事实核验组织成能够进入决策的研究成果'),
  ...imageParagraph(img('mission', 'case-05-public-research.png'), 620, '场景示意图：从公开信息、专业来源和内部材料中持续汇集研究证据', { ratio: 0.689 }),
  heading('研究工作的核心问题', 2),
  p('传统调研常见两种问题：一是资料很多但没有形成判断，二是结论看似完整却说不清证据等级。阿拉丁将“检索、阅读、摘录、交叉核验、观点区分、矩阵比较、正式成文”放在同一任务中，使研究成果同时具备信息广度、证据纪律和业务可用性。'),
  heading('系统如何保证研究结果更可信', 2),
  table([
    ['研究规则', '系统表现'],
    ['限定范围', '明确研究主题、时间范围、地区、对象和判断口径'],
    ['来源分级', '区分官方原始资料、内部已验证案例、公开宣称、第三方观点和未知信息'],
    ['交叉核验', '重要结论尽可能由多个独立来源相互印证'],
    ['事实分层', '明确区分事实、观点、推断、建议和待核事项'],
    ['引用留存', '保留来源链接、发布时间、查询时间和对应结论'],
    ['业务转化', '从信息摘要进一步形成竞品矩阵、机会判断和下一步行动'],
  ], [2600, CONTENT_WIDTH - 2600], { header: true }),
  heading('典型交付物', 2),
  kpiStrip([
    { title: '研究报告', note: '现状、趋势、机会、风险与结论', fill: COLOR.blueLight },
    { title: '竞品矩阵', note: '能力、案例、证据等级和差异点', fill: COLOR.orangeLight, color: COLOR.orange },
    { title: '研究卡', note: '面向沟通或决策的一页重点材料', fill: COLOR.greenLight, color: COLOR.green },
  ]),
  ...imageParagraph(img('generated', 'research-verification.png'), 665, '成果界面示意图：事实、推断、待核项、来源矩阵和竞品比较分层呈现', { ratio: 0.644 }),
  sectionImagePair(
    img('mission', 'case-08-evidence-check.png'),
    img('real', 'settings-knowledge.png'),
    '场景示意图：每个关键结论进入证据核验链',
    '当前系统真实界面：内部知识资产、来源和索引状态'
  ),
  ...imageParagraph(img('real', 'settings-mcp.png'), 665, '当前系统真实界面：公开搜索、浏览器和业务数据工具可按任务组合接入', { ratio: 0.643 }),
  callout('购买价值', '让调研从“搜一搜、抄一抄”升级为“范围明确、证据可查、结论分级、建议可执行”的决策材料生产过程。'),
  chapterSourceNote(['Web检索与MCP', '企业知识库', '售前研究模式', '来源引用与精准验收']),
  pageBreak()
);

// Scene 6
children.push(
  chapterBanner('06', '综合办公与业务材料处理', '把发票、合同、会议、表格和经营材料直接变成可复核的正式成果'),
  ...imageParagraph(img('mission', 'case-03-invoice-audit.png'), 620, '场景示意图：批量读取发票、报销单和业务表格，自动识别差异与异常', { ratio: 0.689 }),
  heading('办公场景为什么最容易产生购买意愿', 2),
  p('这类工作每天都在发生：文件很多、规则明确、重复程度高、人工时间消耗大，而且结果必须能够复核。阿拉丁不是只在聊天窗口给一段建议，而是直接读取工作目录里的真实文件，调用文档和表格技能，生成正式报告、处理后的表格、问题清单和后续任务。'),
  heading('四类高频办公任务', 2),
  table([
    ['子场景', '系统可以完成什么', '代表性交付物'],
    ['发票与报销核验', '读取发票、报销单、行程和制度；核金额、重复票、字段缺失和标准差异', '发票台账、异常明细、待补材料清单、报销材料包'],
    ['合同与制度审查', '对照主合同、附件、补充协议和内部标准，定位付款、责任、授权和终止风险', '风险分级报告、条款修改建议、谈判要点'],
    ['会议行动闭环', '从纪要、转写和背景材料中提取决策、责任人、时限、依赖和未决问题', '结构化纪要、行动项清单、下一次议程、跟踪提醒'],
    ['表格与经营分析', '批量核对字段、金额、缺失、异常和趋势，形成可视化管理摘要', '差异核对表、异常清单、经营简报、管理层摘要'],
  ], [2200, 4100, CONTENT_WIDTH - 6300], { header: true }),
  callout('重要边界', '未接入企业财务、HR或OA系统时，系统可以完成材料读取、核验和成果生成；接入授权 API 或 MCP 后，才进一步实现系统录入、流程提交或状态回写。', { color: COLOR.blue, fill: COLOR.blueLight }),
  sectionImagePair(
    img('generated', 'spreadsheet-audit.png'),
    img('generated', 'contract-review.png'),
    '成果界面示意图：金额、字段和异常明细可复核',
    '成果界面示意图：合同原文、风险矩阵和修改建议并列'
  ),
  ...imageParagraph(img('generated', 'meeting-actions.png'), 665, '成果界面示意图：会议决策、责任人、截止时间、依赖和后续提醒形成闭环', { ratio: 0.645 }),
  ...imageParagraph(img('generated', 'operating-brief.png'), 665, '成果界面示意图：经营数据、趋势、风险和正式交付文件集中展示', { ratio: 0.644 }),
  heading('不仅适用于财务和行政', 2),
  table([
    ['部门', '典型任务'],
    ['HR', '简历与岗位要求匹配、入离职材料检查、培训资料整理、制度问答'],
    ['财务', '发票核验、报销材料整理、对账、经营数据汇总和异常检查'],
    ['法务/采购', '合同审查、条款对比、供应商材料核验和风险清单'],
    ['项目管理', '会议纪要、任务台账、项目周报、里程碑和延期风险'],
    ['综合办公室', '通知汇总、汇报材料、制度整理、文件归档和定期报告'],
  ], [2200, CONTENT_WIDTH - 2200], { header: true }),
  callout('购买价值', '客户最直观的感受是：把一整包材料交给系统，得到的不再是“建议你怎么做”，而是已经整理好、核对过、能够打开并继续流转的工作成果。'),
  chapterSourceNote(['DOCX/PDF/XLSX技能', '本地工作目录', '报告模板', '权限规则与成果验收']),
  pageBreak()
);

// Scene 7
children.push(
  chapterBanner('07', '组织知识积累与能力迭代', '让系统记住项目、理解用户、沉淀方法，并在可审核、可回滚的前提下持续成长'),
  ...imageParagraph(img('mission', 'case-15-memory-timeline.png'), 620, '场景示意图：项目背景、关键决策、偏好和成功经验沿时间持续积累', { ratio: 0.689 }),
  heading('“越用越聪明”必须是可以解释和治理的', 2),
  p('真正可用的长期记忆，不是无边界地记录一切，而是把稳定事实、临时上下文、项目经验和组织方法分层管理。系统应当知道一条记忆来自哪里、是否仍然有效、谁可以使用、何时被修改；高风险的知识合并和技能升级还必须经过人工审核。'),
  heading('四层成长机制', 2),
  table([
    ['成长层次', '沉淀内容', '带来的价值'],
    ['项目记忆', '稳定背景、历史决策、术语、约束、用户偏好和未完事项', '跨会话继续工作，减少重复说明'],
    ['知识资产', '内部材料、来源、版本、权限、索引和引用关系', '答案回到真实组织资料，降低脱离事实的风险'],
    ['组织Skill', '方法论、模板、脚本、工具链和验收标准', '把个人经验复制成团队可调用能力'],
    ['受控迭代', '从任务反馈中提出记忆合并、冲突处理和技能改进候选', '系统持续优化，同时保留审核、评测、版本和回滚'],
  ], [2100, 4200, CONTENT_WIDTH - 6300], { header: true }),
  heading('一个成熟的成长闭环', 2),
  workflow([
    { title: '记录来源', note: '保留会话、文件、项目和使用范围' },
    { title: '形成候选', note: '发现稳定规律、重复内容、冲突和可复用方法' },
    { title: '人工审核', note: '高风险记忆和技能改进不直接自动发布' },
    { title: '评测升级', note: '通过样例评测后发布新版本' },
    { title: '持续治理', note: '支持遗忘、锁定、授权、审计、同步和回滚' },
  ]),
  sectionImagePair(
    img('mission', 'case-14-knowledge-graph.png'),
    img('generated', 'knowledge-memory.png'),
    '场景示意图：知识来源、事实和关系形成可追溯网络',
    '成果界面示意图：知识资产、长期记忆、索引健康和来源引用'
  ),
  ...imageParagraph(img('real', 'settings-memory.png'), 665, '当前系统真实界面：核心记忆、会话摘要和工作区经验分层管理', { ratio: 0.643 }),
  ...imageParagraph(img('generated', 'skill-sop.png'), 665, '成果界面示意图：成功方法进一步封装为可安装、可评测、可维护的组织 Skill', { ratio: 0.644 }),
  callout('购买价值', '企业最终获得的不只是一个更熟悉某位员工的助手，而是一套能把项目知识、组织规则和成功方法沉淀为长期资产的能力系统。'),
  chapterSourceNote(['记忆中心', 'Agent画像', 'Auto Dream候选审核', 'Skill Evolution评测、发布与回滚']),
  pageBreak()
);

// Conclusion
children.push(
  heading('为什么这套系统值得购买', 1),
  p('阿拉丁智能系统的价值，不在于单项能力比某个专业软件多，而在于它能够把原本割裂的文件、数据、工具、知识和流程连成一条完整任务链，并将最终结果以正式、可核验、可继续使用的形式交给客户。'),
  table([
    ['购买理由', '客户获得什么'],
    ['从回答走向交付', '不仅得到文字建议，还得到文档、表格、报告、清单、代码和可继续处理的结果'],
    ['从单一模型走向能力工作台', '可以灵活配置模型，并通过 Skills、MCP 和业务接口持续扩展'],
    ['从一次任务走向持续流程', '定时任务、告警触发、远程调度和长任务机制让系统主动工作'],
    ['从个人工具走向组织资产', '知识、记忆、模板、SOP和技能版本可以积累、治理和复用'],
    ['从黑盒生成走向可核验执行', '任务过程、工具调用、来源引用、验收标准和失败原因可追踪'],
    ['从无边界自动化走向安全可控', '工作区限制、权限确认、沙盒、授权和回滚共同控制风险'],
  ], [2800, CONTENT_WIDTH - 2800], { header: true }),
  ...imageParagraph(img('generated', 'automation-center.png'), 665, '成果界面示意图：任务、过程、结果、异常和周期运行形成统一工作中心', { ratio: 0.644 }),
  callout('最终结论', '阿拉丁智能系统是一套能够看懂材料、连接数据、辅助研判、生成方案、执行任务、交付成果，并把经验持续沉淀下来的智能工作台。它让客户真正看到“这个系统能替我完成哪些工作”，而不仅是“这个模型能回答哪些问题”。'),
  heading('建议的销售表达', 2),
  p([text('一句话版本：', { bold: true, color: COLOR.navy }), text('把本地文件、外部数据、专业方法和自动执行连成一条可核验的任务链，直接交付可用成果。')], { indent: false }),
  p([text('面向管理者：', { bold: true, color: COLOR.navy }), text('少看材料，先看重点；少追过程，直接看证据、风险和下一步。')], { indent: false }),
  p([text('面向业务人员：', { bold: true, color: COLOR.navy }), text('把一整包真实资料交给系统，拿回能够继续修改、审批、汇报和流转的成果。')], { indent: false }),
  p([text('面向组织：', { bold: true, color: COLOR.navy }), text('让一次成功不只属于个人，而是沉淀为团队长期可复用、可评测、可升级的能力。')], { indent: false }),
  ...imageParagraph(img('mission', 'case-16-remote-dispatch.png'), 540, '场景示意图：离开电脑后仍可通过协作平台远程发起任务并接收结果', { ratio: 0.689 }),
  pageBreak(),
  heading('附录：场景、能力与图片性质说明', 1),
  table([
    ['图片类型', '在本文中的用途', '说明'],
    ['场景示意图', '帮助读者快速代入业务环境和任务复杂性', '用于说明业务场景，不作为当前软件界面截图'],
    ['成果界面示意图', '展示系统完成任务后可形成的目标交付形态', '用于展示产品化呈现方向，具体数据为演示数据'],
    ['当前系统真实界面', '证明MCP、知识库、记忆、告警、定时任务等能力已有界面入口', '来自当前项目实际界面截图'],
  ], [2200, 3500, CONTENT_WIDTH - 5700], { header: true }),
  heading('当前可直接作为项目依据的能力', 2),
  bullet('本地工作目录读取、写入和成果管理；支持将文件作为真实任务材料。'),
  bullet('DOCX、PDF、XLSX等专业技能，以及自定义 Skill/SOP 的安装和调用。'),
  bullet('MCP连接器、搜索、浏览器、公开数据和业务工具的组合调用。'),
  bullet('企业知识库、来源引用、索引管理、智能告警和定时任务。'),
  bullet('长期记忆、用户画像、记忆治理、技能改进候选、评测和回滚。'),
  bullet('长任务规划、过程进度、成果验收、缺口修复和最终报告。'),
  heading('需要按客户项目继续配置的部分', 2),
  bullet('客户专属业务API、数据库、OA、财务、HR和监控系统接口。'),
  bullet('客户行业术语、制度文件、专业规则、报告模板和验收口径。'),
  bullet('面向大规模扫描PDF的OCR、面向海量知识库的专用向量数据库和Embedding模型。'),
  bullet('正式量化性能指标需在冻结版本、固定模型、固定硬件和固定样本集上实测确认。'),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 500, after: 80 },
    children: [text('阿拉丁智能系统', { bold: true, color: COLOR.navy, size: 28 })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 0 },
    children: [text('不只回答问题，把任务真正交付。', { bold: true, color: COLOR.orange, size: 24 })],
  })
);

const doc = new Document({
  creator: 'Codex',
  title: '阿拉丁智能系统-七大应用场景与价值说明书',
  description: '阿拉丁智能系统七大应用场景、客户痛点、任务流程、输出物和购买价值说明。',
  styles: {
    default: {
      document: { run: { font: FONT, size: 21, color: COLOR.body } },
    },
    paragraphStyles: [
      {
        id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 34, bold: true, color: COLOR.navy },
        paragraph: { spacing: { before: 260, after: 140 }, outlineLevel: 0 },
      },
      {
        id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 28, bold: true, color: COLOR.ink },
        paragraph: { spacing: { before: 200, after: 120 }, outlineLevel: 1 },
      },
      {
        id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 23, bold: true, color: COLOR.blue },
        paragraph: { spacing: { before: 170, after: 100 }, outlineLevel: 2 },
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: 'body-bullets',
        levels: [{
          level: 0,
          format: LevelFormat.BULLET,
          text: '•',
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 560, hanging: 280 } } },
        }],
      },
      {
        reference: 'body-numbers',
        levels: [{
          level: 0,
          format: LevelFormat.DECIMAL,
          text: '%1.',
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 620, hanging: 300 } } },
        }],
      },
    ],
  },
  sections: [{
    properties: {
      page: {
        size: { width: A4_WIDTH, height: A4_HEIGHT },
        margin: { top: MARGIN_TOP, right: MARGIN_X, bottom: 900, left: MARGIN_X, header: 420, footer: 420 },
      },
    },
    headers: {
      default: new Header({
        children: [new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [text('阿拉丁智能系统｜七大应用场景与价值说明书', { size: 15, color: COLOR.muted })],
          spacing: { after: 0 },
        })],
      }),
    },
    footers: {
      default: new Footer({
        children: [new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [text('—  ', { size: 15, color: COLOR.muted }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 15, color: COLOR.muted }), text('  —', { size: 15, color: COLOR.muted })],
          spacing: { after: 0 },
        })],
      }),
    },
    children,
  }],
});

fs.mkdirSync(OUT_DIR, { recursive: true });
Packer.toBuffer(doc).then((buffer) => {
  fs.writeFileSync(OUT_FILE, buffer);
  console.log(OUT_FILE);
  console.log(`${Math.round(buffer.length / 1024 / 1024)} MB`);
});
