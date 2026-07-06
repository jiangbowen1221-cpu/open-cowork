const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell,
  Header, Footer, AlignmentType, PageOrientation, HeadingLevel, BorderStyle,
  WidthType, ShadingType, PageNumber, PageBreak
} = require('docx');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'docs', 'product-guide-assets');
const out = path.join(root, 'docs', '驭马智能体产品介绍与使用指南.docx');
const blue = '2468F2', coral = 'E77A57', ink = '202124', muted = '666A73', pale = 'F5F7FB';
const pageW = 15840, contentW = 13920;

const shot = (file, title) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 50 }, children: [new ImageRun({ type: 'png', data: fs.readFileSync(path.join(assets, file)), transformation: { width: 690, height: 431 }, altText: { title, description: `驭马智能体真实产品界面：${title}`, name: title } })] });
const p = (text, opts={}) => new Paragraph({ alignment: opts.center ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { after: opts.after ?? 120, line: 320 }, children: [new TextRun({ text, bold: !!opts.bold, size: opts.size || 22, color: opts.color || ink })] });
const h1 = text => new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 80, after: 100 }, children: [new TextRun({ text, bold: true, size: 34, color: ink })] });
const callout = (label, text) => new Table({ width: { size: contentW, type: WidthType.DXA }, columnWidths: [1700, 12220], rows: [new TableRow({ children: [new TableCell({ width: { size:1700,type:WidthType.DXA }, shading:{fill:blue,type:ShadingType.CLEAR}, margins:{top:130,bottom:130,left:150,right:150}, borders:none, children:[p(label,{bold:true,color:'FFFFFF',center:true,after:0})] }), new TableCell({ width:{size:12220,type:WidthType.DXA}, shading:{fill:pale,type:ShadingType.CLEAR}, margins:{top:130,bottom:130,left:180,right:180}, borders:none, children:[p(text,{after:0})] })] })] });
const none = { top:{style:BorderStyle.NONE,size:0,color:'FFFFFF'},bottom:{style:BorderStyle.NONE,size:0,color:'FFFFFF'},left:{style:BorderStyle.NONE,size:0,color:'FFFFFF'},right:{style:BorderStyle.NONE,size:0,color:'FFFFFF'} };
const step = (n, title, text) => new TableCell({ width:{size:4640,type:WidthType.DXA}, shading:{fill:n===1?'EEF3FF':'F7F7F7',type:ShadingType.CLEAR}, margins:{top:180,bottom:180,left:200,right:200}, borders:none, children:[p(String(n).padStart(2,'0'),{bold:true,color:coral,size:30}),p(title,{bold:true,size:25}),p(text,{color:muted,after:0})] });
const page = (title, file, capability, use) => [h1(title), p(capability,{size:24,color:muted}), shot(file,title), callout('怎么用', use), new Paragraph({children:[new PageBreak()]})];

const children = [];
children.push(new Paragraph({spacing:{before:850,after:160},alignment:AlignmentType.CENTER,children:[new ImageRun({type:'png',data:fs.readFileSync(path.join(root,'public','logo.png')),transformation:{width:100,height:100},altText:{title:'驭马智能体',description:'产品标识',name:'logo'}})]}));
children.push(p('驭马智能体',{bold:true,size:58,color:ink,center:true,after:100}),p('产品介绍与使用指南',{bold:true,size:40,color:blue,center:true,after:260}),p('一站式企业 AI 智能体工作台',{size:28,color:muted,center:true,after:520}));
children.push(callout('本册特点','全部界面图片均截取自当前项目实际运行中的驭马智能体。围绕真实入口、真实能力与真实操作路径展开，可直接用于产品宣讲、客户演示和用户培训。'));
children.push(p('版本 3.3.1  |  2026 年 6 月',{center:true,color:muted,after:0}),new Paragraph({children:[new PageBreak()]}));

