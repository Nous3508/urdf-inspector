<h1 align="center">URDF Inspector</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Nous3508/urdf-inspector?style=flat-square&amp;labelColor=0F1216&amp;color=6096F8" alt="License"></a>
  <img src="https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933?style=flat-square&amp;labelColor=0F1216&amp;logo=node.js&amp;logoColor=white" alt="Node">
  <img src="https://img.shields.io/badge/react-19.3-61DAFB?style=flat-square&amp;labelColor=0F1216&amp;logo=react&amp;logoColor=06181f" alt="React">
  <img src="https://img.shields.io/badge/build-single--file-E5B567?style=flat-square&amp;labelColor=0F1216" alt="Single file build">
  <a href="https://github.com/Nous3508/urdf-inspector/releases/latest"><img src="https://img.shields.io/badge/download-Windows%20portable-67C99B?style=flat-square&amp;labelColor=0F1216" alt="Download"></a>
  <a href="https://github.com/Nous3508/urdf-inspector/actions/workflows/ci.yml"><img src="https://github.com/Nous3508/urdf-inspector/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

URDF Inspector 是一个在浏览器本地运行的 URDF 检查与三维预览工具，主要处理 SolidWorks to URDF 导出的机器人模型包。导出包里常见的问题——网格路径对不上、质量数量级异常、limit 写反、continuous 关节带着上下限——会以错误或警告的形式列出来；同时可以查看 link/joint 结构、质量与惯性、网格引用，修改质量或关节参数后导出完整的压缩包。解析、渲染和检查都在本地完成，不需要上传模型或部署后端，DeepSeek 解释是可选功能。

实现上使用 React、Three.js 和 urdf-loader，支持 STL、DAE、OBJ、GLB、GLTF 网格；构建脚本会把 JS 与 CSS 内联成单个 HTML 文件，直接双击即可运行。

