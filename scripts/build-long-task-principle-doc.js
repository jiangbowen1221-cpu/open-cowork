const fs = require('fs');
const path = require('path');
const {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} = require('docx');

const outDir = path.join(__dirname, '..', 'docs');
const outPath = path.join(outDir, '驭马智能体长线程任务实现原理说明.docx');

const font = 'Microsoft YaHei';
const pageWidth = 11906;
const pageHeight = 16838;
const margin = { top: 1000, right: 980, bottom: 1000, left: 980 };
const contentWidth = pageWidth - margin.left - margin.right;

function tr(text, options = {}) {
  return new TextRun({
    text,
    font,
    size: options.size || 22,
    bold: options.bold,
    italics: options.italics,
    color: options.color || '1F2937',
  });
}

function p(text, options = {}) {
  return new Paragraph({
    spacing: { before: options.before || 0, after: options.after ?? 140, line: 320 },
    alignment: options.alignment,
    children: Array.isArray(text) ? text : [tr(text, options.run || {})],
  });
}

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 180 },
    children: [tr(text, { size: 32, bold: true, color: '111827' })],
  });
}

function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 260, after: 140 },
    children: [tr(text, { size: 26, bold: true, color: '1D4ED8' })],
  });
}

function bullet(text) {
  return new Paragraph({
    numbering: { reference: 'bullet', level: 0 },
    spacing: { after: 100, line: 300 },
    children: [tr(text)],
  });
}

function numbered(text) {
  return new Paragraph({
    numbering: { reference: 'number', level: 0 },
    spacing: { after: 110, line: 310 },
    children: [tr(text)],
  });
}

function callout(title, body, fill = 'EFF6FF') {
  const border = { style: BorderStyle.SINGLE, size: 1, color: 'BFDBFE' };
  return new Table({
    width: { size: contentWidth, type: WidthType.DXA },
    columnWidths: [contentWidth],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: contentWidth, type: WidthType.DXA },
            borders: { top: border, bottom: border, left: border, right: border },
            shading: { fill, type: ShadingType.CLEAR },
            margins: { top: 180, bottom: 180, left: 220, right: 220 },
            children: [
              p(title, { after: 80, run: { size: 23, bold: true, color: '1E3A8A' } }),
              p(body, { after: 0 }),
            ],
          }),
        ],
      }),
    ],
  });
}

function table(headers, rows, widths) {
  const border = { style: BorderStyle.SINGLE, size: 1, color: 'D1D5DB' };
  const makeCell = (text, width, isHeader = false) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      borders: { top: border, bottom: border, left: border, right: border },
      shading: isHeader ? { fill: 'DBEAFE', type: ShadingType.CLEAR } : undefined,
      margins: { top: 120, bottom: 120, left: 140, right: 140 },
      children: [
        p(text, {
          after: 0,
          run: {
            size: isHeader ? 20 : 19,
            bold: isHeader,
            color: isHeader ? '1E3A8A' : '374151',
          },
        }),
      ],
    });

  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({ children: headers.map((header, i) => makeCell(header, widths[i], true)) }),
      ...rows.map((row) => new TableRow({ children: row.map((cell, i) => makeCell(cell, widths[i])) })),
    ],
  });
}

const children = [];

children.push(
  new Paragraph({
    spacing: { before: 900, after: 160 },
    alignment: AlignmentType.CENTER,
    children: [tr('驭马智能体', { size: 28, bold: true, color: '2563EB' })],
  }),
  new Paragraph({
    spacing: { after: 220 },
    alignment: AlignmentType.CENTER,
    children: [tr('长线程任务能力实现原理说明', { size: 42, bold: true, color: '111827' })],
  }),
  new Paragraph({
    spacing: { after: 520 },
    alignment: AlignmentType.CENTER,
    children: [tr('从“预设工作流”到“运行时智能体执行闭环”', { size: 24, color: '4B5563' })],
  }),
  callout(
    '一句话结论',
    '这个系统不是没有工作流，而是把工作流从“人工提前画好”变成了“智能体在运行时根据目标、上下文、工具结果和错误反馈动态生成”。因此用户只要说明目标，系统就可以持续拆解、执行、观察、纠偏，直到产出结果。',
    'F8FAFC'
  ),
  p('适用场景：产品介绍、客户讲解、售前交流、内部技术说明。', {
    before: 260,
    alignment: AlignmentType.CENTER,
    run: { size: 20, color: '6B7280' },
  }),
  new Paragraph({ children: [new TextRun({ break: 1 })] }),
  new TableOfContents('目录', { hyperlink: true, headingStyleRange: '1-2' })
);