children.push(h1('01  产品是什么'),p('驭马智能体是一款面向个人与企业的桌面 AI 智能体。它不只回答问题，还能调用本地文件、技能与连接器执行任务，并把过程沉淀为可复用的知识、模板和自动化。',{size:27}));
children.push(new Table({width:{size:contentW,type:WidthType.DXA},columnWidths:[4640,4640,4640],rows:[new TableRow({children:[step(1,'会理解','支持多模型与上下文记忆，理解自然语言任务和工作背景。'),step(2,'会行动','操作文件、处理数据、生成文档，并通过 MCP 连接外部工具。'),step(3,'会复用','把知识、技能、模板、告警和定时任务沉淀为组织能力。')]})]}));
children.push(shot('01-new-task.png','新任务工作台'),p('图 1  新任务工作台：快捷能力、首页模板、技能选择、工作目录和附件入口集中在一个页面。',{center:true,color:muted}),new Paragraph({children:[new PageBreak()]}));

children.push(h1('02  三步开始使用'),new Table({width:{size:contentW,type:WidthType.DXA},columnWidths:[4640,4640,4640],rows:[new TableRow({children:[step(1,'选择工作目录','指定智能体可读写的项目或资料文件夹。'),step(2,'描述目标并附加材料','直接说清任务，可附加 Word、PDF、Excel、图片等文件。'),step(3,'确认并获取成果','查看执行过程，必要时授权工具调用，最终打开或导出成果。')]})]}));
children.push(callout('提示','把“目标、已有材料、输出格式、验收标准”一次说清楚，智能体完成任务会更快、更稳定。'),shot('02-chat-result.png','任务执行与成果展示'),new Paragraph({children:[new PageBreak()]}));

children.push(...page('03  多模型与 API 配置','03-settings-api.png','可按工作区保存多套配置方案，在 OpenRouter、Anthropic、OpenAI、Gemini、Ollama 等提供商之间切换。','进入“设置 → API 设置”，选择提供商与协议，填写密钥和模型后保存。密钥仅保存在本地，界面以掩码展示。'));
children.push(...page('04  安全沙盒','04-sandbox.png','把智能体的命令执行和文件访问限制在隔离环境中，兼顾效率与安全边界。','进入“设置 → 沙盒”，启用隔离执行环境；按工作需要配置可访问目录与运行方式。'));
children.push(...page('05  MCP 连接器','05-mcp-connectors.png','通过标准 MCP 协议连接浏览器、Notion、开发工具和 GUI 操作能力，让智能体从“会想”扩展到“会调用工具”。','进入“设置 → MCP 连接器”，从预设中添加 Chrome、Notion 等连接器，或新增自定义连接器。'));
children.push(...page('06  技能库','06-skills.png','技能把特定领域的操作方法、脚本和规范封装成可复用能力，可用于文档、表格、演示、研发和业务流程。','进入“设置 → 技能”安装或管理技能；在新任务页选择技能后描述目标，智能体会按技能流程执行。'));
children.push(...page('07  长期记忆','07-memory.png','沉淀用户偏好、项目背景与工作经验，减少重复交代，让后续会话延续既有上下文。','进入“设置 → 记忆”查看和管理长期记忆；日常对话中可直接要求智能体记住或修正关键信息。'));
children.push(...page('08  企业知识库','08-knowledge.png','对企业文档进行资产化管理、文本解析、分块与本地向量索引，支持语义检索和答案溯源。当前实例已有 2 个知识库、4 份文档资产、34563 个向量分块。','进入“设置 → 企业知识库”，创建知识库并“上传并索引”；随后可输入问题检索，或在任务中要求基于知识库回答并注明来源。'));
children.push(...page('09  模板中心','09-report-templates.png','上传和管理报告模板，把组织既有版式、章节结构和交付规范固化下来，支持 Word/PDF 输出。','进入“设置 → 模板中心”上传模板；回到首页模板工作台，选择模板与技能，粘贴原始材料后直接生成。'));
children.push(...page('10  智能告警','10-alerts.png','把事件规则与诊断流程结合，触发后自动分析、生成处置建议并形成可追踪的工作流。','进入“设置 → 智能告警”配置事件源、规则和诊断动作；适合运维异常、业务指标波动和风险事件。'));
children.push(...page('11  定时任务','11-schedule.png','按计划自动执行 Prompt，可周期生成周报、扫描风险、整理数据或触发固定流程。','进入“设置 → 定时任务”，新建任务并设置执行时间、工作目录和 Prompt；启用后按计划自动运行。'));
children.push(...page('12  远程控制','12-remote-control.png','通过飞书、Slack 等渠道远程发起任务、接收结果，让智能体从桌面延伸到团队协作入口。','进入“设置 → 远程控制”，按向导配置渠道、网关和授权用户；完成配对后即可在聊天工具中远程使用。'));

