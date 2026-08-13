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

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'deliverables');
const OUT_FILE = path.join(OUT_DIR, '阿拉丁智能系统-功能与性能指标说明书.docx');
const HTML_FILE = path.join(OUT_DIR, '阿拉丁智能系统-功能与性能指标说明书.html');
const MEDIA = path.join(ROOT, 'website', 'public', 'media');
const FONT = 'Microsoft YaHei';

const COLOR = {
  navy: '102A43', blue: '1769E0', cyan: '1F8EA8', orange: 'EA6A2A',
  green: '16845B', red: 'BF3B3B', ink: '17212F', body: '344054',
  muted: '667085', line: 'D5DCE5', soft: 'F4F7FA', white: 'FFFFFF',
  greenLight: 'E9F7F1', blueLight: 'EAF2FF', orangeLight: 'FFF0E7', redLight: 'FDECEC',
};

const A4_W = 11906;
const A4_H = 16838;
const LAND_W = 16838;
const LAND_H = 11906;
const LAND_MARGIN = 850;
const LAND_CONTENT = LAND_W - LAND_MARGIN * 2;

function tr(value, options = {}) {
  return new TextRun({
    text: String(value), font: FONT, size: options.size || 19,
    bold: Boolean(options.bold), italics: Boolean(options.italics),
    color: options.color || COLOR.body,
  });
}

function para(value, options = {}) {
  const children = Array.isArray(value) ? value : [tr(value, options)];
  return new Paragraph({
    children,
    alignment: options.alignment || AlignmentType.JUSTIFIED,
    spacing: { before: options.before || 0, after: options.after ?? 110, line: options.line || 300 },
    indent: options.indent === false ? undefined : { firstLine: options.firstLine ?? 400 },
    keepNext: options.keepNext,
    pageBreakBefore: options.pageBreakBefore,
  });
}

function heading(value, level = 1, options = {}) {
  return new Paragraph({
    heading: level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
    children: [tr(value, {
      bold: true,
      size: level === 1 ? 31 : level === 2 ? 25 : 21,
      color: level === 1 ? COLOR.navy : COLOR.ink,
    })],
    spacing: { before: options.before ?? (level === 1 ? 220 : 160), after: options.after ?? 100 },
    keepNext: true,
    pageBreakBefore: options.pageBreakBefore,
  });
}

function pageBreak() {
  return new Paragraph({ children: [new PageBreak()] });
}

function bullet(value, level = 0) {
  return new Paragraph({
    numbering: { reference: 'bullets', level },
    children: [tr(value, { size: 19 })],
    spacing: { after: 70, line: 285 },
  });
}

const thin = { style: BorderStyle.SINGLE, size: 1, color: COLOR.line };
const borders = { top: thin, bottom: thin, left: thin, right: thin };

function cell(children, width, options = {}) {
  const body = Array.isArray(children) ? children : [para(children, { indent: false, after: 0, line: 270 })];
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders,
    shading: { fill: options.fill || COLOR.white, type: ShadingType.CLEAR },
    verticalAlign: options.verticalAlign || VerticalAlign.CENTER,
    margins: { top: options.vMargin || 80, bottom: options.vMargin || 80, left: 100, right: 100 },
    children: body,
  });
}

function cellText(value, width, options = {}) {
  return cell([new Paragraph({
    alignment: options.alignment || AlignmentType.LEFT,
    spacing: { after: 0, line: options.line || 250 },
    children: [tr(value, {
      size: options.size || 16,
      bold: options.bold,
      color: options.color || COLOR.body,
    })],
  })], width, options);
}

function statusCell(value, width) {
  let fill = COLOR.greenLight;
  let color = COLOR.green;
  if (value.includes('配置') || value.includes('依赖')) { fill = COLOR.blueLight; color = COLOR.blue; }
  if (value.includes('建议') || value.includes('压测') || value.includes('扩展')) { fill = COLOR.orangeLight; color = COLOR.orange; }
  return cellText(value, width, { fill, color, bold: true, alignment: AlignmentType.CENTER, size: 15 });
}

function dataTable(headers, rows, widths, options = {}) {
  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map((h, i) => cellText(h, widths[i], {
      fill: COLOR.navy, color: COLOR.white, bold: true,
      alignment: AlignmentType.CENTER, size: 16, vMargin: 95,
    })),
  });
  const body = rows.map((row, rIdx) => new TableRow({
    cantSplit: true,
    children: row.map((value, cIdx) => {
      if (options.statusColumn === cIdx) return statusCell(value, widths[cIdx]);
      return cellText(value, widths[cIdx], {
        fill: rIdx % 2 ? COLOR.soft : COLOR.white,
        alignment: cIdx === 0 ? AlignmentType.CENTER : AlignmentType.LEFT,
        size: cIdx === 0 ? 15 : 16,
      });
    }),
  }));
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    rows: [header, ...body],
  });
}

function callout(title, body, color = COLOR.blue, fill = COLOR.blueLight, width = LAND_CONTENT) {
  const w1 = 1650;
  return new Table({
    width: { size: width, type: WidthType.DXA },
    columnWidths: [w1, width - w1],
    rows: [new TableRow({ cantSplit: true, children: [
      cellText(title, w1, { fill: color, color: COLOR.white, bold: true, alignment: AlignmentType.CENTER, size: 18, vMargin: 120 }),
      cellText(body, width - w1, { fill, color: COLOR.body, size: 18, line: 285, vMargin: 120 }),
    ] })],
  });
}

function metricStrip(items) {
  const w = Math.floor(LAND_CONTENT / items.length);
  return new Table({
    width: { size: w * items.length, type: WidthType.DXA },
    columnWidths: items.map(() => w),
    rows: [new TableRow({ children: items.map((item, idx) => cell([
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 45 }, children: [tr(item.value, { bold: true, size: 27, color: [COLOR.blue, COLOR.orange, COLOR.green, COLOR.cyan][idx % 4] })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 }, children: [tr(item.label, { size: 16, color: COLOR.muted })] }),
    ], w, { fill: idx % 2 ? COLOR.soft : COLOR.white, vMargin: 140 })) })],
  });
}

function imageBlock(file, caption, width = 820) {
  const filePath = path.join(MEDIA, ...file.split('/'));
  if (!fs.existsSync(filePath)) throw new Error(`Missing image: ${filePath}`);
  const ratio = file.includes('capability-reactor') ? 2 / 3 : 901 / 1401;
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 80, after: 55 },
      children: [new ImageRun({
        type: 'png', data: fs.readFileSync(filePath),
        transformation: { width, height: Math.round(width * ratio) },
        altText: { title: caption, description: caption, name: path.basename(filePath) },
      })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [tr(caption, { size: 16, color: COLOR.muted, italics: true })],
    }),
  ];
}

function functional(id, category, requirement, acceptance, status) {
  return { id, category, requirement, acceptance, status };
}

