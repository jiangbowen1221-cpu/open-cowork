# 专项应用设计 QA

- source visual truth path: `C:\Users\HONOR\AppData\Local\Temp\codex-clipboard-f4ce8105-094c-4658-8b3e-2192a581b98b.png`
- implementation: Electron 开发窗口“阿拉丁智能系统”，renderer `http://localhost:5174/`
- implementation screenshot evidence: 本次验收中的 Electron 窗口捕获与 CDP 1400×800 精确视口捕获（工具未提供稳定本地截图路径）
- viewport: 1400×800（CDP 精确验证）；另检查 1400×900 Windows 实际窗口
- states: 通用首页浅色、专项工作台浅色、专项工作台深色、详情向下滚动、搜索结果、示例预填

## Full-view comparison evidence

首页与确认图保持同一核心构图：品牌欢迎区、唯一的“专项应用”横向入口、下方正常对话编辑器。原六组快捷标签已经移除；专项入口使用现有产品的橙色强调色、边框、圆角和阴影令牌。实现保留现有侧栏、品牌图标和对话编辑器，这是既有产品壳层的有意约束。

1400×800 捕获结果：`innerWidth=1400`、`innerHeight=800`、`scrollWidth=1400`、`scrollHeight=800`，无页面级横向或纵向溢出。专项详情区域采用自身滚动，不遮挡固定返回、搜索和分类入口。

## Focused region comparison evidence

- 首页入口：标题、副说明、分类提示和右侧主按钮与确认图的阅读顺序一致，整行均可点击。
- 专项详情：能力标题、业务摘要、固定展示的“怎么使用”、真实输入/能力/交付说明、文档实际步骤、可用示例和共享任务编辑器均可清楚阅读。
- 不需要额外像素级局部裁切：入口和详情文字在 1400×800 全视图中均清晰可辨，关键控件没有被缩小到不可判断。

## Required fidelity surfaces

- Fonts and typography: 沿用项目已有中文字体栈、标题层级和字重；业务标题、辅助说明和正文层级明确，无异常截断。
- Spacing and layout rhythm: 首页入口与编辑器宽度对齐；专项工作台三栏比例稳定，卡片间距、圆角和内边距统一。
- Colors and visual tokens: 全部使用现有 `background`、`surface`、`border`、`text`、`accent` 令牌；浅色和深色均保持足够对比。
- Image quality and asset fidelity: 使用项目现有真实 logo 与 Lucide 图标，没有占位图、Emoji、CSS 绘图或伪造品牌资产。
- Copy and content: 用户界面使用“专项应用”“能力”“教程”“开始专项任务”等业务语言，不展示技能 ID、文件名或运行状态。

## Findings

无可执行的 P0/P1/P2 差异。

- P3: 确认图使用简化星形品牌符号，实现保留产品现有 logo 和既有侧栏样式。这是保持产品一致性的有意差异，不影响专项入口的信息架构和任务流程。

## Interaction and runtime checks

- 点击“进入专项应用”进入工作台，不创建会话、不发送内容。
- 搜索“周报”后能力列表和详情同步过滤。
- 点击“从资料开始”仅把示例写入编辑器，按钮仍需用户主动点击后才开始任务。
- 详情区域滚动、浅色/深色切换均正常。
- 自动化覆盖返回通用对话、空结果、附件编辑器复用和专项会话参数。
- renderer/main 日志未发现本功能引入的异常；仅有既有 Vite 动静态导入提示和未配置 `.env` 提示。

## Comparison history

1. 初次捕获发现无中文展示名的外部能力会暴露英文名称和英文说明（P1）。
2. 修复：优先使用中文 `displayName`/SKILL 标题，并为常见能力提供业务名称；英文占比过高的原始描述不再拼入教程摘要；示例只从中文内容提取，否则生成中文业务模板。
3. 修复后捕获：能力列表、详情摘要、使用步骤和示例均为中文业务表达；搜索与示例预填正常，P1 已关闭。

## Implementation checklist

- [x] 首页只保留专项应用入口和通用编辑器
- [x] 专项搜索、分类、列表、详情与空状态
- [x] 每个专项固定提供中文使用方法；步骤和示例按技能真实内容显示，不凑固定数量
- [x] 通用/专项共用附件、粘贴、拖放、输入编辑器
- [x] 专项会话持久化和每轮强绑定
- [x] 失效能力拦截
- [x] 浅色、深色和 1400×800 无溢出检查

final result: passed
