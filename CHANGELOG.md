# Changelog

## 0.2.0 — 2026-11-29

### 新增

- 单文件模型预览：STL / STEP / STP / OBJ / PLY / GLB / GLTF / DAE / 3MF，无需 URDF 包
- 拖拽建模文件到三维视口，或点顶栏「打开模型」
- 预览模式显示网格数、三角形数、原始尺寸，支持归一化居中、重置视角、渲染模式和视图开关
- STEP/STP 通过 occt-import-js（OpenCascade WASM）解析，其余格式走 Three.js loader
- 单文件预览下隐藏 URDF 关节/Link/诊断面板，避免误导

### 说明

- 首次解析 STEP 需要编译 OCCT WASM，会慢一两秒
- 为支持 STP，单文件 HTML 体积增至约 11 MB；桌面 zip 仍是一次性下载
- OCCT 相关许可证随桌面包提供

## 0.1.3 — 2026-11-28

### 新增

- DeepSeek 默认模型改为 `deepseek-flash`（由 DeepSeek-V4.1-Flash-1017 提供）
- 新增思考强度：`high`（默认）/ `low` / `max` / `none`，请求时显式携带 `reasoning_effort`
- 思考模式下可折叠查看 `reasoning_content`
- 设置页切换时增加 180ms 淡入/上移过渡，导航和模式卡片补充过渡
- 设置卡片之间统一 16px 间距

### 变更

- 旧配置里的 `deepseek-chat` 自动迁移到 `deepseek-flash`；旧 `default` 思考强度迁移到 `high`

## 0.1.2 — 2026-11-28

### 新增

- 联网服务移入设置：默认 DuckDuckGo 搜索，免费、无需 Key；DeepSeek 保留为可选生成模式
- DuckDuckGo 搜索结果显示摘要与相关链接，并明确标注「不是模型生成」
- DeepSeek 配置增加模型、接口地址、连接测试和「在本机记住 Key」
- 设置页补充网格、世界坐标轴、Link 坐标系开关，并持久化主题/渲染/视图/联网设置
- 验证报告在助手内改为 Markdown 结构，导出文件仍是纯文本

### 变更

- AI 面板不再放 API 输入框，改为跳转设置页
- 未配置 DeepSeek Key 时，报告和关节复核仍走本地结果

## 0.1.1 — 2026-11-28

### 新增

- 设置 → 关于程序：版本、作者、项目主页、MIT 许可证
- 手动检查更新：读取仓库版本文件并与当前版本比较，不后台联网
- 构建时从 `package.json` 注入版本号，不再写死

### 验证

- 冒烟测试新增关于页断言：作者、版本、检查更新入口

## 0.1.0 — 2026-11-28

首个公开版本。

### 功能

- 导入 `.zip`、`.urdf`、`.xacro`，自动识别压缩包里的 URDF 与网格资源
- Three.js 三维预览，Z-up 相机、网格、世界坐标轴与选中关节高亮
- 静态检查：结构、关节类型与 limit、质量/惯性、几何、网格格式与引用
- 关节滑块：revolute 显示角度，prismatic 显示位移
- 编辑 link 质量（可按比例缩放惯量）、关节模式、上下限、effort、velocity
- 导出修改后的完整 zip，保留 `meshes/`、`launch/`、`package.xml`
- 可选 DeepSeek 解释、检查报告与关节类型复核；无 Key 时返回本地证据
- 深色/浅色主题，设置页覆盖层不丢模型与视角

### 桌面版

- Windows 10/11 x64，免安装 WebView2 宿主
- 用户数据目录自动回退，单实例，错误日志
- 需要 .NET Framework 4.8 和 WebView2 Runtime

### 已知限制

- 可执行文件未签名，首次运行可能触发 SmartScreen
- 应用按约 1100 CSS 像素的最小宽度布局；1280×800 屏幕在 200% 缩放下会被裁切
- 仅提供 x64 免安装包，没有安装程序和文件关联
- 没有自动更新