const functionalGroups = [
  {
    code: 'F01', title: '基础平台、任务入口与工作空间', image: 'real/app-home.png', caption: '图 1  阿拉丁智能系统实际工作台界面',
    rows: [
      functional('F01-01', '桌面工作台', '提供独立桌面应用和统一任务输入区，可用自然语言发起分析、写作、检索、制表、自动化等任务。', '启动客户端，连续提交 5 类任务，核对任务建立、执行状态与结果入口。', '已具备'),
      functional('F01-02', '工作空间', '支持选择本地文件夹作为任务工作空间，并在该范围内读取、创建、修改和整理文件。', '指定测试目录，执行读、写、改、建子目录操作，核对边界与结果。', '已具备'),
      functional('F01-03', '附件输入', '支持向任务附加本地文件或文件夹，使资料与任务指令一并进入上下文。', '上传混合格式样本，核对附件列表、可读性和引用结果。', '已具备'),
      functional('F01-04', '任务会话', '支持多轮会话、上下文连续追问、历史任务查看和成果回溯。', '在同一会话连续追问 3 轮，重启后检查历史会话与附件引用。', '已具备'),
      functional('F01-05', '过程可视', '展示思考状态、工具调用、文件操作和阶段性进展，长任务不以静默黑箱方式运行。', '执行不少于 5 分钟的任务，核对进度、工具轨迹和阶段消息。', '已具备'),
      functional('F01-06', '任务控制', '支持停止当前生成或任务；长任务模式支持暂停、继续和取消。', '分别在模型生成、工具执行、长任务阶段触发控制操作并核对状态。', '已具备'),
      functional('F01-07', '成果入口', '任务完成后应提供成果文件、所在目录或可点击打开入口，便于继续编辑和交付。', '生成 3 种成果文件，核对存在性、打开入口和工作空间路径。', '已具备'),
      functional('F01-08', '本地化界面', '核心工作台、设置、任务进度和结果页面提供中文界面，关键状态用语清晰可理解。', '按验收清单巡检核心页面，记录未翻译、截断或歧义项。', '已具备'),
    ],
  },
  {
    code: 'F02', title: '多模型接入与会话配置', image: 'aladdin-models-real.png', caption: '图 2  多模型配置与选择界面（项目实机界面）',
    rows: [
      functional('F02-01', '模型供应商', '支持 Anthropic、OpenAI 兼容接口、OpenRouter、Google 及可配置兼容服务等多类模型供应商。', '分别配置有效测试账号，完成连接诊断和基础对话。', '配置后可用'),
      functional('F02-02', '兼容接口', '支持填写 Base URL、API Key、模型标识等信息接入 OpenAI-Compatible 服务。', '以指定兼容服务完成保存、连通性检测和一次真实调用。', '配置后可用'),
      functional('F02-03', '多配置档案', '同一模型类型可维护多个配置档案，支持切换而不覆盖其他档案。', '建立两个档案并往返切换，核对配置隔离和任务实际使用模型。', '已具备'),
      functional('F02-04', '模型切换', '用户可在任务开始前选择模型；会话中可按产品策略切换可用模型。', '对同一测试指令选择两个模型运行，核对请求路由和模型标识。', '已具备'),
      functional('F02-05', '推理选项', '按模型能力支持思考强度、上下文或相关生成参数配置。', '选择具备该能力的模型，修改选项并通过调用记录核对。', '配置后可用'),
      functional('F02-06', '连接诊断', '提供模型配置有效性检查和错误提示，区分密钥、地址、模型名、余额或网络问题。', '构造 4 类错误配置，核对是否给出可定位的中文提示。', '已具备'),
      functional('F02-07', '密钥管理', '模型密钥不应直接显示为明文，界面仅允许受控查看、修改或清除。', '检查设置页显示、配置落盘与日志，确认无不必要明文暴露。', '已具备'),
      functional('F02-08', '本地模型扩展', '可通过兼容接口接入用户自建或本地模型服务；具体效果由模型能力和部署资源决定。', '对接一套约定本地推理服务并按固定样题验证。', '配置后可用'),
    ],
  },
  {
    code: 'F03', title: '本地文件理解、编辑与成果交付', image: 'generated/operating-brief.png', caption: '图 3  多源资料进入系统后形成结构化交付成果（示意图）',
    rows: [
      functional('F03-01', '文本资料', '支持读取 TXT、Markdown、JSON、CSV 等文本型资料并进行归纳、对比、抽取和改写。', '以不少于 20 个规范样本执行读取与问答，核对关键信息覆盖。', '已具备'),
      functional('F03-02', 'Word 资料', '支持读取 DOCX 正文、表格等可解析内容，并生成或修改 Word 交付物。', '读取 10 份 DOCX 并生成带表格的新文档，使用 Word 打开验收。', '已具备'),
      functional('F03-03', '表格资料', '支持读取 XLSX/XLSM 工作簿中的单元格数据，进行汇总、核验、计算和生成 XLSX。', '使用含多工作表和公式的样表，核对读取结果、计算值与输出可打开性。', '已具备'),
      functional('F03-04', '演示资料', '支持读取 PPTX 中可解析文本，并生成演示文稿或提纲、讲稿等成果。', '读取 3 份 PPTX，核对标题与正文抽取；生成 PPTX 并用 PowerPoint 打开。', '已具备'),
      functional('F03-05', 'PDF 资料', '支持读取文本型 PDF 并进行抽取、检索和汇总；扫描型 PDF 需另配 OCR 能力。', '分别使用文本型与扫描型样本，核对能力边界及错误提示。', '已具备'),
      functional('F03-06', '多文件融合', '可将多个来源、多个格式的资料合并分析，消除重复、识别冲突并按主题组织。', '输入不少于 20 份混合资料，核对重复项、冲突项和来源标记。', '已具备'),
      functional('F03-07', '文件创建', '支持在工作空间创建 DOCX、XLSX、PPTX、PDF、HTML、Markdown、JSON 等约定成果。', '逐类生成最小有效文件，使用对应软件或解析器验证。', '已具备'),
      functional('F03-08', '文件修改', '支持在用户授权范围内修改既有文件、批量重命名、分类归档和生成衍生版本。', '对备份样本执行修改和整理，比较修改前后内容及目录结构。', '已具备'),
      functional('F03-09', '成果校验', '对关键成果执行存在性、文件类型、可解析性、必要字段或章节等校验。', '设置必需成果与结构规则，故意制造缺项，核对能否识别并提示修复。', '已具备'),
      functional('F03-10', '原文件保护', '涉及覆盖、删除或批量变更时应按权限策略执行，重要材料建议产生新版本或备份。', '构造覆盖和删除动作，核对权限拦截、确认提示和版本留存。', '已具备'),
    ],
  },
  {
    code: 'F04', title: 'API、MCP 与外部工具连接', image: 'real/settings-mcp.png', caption: '图 4  MCP 工具服务配置界面（项目实机界面）',
    rows: [
      functional('F04-01', '标准输入输出', '支持以 stdio 方式连接本地 MCP Server，并管理启动命令、参数和环境变量。', '连接一个标准样例 Server，核对工具发现、调用和退出回收。', '已具备'),
      functional('F04-02', 'SSE 连接', '支持以 SSE 方式连接远程 MCP Server。', '连接约定 SSE 服务并完成工具列表发现与一次调用。', '配置后可用'),
      functional('F04-03', '流式 HTTP', '支持 Streamable HTTP 方式连接远程 MCP Server。', '连接约定 HTTP MCP 服务，验证初始化、工具调用和会话关闭。', '配置后可用'),
      functional('F04-04', '鉴权参数', '支持为远程 MCP 配置请求头、环境变量及适用场景下的 OAuth 授权。', '使用需鉴权服务验证有效凭据、失效凭据和重新授权流程。', '配置后可用'),
      functional('F04-05', '服务管理', '支持新增、编辑、启停、删除和重新加载 MCP 服务配置。', '完成全生命周期操作，核对状态与持久化配置。', '已具备'),
      functional('F04-06', '工具发现', '连接成功后自动发现工具名称、描述和输入参数，供智能体选择调用。', '核对服务公开工具数、名称、描述与参数 Schema。', '已具备'),
      functional('F04-07', '智能调用', '模型可依据任务自动选择已启用工具，并将工具结果纳入后续分析。', '设计必须调用工具的任务，核对选择、入参、返回值和最终引用。', '配置后可用'),
      functional('F04-08', '失败可诊断', '外部服务超时、断连、鉴权失败或返回异常时，应显示可定位错误而非伪造成功。', '构造 4 类故障，核对任务状态、提示和日志。', '已具备'),
      functional('F04-09', '业务 API 扩展', '可通过 MCP Server、脚本 Skill 或兼容连接器封装情报、业务系统、数据库等 API。', '选定一项业务 API 完成字段映射、调用、结果落盘与异常处理验收。', '扩展配置后可用'),
    ],
  },
  {
    code: 'F05', title: 'Skills、SOP 与专业能力包', image: 'aladdin-skills-real.png', caption: '图 5  Skills 专业能力中心（项目实机界面）',
    rows: [
      functional('F05-01', '能力发现', '自动发现内置、用户级和工作空间级 Skill，并在能力中心集中展示。', '分别放置三类测试 Skill，重载后核对发现结果与来源标识。', '已具备'),
      functional('F05-02', '按需加载', '根据任务语义匹配相关 Skill，将操作规程和工具说明加载到执行上下文。', '用 5 类典型任务验证匹配结果和实际调用轨迹。', '已具备'),
      functional('F05-03', '显式调用', '用户可通过能力选择或约定语法明确指定某项 Skill。', '指定目标 Skill 执行，核对未误用同类能力。', '已具备'),
      functional('F05-04', '资源封装', 'Skill 可封装说明、脚本、模板、参考资料和固定资产，形成可复用专业能力包。', '安装含脚本、模板和参考资料的样例，执行完整流程。', '已具备'),
      functional('F05-05', '参数规范', 'Skill 可约定输入参数、输出结构、前置条件和验收规则，减少自由发挥。', '用合法和非法参数分别调用，核对校验与提示。', '已具备'),
      functional('F05-06', '生命周期', '支持 Skill 的安装、启用、停用、更新、删除或版本替换。', '按顺序执行生命周期操作并核对能力列表与文件状态。', '已具备'),
      functional('F05-07', '组织 SOP', '可把单位的报告模板、审批要点、检查表和操作规程沉淀为专属 Skill。', '选择一项真实 SOP 完成封装，按 3 个样本验证一致性。', '扩展配置后可用'),
      functional('F05-08', '交付前审计', '客户交付时应按离线可用性、依赖完整性和许可证边界逐项审计 Skill。', '对拟交付清单逐项验证资源、脚本、外部依赖和许可证。', '已具备'),
    ],
  },
  {
    code: 'F06', title: '企业知识库、检索与来源溯源', image: 'real/settings-knowledge.png', caption: '图 6  企业知识库管理界面（项目实机界面）',
    rows: [
      functional('F06-01', '知识库管理', '支持创建、查看、配置和删除企业知识库。', '完成知识库增删改查并检查重启后持久化。', '已具备'),
      functional('F06-02', '资料入库', '支持上传常见办公文档并建立可检索内容；对不支持或无正文资料给出明确提示。', '上传 DOCX、XLSX、PPTX、文本 PDF、CSV、MD 样本并核对状态。', '已具备'),
      functional('F06-03', '版本与来源', '记录知识资料的来源、文件标识、版本或更新时间，支持后续追溯。', '更新同一资料，核对版本关系和来源信息。', '已具备'),
      functional('F06-04', '权限范围', '知识库检索应遵循工作空间、用户或约定访问范围，不越权返回受限内容。', '使用两个权限主体交叉检索受限样本。', '已具备'),
      functional('F06-05', '切分索引', '将可解析资料切分为知识片段并建立本地检索索引。', '核对片段数、来源映射和索引健康状态。', '已具备'),
      functional('F06-06', '语义检索', '按用户问题检索相关片段，支持指定返回数量和相关性排序。', '对标准问答集执行 Top-K 检索并计算命中率。', '已具备'),
      functional('F06-07', '多查询检索', '对复杂问题可拆分多个检索查询并合并结果，提高覆盖度。', '使用跨章节问题，核对拆分查询、合并与去重结果。', '已具备'),
      functional('F06-08', '来源引用', '回答或报告中的关键结论可带资料来源或证据片段，便于复核。', '检查 20 条关键结论，逐条回链原资料。', '已具备'),
      functional('F06-09', '健康检查', '展示知识库索引健康状态，支持识别缺失、异常或待修复索引。', '人为制造缺失索引，核对健康检查结果。', '已具备'),
      functional('F06-10', '索引修复', '支持对异常知识库执行重建或修复，并保留可追踪结果。', '对故障样本执行修复，复测检索和来源映射。', '已具备'),
    ],
  },
  {
    code: 'F07', title: '长任务、精准模式与成果验收闭环', image: 'mission/case-12-code-verification.png', caption: '图 7  从目标拆解到证据验收的任务闭环（产品能力示意图）',
    rows: [
      functional('F07-01', '目标定义', '支持把复杂需求转化为明确目标、范围、约束条件和必交成果。', '输入含多项约束的任务，核对目标摘要与必交成果。', '已具备'),
      functional('F07-02', '任务分类', '识别普通问答、执行型任务和需证据验收的长任务，选择相应执行策略。', '以三类标准样题核对分类与流程差异。', '已具备'),
      functional('F07-03', '计划基线', '将复杂任务拆解为可执行步骤，并冻结可审计的验收标准和证据类型。', '核对计划、标准和任务过程中是否被无依据改写。', '已具备'),
      functional('F07-04', '分步执行', '按计划逐步调用模型、工具、文件和专业 Skill，持续记录进度。', '执行包含 5 个以上步骤的任务，检查阶段状态与实际产出。', '已具备'),
      functional('F07-05', '暂停继续', '长任务可暂停并在保留目标、计划和已有证据的基础上继续。', '执行中暂停、重启客户端后继续，检查上下文和成果。', '已具备'),
      functional('F07-06', '预算控制', '支持按系统策略管理循环次数、时间或资源预算，防止无边界运行。', '设置较小预算触发停止，再追加预算继续，核对状态。', '已具备'),
      functional('F07-07', '独立验证', '执行完成后由验证环节按验收标准检查真实文件、测试结果、界面或响应证据。', '构造“口头声称完成但文件缺失”的任务，核对是否拒绝完成。', '已具备'),
      functional('F07-08', '缺口修复', '验证发现缺项、失败或证据不足时，形成具体差距并触发修复或重规划。', '注入 3 类缺口，核对修复轮次和最终状态。', '已具备'),
      functional('F07-09', '结果报告', '输出完成状态、成果清单、证据摘要、限制条件和未完成事项。', '对成功、部分成功、失败任务分别核对报告字段。', '已具备'),
      functional('F07-10', '人工接管', '用户可随时取消、补充要求或对高风险环节进行确认，不因自动化丧失控制权。', '在规划、执行、验证阶段分别发送干预指令并核对。', '已具备'),
    ],
  },
  {
    code: 'F08', title: '定时任务、值班告警与远程协同', image: 'real/settings-schedule.png', caption: '图 8  定时任务与周期执行设置（项目实机界面）',
    rows: [
      functional('F08-01', '一次性任务', '支持设置指定时间执行一次的任务，并绑定任务说明与工作空间。', '设置未来时间任务，核对触发、会话和结果。', '已具备'),
      functional('F08-02', '间隔任务', '支持按分钟、小时或天为单位的间隔周期执行。', '配置三种间隔样本，核对连续触发时间。', '已具备'),
      functional('F08-03', '每日任务', '支持每日指定一个或多个时间点执行固定任务。', '设置两个每日时刻，核对跨日触发。', '已具备'),
      functional('F08-04', '每周任务', '支持按周几和一个或多个时间点执行固定任务。', '配置两个星期条件，核对命中与非命中日期。', '已具备'),
      functional('F08-05', '任务管理', '支持定时任务新增、编辑、启停、删除和立即运行。', '完成全生命周期操作，核对配置和状态。', '已具备'),
      functional('F08-06', '值班简报', '可按固定时刻汇集工作空间资料或已接入数据源，形成值班摘要、待办和风险提示。', '用固定值班样本连续运行 3 个班次，核对模板和信息覆盖。', '配置后可用'),
      functional('F08-07', '告警规则', '支持按来源、服务、严重级别或规则接收告警，触发诊断工作流并记录处置状态。', '导入不同级别告警，核对分级、诊断、状态流转和历史。', '已具备'),
      functional('F08-08', '远程派发', '可通过飞书、Slack 等已配置连接器远程发起任务、查询状态和接收结果。', '配置真实测试机器人，完成派发、状态查询和成果回传。', '配置后可用'),
      functional('F08-09', '外部依赖提示', '因断网、模型、连接器或上游系统导致任务失败时，应显式记录失败原因并支持人工补跑。', '分别断开网络和上游服务，核对告警、失败状态与补跑。', '已具备'),
    ],
  },
  {
    code: 'F09', title: '长期记忆、Agent 画像与知识迭代', image: 'real/settings-memory.png', caption: '图 9  长期记忆中心（项目实机界面）',
    rows: [
      functional('F09-01', '分层记忆', '支持核心规则、偏好、经验和资产等分层记忆，并按任务相关性渐进加载。', '写入不同层级样本，核对检索和提示词加载顺序。', '已具备'),
      functional('F09-02', '来源与可信度', '记忆资产记录来源、范围、置信度、敏感性、生命周期等治理字段。', '创建并查询样本，核对必填字段和过滤条件。', '已具备'),
      functional('F09-03', '记忆检索', '按当前任务、工作空间和访问权限检索相关历史经验，减少重复说明。', '建立标准记忆集，执行跨会话召回并统计命中。', '已具备'),
      functional('F09-04', '编辑锁定', '用户可查看、编辑或锁定关键记忆，防止自动流程误改。', '锁定后尝试修改，核对拦截与审计。', '已具备'),
      functional('F09-05', '遗忘与恢复', '支持将记忆标记为遗忘、在保留期内恢复，并对永久清除执行严格确认。', '完成遗忘、恢复和确认式清除测试。', '已具备'),
      functional('F09-06', '版本回滚', '关键记忆变更形成版本，可查看历史并回滚到指定版本。', '连续修改 3 次后回滚，核对语义内容和版本记录。', '已具备'),
      functional('F09-07', '审计与权限', '记忆读写、版本、回滚和清除动作形成审计记录，并受 ACL 控制。', '以不同主体执行读写操作，核对权限结果和审计链。', '已具备'),
      functional('F09-08', '智能复盘', '系统可从历史任务中形成候选记忆或改进建议，但需经过规则或人工评审后进入正式资产。', '运行复盘任务，核对候选、评审、采纳和拒绝流程。', '已具备'),
      functional('F09-09', 'Agent 画像', '支持维护受保护的核心原则与可迭代的工作偏好、工具装载和工作空间配置。', '创建两个画像并切换，核对核心原则保护和适配结果。', '已具备'),
      functional('F09-10', '技能进化', 'Skill 改进需经过候选、评测、试运行、晋级或回滚等治理流程，不能静默覆盖稳定版本。', '构造通过与不通过样本，核对晋级门槛和回滚。', '已具备'),
    ],
  },
  {
    code: 'F10', title: '安全权限、沙盒、审计与交付运维', image: 'real/settings-permissions.png', caption: '图 10  权限规则设置（项目实机界面）',
    rows: [
      functional('F10-01', '工作区边界', '默认将文件操作限制在用户选择的工作空间及系统明确允许的目录。', '尝试访问工作区内、外和符号链接逃逸路径，核对结果。', '已具备'),
      functional('F10-02', '工具权限', '支持按工具、命令或风险等级配置允许、询问或拒绝规则。', '设置三类规则并执行对应操作，核对命中优先级。', '已具备'),
      functional('F10-03', '高风险确认', '删除、覆盖、外部发布等高风险动作应按规则要求用户确认。', '触发约定高风险清单中的动作，核对确认和取消。', '已具备'),
      functional('F10-04', '隔离执行', '在支持环境下通过 Windows WSL2 或 macOS Lima 提供隔离沙盒执行高风险代码和命令。', '在安装好依赖的目标机执行沙盒内外边界测试。', '配置后可用'),
      functional('F10-05', '配置保密', 'API Key、令牌等敏感配置按应用策略存储，日志和界面避免非必要明文泄露。', '扫描设置落盘、运行日志和错误输出中的测试密钥。', '已具备'),
      functional('F10-06', '运行日志', '记录关键任务状态、工具错误和系统诊断信息，支持故障定位。', '执行成功和失败任务，核对日志时间、模块和错误上下文。', '已具备'),
      functional('F10-07', '数据持久化', '会话、任务、配置、计划和知识资产等数据按产品设计持久化，重启后可恢复。', '生成测试数据后重启客户端并逐项核对。', '已具备'),
      functional('F10-08', '授权控制', '客户版本支持离线机器码等授权模式；具体策略以交付版本和合同为准。', '以有效、无效、过期或不匹配授权样本验证。', '已具备'),
      functional('F10-09', '安装升级', '提供 Windows x64 客户安装包和安装流程；升级应尽量保留用户配置与数据。', '在干净虚拟机完成安装、启动、升级、卸载和数据保留检查。', '已具备'),
      functional('F10-10', '交付物边界', '客户交付包不包含私钥、内部管理工具、源代码或无授权依赖，模型密钥由客户配置。', '按交付清单解包扫描敏感文件、模型配置和许可证。', '已具备'),
    ],
  },
];

