<h1 align="center">URDF Inspector</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Nous3508/urdf-inspector?style=flat-square&amp;labelColor=0F1216&amp;color=6096F8" alt="License"></a>
  <img src="https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933?style=flat-square&amp;labelColor=0F1216&amp;logo=node.js&amp;logoColor=white" alt="Node">
  <img src="https://img.shields.io/badge/react-19.3-61DAFB?style=flat-square&amp;labelColor=0F1216&amp;logo=react&amp;logoColor=06181f" alt="React">
  <img src="https://img.shields.io/badge/build-single--file-E5B567?style=flat-square&amp;labelColor=0F1216" alt="Single file build">
  <a href="https://github.com/Nous3508/urdf-inspector/releases/latest"><img src="https://img.shields.io/badge/download-Windows%20portable-67C99B?style=flat-square&amp;labelColor=0F1216" alt="Download"></a>
  <a href="https://github.com/Nous3508/urdf-inspector/actions/workflows/ci.yml"><img src="https://github.com/Nous3508/urdf-inspector/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

URDF Inspector 是一个在浏览器本地运行的 URDF 检查与三维预览工具，主要处理 SolidWorks to URDF 导出的机器人模型包。导出包里常见的问题——网格路径对不上、质量无效、limit 写反、continuous 关节带着上下限——会以错误或警告的形式列出来；同时可以查看 link/joint 结构、质量与惯性、网格引用，修改质量或关节参数后导出完整的压缩包。解析、渲染和检查都在本地完成，不需要上传模型或部署后端，DeepSeek 解释是可选功能。

实现上使用 React、Three.js 和 urdf-loader，支持 STL、DAE、OBJ、GLB、GLTF 网格；构建脚本会把 JS 与 CSS 内联成单个 HTML 文件，直接双击即可运行。

## 下载与打开