children.push(...page('13  日志与诊断','13-logs.png','记录应用运行、工具调用与错误信息，支持查看日志清单、打开日志目录、导出脱敏诊断包和自动轮转，为企业部署和故障排查提供依据。','进入“设置 → 日志”，按需开启开发者日志。出现问题时导出诊断包；诊断包包含应用日志、脱敏环境信息和最近会话/错误元数据摘要，默认不包含消息正文。'));

children.push(h1('14  它不只是聊天：一句话操作电脑'),p('驭马智能体的核心价值，是把自然语言变成真实动作。选择工作目录并授权后，它可以读取、创建、修改、检索和整理文件，也能运行命令、处理数据、调用浏览器与桌面工具。',{size:27}));
children.push(shot('01-new-task.png','创建文件、处理数据与整理文件入口'));
children.push(callout('本地磁盘','可选择 C 盘或 D 盘中的具体文件夹作为工作目录，在授权范围内扫描文件、读取内容、批量重命名、分类归档、复制和生成新文件。'));
children.push(p('',{after:20}),callout('示例指令','“整理 D:\\项目资料：按客户和年份分类，重复文件移到待确认目录，并生成一份整理清单。执行删除前必须询问我。”'));
children.push(p('',{after:20}),callout('安全边界','产品默认围绕选定工作区操作；敏感写入、编辑与命令执行可由权限确认和沙盒控制。对系统盘或删除操作，应坚持最小授权与先预览后执行。'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('15  Excel 与数据分析'),p('直接读取 Excel、CSV 和结构化数据，完成清洗、去重、公式计算、跨表匹配、透视分析、图表制作和新工作簿交付。任务结果不只是一段解释，而是可继续编辑的表格文件。',{size:26}));
children.push(shot('02-chat-result.png','Excel 数据处理结果'));
children.push(callout('一句话示例','“读取 D:\\销售数据.xlsx，合并所有月份工作表，去重并补齐缺失值，新增同比和环比，生成管理层仪表盘，输出为新的 Excel，不覆盖原文件。”'));
children.push(p('',{after:20}),callout('适合场景','销售分析、财务核对、项目台账、库存统计、问卷清洗、名单匹配、批量报表和经营数据周报。'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('16  Word、PDF、PPT：从材料到正式交付件'),p('内置文档类技能可以读取和生成 Word、PDF、PPT、Excel。用户可把已有资料、表格、图片和模板一起交给智能体，由它完成提炼、写作、排版、图表和导出。',{size:26}));
children.push(shot('06-skills.png','文档与办公技能'));
children.push(callout('Word / PDF','报告、方案、制度、白皮书、会议纪要、合同初稿、调研总结，可按模板生成并同步导出 PDF。'));
children.push(p('',{after:20}),callout('PPT','从 Word、PDF、Excel 或文件夹资料中提炼逻辑，生成结构完整、带图表和演讲备注的演示文稿。'));
children.push(p('',{after:20}),callout('一句话示例','“读取这个文件夹的全部访谈纪要和数据表，生成一份 20 页项目复盘 PPT，同时输出 3000 字 Word 汇报稿。”'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('17  一句话生成一万字、五万字长文'),p('首页“模板工作台”专门支持正式长文：先选择组织模板和专业技能，再提交原始材料、章节要求、目标字数和引用规则。系统可持续分章节写作、校验结构并导出 Word/PDF。',{size:26}));
children.push(shot('09-report-templates.png','长文报告模板中心'));
children.push(callout('1 万字示例','“基于附件中的访谈、数据和政策资料，生成一份不少于 10000 字的行业研究报告，包含摘要、方法、市场、竞争、风险、结论和数据来源，导出 Word/PDF。”'));
children.push(p('',{after:20}),callout('5 万字示例','“按给定目录生成约 50000 字项目白皮书。先建立章节大纲和材料映射表，再逐章撰写、交叉去重、统一术语，最后合并为一个 Word 并生成目录。”'));
children.push(p('',{after:20}),callout('质量方法','超长文应分阶段完成：材料盘点 → 大纲确认 → 分章生成 → 事实与引用复核 → 全文一致性检查 → 排版导出。字数可以很长，但事实准确性仍需人工验收。'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('18  企业知识库：让回答有企业依据'),p('企业知识库不是普通附件列表，而是一套“知识资产 → 文本解析 → 分块索引 → 语义检索 → 精确溯源”的闭环。当前实例已经形成真实索引规模。',{size:26}));
children.push(shot('08-knowledge.png','企业知识库真实资产与索引'));
children.push(callout('能做什么','集中管理制度、产品资料、项目档案、案例和技术文档；跨文档检索相似内容；回答时回到原始资产核验来源。'));
children.push(p('',{after:20}),callout('怎么使用','创建知识库 → 选择知识库 → 上传并索引 → 输入问题检索；日常任务中可要求“仅依据指定知识库回答，列出来源和不确定项”。'));
children.push(p('',{after:20}),callout('典型指令','“检索知识库中关于支付延迟告警升级的全部规则，比较不同版本差异，给出适用条件并标注来源文档。”'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('19  模板中心：把组织标准变成一键交付'),p('模板中心把报告结构、必填字段、版式和交付规范固化。当前界面显示 8 个内置模板、12 个导出产物，覆盖周报、日报、故障复盘、应急简报、风险趋势、容量评审、变更复核和知识库巡检。',{size:25}));
children.push(shot('09-report-templates.png','模板资产与导出产物'));
children.push(callout('标准化','同一类报告使用统一章节、术语和品牌版式，减少“每个人写法不一样”。'));
children.push(p('',{after:20}),callout('可扩展','既可直接使用内置模板，也可上传客户模板；模板与专业技能结合后，可从首页直接生成 Word/PDF/HTML。'));
children.push(p('',{after:20}),callout('典型指令','“使用管理层运维周报模板，汇总本周告警、工单和变更，突出业务影响、风险趋势和下周行动项。”'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('20  智能告警：从发现异常到自动诊断'),p('智能告警把监控事件转成可执行工作流：事件进入后匹配规则，自动拉取上下文、调用诊断技能、判断影响与优先级，并输出处置建议或报告。',{size:26}));
children.push(shot('10-alerts.png','智能告警工作流'));
children.push(callout('工作闭环','接收事件 → 规则匹配 → 自动诊断 → 关联知识 → 生成简报/复盘 → 通知负责人。'));
children.push(p('',{after:20}),callout('适合场景','接口延迟、数据库连接池、证书到期、容量水位、业务指标突降、合规风险与项目里程碑偏差。'));
children.push(p('',{after:20}),callout('典型指令','“当支付核心链路 P95 超过 800ms 持续 5 分钟时，自动诊断依赖链路，检索历史案例，生成应急简报并通知值班负责人。”'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('21  定时任务：把重复劳动交给时间表'),p('定时任务按一次性、每日、每周或自定义周期自动执行 Prompt。每个任务可以绑定工作目录和具体要求，执行结果保留为独立会话，便于追踪和复查。',{size:26}));
children.push(shot('11-schedule.png','定时任务管理'));
children.push(callout('常见任务','每天汇总数据、每周生成管理报告、定期巡检目录、抓取公开信息、检查证书和备份、清理临时文件。'));
children.push(p('',{after:20}),callout('典型指令','“每周一 08:30 读取上周监控、告警、工单和变更记录，使用管理层运维周报模板生成 Word/PDF，并列出三项最高风险。”'));
children.push(p('',{after:20}),callout('管理建议','自动化任务要明确数据范围、输出目录、失败处理和人工复核人；涉及外发、删除或高风险写操作时保留确认环节。'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('22  远程控制：在飞书和 Slack 中调用智能体'),p('配置远程渠道后，授权用户无需坐在电脑前，也能从团队聊天工具发起任务、查询状态并接收结果。桌面端负责执行，本地工作区和权限策略继续生效。',{size:26}));
children.push(shot('12-remote-control.png','远程渠道配置'));
children.push(callout('适合场景','移动审批、值班响应、远程生成报告、团队共享智能助手、异地查看任务结果。'));
children.push(p('',{after:20}),callout('配置流程','选择飞书或 Slack → 填写应用凭证与连接参数 → 启动网关 → 用户配对 → 管理授权用户与安全策略。'));
children.push(p('',{after:20}),callout('典型指令','在飞书中发送：“基于今天的告警和工单生成值班简报，保存到项目目录并把摘要回复到当前会话。”'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('23  浏览器、系统与自定义工具'),p('通过 MCP 和 GUI 操作能力，智能体可以连接浏览器、Notion、开发工具和企业自定义系统。它能够读取页面、录入信息、跨系统搬运数据或调用组织内部服务。',{size:26}));
children.push(shot('05-mcp-connectors.png','外部系统连接器'));
children.push(callout('浏览器','检索公开资料、汇总网页、检查后台页面、辅助录入和验证网页流程。'));
children.push(p('',{after:20}),callout('企业系统','通过自定义 MCP 把 CRM、ERP、工单、监控、数据平台或内部 API 暴露为受控工具。'));
children.push(p('',{after:20}),callout('边界提醒','连接外部系统不等于无限授权。账号权限、敏感数据发送、提交表单和高风险动作仍应按组织安全策略确认。'),new Paragraph({children:[new PageBreak()]}));

children.push(h1('24  推荐使用路径'),p('从一个真实业务任务开始，再逐步把“可重复的部分”沉淀到系统里。',{size:28}));
children.push(new Table({width:{size:contentW,type:WidthType.DXA},columnWidths:[3480,3480,3480,3480],rows:[new TableRow({children:[step(1,'先完成一次','用自然语言与附件完成一个真实任务。'),step(2,'沉淀知识','把依据材料放入企业知识库。'),step(3,'固化方法','把稳定做法变成技能和报告模板。'),step(4,'自动运行','用告警、定时任务和远程渠道扩大覆盖。')]})]}));
children.push(p('典型场景',{bold:true,size:30,color:blue,after:180}),callout('运营管理','自动读取多份数据，生成经营分析、周报、复盘和管理层摘要。'),p('',{after:20}),callout('知识问答','基于制度、产品资料和项目文档回答问题，并保留检索与溯源依据。'),p('',{after:20}),callout('技术运维','监测告警、诊断链路、输出处置建议，并通过定时任务持续巡检。'),p('',{after:20}),callout('办公生产','生成 Word、PDF、PPT、Excel，整理文件，批量处理资料与结构化数据。'));

const doc = new Document({
  styles:{default:{document:{run:{font:'Microsoft YaHei',size:22,color:ink}}},paragraphStyles:[{id:'Heading1',name:'Heading 1',basedOn:'Normal',next:'Normal',quickFormat:true,run:{font:'Microsoft YaHei',size:34,bold:true,color:ink},paragraph:{outlineLevel:0,spacing:{before:80,after:100}}}]},
  sections:[{properties:{page:{size:{width:11906,height:16838,orientation:PageOrientation.LANDSCAPE},margin:{top:650,right:900,bottom:650,left:900}}},headers:{default:new Header({children:[new Paragraph({border:{bottom:{style:BorderStyle.SINGLE,size:4,color:'DDE2EA',space:4}},children:[new TextRun({text:'驭马智能体  ·  产品介绍与使用指南',size:18,color:muted})]})]})},footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[new TextRun({text:'YUMA AGENT   |   ',size:18,color:muted}),new TextRun({children:[PageNumber.CURRENT],size:18,color:muted})]})]})},children}]
});

Packer.toBuffer(doc).then(buf => { fs.mkdirSync(path.dirname(out),{recursive:true}); fs.writeFileSync(out,buf); console.log(out); });