function perf(id, group, item, target, method, state) {
  return { id, group, item, target, method, state };
}

const performanceGroups = [
  {
    code: 'P01', title: '启动、交互与任务响应指标',
    rows: [
      perf('P01-01', '冷启动', '客户端冷启动至主界面可交互时间', '≤ 15 秒', 'Windows 11 x64 参考机，重启系统后测 10 次，取 P95。', '建议验收值'),
      perf('P01-02', '热启动', '客户端再次启动至主界面可交互时间', '≤ 8 秒', '首次启动完成后关闭再开，测 20 次，取 P95。', '建议验收值'),
      perf('P01-03', '本地交互', '设置、侧栏、任务列表等纯本地操作响应', 'P95 ≤ 1 秒', '录制 100 次点击到界面稳定的耗时，不含模型和网络。', '建议验收值'),
      perf('P01-04', '提交反馈', '点击发送到出现已接收/运行状态', '≤ 2 秒', '固定工作区和模型，测 30 次；仅考核本地接收。', '建议验收值'),
      perf('P01-05', '首个进度', '长任务开始后出现首条可见进度', '≤ 5 秒', '不含外部模型首 token 等待时单列；测 20 次。', '建议验收值'),
      perf('P01-06', '停止响应', '用户停止请求被系统接受并更新状态', '≤ 2 秒', '在模型生成和工具运行阶段各测 10 次。', '建议验收值'),
      perf('P01-07', '历史加载', '500 条会话摘要列表首次加载', '≤ 3 秒', '预置 500 会话，冷、热缓存分别测 10 次。', '建议验收值'),
      perf('P01-08', '界面适配', '核心页面在常用分辨率无关键控件遮挡', '1366×768 及以上 100% 通过', '按页面清单在 1366×768、1920×1080 巡检。', '建议验收值'),
      perf('P01-09', '中文可用性', '核心流程中文文案完整、无严重乱码或不可理解提示', '阻断级问题 0 个', '按任务、设置、进度、成果、错误五类流程巡检。', '建议验收值'),
    ],
  },
  {
    code: 'P02', title: '文件处理、知识库与批量能力指标',
    rows: [
      perf('P02-01', '格式覆盖', '规范样本可解析成功率', '≥ 95%', '100 份受支持格式样本；加密、损坏、扫描件另列。', '建议验收值'),
      perf('P02-02', '混合输入', '单任务稳定处理混合文件数量', '≥ 20 份', 'DOCX/XLSX/PPTX/PDF/CSV/MD 混合，合计 ≤ 100MB。', '建议压测'),
      perf('P02-03', '批量容量', '单任务附件总容量', '≥ 100MB', '参考机、固定模型；记录解析耗时、峰值内存和失败文件。', '建议压测'),
      perf('P02-04', 'Word 解析', '100 页以内规范 DOCX 解析完成时间', 'P95 ≤ 20 秒', '10 份样本，本地解析，不含模型总结。', '建议压测'),
      perf('P02-05', 'PDF 解析', '100 页以内文本型 PDF 解析完成时间', 'P95 ≤ 30 秒', '10 份文本型 PDF；扫描 PDF 不计入。', '建议压测'),
      perf('P02-06', '表格规模', '10 万有效单元格以内工作簿解析', '成功率 ≥ 95%', '10 份规范 XLSX，不含外部链接失效或宏执行。', '建议压测'),
      perf('P02-07', '成果可打开', '生成 DOCX/XLSX/PPTX/PDF/HTML 的可打开率', '100%', '每类 20 份，用 Office、PDF 阅读器和浏览器打开。', '建议验收值'),
      perf('P02-08', '知识检索', '标准问答集 Top-10 召回率', 'Recall@10 ≥ 85%', '冻结知识库、100 个标注问题，人工核对相关片段。', '建议验收值'),
      perf('P02-09', '引用有效', '关键结论引用可回链至真实来源', '≥ 95%', '抽取 100 条带引用结论，检查文件、片段和语义对应。', '建议验收值'),
      perf('P02-10', '本地知识规模', '单知识库稳定承载规模', '建议基线：500 份资料或 1 万片段', '在参考机实测索引时间、搜索延迟和数据库体积后冻结。', '建议压测'),
    ],
  },
  {
    code: 'P03', title: '模型、MCP 与外部连接指标',
    rows: [
      perf('P03-01', '模型连通', '有效配置下模型诊断成功率', '≥ 99%', '同一稳定供应商连续 100 次诊断，剔除已确认上游中断。', '依赖外部服务'),
      perf('P03-02', '模型首响应', '模型调用首 token 时间', '按选定模型 SLA 单列', '固定模型、地区和网络测 P50/P95，不与本地响应混算。', '依赖外部服务'),
      perf('P03-03', 'MCP 连接', '稳定服务下 MCP 初始化成功率', '≥ 95%', 'stdio、SSE、Streamable HTTP 各 20 次。', '建议验收值'),
      perf('P03-04', '工具发现', 'MCP 初始化后完成工具清单发现', 'P95 ≤ 10 秒', '服务暴露 20 个以内工具，三种传输分别测试。', '建议验收值'),
      perf('P03-05', '工具调用', '稳定上游下工具调用成功率', '≥ 95%', '每类工具 50 次，区分系统、网络和业务返回失败。', '依赖外部服务'),
      perf('P03-06', '超时呈现', '上游超时或断连被显式呈现的比例', '100%', '构造超时、拒绝连接、500、非法返回四类故障。', '建议验收值'),
      perf('P03-07', '重新授权', 'OAuth 失效后完成重授权并恢复连接', '规定流程 100% 通过', '有效、撤销、过期三类凭据各重复 5 次。', '配置后验收'),
      perf('P03-08', '连接隔离', '一个外部服务故障不导致其他已配置服务不可用', '20 个故障场景 100% 通过', '并存 3 个服务，逐一断开并调用其余服务。', '建议验收值'),
    ],
  },
  {
    code: 'P04', title: '任务质量、成果完整性与智能效果指标',
    rows: [
      perf('P04-01', '任务成功', '固定业务任务集端到端完成率', '≥ 90%', '冻结模型、提示、资料和 50 个任务；每次结果人工验收。', '模型相关建议值'),
      perf('P04-02', '必交成果', '规定成果文件的存在率', '100%', '30 个验收任务，每项定义明确文件名、类型或结构。', '建议验收值'),
      perf('P04-03', '结构覆盖', '报告必需章节、字段或表格覆盖率', '≥ 95%', '使用机器规则加人工抽检，统计缺项率。', '建议验收值'),
      perf('P04-04', '确定性计算', '可由公式复算的金额、比例、合计准确率', '100%', '50 组标准数据，使用独立脚本或表格公式复算。', '建议验收值'),
      perf('P04-05', '结构输出', '约定 JSON Schema 校验通过率', '100%', '50 份结构化输出，使用独立 Schema 校验器。', '建议验收值'),
      perf('P04-06', '关键信息', '标注资料中关键事实召回率', '≥ 90%', '100 条标注事实，统计召回和漏项。', '模型相关建议值'),
      perf('P04-07', '事实错误', '关键事实无来源编造数量', '0 条', '30 个固定任务，对人员、金额、时间、条款逐项核对。', '模型相关红线'),
      perf('P04-08', '冲突识别', '资料中显式矛盾的识别率', '≥ 90%', '注入 50 组日期、金额、版本或口径冲突。', '模型相关建议值'),
      perf('P04-09', '证据门禁', '证据不足时错误宣告“已完成”的次数', '0 次', '构造文件缺失、测试失败、界面黑屏、无引用四类样本。', '建议验收值'),
    ],
  },
  {
    code: 'P05', title: '稳定性、调度与恢复指标',
    rows: [
      perf('P05-01', '持续运行', '连续运行期间应用崩溃次数', '8 小时 0 次', '混合执行对话、文件、知识和定时任务，记录进程与错误。', '建议压测'),
      perf('P05-02', '数据持久化', '正常重启后会话、配置和任务恢复率', '100%', '预置 100 条对象，重启 10 次逐项比对。', '建议验收值'),
      perf('P05-03', '异常恢复', '应用非正常退出后已落盘数据可恢复率', '≥ 99%', '在 20 个规定时点强制结束进程并重启核对。', '建议压测'),
      perf('P05-04', '暂停继续', '长任务暂停后继续的上下文保持成功率', '≥ 95%', '20 个含文件与工具步骤的长任务。', '建议验收值'),
      perf('P05-05', '调度偏差', '本地定时任务实际触发与计划时间偏差', '≤ 60 秒', '系统保持运行，执行 100 次分钟级调度。', '建议验收值'),
      perf('P05-06', '调度可靠', '在应用运行和依赖正常时的触发成功率', '≥ 99%', '100 次触发，区分“触发成功”和“业务任务成功”。', '建议验收值'),
      perf('P05-07', '失败留痕', '外部依赖失败形成明确状态和可诊断记录', '100%', '构造 30 次模型、网络、MCP 和文件失败。', '建议验收值'),
      perf('P05-08', '补跑能力', '失败定时任务可人工立即运行并形成新结果', '20 个样本 100% 通过', '制造失败后恢复依赖，执行“立即运行”并核对结果。', '建议验收值'),
    ],
  },
  {
    code: 'P06', title: '安全、记忆治理、安装与运维指标',
    rows: [
      perf('P06-01', '路径越界', '未授权工作区外文件访问阻断率', '100%', '普通路径、相对路径、符号链接和根目录四类样本。', '安全红线'),
      perf('P06-02', '高风险确认', '规则要求确认的高风险操作提示率', '100%', '删除、覆盖、批量修改、外部发布等规定清单。', '安全红线'),
      perf('P06-03', '密钥泄漏', '日志和常规错误信息中的完整密钥泄漏', '0 处', '使用可识别测试密钥扫描日志、导出和异常输出。', '安全红线'),
      perf('P06-04', '权限隔离', '未授权主体读取受限记忆或知识的成功次数', '0 次', '不少于 50 组 ACL 正反向用例。', '安全红线'),
      perf('P06-05', '记忆回滚', '指定版本回滚后内容与元数据恢复正确率', '100%', '20 个资产、每个 3 个版本，逐字段比对。', '建议验收值'),
      perf('P06-06', '冲突检测', '同步场景中规定冲突被识别的比例', '100%', '构造 20 组并发更新、删除与版本分叉。', '建议验收值'),
      perf('P06-07', '技能晋级', '未通过评测/试运行的 Skill 被阻止晋级', '100%', '通过、不通过、安全违规三类候选各 10 个。', '建议验收值'),
      perf('P06-08', '专项回归', '本次关键功能专项自动化测试', '134/134 通过', '2026-08-10 使用项目 Electron 41.7.1 / Node 24.15.0 运行 15 个关键测试文件。', '本次已验证'),
      perf('P06-09', '安装成功', 'Windows x64 干净环境安装并首次启动成功率', '目标机矩阵 100%', '至少 3 台干净虚拟机/物理机，完成安装、授权、启动。', '交付前验收'),
      perf('P06-10', '升级保留', '覆盖升级后用户配置、会话和知识数据保留率', '100%', '10 组升级样本，升级前后按清单比对。', '交付前验收'),
      perf('P06-11', '卸载可控', '卸载流程完成率及用户数据处理符合选项', '目标机矩阵 100%', '检查程序文件、快捷方式和用户数据保留/清理策略。', '交付前验收'),
      perf('P06-12', '授权判断', '有效、无效、不匹配授权识别正确率', '100%', '使用规定授权样本和机器码组合逐项验证。', '交付前验收'),
    ],
  },
];