[**0.3.0 Preview 2 发布说明**](https://github.com/Nous3508/urdf-inspector/releases/tag/v0.3.0-preview.2) · [更新记录](CHANGELOG.md) · [历史版本](https://github.com/Nous3508/urdf-inspector/releases)

| 版本 | 下载 | 打开方式 |
| --- | --- | --- |
| Preview 2 桌面版 | [Windows ZIP](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF-Inspector-WebView2-0.3.0-preview.2.zip) | 完整解压后双击 `URDF Inspector.exe` |
| Preview 2 网页版 | [离线 HTML](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF_Inspector-0.3.0-preview.2.html) | 用桌面浏览器直接打开 |
| 稳定版 | [最新稳定版](https://github.com/Nous3508/urdf-inspector/releases/latest) | 从发布页下载便携包，解压后运行 |

[Preview 2 的 SHA-256 校验值](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/SHA256SUMS.txt) · 建议在使用预览版前保留原始模型包。

Windows 桌面版需要 Windows 10 或 11 x64、.NET Framework 4.8 和 WebView2 Runtime。便携包未签名，首次运行时系统可能显示提示。三维预览需要支持 WebGL 的图形环境。

![浅色工作台，显示三维模型、结构树和 Link 属性](docs/images/v2-workbench.png)

启动页可拖动三轴机械臂旋转、用滚轮缩放。可打开本地文件或文件夹，也可加载内置演示模型查看并试动关节。[查看启动页](docs/images/v2-start.png)

## 切换工作台布局

在右上角「设置 → 外观与主题 → 工作台布局」选择布局。[查看设置界面](docs/images/v2-layouts.png)

| 布局 | 适合的任务 | 操作区 |
| --- | --- | --- |
| 精密工作台（默认） | 在结构树和属性之间反复核对参数 | 固定三栏，检查器顶部横向切换 |
| 沉浸视窗 | 旋转模型、检查装配关系、预览关节运动 | 两侧悬浮毛玻璃面板，检查器页签纵向排列 |

两种布局均可搭配浅色或深色主题，本机会分别记住布局和主题。切换布局会保留模型、视角、当前选中项和未导出的修改。深色视口采用纯色背景。系统开启「减少动态效果」时，主题、布局和视角直接切换。

## 视口操作

单击模型可选中 Link。**单击视口空白处**可取消 Link 或关节的选中状态，清除高亮和标注。当前姿态、孤立显示范围和右栏页签都会保留。

用鼠标左键或中键拖动旋转，右键拖动平移，滚轮缩放。拖动不会取消当前选择。

### 视图立方体

右下角的半透明立方体会跟随视角转动。悬停时，目标区域高亮并显示方向提示。

| 点击位置 | 视图 | 用途 |
| --- | --- | --- |
| 6 个主面 | 前、后、左、右、顶、底视图 | 核对轮廓和装配位置 |
| 12 条斜边 | 相邻两个方向之间的斜视图 | 查看两个面之间的连接 |
| 8 个切角 | [等轴测视图](docs/images/v2-view-cube.png) | 同时观察三个方向 |

立方体按世界坐标定位，从 `+X`、`+Y`、`+Z` 看向模型分别对应前、右、顶。点击后，视口保留观察中心和缩放比例，平滑转入平行投影。拖动可接手旋转，点工具栏「重置视角」恢复默认透视。可在「视图显示」中同时开关左下方向标和右下立方体。

## 工作台操作

1. 点击启动页「打开文件」或顶栏「打开」选择 ZIP、URDF 或三维模型文件。顶栏「打开」旁边的下拉菜单可以打开 URDF 文件夹或加载演示模型。
2. 在左侧结构树查找 Link 或关节。关节列在对应子 Link 前，右侧「属性」会跟随选中项。也可以直接点三维模型选中 Link。若包里有多个 URDF，可从顶栏模型名旁的下拉菜单切换。
3. 根据用途操作右侧面板。

   | 目的 | 操作 |
   | --- | --- |
   | 查看零件属性 | 选中 Link 后在视口中看到青绿色高亮。右栏显示质量、质心、惯性张量和几何信息，可独立开关当前 Link 的坐标系 |
   | 预览关节运动 | 选中关节，或点击 Link 属性里的父关节名称。左侧选中行和该关节的下游支链会以蓝色高亮。用滑块或数值输入调整姿态，可点「回零」。关节预览和 Link 坐标系开关只影响显示 |
   | 修改 Link | 输入质量后按 Enter 或移出输入框。点击姿态行右侧的按钮立即翻转，也可从同一位置恢复 |
   | 修改关节定义 | 在「关节参数」中选择类型或输入数值。成组方向、位置和上下限在离开整组或按 Enter 时保存 |
   | 查看或复制 XML | 切到右侧「源码」。在代码区上下滚动，随时拖动底部横向滚动条查看长行。顶部「复制」可复制完整 XML |

4. 有效的参数直接保存到当前工作区。数值有误时，会在输入区说明原因。按 Esc 可撤回正在输入的数值。
5. 点顶栏「导出修改」，核对相对导入文件的改动，再点「确认导出」生成 `*-edited.zip`。新 ZIP 包含修改后的描述文件和原有资源。[查看导出确认](docs/images/v2-export-review.png)


## 功能

- 导入 `.zip`、`.urdf`、`.xacro`，自动在压缩包里找 URDF 和网格
- 已解压的 URDF 包可以直接选文件夹导入；单开 URDF 时会提示缺失的网格数量
- 单文件预览：把 STL / STEP / STP / OBJ / PLY / GLB / GLTF / DAE / 3MF 拖进模型窗口，不需要 URDF 包
- 关节滑块驱动模型：revolute 显示角度，prismatic 显示位移，fixed 不显示滑块
- 静态检查结构、关节、质量、惯性、几何和网格引用；网格加载失败也会写回诊断
- 诊断在右侧检查器中显示，支持按错误、警告筛选，点击可定位的诊断会选中相应 Link 或关节
- 左侧结构树同时显示 Link 和关节，支持折叠和搜索
- 在结构树右键单击关节或其子 Link，选择「孤立显示」，视口会聚焦到关节的两个相邻 Link。点视口的「显示全部」恢复模型
- 拖动视窗两边的分隔线可调整三栏宽度。分隔线也支持方向键，尺寸保存在本机
- 视口上方的工具栏可切换实体、实体＋边线、平面着色、线框和半透明。「视图显示」可开关选中对象标注和全部 Link 坐标系
- 「实体＋边线」下，大网格先显示实体，折边在后台生成后补上
- 编辑 link 质量、关节模式、上下限、effort、velocity、origin xyz/rpy、旋转轴
- 从姿态行直接绕自身 X 轴翻转 180°。翻转通过父关节带动该 Link 和子级，可从同一处恢复原姿态
- 质量变化时可按比例缩放已有惯量分量，保留质心和惯量坐标系
- 导出前按 Link 和关节核对修改前后的值，再生成完整 ZIP，保留原来的 `meshes/`、`launch/`、`package.xml`
- AI 助手用同一个输入框处理提问和参数修改。自动弹出修改清单，确认差异后才写入
- 可选接入 DeepSeek 官方 API 做解释、检查报告和关节类型复核；默认模型配置为 `deepseek-flash`，可发送图片并配置思考强度
- 联网服务默认使用 DuckDuckGo 搜索，免费且无需 Key；可在设置中切换 DeepSeek
- 设置页集中管理布局、主题、[模型设置](docs/images/v2-model-settings.png)、对话头像与联网服务，可手动检查更新
- 深色/浅色主题，独立设置页；返回工作台不会丢模型和视角
- 「关于程序」显示版本、作者、项目和许可证，可手动查询 GitHub 上的版本信息

没有现成模型时，可以在启动页点「试用三轴机械臂」。加载模型后，演示入口在顶栏「打开」右侧的菜单内。替换有未导出修改的工作区前会确认。

## 单文件预览

不需要 URDF：把 `.stl`、`.stp`、`.step`、`.obj`、`.ply`、`.glb`、`.gltf`、`.dae` 或 `.3mf` 直接拖进三维视口，或点顶栏「打开」。模型会按最大尺寸归一化居中，右侧显示网格数、三角形数和原始尺寸；视角、网格、坐标轴和渲染模式仍可用。

STEP/STP 使用 OpenCascade（通过 `occt-import-js` WASM）解析，第一次解析会多等一两秒；其余格式走 Three.js loader。单文件预览不经过 URDF 检查，也不提供诊断和修改包导出。

## 诊断

底栏分别显示错误与警告数量。点击统计或右侧「诊断」可查看清单。错误排在警告前面，点击可定位的条目会转到相应对象。重新检查会保留仍未解决的网格加载错误。

## AI 助手

打开右侧「助手」，在同一个输入框提问、附图或提出修改要求。按 Enter 发送，按 Shift + Enter 换行。

- 使用 DeepSeek 时，可以直接输入「把 link_1 的质量改为 1.5 kg」，也可以附上质量或关节参数表。生成的计划留在对话中。
- 收到有效计划后，助手会自动打开[批量修改确认](docs/images/v2-plan.png)。核对名称、单位和差异，点击「确认并应用全部」才会写入当前工作区。计划支持 Link 质量、关节类型和上下限。模型更新后需重新生成旧计划。
- 确认窗口打开时焦点位于标题，按 `Tab` 可依次访问按钮，按 `Esc` 关闭。取消后可点「查看修改计划」重新打开。
- 切到属性、诊断、源码或设置时保留当前对话和草稿。后台生成的计划在返回助手时弹出。切换模型或重新加载页面会清空对话，聊天内容不在本机持久保存。
- 在「设置 → 对话头像」分别更换用户和助手头像，拖动调整位置，滑动调整缩放。仅裁剪后的缩略图保存在本机，可分别恢复默认头像。
- 默认 DuckDuckGo 用于搜索和查看本地检查结果。生成式问答、识图与修改计划需要在「设置 → 联网服务」配置 DeepSeek API Key。发送请求时，配置的 API 会收到相关模型摘要、问题和本次附件。

## 质量与惯量

模型含至多 48 个 Link，且至少有两个 Link 的质量为有效正数时，属性栏会显示质量分布。把鼠标移到分段上可查看名称和占比，点击可选中相应 Link。占比只计入有效正质量。

修改质量后，离开输入框或按 Enter 即可保存。在「设置 → 模型设置 → 质量与惯量」可切换「按质量比例缩放已有惯量」。该选项默认开启，适用于之后的手动编辑和助手批量修改。

原质量有效时，已有惯量各分量乘以新旧质量之比。关闭后只修改质量。导出确认窗口会按对象列出修改前后的实际值。

## 直接打开 URDF / 已解压包

当单独打开 URDF 时，浏览器只会读取该文件。涉及外部网格时，视口上方会提示缺失数量。点提示里的「打开文件夹」，或从顶栏「打开」右侧的菜单选择「打开 URDF 文件夹」。

选择包含 `package.xml`、`meshes/` 和 URDF 的包根目录。

```text
robot_description/
├── package.xml
├── meshes/
└── urdf/
    └── robot.urdf
```

## 截图

| 沉浸视窗中的关节参数 | 深色助手 |
| --- | --- |
| ![关节下游支链的蓝色高亮及右栏参数](docs/images/v2-joint-preview.png) | ![用户和助手头像、Markdown 表格与可重新打开的计划](docs/images/v2-assistant.png) |

助手和计划截图使用内置模型及模拟回复演示操作。

<details>
<summary>此前版本截图</summary>

![早期右栏的独立 Link 编辑页](docs/images/v2-link-editor.png)

![旧版的关节滑块](docs/images/joint-slider.gif)

![旧版诊断弹窗](docs/images/validation.png)

</details>

## 关节类型复核

`fixed` 关节如果残留 `axis` / `limit` / `dynamics`，诊断里会直接标出来；如果什么都没有，工具不会硬猜，而是把每个 `fixed` 关节的子 link 几何、轴和运动链信息列出来。填入 DeepSeek Key 后，「复核关节类型」会让模型按高/中/低置信度给出建议；没有 Key 时就是这份本地证据清单。

## 运行

双击 `dist/URDF_Inspector.html` 或仓库根目录下的 `start-urdf-inspector.bat` 即可离线使用。

### 从源码启动

```bash
git clone https://github.com/Nous3508/urdf-inspector.git
cd urdf-inspector
npm ci
npm run dev
```

Node.js 需要 `^20.19.0` 或 `>=22.12.0`（Vite 8 的要求）。

### 构建离线网页

```bash
npm run build
```

默认使用 `main` 分支的源码。如需复现 Preview 2，可在安装依赖前检出标签 `v0.3.0-preview.2`。脚本 `scripts/inline-build.mjs` 会生成 `dist/index.html` 和 `dist/URDF_Inspector.html`。

### 桌面版（WebView2）

Windows 10/11 x64 安装 .NET Framework 4.8 与 WebView2 Runtime 后，双击 `release/URDF-Inspector-WebView2/URDF Inspector.exe` 即可。窗口使用系统 WebView2，不需要 Node、Electron 或本地服务器。

项目根目录的 `dist` 供网页入口使用。桌面程序使用 exe 同目录的 `dist`，检查启动版本时需要看该份页面。

从源码重新构建桌面版：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-desktop.ps1
```

脚本会构建 `dist`、编译 `desktop/Program.cs`，把 exe、WebView2 DLL 和 `dist` 一起放进 `release/URDF-Inspector-WebView2/`，并生成对应的 ZIP。应用会在 WebView2 中启动 Windows 的保存对话框。

如果系统缺少 WebView2 Runtime，可安装 Microsoft Edge WebView2 Runtime。Studio 可以在启动 Inspector 时传入刚导出的 ZIP。已有窗口时，可以把导出包拖入该窗口。

如果启动时报「无法启动 WebView2」，日志在 `%LOCALAPPDATA%\URDFInspector\host.log`；这个目录不可写时，会自动改用 exe 同目录的 `user-data\host.log`，并把实际使用的数据目录写进日志和错误对话框。

## 测试

```bash
npm run build
npm test
```

`npm test` 运行网格路径、助手计划测试和无头 Edge 冒烟测试。冒烟覆盖页面加载、演示模型、立方体视角切换、助手对话与修改确认、惯量偏好、布局切换和画布保留、含环 URDF 诊断和定位、右栏展开与关节切换、关于页、联网服务设置，以及 STL 和文件夹导入。第二版分支的 CI 会在 Windows 上运行测试并打包桌面产物。

## 检查项

| 类型 | 内容 |
| --- | --- |
| 结构 | 根元素、重复 link/joint、父子 link 是否存在、自环、多父节点、根 link 数量、显式环检测 |
| 关节 | 类型（含缺失 type）、axis 是否为零、limit 是否缺失/顺序/数值、continuous 误用上下限、effort/velocity 是否存在且大于 0、fixed 残留 axis/limit/dynamics 的提示 |
| 质量惯性 | 质量缺失或非正、惯量主对角非法、惯性矩阵正定性、主惯量三角不等式 |
| 几何资源 | inertial/visual/collision 缺失、多个 visual 的 geometry 类型/格式、mesh 文件存在性与加载失败；模型含 collision 时提示缺失 collision 的 link |
| 其他 | xacro 未展开、origin 的 xyz/rpy 非法、0 个 link |

问题分错误和警告两级，显示在右侧。网格加载失败也会作为错误追加到诊断里。

## 一些实现说明

- 视口直接用 URDF 坐标：XY 水平、Z 向上，没有整体 -90° 旋转；只有一个根 Link 时，左下角方向标跟随该根 Link。
- `file://` 下浏览器会拦截 `<script type="module">`，所以构建产物会转成普通脚本，并放在 `</body>` 前，双击才能正常打开。
- 网格路径支持 `package://`、相对路径和绝对路径。包路径优先按 `package.xml` 的包名匹配。绝对路径的文件名回退要求唯一匹配。
- 读文件时会看 XML 声明里的编码，GBK 也能读。
- 视口为非法的 origin 使用零向量，为非法的 axis 使用 `1 0 0`。诊断仍会列出原问题。

## 限制

- `.xacro` 只当普通 XML 读，不展开宏和 include；请先 `xacro` 生成 `.urdf` 再导入。
- DAE 通过 blob URL 加载，模型内部引用外部贴图时可能找不到。
- 不渲染 collision 几何体，只检查。
- 有多个 URDF 的包一次显示一个机器人，可在顶栏切换描述文件。
- 助手支持常用 Markdown 语法，包括带分隔行的表格。超宽表格可在消息内横向滚动。
- 如果 fixed 关节既没有 axis，也没有 limit/dynamics，它在 URDF 里和正常 fixed 完全一致，工具无法仅凭文件判断“本来该不该动”。可以用 AI 面板的「复核关节类型」结合命名、几何和运动链给出置信度建议，但仍需在 CAD 里确认。
- AI 复核是概率性建议，不是结论；它会明确区分高/中/低置信度和无法判断的情况。
- DeepSeek Key 默认存于当前页面内存。启用「在本机记住 Key」后，会明文写入该浏览器或 WebView2 的本地存储。

## 目录

```text
src/
├── App.jsx                     工作台、面板和设置页
├── components/RobotViewport.jsx
├── components/ViewCube.jsx      视图立方体的切面、投影与交互
├── components/AvatarSettings.jsx 对话头像与取景
├── lib/camera-view.js           相机过渡和平行投影
├── components/InspectionPanels.jsx
├── components/PropertyEditors.jsx
├── components/WorkbenchControls.jsx  布局选择、导航和视口工具
├── lib/showcase.js             启动页机械臂
├── lib/urdf.js                 URDF 解析、检查、参数编辑
├── lib/archive.js
├── lib/asset-paths.js          包和网格路径索引
├── lib/markdown.jsx
├── styles.css
├── inspection-workbench.css    工作台通用样式
├── inspection-layouts.css      双布局及主题样式
├── inspection-assistant.css    助手对话、表格和确认窗口
└── main.jsx
scripts/inline-build.mjs        构建后内联成单文件
scripts/build-desktop.ps1       构建 WebView2 桌面版
scripts/smoke-test.mjs          无头 Edge 冒烟测试
desktop/Program.cs              WebView2 窗口宿主
tests/fixtures/bad.urdf         冒烟测试用的坏 URDF
.github/workflows/ci.yml        Windows 构建与测试
build/icon.ico                  应用图标
dist/URDF_Inspector.html        自包含构建产物
```

## License

MIT © 2026 Nous