children.push(h1('一、先把问题讲清楚：为什么过去要搭 Dify 工作流'));
children.push(
  p('过去使用 Dify 做长线程任务，通常要先把流程搭出来：第一步收集信息，第二步调用工具，第三步分析，第四步生成报告，第五步通知用户。这个方式的优点是确定、可控、适合标准化场景。'),
  p('但它也有一个天然限制：如果任务本身是不确定的，流程图就很难提前画完。例如用户说“帮我把 D 盘资料整理一下，找出里面的 Excel 数据，生成一份汇报材料”，系统事先并不知道文件在哪里、格式是什么、会遇到什么错误、报告要不要补充图表、是否需要继续搜索资料。'),
  callout(
    '传统工作流的问题',
    'Dify 工作流像一条提前铺好的流水线。任务如果完全匹配流水线，就跑得很好；任务如果中途出现未知情况，就需要人重新补节点、改条件、加工具。',
    'FEFCE8'
  )
);

children.push(h1('二、这个项目的答案：把“工作流”变成运行时能力'));
children.push(
  p('驭马智能体的核心思路不是让用户先搭流程，而是让系统拥有一个 Agent Runtime。这个 Runtime 会在任务开始时把模型、历史上下文、工作目录、工具、知识库、Skills、权限和沙盒环境组织在一起，让智能体边做边决定下一步。'),
  p('因此，它的长线程能力不是来自某一个固定工作流文件，而是来自一个持续运行的执行闭环：'),
  table(
    ['环节', '系统做什么', '对应能力'],
    [
      ['理解目标', '把用户一句话变成可执行任务目标', '模型推理、系统提示词、历史上下文'],
      ['拆解步骤', '根据当前情况决定先做什么、后做什么', '动态规划，而不是预设节点'],
      ['调用工具', '读取文件、写文档、跑命令、查知识库、调用 MCP', '真实工具系统'],
      ['观察结果', '把工具返回结果送回模型', '工具执行事件、结果回传'],
      ['纠偏继续', '失败后换方法，信息不足时继续查，产出不够时继续补', '会话延续、上下文管理'],
      ['完成交付', '生成文件、报告、表格、结论或自动触发下一步', '文件系统、Skills、定时任务、远程控制'],
    ],
    [1600, 3900, 4400]
  )
);

children.push(h1('三、实现原理：它为什么能跑长任务'));

children.push(h2('1. 会话是任务容器，不是一次问答'));
children.push(
  p('系统启动一个任务时，会创建 Session。Session 里保存工作目录、允许使用的工具、模型信息、用户消息、助手消息、运行状态和任务队列。用户后续继续补充要求时，不是另起炉灶，而是进入同一个会话上下文。'),
  p('这意味着长任务可以被系统“托住”：任务运行中可以排队，可以停止，可以继续，可以保存中间消息，也可以把执行轨迹展示给用户。'),
  bullet('代码依据：SessionManager.startSession 创建会话，并将 prompt 放入队列。'),
  bullet('代码依据：enqueuePrompt / processQueue 负责串行处理同一个会话里的任务请求。')
);

children.push(h2('2. Agent Runner 把模型变成执行者'));
children.push(
  p('真正执行任务的是 Agent Runner。它不是把用户问题简单发给模型，而是先准备运行环境：模型配置、工作目录、系统提示词、工具列表、MCP 服务、Skills、知识库扩展、上下文历史、权限控制等。'),
  p('准备完成后，它创建或复用一个 agent session。这个 session 可以持续接收模型输出、工具调用、工具结果、上下文压缩事件和最终消息。'),
  bullet('代码依据：createAgentSession 创建智能体会话。'),
  bullet('代码依据：piSession.subscribe 监听模型消息、工具调用、工具结果和上下文压缩事件。'),
  bullet('代码依据：piSession.prompt(contextualPrompt) 驱动本轮任务执行。')
);

children.push(h2('3. 工具调用形成“执行-观察-再执行”的闭环'));
children.push(
  p('长任务之所以能继续推进，是因为模型不是只输出文字，而是能调用工具。比如它可以先列目录，再读文件，再运行脚本，再生成 Word，再检查文件是否存在。每次工具执行结束，结果都会回到智能体上下文里。'),
  p('这个过程很像一个人做事：先看现场，再动手，看到结果后调整下一步。区别是系统把这个过程标准化成事件流和工具结果。'),
  callout(
    '可以这样对外讲',
    'Dify 是“先画流程再执行”；驭马智能体是“先给目标，再让智能体在真实工具环境里边执行边生成流程”。',
    'EFF6FF'
  )
);