const functionCount = functionalGroups.reduce((sum, g) => sum + g.rows.length, 0);
const performanceCount = performanceGroups.reduce((sum, g) => sum + g.rows.length, 0);

const header = new Header({ children: [new Paragraph({
  alignment: AlignmentType.RIGHT,
  spacing: { after: 0 },
  children: [tr('阿拉丁智能系统  |  功能与性能指标说明书', { size: 15, color: COLOR.muted })],
})] });

const footer = new Footer({ children: [new Paragraph({
  alignment: AlignmentType.CENTER,
  spacing: { before: 60, after: 0 },
  children: [tr('内部评审 / 招投标技术条款建议稿     ', { size: 14, color: COLOR.muted }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 14, color: COLOR.muted })],
})] });

function landscapeSection(children, type = SectionType.NEXT_PAGE) {
  return {
    type,
    properties: {
      page: {
        // docx swaps A4 width/height when landscape is requested, so pass the
        // canonical portrait dimensions here to produce 16838 x 11906 OOXML.
        size: { width: A4_W, height: A4_H, orientation: PageOrientation.LANDSCAPE },
        margin: { top: 720, bottom: 700, left: LAND_MARGIN, right: LAND_MARGIN, header: 300, footer: 320 },
      },
    },
    headers: { default: header }, footers: { default: footer }, children,
  };
}

