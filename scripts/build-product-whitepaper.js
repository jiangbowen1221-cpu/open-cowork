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
  PageBreak,
  PageNumber,
  PageOrientation,
  Packer,
  Paragraph,
  SectionType,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} = require('docx');

const root = path.resolve(__dirname, '..');
const outputDir = path.join(root, 'docs');
const outputFile = path.join(outputDir, '阿拉丁智能系统产品白皮书-图文版.docx');
const mediaDir = path.join(root, 'website', 'public', 'media');

const COLORS = {
  navy: '14213D',
  navy2: '1D2D50',
  orange: 'E77A57',
  orangePale: 'FBEDE7',
  blue: '2B6EEA',
  bluePale: 'EEF4FF',
  green: '2E8B66',
  greenPale: 'EAF7F1',
  ink: '1C2230',
  muted: '646B78',
  line: 'DDE2EA',
  warm: 'F7F4EF',
  white: 'FFFFFF',
};

const PAGE_WIDTH = 16838;
const PAGE_HEIGHT = 11906;
const PAGE_MARGIN = 760;
const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN * 2;
const NO_BORDER = {
  top: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
  bottom: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
  left: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
  right: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
};
const GRID_BORDER = {
  top: { style: BorderStyle.SINGLE, size: 1, color: COLORS.line },
  bottom: { style: BorderStyle.SINGLE, size: 1, color: COLORS.line },
  left: { style: BorderStyle.SINGLE, size: 1, color: COLORS.line },
  right: { style: BorderStyle.SINGLE, size: 1, color: COLORS.line },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: COLORS.line },
  insideVertical: { style: BorderStyle.SINGLE, size: 1, color: COLORS.line },
};

let figureNumber = 0;

function imagePath(relative) {
  return path.join(root, relative);
}

function extType(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return ext === 'jpg' ? 'jpeg' : ext;
}

function textParagraph(text, options = {}) {
  return new Paragraph({
    alignment: options.alignment || AlignmentType.LEFT,
    spacing: {
      before: options.before ?? 0,
      after: options.after ?? 110,
      line: options.line ?? 300,
    },
    indent: options.indent,
    border: options.border,
    children: [
      new TextRun({
        text,
        font: 'Microsoft YaHei',
        size: options.size ?? 22,
        bold: Boolean(options.bold),
        color: options.color || COLORS.ink,
        italics: Boolean(options.italics),
      }),
    ],
  });
}

function richParagraph(runs, options = {}) {
  return new Paragraph({
    alignment: options.alignment || AlignmentType.LEFT,
    spacing: {
      before: options.before ?? 0,
      after: options.after ?? 110,
      line: options.line ?? 300,
    },
    children: runs.map((run) =>
      new TextRun({
        font: 'Microsoft YaHei',
        size: run.size ?? 22,
        bold: Boolean(run.bold),
        color: run.color || COLORS.ink,
        text: run.text,
      }),
    ),
  });
}

function pageTitle(kicker, title, subtitle) {
  return [
    textParagraph(kicker, {
      size: 18,
      bold: true,
      color: COLORS.orange,
      after: 40,
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 55 },
      children: [
        new TextRun({
          text: title,
          font: 'Microsoft YaHei',
          size: 36,
          bold: true,
          color: COLORS.navy,
        }),
      ],
    }),
    textParagraph(subtitle, {
      size: 21,
      color: COLORS.muted,
      after: 110,
    }),
  ];
}

function pageBreak() {
  return new Paragraph({ children: [new PageBreak()] });
}

function imageBlock(file, title, options = {}) {
  figureNumber += 1;
  const absolute = imagePath(file);
  if (!fs.existsSync(absolute)) {
    throw new Error(`Missing image: ${absolute}`);
  }
  const width = options.width ?? 710;
  const height = options.height ?? 410;
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 45 },
      children: [
        new ImageRun({
          type: extType(absolute),
          data: fs.readFileSync(absolute),
          transformation: { width, height },
          altText: {
            title,
            description: options.description || title,
            name: `figure-${figureNumber}`,
          },
        }),
      ],
    }),
    textParagraph(`图 ${String(figureNumber).padStart(2, '0')}  ${title}`, {
      size: 16,
      color: COLORS.muted,
      alignment: AlignmentType.CENTER,
      after: options.captionAfter ?? 90,
    }),
  ];
}

function cell(text, width, options = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    borders: options.borders || NO_BORDER,
    shading: {
      fill: options.fill || COLORS.white,
      type: ShadingType.CLEAR,
    },
    margins: {
      top: options.top ?? 120,
      bottom: options.bottom ?? 120,
      left: options.left ?? 150,
      right: options.right ?? 150,
    },
    children: [
      textParagraph(text, {
        size: options.size ?? 19,
        bold: Boolean(options.bold),
        color: options.color || COLORS.ink,
        alignment: options.alignment || AlignmentType.LEFT,
        after: 0,
        line: options.line ?? 280,
      }),
    ],
  });
}

function callout(label, text, color = COLORS.orange) {
  const labelWidth = 1850;
  const textWidth = CONTENT_WIDTH - labelWidth;
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: [labelWidth, textWidth],
    borders: NO_BORDER,
    rows: [
      new TableRow({
        children: [
          cell(label, labelWidth, {
            fill: color,
            color: COLORS.white,
            bold: true,
            alignment: AlignmentType.CENTER,
          }),
          cell(text, textWidth, {
            fill: color === COLORS.orange ? COLORS.orangePale : COLORS.bluePale,
          }),
        ],
      }),
    ],
  });
}