> **[0.3.0 Preview 2 已发布](https://github.com/Nous3508/urdf-inspector/releases/tag/v0.3.0-preview.2)**　可在精密工作台和沉浸视窗之间切换。用视图立方体切换观察方向，单击视口空白处取消高光。源码支持双向滚动，批量修改和导出前均可核对差异。
>
> [查看 Preview 2 使用说明与截图](https://github.com/Nous3508/urdf-inspector/blob/v0.3.0-preview.2/README.md) · [更新记录](https://github.com/Nous3508/urdf-inspector/blob/v0.3.0-preview.2/CHANGELOG.md)

## 下载

| 版本 | 下载 | 打开方式 |
| --- | --- | --- |
| Preview 2 桌面版 | [Windows ZIP](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF-Inspector-WebView2-0.3.0-preview.2.zip) | 完整解压后双击 `URDF Inspector.exe` |
| Preview 2 网页版 | [离线 HTML](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF_Inspector-0.3.0-preview.2.html) | 用桌面浏览器直接打开 |
| 稳定版 | [最新稳定版](https://github.com/Nous3508/urdf-inspector/releases/latest) | 从发布页下载便携包，解压后运行 |

[Preview 2 的 SHA-256 校验值](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/SHA256SUMS.txt) · 建议在使用预览版前保留原始模型包。

### Windows 桌面版要求

- x64，Windows 10/11
- 需要 .NET Framework 4.8 和 WebView2 Runtime（系统一般自带）
- 未签名，首次运行可能触发 SmartScreen
- 应用按约 1100 CSS 像素的最小宽度布局；1280×800 屏幕在 200% 缩放下会被裁切

以下截图和操作说明对应 `main` 分支。使用 Preview 2 时，请参阅[双布局工作台指南](https://github.com/Nous3508/urdf-inspector/blob/v0.3.0-preview.2/README.md)。

<p align="center">
  <img src="docs/images/hero.png" alt="URDF Inspector 工作台" width="100%" />
</p>

<img src="docs/images/cards.png" alt="导入、检查、编辑" width="100%" />

## 功能

- 导入 `.zip`、`.urdf`、`.xacro`，自动在压缩包里找 URDF 和网格
- 已解压的 URDF 包可以直接选文件夹导入；单开 URDF 时会提示缺失的网格数量
- 单文件预览：把 STL / STEP / STP / OBJ / PLY / GLB / GLTF / DAE / 3MF 拖进模型窗口，不需要 URDF 包
- 支持 STL、DAE、OBJ、GLB、GLTF
- 关节滑块驱动模型：revolute 显示角度，prismatic 显示位移，fixed 不显示滑块
- 静态检查结构、关节、质量、惯性、几何和网格引用；网格加载失败也会写回诊断
- 诊断结果从顶部按钮打开常驻弹窗，不再占用右栏；错误/警告数量直接显示在按钮上
- Link 结构用可展开卡片管理，默认收起；质量/惯量、网格姿态、关节参数分段折叠
- 编辑 link 质量、关节模式、上下限、effort、velocity、origin xyz/rpy、旋转轴
- Link 可绕自身 X 轴翻 180°：修改父关节坐标系，后续子 link 一起翻；再点一次恢复原姿态
- 质量变化时，封闭 STL 会按均匀密度自动估算质心和惯量；非封闭网格保留比例缩放并提示
- 导出修改后的完整 zip，保留原来的 `meshes/`、`launch/`、`package.xml`
- AI 助手分「聊天 / 修改计划」：聊天可发文字或图片只问答；修改计划支持文字或表格图片，固定 JSON、差异预览、确认后批量写入
- 可选接入 DeepSeek 官方 API 做解释、检查报告和关节类型复核；默认 `deepseek-flash`（V4.1-Flash-1017），支持图片输入、思考强度与折叠的思考过程
- 联网服务默认使用 DuckDuckGo 搜索，免费且无需 Key；可在设置中切换 DeepSeek
- 设置页集中管理主题、模型显示、联网服务与本机 API Key，可手动检查更新
- 深色/浅色主题，独立设置页；返回工作台不会丢模型和视角
- 「关于程序」显示版本、作者、项目和许可证，可手动检查 GitHub Releases 更新

没有现成模型时，可以在空状态里点「查看交互演示」；加载模型后该入口会隐藏，避免误点覆盖修改。

## 单文件预览

不需要 URDF：把 `.stl`、`.stp`、`.step`、`.obj`、`.ply`、`.glb`、`.gltf`、`.dae` 或 `.3mf` 直接拖进三维视口，或点顶栏「打开模型」。模型会按最大尺寸归一化居中，右侧显示网格数、三角形数和原始尺寸；视角、网格、坐标轴和渲染模式仍可用。

STEP/STP 使用 OpenCascade（通过 `occt-import-js` WASM）解析，第一次解析会多等一两秒；其余格式走 Three.js loader。单文件预览不经过 URDF 检查，也不会生成诊断或导出修改包。

## 诊断

顶栏右侧的诊断按钮会显示当前错误/警告数量，点击打开常驻弹窗。弹窗里能看到结构、惯性、limit、网格引用等问题，关闭后不会自动消失。

## AI 修改计划

AI 助手分两种模式：

- **聊天**：文字或图片问答，不会修改模型；
- **修改计划**：输入文字要求，或附一张质量/关节表格图片；AI 返回固定 JSON，应用先按当前 URDF 名称匹配、校验单位并显示旧值 → 新值，确认后才写入。

图片通过 DeepSeek 官方 `deepseek-flash` 的 Vision 输入发送；需要先在本机设置里填入官方 API Key。修改计划不会执行 AI 返回的任意 XML，只接受 mass、joint type、lower/upper。

## 质量与惯量

直接修改 link 质量并点「应用修改」时：

- 如果 link 的 STL 网格是封闭的，会按**均匀密度**从网格估算质心和惯量，再写入 `<inertial>`；
- 如果网格不封闭，保留原来的按质量比例缩放，并提示原因；
- 估算结果只是几何近似，不替代 CAD 的精确质量属性；薄壳、内部空腔、重叠网格会影响结果。

## 直接打开 URDF / 已解压包

浏览器不会在选中单个 `.urdf` 时把同目录的网格一起交出来。如果 URDF 用 `package://urdf/meshes/...` 引用网格，页面会显示「缺少 N 个网格引用」并给出「选择包根目录」按钮。

选择的目录应该是包含 `meshes/` 的那一层，例如：

```text
F:\资料\茶叶整车\urdf\        ← 选这一层
├── meshes\
├── urdf\urdf.urdf
└── package.xml
```

不要只选 `F:\资料\茶叶整车\urdf\urdf`，那一层只有 URDF 文件。也可以直接点顶栏「导入文件夹」。

## 截图

拖动关节滑块：

![拖动滑块驱动关节](docs/images/joint-slider.gif)

Link 参数和白天主题：

| Link 结构 | 白天主题 |
| --- | --- |
| <img src="docs/images/link-structure.png" alt="Link 结构" width="100%" /> | <img src="docs/images/light-theme.png" alt="白天主题" width="100%" /> |

诊断结果（这个模型有两条警告）：

<img src="docs/images/validation.png" alt="诊断结果" width="100%" />

## 关节类型复核

`fixed` 关节如果残留 `axis` / `limit` / `dynamics`，诊断里会直接标出来；如果什么都没有，工具不会硬猜，而是把每个 `fixed` 关节的子 link 几何、轴和运动链信息列出来。填入 DeepSeek Key 后，「复核关节类型」会让模型按高/中/低置信度给出建议；没有 Key 时就是这份本地证据清单。

<img src="docs/images/ai-review.png" alt="关节类型复核" width="100%" />

## 运行

仓库里已经带了构建好的 `dist/URDF_Inspector.html`，双击就能用，不需要 Node 或本地服务器。也可以双击 `start-urdf-inspector.bat`。

从源码跑：

```bash
git clone https://github.com/Nous3508/urdf-inspector.git
cd urdf-inspector
npm ci
npm run dev
```

Node.js 需要 `^20.19.0` 或 `>=22.12.0`（Vite 8 的要求）。

重新构建：

```bash
npm run build
```

构建完成后 `scripts/inline-build.mjs` 会把 JS/CSS 内联进 HTML，生成 `dist/index.html` 和 `dist/URDF_Inspector.html`。

### 桌面版（WebView2）

Windows 10/11 自带 .NET Framework 4.8 和 WebView2 Runtime，直接双击 `release/URDF-Inspector-WebView2/URDF Inspector.exe` 即可。窗口使用系统 WebView2，不需要 Node、Electron 或本地服务器。

也可以从 [Releases](https://github.com/Nous3508/urdf-inspector/releases/latest) 下载打包好的 zip，不必自己构建。

从源码重新构建桌面版：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-desktop.ps1
```

脚本会构建 `dist`、编译 `desktop/Program.cs`，把 exe、WebView2 DLL 和 `dist` 一起放进 `release/URDF-Inspector-WebView2/`，并生成对应的 zip。

如果系统缺少 WebView2 Runtime，安装 Microsoft Edge WebView2 Runtime 即可；Windows 11 默认已包含。

如果启动时报「无法启动 WebView2」，日志在 `%LOCALAPPDATA%\URDFInspector\host.log`；这个目录不可写时，会自动改用 exe 同目录的 `user-data\host.log`，并把实际使用的数据目录写进日志和错误对话框。

## 测试

```bash
npm run test:smoke
```

用本机 Edge 的无头模式加载构建后的 `dist`：验证页面、演示模型、关节数量，以及一个故意写坏的 URDF（运动树成环 + 惯性矩阵非正定）能否报出对应诊断。CI 会在 Windows 上跑同一套并产出桌面 zip。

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

- 视口直接用 URDF 坐标：XY 水平、Z 向上，没有整体 -90° 旋转；左下角方向标跟随 `base_link`。
- `file://` 下浏览器会拦截 `<script type="module">`，所以构建产物会转成普通脚本，并放在 `</body>` 前，双击才能正常打开。
- 网格路径支持 `package://`、相对路径和绝对路径；绝对路径对不上时，会按文件名做唯一匹配。
- 读文件时会看 XML 声明里的编码，GBK 也能读。
- origin 或 axis 写坏时，视口会先按零向量处理，保证模型能显示；问题本身仍然会报出来。

## 限制

- `.xacro` 只当普通 XML 读，不展开宏和 include；请先 `xacro` 生成 `.urdf` 再导入。
- DAE 通过 blob URL 加载，模型内部引用外部贴图时可能找不到。
- 不渲染 collision 几何体，只检查。
- 一个压缩包只加载一个 URDF，优先 `urdf/` 目录。
- AI 回复的 Markdown 只支持常用语法，表格会按普通文本显示。
- 如果 fixed 关节既没有 axis，也没有 limit/dynamics，它在 URDF 里和正常 fixed 完全一致，工具无法仅凭文件判断“本来该不该动”。可以用 AI 面板的「复核关节类型」结合命名、几何和运动链给出置信度建议，但仍需在 CAD 里确认。
- AI 复核是概率性建议，不是结论；它会明确区分高/中/低置信度和无法判断的情况。
- 没有后端，DeepSeek Key 只存在当前页面内存里，刷新即失效。

## 目录

```text
src/
├── App.jsx                     工作台、面板和设置页
├── components/RobotViewport.jsx
├── lib/urdf.js                 URDF 解析、检查、参数编辑
├── lib/archive.js
├── lib/markdown.jsx
├── styles.css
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