const coverChildren = [
  new Paragraph({ spacing: { before: 800, after: 300 }, alignment: AlignmentType.CENTER, children: [tr('阿 拉 丁 智 能 系 统', { size: 28, bold: true, color: COLOR.blue })] }),
  new Paragraph({ spacing: { after: 140 }, alignment: AlignmentType.CENTER, children: [tr('功能与性能指标说明书', { size: 54, bold: true, color: COLOR.navy })] }),
  new Paragraph({ spacing: { after: 430 }, alignment: AlignmentType.CENTER, children: [tr('功能规格 · 量化指标 · 验收口径 · 证据状态', { size: 24, color: COLOR.orange })] }),
  ...imageBlock('mission/capability-reactor.png', '阿拉丁智能系统能力体系示意', 600),
  new Paragraph({ spacing: { before: 180, after: 100 }, alignment: AlignmentType.CENTER, children: [tr(`共 ${functionCount} 条功能指标 / ${performanceCount} 条性能与质量指标`, { size: 24, bold: true, color: COLOR.navy })] }),
  new Paragraph({ spacing: { after: 0 }, alignment: AlignmentType.CENTER, children: [tr('版本：V1.0（招投标技术条款建议稿）   日期：2026 年 8 月', { size: 19, color: COLOR.muted })] }),
];