function metricCards(items) {
  const colWidth = Math.floor(CONTENT_WIDTH / items.length);
  const widths = items.map((_, index) =>
    index === items.length - 1
      ? CONTENT_WIDTH - colWidth * (items.length - 1)
      : colWidth,
  );
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    borders: NO_BORDER,
    rows: [
      new TableRow({
        children: items.map((item, index) => {
          const width = widths[index];
          return new TableCell({
            width: { size: width, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            borders: NO_BORDER,
            shading: { fill: item.fill || COLORS.warm, type: ShadingType.CLEAR },
            margins: { top: 170, bottom: 170, left: 170, right: 170 },
            children: [
              textParagraph(item.value, {
                size: 31,
                bold: true,
                color: item.color || COLORS.navy,
                after: 35,
              }),
              textParagraph(item.label, {
                size: 18,
                color: COLORS.muted,
                after: 0,
              }),
            ],
          });
        }),
      }),
    ],
  });
}

function threePartFlow(items) {
  const colWidth = Math.floor(CONTENT_WIDTH / 3);
  const widths = [colWidth, colWidth, CONTENT_WIDTH - colWidth * 2];
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    borders: NO_BORDER,
    rows: [
      new TableRow({
        children: items.map((item, index) => {
          const width = widths[index];
          return new TableCell({
            width: { size: width, type: WidthType.DXA },
            verticalAlign: VerticalAlign.TOP,
            borders: NO_BORDER,
            shading: {
              fill: index === 1 ? COLORS.bluePale : COLORS.warm,
              type: ShadingType.CLEAR,
            },
            margins: { top: 150, bottom: 150, left: 170, right: 170 },
            children: [
              textParagraph(item.label, {
                size: 17,
                bold: true,
                color: index === 1 ? COLORS.blue : COLORS.orange,
                after: 45,
              }),
              textParagraph(item.text, {
                size: 18,
                color: COLORS.ink,
                after: 0,
                line: 270,
              }),
            ],
          });
        }),
      }),
    ],
  });
}

function capabilityTable(rows) {
  const widths = [2600, 5200, CONTENT_WIDTH - 7800];
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    borders: GRID_BORDER,
    rows: [
      new TableRow({
        children: [
          cell('能力域', widths[0], {
            fill: COLORS.navy,
            color: COLORS.white,
            bold: true,
            alignment: AlignmentType.CENTER,
            borders: GRID_BORDER,
          }),
          cell('产品能力', widths[1], {
            fill: COLORS.navy,
            color: COLORS.white,
            bold: true,
            alignment: AlignmentType.CENTER,
            borders: GRID_BORDER,
          }),
          cell('业务价值', widths[2], {
            fill: COLORS.navy,
            color: COLORS.white,
            bold: true,
            alignment: AlignmentType.CENTER,
            borders: GRID_BORDER,
          }),
        ],
      }),
      ...rows.map(
        (row, index) =>
          new TableRow({
            children: [
              cell(row[0], widths[0], {
                fill: index % 2 ? COLORS.white : COLORS.warm,
                bold: true,
                color: COLORS.navy,
                borders: GRID_BORDER,
              }),
              cell(row[1], widths[1], {
                fill: index % 2 ? COLORS.white : COLORS.warm,
                borders: GRID_BORDER,
              }),
              cell(row[2], widths[2], {
                fill: index % 2 ? COLORS.white : COLORS.warm,
                borders: GRID_BORDER,
              }),
            ],
          }),
      ),
    ],
  });
}

function screenPage(config) {
  return [
    ...pageTitle(config.kicker, config.title, config.subtitle),
    ...imageBlock(config.image, config.caption || config.title, {
      width: config.width || 710,
      height: config.height || 410,
      captionAfter: 70,
    }),
    callout(config.calloutLabel || '关键价值', config.callout, config.calloutColor),
    pageBreak(),
  ];
}

function scenarioPage(config) {
  return [
    ...pageTitle('03 战备值班典型场景', config.title, config.subtitle),
    ...imageBlock(config.image, `${config.title}：示例成果预览`, {
      width: 620,
      height: config.explanation ? 300 : 365,
      captionAfter: config.explanation ? 15 : 25,
    }),
    threePartFlow([
      { label: '输入', text: config.input },
      { label: '智能体执行', text: config.process },
      { label: '可交付结果', text: config.output },
    ]),
    ...(config.explanation
      ? [
          textParagraph('', { after: 35 }),
          callout('提效与单位价值', config.explanation, COLORS.blue),
        ]
      : []),
    pageBreak(),
  ];
}