children.push(h2('4. 上下文可延续，长任务不会轻易断片'));
children.push(
  p('普通聊天模型的上下文会越来越长，长到一定程度就容易丢信息。这个项目处理了两件事：一是复用同一个 SDK session，让模型保留连续对话；二是冷启动时把历史消息重新组织进 conversation_history；三是开启自动上下文压缩，把旧内容压缩后继续执行。'),
  p('所以它能处理多轮、多步骤、多文件的任务，而不是每一步都重新开始。')
);

children.push(h2('5. Skills、MCP、知识库让它拥有“可扩展能力”'));
children.push(
  p('模型本身只负责推理，真正的能力来自工具层。Skills 让它会做专业交付物，比如 Word、Excel、PPT、PDF；MCP 让它连接外部应用和服务；企业知识库让它可以检索公司内部资料并带来源引用。'),
  p('这些能力不是写死在某个工作流节点里，而是在每次运行前动态注入到 Agent Runtime 里。任务需要什么能力，智能体就可以选择调用什么工具。'),
  bullet('代码依据：KnowledgeExtension 会注入 enterprise_knowledge_search 工具。'),
  bullet('代码依据：AgentRuntimeExtensionManager 汇总 promptPrefix 和 customTools，把扩展能力合并进运行时。')
);

children.push(h2('6. 定时任务、告警、远程控制把“用户发起”扩展为“事件发起”'));
children.push(
  p('除了用户在界面里输入任务，系统还支持定时任务、智能告警、远程控制。它们的共同点是：最终都会创建或继续一个 Session，让同一套 Agent Runner 去执行。'),
  p('这就说明长线程能力不是只服务聊天窗口，而是一套通用执行底座。告警来了可以自动诊断，时间到了可以自动生成周报，远程消息来了可以启动任务。')
);

children.push(h2('7. 沙盒、权限和 LoopGuard 保证它能跑得久但不失控'));
children.push(
  p('长任务不是越自由越好。系统需要让智能体能做事，也要防止它误操作、重复空转或无限循环。项目里有沙盒执行环境，把文件同步到 WSL/Lima 等隔离空间；有权限请求机制；还有 LoopGuard 检测重复工具调用和异常频率。'),
  p('这就是为什么它可以长时间执行：不是放任模型乱跑，而是在可观察、可中止、可纠偏、可隔离的运行时里执行。')
);

children.push(h1('四、用一个例子讲给客户听'));
children.push(
  p('假设用户说：'),
  callout(
    '用户的一句话',
    '“帮我把 D 盘项目资料整理一下，找到里面的 Excel 数据，分析销售变化，再生成一份 20 页左右的汇报文档。”',
    'F8FAFC'
  ),
  p('如果是传统工作流，要提前设计很多节点：选目录、识别文件类型、读取 Excel、清洗数据、分析趋势、写报告、生成文档、检查结果。每个节点都要提前配置。'),
  p('在这个系统里，用户不需要提前搭这些节点。智能体会自己展开：'),
  numbered('先确认当前工作目录和可访问范围。'),
  numbered('列出 D 盘或指定目录下的文件结构。'),
  numbered('识别 Excel、Word、PDF、图片等文件类型。'),
  numbered('读取 Excel 表头和数据，判断哪些文件和销售分析有关。'),
  numbered('如果数据缺列或格式混乱，先做清洗或询问用户。'),
  numbered('根据数据生成分析结论、图表思路和报告结构。'),
  numbered('调用文档生成能力写成 Word 或 PDF。'),
  numbered('检查文件是否生成成功，必要时修正格式后再交付。'),
  p('这个过程中，流程不是预设的，而是智能体在运行中根据“看见的文件、工具返回的结果、遇到的错误、用户的目标”一步步长出来的。')
);