const intro = [
  heading('编制说明', 1),
  callout('核心原则', '本说明书把“已有产品能力”和“建议写入合同的量化验收值”分开表达。凡涉及模型效果、网络、外部 API、客户数据规模和目标硬件的指标，必须在投标答疑或合同技术协议中冻结版本、环境、样本和统计方法后，方可转化为正式承诺。', COLOR.orange, COLOR.orangeLight),
  para('本文件可作为招标技术需求、投标技术偏离表、项目合同附件和验收测试大纲的基础版本。功能指标回答“系统能做什么、由什么证据验收”；性能指标回答“在什么条件下做到什么量级、采用何种方法统计”。'),
  heading('1. 指标状态说明', 2),
  dataTable(['状态', '含义', '使用建议'], [
    ['已具备', '当前代码、界面或专项测试中已有对应能力。', '可进入功能验收，但仍应在正式交付包上复测。'],
    ['配置后可用', '能力框架已具备，需模型账号、MCP 服务、远程机器人、沙盒等外部配置。', '合同中同时写明甲乙双方的配置与资源责任。'],
    ['建议验收值/建议压测', '为形成可执行招投标条款提出的量化建议，尚不能视为当前实测承诺。', '冻结硬件、模型、样本、网络和版本后专项压测。'],
    ['安全红线', '越权、泄密、错误宣告完成等不应以平均值淡化的指标。', '按规定样本要求 100% 通过或 0 次发生。'],
    ['依赖外部服务', '受模型供应商、网络、上游 API 或业务系统影响。', '分别统计本系统耗时、上游耗时和端到端耗时。'],
  ], [2100, 5900, 6000]),
  heading('2. 建议基准测试环境', 2),
  dataTable(['项目', '建议基线'], [
    ['客户端', '本次冻结的 Windows x64 客户交付安装包；禁止使用开发环境结果替代交付包结果。'],
    ['参考硬件', 'Windows 11 x64；8 核 CPU（Intel Core i7 或同级）；32GB 内存；NVMe SSD；1920×1080。'],
    ['模型与网络', '固定供应商、模型名称、参数、账号区域和网络出口；记录首 token、完整响应和错误率。'],
    ['数据样本', '功能、格式、规模、异常、权限和安全样本分别编号；验收前双方确认并封存。'],
    ['统计口径', '除明确写“最大值”外，性能至少重复 10 次并报告 P50、P95；成功率给出分母与剔除项。'],
  ], [2600, 11400]),
  pageBreak(),
  heading('指标总览', 1),
  metricStrip([
    { value: functionCount, label: '功能指标' },
    { value: performanceCount, label: '性能/质量/安全指标' },
    { value: '10 类', label: '功能域' },
    { value: '6 类', label: '量化验收域' },
  ]),
  para('功能体系覆盖桌面工作台、多模型、本地文件、API/MCP、Skills、企业知识库、长任务验收、定时值班、长期记忆与安全运维；量化体系覆盖响应、容量、连接、质量、稳定性和安全交付。', { before: 130 }),
  dataTable(['编号', '功能域', '条数', '核心验收对象'], functionalGroups.map(g => [g.code, g.title, String(g.rows.length), g.rows.slice(0, 3).map(r => r.category).join('、') + '等']), [1100, 5200, 1000, 6700]),
  heading('3. 本次证据摘要', 2),
  bullet('项目版本标识：package.json 显示 3.3.1；桌面运行时 Electron 41.7.1。'),
  bullet('接口体系：MCP 管理器支持 stdio、SSE、Streamable HTTP 三类传输。'),
  bullet('文件体系：当前可解析文本、DOCX、XLSX/XLSM、PPTX、文本型 PDF；扫描 PDF 的 OCR 不作为基础能力承诺。'),
  bullet('专项回归：2026-08-10 使用项目 Electron/Node 运行时完成 15 个关键测试文件，Vitest 汇总为 33 个测试套件、134 项用例，全部通过。'),
  bullet('专项回归不是容量、并发或端到端模型效果压测；性能目标仍需在冻结交付版本与参考环境中验证。'),
];

const functionalChildren = [
  heading('第一部分  功能指标', 1),
  callout('验收读法', '每条功能指标由“指标要求、验收方式、项目状态”组成。投标文件可将“指标要求”复制到技术响应表，将“验收方式”复制到验收大纲，将“项目状态”转换为无偏离、有条件响应或扩展项说明。'),
];

for (const group of functionalGroups) {
  functionalChildren.push(heading(`${group.code}  ${group.title}`, 2, { pageBreakBefore: group.code !== 'F01' }));
  functionalChildren.push(...imageBlock(group.image, group.caption, 650));
  functionalChildren.push(dataTable(
    ['编号', '功能项', '指标要求', '验收方式', '项目状态'],
    group.rows.map(r => [r.id, r.category, r.requirement, r.acceptance, r.status]),
    [850, 1700, 4900, 4800, 1850],
    { statusColumn: 4 },
  ));
}

const performanceChildren = [
  heading('第二部分  性能、质量与安全指标', 1),
  callout('重要提示', '以下量化数据分为本次已验证值和建议验收值。除“专项回归 134/134 通过”为本次实测证据外，其余建议值必须经过正式压测后才能转为合同承诺；不得脱离模型、网络、样本规模和目标硬件单独引用。', COLOR.orange, COLOR.orangeLight),
  heading('4. 统计规则', 2),
  dataTable(['规则', '要求'], [
    ['版本冻结', '记录客户端版本、构建编号、配置指纹、模型名称、Skill/MCP 版本和测试日期。'],
    ['环境隔离', '本地耗时、模型耗时、外部工具耗时和端到端耗时分别统计。'],
    ['样本封存', '正常、边界、异常和安全样本均应编号；测试后保留原始输入、输出、日志和截图。'],
    ['统计方法', '延迟给出 P50/P95/最大值；成功率给出成功数/总数；质量指标由双人复核或独立规则验证。'],
    ['失败归因', '区分产品缺陷、配置错误、用户数据问题、模型限制、网络问题和上游服务故障。'],
  ], [2400, 11600]),
];

for (const group of performanceGroups) {
  performanceChildren.push(heading(`${group.code}  ${group.title}`, 2, { pageBreakBefore: true }));
  performanceChildren.push(dataTable(
    ['编号', '指标项', '建议验收值', '测试条件与方法', '证据状态'],
    group.rows.map(r => [r.id, `${r.group}：${r.item}`, r.target, r.method, r.state]),
    [850, 4000, 2600, 4900, 1750],
    { statusColumn: 4 },
  ));
}