function coverSection() {
  const logo = imagePath('public/logo.png');
  const hero = imagePath('website/public/media/mission/hero-particle-globe.png');
  return {
    properties: {
      page: {
        size: {
          width: PAGE_HEIGHT,
          height: PAGE_WIDTH,
          orientation: PageOrientation.LANDSCAPE,
        },
        margin: {
          top: 700,
          right: 850,
          bottom: 650,
          left: 850,
        },
      },
    },
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 35 },
        children: [
          new ImageRun({
            type: 'png',
            data: fs.readFileSync(logo),
            transformation: { width: 54, height: 54 },
            altText: {
              title: '阿拉丁智能系统标志',
              description: '阿拉丁智能系统产品标志',
              name: 'product-logo',
            },
          }),
        ],
      }),
      textParagraph('阿拉丁智能系统', {
        size: 40,
        bold: true,
        color: COLORS.navy,
        alignment: AlignmentType.CENTER,
        after: 20,
      }),
      textParagraph('产品白皮书', {
        size: 34,
        bold: true,
        color: COLORS.orange,
        alignment: AlignmentType.CENTER,
        after: 20,
      }),
      textParagraph('本地优先的 AI 智能体工作台：连接文件、数据、工具与流程，把任务做到交付', {
        size: 18,
        color: COLORS.muted,
        alignment: AlignmentType.CENTER,
        after: 50,
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 35 },
        children: [
          new ImageRun({
            type: 'png',
            data: fs.readFileSync(hero),
            transformation: { width: 560, height: 315 },
            altText: {
              title: '智能体能力网络示意',
              description: '阿拉丁智能系统连接模型、工具、数据与工作流的能力网络示意图',
              name: 'cover-hero',
            },
          }),
        ],
      }),
      richParagraph(
        [
          { text: '版本 3.3.1', bold: true, color: COLORS.navy, size: 16 },
          { text: '  |  截图基准：Windows 当前运行实例  |  2026 年 7 月', color: COLORS.muted, size: 16 },
        ],
        { alignment: AlignmentType.CENTER, after: 0 },
      ),
      pageBreak(),
    ],
  };
}

const uiScreens = [
  {
    kicker: '02 产品体验',
    title: '统一工作台：从一句话目标开始',
    subtitle: '首页把会话、工作目录、附件、专项应用和任务模式放在同一入口，降低智能体使用门槛。',
    image: 'website/public/media/real/app-home.png',
    caption: '阿拉丁智能系统首页与任务输入区',
    callout: '用户无需先理解复杂工具链，只需选择工作目录、添加材料并描述目标；系统在任务过程中按需调用技能与连接器。',
  },
  {
    kicker: '02 产品体验',
    title: '会话工作台：过程可见，结果可取',
    subtitle: '任务执行过程、历史会话和工作目录保持在同一桌面上下文中。',
    image: 'website/public/media/aladdin-workbench-real.png',
    caption: '会话工作台与任务历史',
    callout: '普通对话适合快速协作；精准模式强调真实资料、逐项核验和结果可追溯，复杂任务可持续执行。',
  },
  {
    kicker: '02 产品体验',
    title: '多模型接入：按任务与成本灵活选择',
    subtitle: '支持 OpenRouter、Anthropic、OpenAI、Gemini、Ollama 与更多兼容模型入口。',
    image: 'website/public/media/aladdin-models-real.png',
    caption: 'API 提供商与模型配置界面',
    callout: '配置方案在本地保存，可按工作区切换；支持自定义 Base URL、模型 ID、上下文窗口和最大输出 Token。',
  },
  {
    kicker: '02 产品体验',
    title: 'Skills 技能：把方法、规范和脚本变成可复用能力',
    subtitle: '技能既能从目录加载，也能通过链接安装，并支持将 SOP 固化为下一次可直接调用的能力。',
    image: 'website/public/media/aladdin-skills-real.png',
    caption: '技能管理、链接安装与 SOP 生成技能界面',
    callout: '技能让“偶尔做成一次”升级为“按统一方法反复做成”，适合文档、数据、研发、研究、应急和组织 SOP。',
  },
  {
    kicker: '02 产品体验',
    title: 'MCP 连接器：把智能体连接到外部工具',
    subtitle: '通过标准连接协议接入浏览器、知识系统、业务 API、检索服务和自定义工具。',
    image: 'website/public/media/real/settings-mcp.png',
    caption: 'MCP 连接器管理界面',
    callout: '连接器把模型的理解能力延伸到真实系统操作；工具可按场景启停，便于形成受控的能力边界。',
  },
  {
    kicker: '02 产品体验',
    title: '运行权限：让每次关键动作可审查',
    subtitle: '针对读取、写入、命令执行和外部调用设置允许、询问或拒绝策略。',
    image: 'website/public/media/real/settings-permissions.png',
    caption: '运行权限与确认策略界面',
    callout: '高风险动作进入显式确认链路，日常低风险动作可按规则放行，在效率与安全之间取得可配置平衡。',
  },
  {
    kicker: '02 产品体验',
    title: '沙盒隔离：把执行限制在可控环境',
    subtitle: '工作目录边界、路径守卫与虚拟机隔离共同构成执行安全底座。',
    image: 'website/public/media/real/settings-sandbox.png',
    caption: '沙盒与隔离环境配置界面',
    callout: 'Windows 可使用 WSL2，macOS 可使用 Lima；不可用时仍保留工作区路径限制与权限确认。',
  },
  {
    kicker: '02 产品体验',
    title: '企业知识库：让内部资料可检索、可引用',
    subtitle: '知识资产经过解析、分块与索引后，可在任务中被检索，并保留来源线索。',
    image: 'website/public/media/real/settings-knowledge.png',
    caption: '企业知识库管理与检索界面',
    callout: '适合制度、产品、项目、研发、运维和行业资料；回答不只给结论，也能回到原始资料核查。',
  },
  {
    kicker: '02 产品体验',
    title: '长期记忆：沉淀偏好、背景和工作经验',
    subtitle: '把长期有效的信息从单次会话中抽离，形成可管理、可修正的记忆资产。',
    image: 'website/public/media/real/settings-memory.png',
    caption: '长期记忆与工作区经验管理界面',
    callout: '记忆减少重复交代，适合跨周项目、固定客户、长期研究和团队工作规范；用户可查看与管理记忆内容。',
  },
  {
    kicker: '02 产品体验',
    title: '智能告警：事件触发后自动诊断与处置',
    subtitle: '将事件源、触发规则、诊断步骤和输出动作串成可追踪工作流。',
    image: 'website/public/media/real/settings-alerts.png',
    caption: '智能告警与事件诊断配置界面',
    callout: '适用于运维异常、业务指标波动、数据质量问题、风险事件和应急监测。',
  },
  {
    kicker: '02 产品体验',
    title: '定时任务：让固定工作按计划自动运行',
    subtitle: '按时间计划执行 Prompt，可指定工作目录、模型和任务要求。',
    image: 'website/public/media/real/settings-schedule.png',
    caption: '定时任务配置与运行记录界面',
    callout: '周报、日报、巡检、数据汇总和风险扫描可转为“无人值守但可追踪”的周期任务。',
  },
  {
    kicker: '02 产品体验',
    title: '远程控制：从协作工具发起桌面任务',
    subtitle: '通过飞书、Slack 等渠道远程提交任务并接收结果。',
    image: 'website/public/media/real/settings-remote.png',
    caption: '远程控制与协作渠道配置界面',
    callout: '团队成员可以在常用协作入口中调度智能体，同时由桌面端保留本地文件、权限和执行环境。',
  },
  {
    kicker: '02 产品体验',
    title: '长任务执行：工具调用、产物和上下文同步可见',
    subtitle: '任务过程展示文件读取、命令、思考、连接器和产物，支持从过程回到结果。',
    image: 'website/public/media/aladdin-report-run-real.png',
    caption: '报告生成任务的执行过程、连接器与产物列表',
    callout: '交付不仅是一段回答，还可以是 Word、PDF、PPT、Excel、代码、数据文件或可继续使用的项目资产。',
  },
];

