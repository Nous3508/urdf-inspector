# Changelog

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