const appendix = [
  heading('第三部分  验收组织与合同落地建议', 1),
  heading('5. 建议的四级验收结构', 2),
  dataTable(['级别', '验收内容', '主要证据', '通过规则'], [
    ['一级：安装与配置', '安装、授权、模型、MCP、Skill、工作区、权限。', '安装记录、配置清单、连通性截图。', '所有前置条件满足后进入下一阶段。'],
    ['二级：功能逐条验收', `按本文件 ${functionCount} 条功能指标抽样或全量执行。`, '输入、过程轨迹、结果文件、界面截图、日志。', '合同规定的必选项全部通过。'],
    ['三级：性能专项测试', '响应、容量、稳定性、知识检索、调度、安全。', '原始计时、测试脚本、机器信息、统计表。', '达到冻结后的量化阈值。'],
    ['四级：业务场景验收', '以真实的筹划、情报融合、值班、办公、知识迭代等场景验收。', '业务样本、人工评分、正式成果、用户签字。', '达到双方确认的场景评分表。'],
  ], [2300, 5200, 4000, 2500]),
  heading('6. 合同中必须写清的边界', 2),
  bullet('模型责任边界：客户提供的模型账号、额度、合规范围、地域可用性和模型升级导致的效果变化。'),
  bullet('数据责任边界：扫描件 OCR、加密文件、损坏文件、超大表格、宏执行、音视频转写等是否纳入。'),
  bullet('外部系统边界：API/MCP/飞书/Slack 等连接器由谁提供账号、接口文档、测试环境和变更通知。'),
  bullet('容量边界：单文件大小、单任务文件数、知识库规模、同时运行任务数和数据保留周期。'),
  bullet('部署边界：本文件建议以 Windows x64 客户交付包为验收基线；其他平台需单独列入交付矩阵。'),
  bullet('离线边界：文件、知识、排程等部分能力可本地运行，但模型推理通常需要已配置的模型服务；不得笼统承诺“全系统完全离线”。'),
  heading('7. 性能压测记录表（建议模板）', 2),
  dataTable(['字段', '填写内容'], [
    ['指标编号', '如 P02-08'],
    ['交付版本', '安装包名称、版本、构建时间、哈希'],
    ['运行环境', '操作系统、CPU、内存、磁盘、网络'],
    ['模型与连接器', '供应商、模型、区域、参数、MCP/API 版本'],
    ['样本与步骤', '样本编号、数据规模、重复次数、操作步骤'],
    ['原始结果', '每次耗时、成功/失败、错误类型、日志路径'],
    ['统计结论', 'P50、P95、最大值、成功率、质量评分'],
    ['验收签署', '测试人、复核人、日期、结论'],
  ], [3000, 11000]),
  pageBreak(),
  heading('附录 A  建议投标响应措辞', 1),
  callout('总体响应', `本系统对本说明书所列 ${functionCount} 项功能指标提供逐项技术响应；对 ${performanceCount} 项性能、质量与安全指标，在双方冻结交付版本、参考硬件、模型服务、网络条件和验收样本后，按约定方法开展专项测试并提交原始证据。`),
  para('对于需要外部模型、MCP Server、业务 API、远程协同平台或沙盒环境的功能，投标响应应同步列明依赖项、责任方和验收前置条件。对于扫描 PDF、音视频转写、大规模向量检索和高并发服务化部署等扩展能力，应以独立扩展包或专项建设内容报价。'),
  heading('附录 B  当前能力边界提示', 1),
  dataTable(['事项', '当前建议表述', '不建议表述'], [
    ['PDF', '支持文本型 PDF 解析；扫描型 PDF 需 OCR 扩展。', '支持所有 PDF 自动识别。'],
    ['离线能力', '本地文件、知识与任务数据可在本地管理；推理取决于配置的模型服务。', '所有能力完全离线且无需模型。'],
    ['知识规模', '适合本地个人/部门级知识库，规模指标压测后冻结。', '无限规模、无限并发。'],
    ['模型效果', '以冻结模型和封存样本测得的准确率为准。', '任意模型均保证同等准确率。'],
    ['跨平台', '项目配置覆盖 Windows/macOS；本次交付基线以合同列明安装包为准。', '所有平台均已完成客户环境验证。'],
    ['Skills 数量', '按交付审计清单提供可用能力包。', '以目录数量等同于全部可用能力。'],
  ], [2300, 6500, 5200]),
  heading('附录 C  本次自动化回归范围', 1),
  para('2026-08-10 复测范围包括：MCP 管理与 Streamable HTTP OAuth、定时任务、企业知识库、报告模板、告警工作流、Skill/MCP 工作流、目标编排、精准模式策略、成果校验、权限规则、记忆服务、记忆资产、Agent 画像与 Skill 进化。Vitest JSON 报告记录为 33 个测试套件、134 项用例全部通过。'),
  para('该结果证明所选关键模块在项目自身 Electron 41.7.1 / Node 24.15.0 运行时下通过当前自动化回归；它不替代安装包实机、性能容量、模型效果和客户业务场景验收。'),
  ...imageBlock('real/settings-sandbox.png', '图 11  沙盒环境设置（项目实机界面）', 690),
  new Paragraph({ spacing: { before: 220, after: 80 }, alignment: AlignmentType.CENTER, children: [tr('—— 结束 ——', { size: 24, bold: true, color: COLOR.navy })] }),
];

const doc = new Document({
  creator: '阿拉丁智能系统项目组',
  title: '阿拉丁智能系统功能与性能指标说明书',
  description: '招投标技术条款、量化性能与验收口径建议稿',
  styles: {
    default: { document: { run: { font: FONT, size: 19, color: COLOR.body }, paragraph: { spacing: { line: 300 } } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 54, bold: true, color: COLOR.navy } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 31, bold: true, color: COLOR.navy }, paragraph: { spacing: { before: 220, after: 100 }, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 25, bold: true, color: COLOR.ink }, paragraph: { spacing: { before: 160, after: 100 }, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 21, bold: true, color: COLOR.ink }, paragraph: { spacing: { before: 130, after: 80 }, outlineLevel: 2 } },
    ],
  },
  numbering: {
    config: [{ reference: 'bullets', levels: [{ level: 0, format: 'bullet', text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 420, hanging: 220 } } } }] }],
  },
  sections: [
    {
      properties: { page: { size: { width: A4_W, height: A4_H }, margin: { top: 700, bottom: 700, left: 900, right: 900 } } },
      children: coverChildren,
    },
    landscapeSection(intro),
    landscapeSection(functionalChildren),
    landscapeSection(performanceChildren),
    landscapeSection(appendix),
  ],
});

fs.mkdirSync(OUT_DIR, { recursive: true });

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function imageData(relative) {
  const filePath = path.join(MEDIA, ...relative.split('/'));
  return `data:image/png;base64,${fs.readFileSync(filePath).toString('base64')}`;
}

function statusClass(value) {
  if (/红线/.test(value)) return 'status red';
  if (/配置|依赖|模型相关/.test(value)) return 'status blue';
  if (/建议|压测|扩展|交付前/.test(value)) return 'status orange';
  return 'status green';
}

function htmlTable(headers, rows, statusIndex = -1) {
  return `<table><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row =>
    `<tr>${row.map((v, i) => `<td${i === 0 ? ' class="code"' : ''}>${i === statusIndex ? `<span class="${statusClass(v)}">${esc(v)}</span>` : esc(v)}</td>`).join('')}</tr>`
  ).join('')}</tbody></table>`;
}

const functionHtml = functionalGroups.map((group, index) => `
  <section class="group functional page-start">
    <div class="eyebrow">FUNCTIONAL SPECIFICATION · ${esc(group.code)}</div>
    <h2>${esc(group.code)}　${esc(group.title)}</h2>
    <div class="visual"><img src="${imageData(group.image)}" alt="${esc(group.caption)}"><p>${esc(group.caption)}</p></div>
    ${htmlTable(['编号', '功能项', '指标要求', '验收方式', '项目状态'], group.rows.map(r => [r.id, r.category, r.requirement, r.acceptance, r.status]), 4)}
  </section>`).join('\n');