const scenarios = [
  {
    title: '战备值班交接班',
    subtitle: '汇总夜间要情、未结事项和接班任务，让跨班信息连续、责任明确。',
    image: 'docs/whitepaper-readiness-assets/handover.png',
    input: '各席位报送、值班日志、任务记录、告警回执和上一班交班摘录。',
    process: '统一时间，合并重复事项，识别未报、冲突、过期和待核信息。',
    output: '领导摘要、重点事项、下一班任务、待核清单和来源索引。',
  },
  {
    title: '早交班要情简报',
    subtitle: '把夜间情况、当前未结、今日风险和接班注意事项压缩为正式文书。',
    image: 'docs/whitepaper-readiness-assets/morning.png',
    input: '夜间报送、监测记录、值班群消息、席位状态和当日任务安排。',
    process: '区分事实、判断、建议和请求，只提炼变化、异常、风险与待决事项。',
    output: '早交班正文、各席位状态表、未报与冲突清单及 Word 文书。',
    explanation: '该场景把夜间材料遍历、问题识别和固定格式成文自动化，值班员由逐份阅读摘抄转为核实关键事实；单位可明显缩短交班准备时间，减少漏报、错报和口径不一致，并沉淀统一的早交班文书规范。',
  },
  {
    title: '指挥席位晚汇报',
    subtitle: '汇总当日变化、处置结果、未闭环事项、次日计划和跨班跟踪任务。',
    image: 'docs/whitepaper-readiness-assets/evening.png',
    input: '当日任务、席位报送、处置回执、资源台账、会商纪要和报告模板。',
    process: '对照计划与实际，排除旧版资料，暴露资料冲突和无法判断项。',
    output: '晚汇报正文、跨班事项清单、待领导决定项和资料来源附件。',
    explanation: '该场景自动对照当日任务与实际进展，汇总处置结果、跨班事项和待决问题，减少各席位反复催报与人工拼稿；单位能够更快形成可供会商的晚汇报，保持跨班任务连续并为次日工作提供清晰底稿。',
  },
  {
    title: '多源预警线索核验',
    subtitle: '交叉比对监测提示、席位报送、公开信息和日志证据，防止误报。',
    image: 'docs/whitepaper-readiness-assets/alert.png',
    input: '预警提示、监测日志、席位报告、公开来源和历史状态记录。',
    process: '按事件对象、区域和时间窗归并，标记多源佐证、单源待核与状态冲突。',
    output: '预警核验表、证据矩阵、可信度说明和催报核实清单。',
    explanation: '该场景把多来源线索放进统一证据链中，自动区分已核事实、单源待核、冲突和过期信息，帮助值班员把精力集中在真正需要电话核实的少数事项上；单位可降低误报风险，并形成可追溯的预警核验机制。',
  },
  {
    title: '战备状态检查与整改',
    subtitle: '围绕人员、通信、系统、文书和保障项目逐项检查并形成闭环。',
    image: 'docs/whitepaper-readiness-assets/inspection.png',
    input: '检查清单、签到回执、链路测试、系统日志、文书目录和保障台账。',
    process: '逐项核对状态与证据，将异常转为有责任、有时限的整改任务。',
    output: '检查总表、问题整改单、复核记录和只呈现异常的领导摘要。',
  },
  {
    title: '值班席位在位与替补安排',
    subtitle: '核对排班、签到、任务负荷和替补关系，及时发现空岗与未确认状态。',
    image: 'docs/whitepaper-readiness-assets/seats.png',
    input: '值班排班、签到回执、席位任务、替补名单和权限状态。',
    process: '对照排班与实际回执，识别空岗、重复安排、任务过载和权限缺口。',
    output: '席位状态表、空岗提醒、替补建议和任务迁移清单。',
    explanation: '该场景自动核对排班、签到、任务负荷和替补关系，及时发现空岗、重叠安排与权限未就绪问题；值班部门可减少临时找人和重复确认，让关键席位始终有人负责、有人替补、任务有人承接。',
  },
  {
    title: '装备与保障资源状态核查',
    subtitle: '区分账面数量与当前可用量，审查位置、人员、运力和维护状态。',
    image: 'docs/whitepaper-readiness-assets/resources.png',
    input: '装备台账、保障物资、车辆人员、维护记录、位置和盘点时间。',
    process: '检查资源状态字段完整性，识别过期台账和缺少可用量的数据。',
    output: '资源状态表、数据缺口单、影响说明和谨慎的保障摘要。',
    explanation: '该场景不只统计账面数量，而是核查当前可用量、位置、人员、运力和维护状态，避免把“有台账”误判为“能立即使用”；单位可更快掌握真实保障能力，提前暴露资料缺口和维护风险。',
  },
  {
    title: '跨班任务闭环跟踪',
    subtitle: '让值班任务具有责任席位、完成时限、验收标准和闭环证据。',
    image: 'docs/whitepaper-readiness-assets/followup.png',
    input: '任务指令、责任席位、完成时限、阶段回执、结果文件和复核记录。',
    process: '持续更新任务状态，识别超时、待验收和缺少结果证据的事项。',
    output: '任务台账、超时催办、验收清单和可跨班延续的上下文。',
    explanation: '该场景把口头交办变成有责任席位、完成时限、验收标准和结果证据的闭环任务，自动提示超时和待验收事项；单位可减少跨班遗忘和重复催办，让每项任务连续跟踪、结果可查、责任清晰。',
  },
  {
    title: '突发情况快速核查',
    subtitle: '将事件、资源与报送规则放进同一核查链路，形成决策前信息底稿。',
    image: 'docs/whitepaper-readiness-assets/incident.png',
    input: '事件报送、监测线索、资源信息、联络规则、措施回执和现场补报。',
    process: '拆分已核事实、待核线索和资源缺口，按时间线记录措施与回执。',
    output: '事件核查报告、处置时间线、待核问题和下一步核实对象。',
    explanation: '该场景在突发情况出现后快速汇总事件、资源、规则和回执，拆分已核事实与待核线索并形成时间线；值班员可减少多表查找和信息拼接，单位能更快获得可靠的决策前底稿，同时避免把不确定信息写成结论。',
  },
  {
    title: '公开信息态势参考',
    subtitle: '从授权公开源获取环境、风险与公开异常信息，并保留来源和局限。',
    image: 'docs/whitepaper-readiness-assets/opensource.png',
    input: '查询区域、时间范围、公开数据连接器和需要关注的信息类型。',
    process: '实际调用公开源，记录取得时间；未返回的数据明确写明不足。',
    output: '公开态势简报、变化摘要、来源清单和局限性说明。',
    explanation: '该场景自动调用已授权公开数据源，记录取得时间、来源和未返回项，把临时上网查找转为可复核的公开态势简报；单位可缩短公开信息收集时间，同时保留数据边界和专业研判责任。',
  },
  {
    title: '定时巡检与异常提醒',
    subtitle: '按计划收集报送、检查连接状态、形成阶段摘要并把异常转人工核验。',
    image: 'docs/whitepaper-readiness-assets/scheduled.png',
    input: '巡检计划、报送时限、连接器状态、日志来源和阶段汇报模板。',
    process: '周期执行检查，保留运行与重试记录，只推送需要人工关注的异常。',
    output: '巡检记录、异常提醒、阶段摘要和后续人工复核任务。',
    explanation: '该场景把固定时点的报送检查、连接状态检查和阶段摘要转为自动巡检，只把异常和超时事项推给值班员；单位可减少机械重复检查，提升夜间和连续值守覆盖率，并保留完整运行记录。',
  },
  {
    title: '远程调度与任务回执',
    subtitle: '通过授权协作渠道下达值班任务，由桌面端执行并回传状态与交付物。',
    image: 'docs/whitepaper-readiness-assets/remote.png',
    input: '授权用户、协作渠道、任务要求、工作目录和需要调用的能力。',
    process: '校验用户与任务上下文，在桌面端执行；敏感动作仍进入人工确认。',
    output: '任务回执、执行状态、交付链接和完整审计记录。',
    explanation: '该场景允许授权人员从常用协作渠道调度桌面端任务，并持续接收执行状态、交付物和异常回执；单位可缩短指令传递链路，同时把文件、权限和敏感操作继续保留在受控桌面环境中。',
  },
];