children.push(h1('五、对外表达时可以这样定位'));
children.push(
  table(
    ['表达角度', '推荐说法'],
    [
      ['不是替代 Dify', 'Dify 适合固定流程编排；驭马智能体适合开放式、非结构化、需要持续执行和动态纠偏的复杂任务。'],
      ['不是单纯聊天', '它不是只回答问题，而是能调用真实工具完成文件、系统、知识库、报告和自动化任务。'],
      ['不是魔法', '它依赖模型推理、工具系统、会话管理、上下文压缩、权限和沙盒共同工作。'],
      ['核心优势', '用户不用提前搭工作流，只要说目标，系统就能在运行时生成执行路径。'],
      ['适合场景', '资料整理、长文生成、Excel 分析、报告交付、知识库问答、告警诊断、定时周报、远程任务处理。'],
    ],
    [1900, 8000]
  )
);

children.push(h1('六、技术实现依据'));
children.push(
  p('下面这些不是讲课时必须逐行解释的代码，但可以作为技术可信度支撑。'),
  table(
    ['模块', '作用', '关键位置'],
    [
      ['SessionManager', '创建会话、保存消息、维护任务队列和运行状态', 'src/main/session/session-manager.ts:248、840、860'],
      ['ClaudeAgentRunner', '创建或复用 Agent Session，注入工具、上下文和系统提示词', 'src/main/claude/agent-runner.ts:2278、2935'],
      ['工具事件监听', '接收工具调用开始、结束、结果，并回写消息和执行轨迹', 'src/main/claude/agent-runner.ts:2565、2802、2812'],
      ['上下文延续', '冷启动历史重建与自动上下文压缩', 'src/main/claude/agent-runner.ts:1937、2853'],
      ['LoopGuard', '检测重复工具调用和异常工具频率，避免无限循环', 'src/main/claude/agent-runner-loop-guard.ts:1'],
      ['KnowledgeExtension', '把企业知识库检索工具注入 Agent Runtime', 'src/main/enterprise/knowledge-extension.ts:13、19'],
      ['ScheduledTaskManager', '定时触发任务并创建 Agent 会话执行', 'src/main/schedule/scheduled-task-manager.ts:105、251'],
      ['AlertWorkflowService', '告警命中规则后创建诊断任务', 'src/main/enterprise/alert-workflow-service.ts:66'],
    ],
    [2200, 3900, 3800]
  )
);

children.push(h1('七、最终总结'));
children.push(
  callout(
    '最核心的一句话',
    '驭马智能体的长线程能力，本质上是“目标驱动的 Agent 执行闭环”：系统把模型、工具、上下文、记忆、知识库、沙盒和事件触发整合成一个运行时，让智能体在执行过程中动态生成流程，而不是依赖人工提前搭好的固定工作流。',
    'ECFDF5'
  ),
  p('所以它能实现长线程任务，不是因为某个隐藏的 Dify 流程，而是因为它具备持续会话、工具调用、结果反馈、上下文管理、扩展能力和安全控制这一整套执行底座。')
);

const doc = new Document({
  styles: {
    default: {
      document: { run: { font, size: 22, color: '1F2937' } },
    },
    paragraphStyles: [
      {
        id: 'Heading1',
        name: 'Heading 1',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font, size: 32, bold: true, color: '111827' },
        paragraph: { spacing: { before: 360, after: 180 }, outlineLevel: 0 },
      },
      {
        id: 'Heading2',
        name: 'Heading 2',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font, size: 26, bold: true, color: '1D4ED8' },
        paragraph: { spacing: { before: 260, after: 140 }, outlineLevel: 1 },
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: 'bullet',
        levels: [
          {
            level: 0,
            format: LevelFormat.BULLET,
            text: '•',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 520, hanging: 260 } } },
          },
        ],
      },
      {
        reference: 'number',
        levels: [
          {
            level: 0,
            format: LevelFormat.DECIMAL,
            text: '%1.',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 560, hanging: 280 } } },
          },
        ],
      },
    ],
  },
  sections: [
    {
      properties: {
        page: {
          size: { width: pageWidth, height: pageHeight },
          margin,
        },
      },
      headers: {
        default: new Header({
          children: [
            new Paragraph({
              border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'DBEAFE' } },
              children: [tr('驭马智能体长线程任务能力说明', { size: 18, color: '6B7280' })],
            }),
          ],
        }),
      },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                tr('第 ', { size: 18, color: '6B7280' }),
                new TextRun({ children: [PageNumber.CURRENT], font, size: 18, color: '6B7280' }),
                tr(' 页', { size: 18, color: '6B7280' }),
              ],
            }),
          ],
        }),
      },
      children,
    },
  ],
});

fs.mkdirSync(outDir, { recursive: true });
Packer.toBuffer(doc).then((buffer) => {
  fs.writeFileSync(outPath, buffer);
  console.log(outPath);
});