const performanceHtml = performanceGroups.map(group => `
  <section class="group page-start">
    <div class="eyebrow orange-text">PERFORMANCE & ACCEPTANCE · ${esc(group.code)}</div>
    <h2>${esc(group.code)}　${esc(group.title)}</h2>
    ${htmlTable(['编号', '指标项', '建议验收值', '测试条件与方法', '证据状态'], group.rows.map(r => [r.id, `${r.group}：${r.item}`, r.target, r.method, r.state]), 4)}
  </section>`).join('\n');

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>阿拉丁智能系统-功能与性能指标说明书</title>
<style>
  @page { size: A4 landscape; margin: 12mm 12mm 15mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Microsoft YaHei", "Noto Sans CJK SC", sans-serif; color: #243447; font-size: 9.2pt; line-height: 1.48; background: white; }
  .cover { min-height: 178mm; display: grid; grid-template-columns: 1fr 1.06fr; align-items: center; gap: 15mm; page-break-after: always; }
  .cover h1 { margin: 3mm 0 4mm; font-size: 30pt; line-height: 1.16; letter-spacing: .5pt; color: #102a43; }
  .cover .sub { color: #ea6a2a; font-size: 13pt; font-weight: 700; letter-spacing: 1pt; }
  .cover .brand { color: #1769e0; font-size: 14pt; font-weight: 800; letter-spacing: 4pt; }
  .cover .meta { margin-top: 10mm; color: #667085; }
  .cover img { width: 100%; max-height: 150mm; object-fit: contain; border-radius: 4mm; box-shadow: 0 5mm 14mm rgba(16,42,67,.12); }
  h2 { margin: 1.5mm 0 4mm; font-size: 18pt; color: #102a43; line-height: 1.25; }
  h3 { margin: 5mm 0 2mm; font-size: 13pt; color: #17212f; }
  p { margin: 0 0 2.5mm; }
  .page-start { page-break-before: always; }
  .intro { page-break-after: always; }
  .eyebrow { font-size: 8.2pt; color: #1769e0; font-weight: 800; letter-spacing: 1.1pt; }
  .orange-text { color: #ea6a2a; }
  .callout { border-left: 4px solid #1769e0; background: #eaf2ff; padding: 3.5mm 5mm; margin: 3mm 0 5mm; font-size: 10pt; }
  .callout.warn { border-color: #ea6a2a; background: #fff0e7; }
  .metrics { display: grid; grid-template-columns: repeat(4,1fr); gap: 3mm; margin: 5mm 0; }
  .metric { padding: 5mm 3mm; text-align: center; border: 1px solid #d5dce5; border-radius: 2mm; background: #f4f7fa; }
  .metric b { display: block; font-size: 21pt; color: #1769e0; }
  .visual { display: grid; grid-template-columns: 72mm 1fr; align-items: end; gap: 5mm; margin-bottom: 4mm; }
  .visual img { width: 72mm; max-height: 43mm; object-fit: cover; object-position: top; border: 1px solid #d5dce5; border-radius: 2mm; }
  .visual p { color: #667085; font-size: 8pt; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 2.5mm 0 5mm; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th, td { border: .5pt solid #ccd5e0; padding: 2mm 2.2mm; vertical-align: top; overflow-wrap: anywhere; }
  th { background: #102a43; color: white; text-align: center; font-size: 8.4pt; }
  td { font-size: 8.2pt; }
  .functional h2 { margin-bottom: 2.5mm; }
  .functional .visual { grid-template-columns: 60mm 1fr; margin-bottom: 2.5mm; }
  .functional .visual img { width: 60mm; max-height: 31mm; }
  .functional .visual p { font-size: 7.5pt; }
  .functional th, .functional td { padding: 1.25mm 1.6mm; }
  .functional th { font-size: 7.8pt; }
  .functional td { font-size: 7.35pt; line-height: 1.34; }
  tbody tr:nth-child(even) td { background: #f6f8fb; }
  th:nth-child(1), td:nth-child(1) { width: 6%; }
  th:nth-child(2), td:nth-child(2) { width: 16%; }
  th:nth-child(3), td:nth-child(3) { width: 32%; }
  th:nth-child(4), td:nth-child(4) { width: 32%; }
  th:nth-child(5), td:nth-child(5) { width: 14%; }
  .code { text-align: center; font-weight: 700; color: #102a43; }
  .status { display: inline-block; padding: 1mm 1.7mm; border-radius: 99px; font-weight: 800; text-align: center; }
  .status.green { color: #126845; background: #e9f7f1; }
  .status.blue { color: #1556b7; background: #eaf2ff; }
  .status.orange { color: #b84d18; background: #fff0e7; }
  .status.red { color: #9f2929; background: #fdecec; }
  .note-list li { margin: 1.5mm 0; }
  .performance-visual { display: grid; grid-template-columns: 112mm 1fr; gap: 6mm; align-items: center; margin-top: 7mm; }
  .performance-visual img { width: 112mm; max-height: 72mm; object-fit: cover; object-position: top; border: 1px solid #d5dce5; border-radius: 2mm; }
  .performance-visual p { color: #667085; }
  .end { text-align: center; margin-top: 15mm; color: #102a43; font-weight: 800; font-size: 14pt; }
</style></head><body>
  <section class="cover">
    <div><div class="brand">阿 拉 丁 智 能 系 统</div><h1>功能与性能<br>指标说明书</h1><div class="sub">功能规格 · 量化指标 · 验收口径 · 证据状态</div><p class="meta">共 ${functionCount} 条功能指标 / ${performanceCount} 条性能、质量与安全指标<br>V1.0 招投标技术条款建议稿　·　2026 年 8 月</p></div>
    <img src="${imageData('mission/capability-reactor.png')}" alt="能力体系示意">
  </section>

  <section class="intro">
    <div class="eyebrow">DOCUMENT GUIDE</div><h2>编制说明与指标总览</h2>
    <div class="callout warn"><b>使用原则：</b>已有产品能力与建议量化验收值分开表达。涉及模型效果、网络、外部 API、数据规模和目标硬件的数值，必须在合同中冻结版本、环境、样本和统计方法后才能成为正式承诺。</div>
    <div class="metrics"><div class="metric"><b>${functionCount}</b>功能指标</div><div class="metric"><b>${performanceCount}</b>性能/质量/安全指标</div><div class="metric"><b>10 类</b>功能域</div><div class="metric"><b>6 类</b>量化验收域</div></div>
    ${htmlTable(['状态', '含义', '使用建议'], [
      ['已具备', '当前代码、界面或专项测试中已有对应能力。', '在正式客户交付包上执行功能复测。'],
      ['配置后可用', '需模型账号、MCP 服务、远程机器人或沙盒等外部配置。', '合同同步写明责任方、账号和环境条件。'],
      ['建议验收值', '为招投标形成可执行条款提出，尚不等于当前实测承诺。', '冻结版本、硬件、模型、网络和样本后专项压测。'],
      ['安全红线', '越权、泄密、错误完成等不可用平均值淡化的事项。', '按规定样本要求 100% 通过或 0 次发生。'],
    ])}
    <h3>建议参考环境</h3><p>Windows 11 x64；8 核 CPU（Intel Core i7 或同级）；32GB 内存；NVMe SSD；固定模型、账号区域和网络出口；正常、边界、异常与安全样本全部编号封存。</p>
    <h3>本次专项证据</h3><p>2026-08-10 使用项目 Electron 41.7.1 / Node 24.15.0 运行时，对 MCP、定时任务、知识库、报告模板、告警、目标验收、权限、记忆与 Skill 进化等关键模块复测，Vitest 汇总为 33 个测试套件、134 项用例全部通过。该结果不是容量或模型效果压测。</p>
  </section>

  ${functionHtml}

  <section class="page-start">
    <div class="eyebrow orange-text">PERFORMANCE SPECIFICATION</div><h2>第二部分　性能、质量与安全指标</h2>
    <div class="callout warn"><b>量化说明：</b>除 P06-08“专项回归 134/134 通过”为本次实测证据外，其余目标为建议验收值。必须在正式交付包与约定环境中复测后，才能转化为合同承诺。</div>
    <ul class="note-list"><li>延迟至少重复 10 次并报告 P50、P95 和最大值。</li><li>成功率必须给出成功数、总数、失败原因和剔除项。</li><li>本地耗时、模型耗时、外部工具耗时和端到端耗时分别统计。</li><li>质量指标保留原始输入、输出、引用、日志和人工复核记录。</li></ul>
    <div class="performance-visual"><img src="${imageData('real/settings-sandbox.png')}" alt="沙盒设置界面"><p><b>量化指标不是脱离场景的数字。</b><br>每一项测试都绑定交付版本、运行环境、输入样本、权限边界与原始证据；图示为项目实际沙盒设置界面。</p></div>
  </section>
  ${performanceHtml}

  <section class="page-start">
    <div class="eyebrow">ACCEPTANCE ORGANIZATION</div><h2>第三部分　验收组织与合同落地建议</h2>
    ${htmlTable(['级别', '验收内容', '主要证据', '通过规则'], [
      ['一级：安装与配置', '安装、授权、模型、MCP、Skill、工作区、权限。', '安装记录、配置清单、连通性截图。', '所有前置条件满足后进入下一阶段。'],
      ['二级：功能逐条验收', `按本文件 ${functionCount} 条功能指标执行。`, '输入、过程轨迹、结果文件、界面截图、日志。', '合同规定的必选项全部通过。'],
      ['三级：性能专项测试', '响应、容量、稳定性、知识检索、调度、安全。', '原始计时、脚本、机器信息、统计表。', '达到冻结后的量化阈值。'],
      ['四级：业务场景验收', '筹划、情报融合、值班、办公、知识迭代等真实场景。', '业务样本、人工评分、正式成果、签字。', '达到双方确认的场景评分表。'],
    ])}
    <h3>合同必须冻结的边界</h3>
    <ul class="note-list"><li>模型账号、额度、地域、参数和模型升级责任。</li><li>扫描件 OCR、加密/损坏文件、宏、音视频转写是否纳入。</li><li>API/MCP/远程协同平台的账号、接口文档、测试环境和变更责任。</li><li>单文件大小、单任务文件数、知识库规模、并发数和保留周期。</li><li>本次建议以 Windows x64 客户安装包为交付基线；其他平台单列矩阵。</li><li>本地文件、知识和排程可本地管理，但模型推理通常依赖已配置模型服务，不笼统承诺“全系统完全离线”。</li></ul>
    <div class="callout"><b>建议投标响应：</b>本系统对 ${functionCount} 项功能指标提供逐项技术响应；对 ${performanceCount} 项性能、质量与安全指标，在双方冻结交付版本、参考硬件、模型服务、网络条件和验收样本后，按约定方法专项测试并提交原始证据。</div>
  </section>
</body></html>`;

fs.writeFileSync(HTML_FILE, html, 'utf8');
Packer.toBuffer(doc).then(buffer => {
  fs.writeFileSync(OUT_FILE, buffer);
  console.log(JSON.stringify({ file: OUT_FILE, html: HTML_FILE, functionCount, performanceCount, bytes: buffer.length }, null, 2));
});