function mainSection() {
  const children = [];

  children.push(
    ...pageTitle(
      '白皮书导读',
      '一份以真实界面和可交付场景为主的产品说明',
      '本白皮书不是功能名词清单，而是从“怎么开始、怎么执行、怎么交付、怎么治理”四个角度介绍阿拉丁智能系统。',
    ),
    metricCards([
      { value: '25 张', label: '当前界面与场景成果截图', fill: COLORS.orangePale, color: COLORS.orange },
      { value: '12 类', label: '高频业务场景', fill: COLORS.bluePale, color: COLORS.blue },
      { value: '13 组', label: '核心产品界面', fill: COLORS.greenPale, color: COLORS.green },
      { value: '本地优先', label: '工作区、权限与执行边界', fill: COLORS.warm, color: COLORS.navy },
    ]),
    textParagraph('', { after: 70 }),
    capabilityTable([
      ['01 产品定位', '面向个人与企业的桌面 AI 智能体工作台', '从聊天工具升级为任务执行与交付平台'],
      ['02 能力全景', '多模型、Skills、MCP、沙盒、知识库、记忆、告警、定时与远程控制', '形成可组合、可治理的能力底座'],
      ['03 战备值班场景', '交接班、早晚汇报、预警核实、战备检查、资源保障、巡检与调度', '覆盖战备值班核心工作闭环'],
      ['04 技术与安全', 'Electron 桌面、Agent Runtime、SQLite、路径守卫、WSL2/Lima', '兼顾本地效率、可追踪与安全隔离'],
      ['05 交付路线', '试点、模板化、技能化、连接器化、自动化与规模化治理', '以小场景起步，逐步沉淀组织能力'],
    ]),
    pageBreak(),
  );

  children.push(
    ...pageTitle(
      '01 产品定位',
      '阿拉丁智能系统是什么',
      '一个运行在本地桌面的 AI 智能体工作台：理解目标、读取资料、调用工具、执行任务、核验过程并交付可用成果。',
    ),
    threePartFlow([
      {
        label: '理解',
        text: '通过多模型与上下文理解自然语言目标、业务背景和已有材料。',
      },
      {
        label: '行动',
        text: '在受控工作区内操作文件、执行命令，并通过 Skills、MCP 与 GUI 工具完成任务。',
      },
      {
        label: '沉淀',
        text: '把结果、知识、模板、技能、记忆、告警与定时任务沉淀为组织可复用资产。',
      },
    ]),
    textParagraph('', { after: 75 }),
    callout(
      '产品主张',
      '把“我问、AI 答”升级为“我给目标和材料，智能体持续执行、逐项核验并给出可继续使用的交付物”。',
      COLORS.orange,
    ),
    textParagraph('', { after: 80 }),
    capabilityTable([
      ['任务入口', '自然语言、文件附件、工作目录、专项应用', '让业务人员从目标而不是工具开始'],
      ['执行引擎', 'Agent Runtime、目标模式、会话上下文、流式进度', '复杂任务可持续推进'],
      ['能力扩展', 'Skills、MCP、Web、Computer Use、业务 API', '连接真实工具与业务系统'],
      ['知识资产', '企业知识库、长期记忆、报告模板', '减少重复交代与重复劳动'],
      ['自动化', '告警工作流、定时任务、远程控制', '从单次使用走向持续运行'],
      ['安全治理', '工作区限制、权限确认、沙盒隔离、日志诊断', '让执行有边界、有记录'],
    ]),
    pageBreak(),
  );

  children.push(
    ...pageTitle(
      '01 产品定位',
      '从输入到交付：一条完整的智能体工作链',
      '产品价值不止来自模型，而来自模型、工具、数据、规则和交付标准的组合。',
    ),
    metricCards([
      { value: '01', label: '选择工作目录与材料', fill: COLORS.warm },
      { value: '02', label: '描述目标与验收标准', fill: COLORS.orangePale, color: COLORS.orange },
      { value: '03', label: '调用技能、连接器与工具', fill: COLORS.bluePale, color: COLORS.blue },
      { value: '04', label: '核验并交付可用成果', fill: COLORS.greenPale, color: COLORS.green },
    ]),
    textParagraph('', { after: 80 }),
    capabilityTable([
      ['准备', '选择文件夹、添加 Word/PDF/Excel/图片/代码等材料', '明确数据边界与任务上下文'],
      ['规划', '识别目标、拆解步骤、确认约束与验收标准', '减少偏航与反复沟通'],
      ['执行', '读取、搜索、计算、生成、修改、浏览器与桌面操作', '把语言理解转成真实动作'],
      ['核验', '检查来源、结构、数值、格式、测试结果与交付完整性', '避免“看起来完成”'],
      ['交付', '生成文档、表格、演示、代码、数据、图表或项目资产', '结果可下载、可打开、可继续使用'],
      ['沉淀', '保存会话、记忆、模板、技能和自动化配置', '让组织能力随使用增长'],
    ]),
    textParagraph('', { after: 55 }),
    callout(
      '适用对象',
      '需要高频处理资料、生成正式成果、跨工具协作或把重复工作标准化的个人、项目组与企业部门。',
      COLORS.blue,
    ),
    pageBreak(),
  );

  for (const screen of uiScreens) {
    children.push(...screenPage(screen));
  }

  for (const scenario of scenarios) {
    children.push(...scenarioPage(scenario));
  }

  children.push(
    ...pageTitle(
      '04 技术与安全',
      '技术架构：桌面入口、智能体运行时与能力扩展层',
      '当前产品采用 Electron + React/Vite 桌面架构，通过主进程管理智能体、数据、工具、沙盒和系统能力。',
    ),
    capabilityTable([
      ['体验层', '桌面工作台、会话、专项应用、设置中心、任务状态与产物预览', '提供统一可视入口'],
      ['智能体运行层', 'Agent Runner、会话管理、目标编排、上下文与流式执行', '负责理解、规划、执行与持续推进'],
      ['能力层', 'Skills、MCP、工具执行、Computer Use、知识、记忆、报告、告警、定时', '组合业务能力与自动化能力'],
      ['数据层', 'SQLite 会话与状态、工作区文件、向量索引、配置与日志', '保存运行证据与组织资产'],
      ['隔离与系统层', 'Electron 主进程、路径解析、权限规则、WSL2/Lima、Node 运行环境', '提供本地执行与安全边界'],
    ]),
    textParagraph('', { after: 80 }),
    threePartFlow([
      {
        label: '主进程',
        text: '负责应用生命周期、IPC、数据库、Agent、Skills、MCP、沙盒、记忆、定时与远程能力。',
      },
      {
        label: '渲染进程',
        text: '负责工作台、会话、设置、进度、权限确认、结果与上下文呈现。',
      },
      {
        label: '扩展资源',
        text: '技能目录、连接器配置、内置运行时与客户交付资源随安装包提供。',
      },
    ]),
    pageBreak(),
  );

  children.push(
    ...pageTitle(
      '04 技术与安全',
      '安全与数据边界：本地优先、分层控制',
      '系统以“数据在哪里、动作由谁授权、执行在哪发生、过程如何追踪”为核心建立安全边界。',
    ),
    capabilityTable([
      ['本地优先', '应用、会话数据库、工作目录、技能和配置主要保留在本机', '减少不必要的数据搬运'],
      ['模型通信', '仅向用户配置的模型服务发送任务所需上下文', '模型与数据路径由客户选择'],
      ['工作区边界', '文件操作受选择的工作目录与路径规则限制', '避免越界读取和写入'],
      ['权限确认', '敏感动作按规则允许、询问或拒绝', '关键操作由人审查'],
      ['沙盒执行', 'Windows WSL2、macOS Lima；不可用时保留路径守卫', '隔离命令和依赖环境'],
      ['可追踪性', '会话、工具调用、任务状态、产物和日志可回看', '便于审计、诊断和复盘'],
      ['交付控制', '客户安装包与授权管理材料可分离保管', '支持受控分发与机器授权策略'],
    ]),
    textParagraph('', { after: 80 }),
    callout(
      '责任边界',
      '模型服务的数据政策、联网工具的访问范围与业务资料敏感级别，应由部署方结合自身制度进行配置与审查。',
      COLORS.orange,
    ),
    pageBreak(),
  );

  children.push(
    ...pageTitle(
      '05 交付路线',
      '部署与集成：从单机试点到组织能力中心',
      '本次截图基准为 Windows 版 3.3.1；产品架构同时面向 Windows 与 macOS，企业部署可按网络与权限要求裁剪。',
    ),
    capabilityTable([
      ['单机使用', '安装桌面端，配置模型，选择工作目录', '最快形成个人生产力'],
      ['部门试点', '导入模板、知识库和 3—5 个高频 Skills', '验证业务价值与安全边界'],
      ['系统连接', '接入 MCP、业务 API、浏览器、知识系统和协作平台', '让智能体进入真实工作链'],
      ['自动化运行', '启用定时任务、告警工作流和远程调度', '覆盖周期性与事件驱动任务'],
      ['规模治理', '统一技能规范、权限策略、日志诊断、版本与授权管理', '形成组织级能力中心'],
    ]),
    textParagraph('', { after: 70 }),
    metricCards([
      { value: 'Windows', label: '当前仓库已有 x64 安装交付物', fill: COLORS.bluePale, color: COLORS.blue },
      { value: 'macOS', label: '架构与构建方案支持', fill: COLORS.warm, color: COLORS.navy },
      { value: '离线/内网', label: '可结合本地模型与内网连接器', fill: COLORS.greenPale, color: COLORS.green },
      { value: '受控授权', label: '客户包与授权管理可分离', fill: COLORS.orangePale, color: COLORS.orange },
    ]),
    pageBreak(),
  );

  children.push(
    ...pageTitle(
      '05 交付路线',
      '建议实施方法：先做成一个场景，再复制一类能力',
      '智能体项目的成功标准不是“接入了多少模型”，而是“是否稳定交付了业务结果，并能被下一次复用”。',
    ),
    threePartFlow([
      {
        label: '阶段一：试点',
        text: '选择资料明确、结果可验收、频率较高的场景；用真实材料完成端到端验证。',
      },
      {
        label: '阶段二：标准化',
        text: '固化模板、提示、工具、权限与验收标准，形成可复用 Skills 和专项应用。',
      },
      {
        label: '阶段三：规模化',
        text: '接入知识与业务系统，增加定时、告警和远程调度，并建立版本与审计机制。',
      },
    ]),
    textParagraph('', { after: 70 }),
    capabilityTable([
      ['场景选择', '高频、重复、资料可得、输出可验收', '优先获得可量化收益'],
      ['验收指标', '时间、准确率、完整性、可追溯、可编辑、可复用', '避免只评估语言效果'],
      ['人机边界', '高风险决策、敏感数据和对外发送保留人工确认', '确保责任清晰'],
      ['能力沉淀', '每次交付后更新模板、技能、知识与规则', '让系统持续变得更懂业务'],
      ['治理机制', '明确能力负责人、版本、数据范围、权限和问题反馈', '保障长期稳定使用'],
    ]),
    textParagraph('', { after: 60 }),
    callout(
      '建议首批场景',
      '早交班要情简报、指挥席位晚汇报、预警线索核验、战备状态检查、跨班任务闭环和公开信息态势参考。',
      COLORS.blue,
    ),
    pageBreak(),
  );

  children.push(
    ...pageTitle(
      '结语',
      '让智能体成为可执行、可核验、可沉淀的数字工作伙伴',
      '阿拉丁智能系统的目标，是把模型能力放进真实工作环境：围绕资料、工具、流程和交付标准持续完成任务。',
    ),
    metricCards([
      { value: '可执行', label: '不止回答，能调用工具完成动作', fill: COLORS.orangePale, color: COLORS.orange },
      { value: '可核验', label: '过程、来源、产物和日志可追踪', fill: COLORS.bluePale, color: COLORS.blue },
      { value: '可治理', label: '工作区、权限、沙盒和连接器有边界', fill: COLORS.greenPale, color: COLORS.green },
      { value: '可沉淀', label: '知识、记忆、模板和技能持续复用', fill: COLORS.warm, color: COLORS.navy },
    ]),
    textParagraph('', { after: 85 }),
    callout(
      '产品定位',
      '本地优先的 AI 智能体工作台，连接文件、数据、工具与流程，把任务做到交付。',
      COLORS.orange,
    ),
    textParagraph('', { after: 100 }),
    textParagraph('阿拉丁智能系统 3.3.1  |  产品白皮书（图文版）', {
      size: 24,
      bold: true,
      color: COLORS.navy,
      alignment: AlignmentType.CENTER,
      after: 45,
    }),
    textParagraph('文档依据：当前仓库代码、产品文档、当前运行界面与场景成果素材。', {
      size: 18,
      color: COLORS.muted,
      alignment: AlignmentType.CENTER,
      after: 0,
    }),
  );

  return {
    properties: {
      type: SectionType.CONTINUOUS,
      page: {
        size: {
          width: PAGE_HEIGHT,
          height: PAGE_WIDTH,
          orientation: PageOrientation.LANDSCAPE,
        },
        margin: {
          top: PAGE_MARGIN,
          right: PAGE_MARGIN,
          bottom: PAGE_MARGIN,
          left: PAGE_MARGIN,
        },
      },
    },
    headers: {
      default: new Header({
        children: [
          new Paragraph({
            border: {
              bottom: {
                style: BorderStyle.SINGLE,
                size: 4,
                color: COLORS.line,
                space: 4,
              },
            },
            children: [
              new TextRun({
                text: '阿拉丁智能系统  /  产品白皮书',
                font: 'Microsoft YaHei',
                size: 16,
                color: COLORS.muted,
              }),
            ],
          }),
        ],
      }),
    },
    footers: {
      default: new Footer({
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [
              new TextRun({
                text: 'ALADDIN INTELLIGENT SYSTEM   |   ',
                font: 'Arial',
                size: 15,
                color: COLORS.muted,
              }),
              new TextRun({
                children: [PageNumber.CURRENT],
                font: 'Arial',
                size: 15,
                color: COLORS.muted,
              }),
            ],
          }),
        ],
      }),
    },
    children,
  };
}

async function build() {
  const doc = new Document({
    creator: 'OpenAI Codex',
    title: '阿拉丁智能系统产品白皮书（图文版）',
    description: '阿拉丁智能系统 3.3.1 产品白皮书，包含真实产品界面、典型场景、技术架构、安全治理与实施路线。',
    styles: {
      default: {
        document: {
          run: {
            font: 'Microsoft YaHei',
            size: 22,
            color: COLORS.ink,
          },
          paragraph: {
            spacing: { line: 300 },
          },
        },
      },
      paragraphStyles: [
        {
          id: 'Heading1',
          name: 'Heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: {
            font: 'Microsoft YaHei',
            size: 36,
            bold: true,
            color: COLORS.navy,
          },
          paragraph: {
            outlineLevel: 0,
            spacing: { before: 0, after: 60 },
          },
        },
      ],
    },
    sections: [coverSection(), mainSection()],
  });

  fs.mkdirSync(outputDir, { recursive: true });
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outputFile, buffer);
  process.stdout.write(`${outputFile}\n`);
  process.stdout.write(`figures=${figureNumber}\n`);
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
