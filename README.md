<h1 align="center">URDF Inspector</h1>

<p align="center">本地运行的 URDF 检查、三维预览与参数编辑工具 · SolidWorks to URDF</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Nous3508/urdf-inspector?style=flat-square&amp;labelColor=0F1216&amp;color=6096F8" alt="License"></a>
  <img src="https://img.shields.io/github/last-commit/Nous3508/urdf-inspector?style=flat-square&amp;labelColor=0F1216&amp;color=67C99B" alt="Last commit">
  <a href="https://github.com/Nous3508/urdf-inspector/stargazers"><img src="https://img.shields.io/github/stars/Nous3508/urdf-inspector?style=flat-square&amp;labelColor=0F1216&amp;color=E5B567" alt="Stars"></a>
  <img src="https://img.shields.io/github/repo-size/Nous3508/urdf-inspector?style=flat-square&amp;labelColor=0F1216&amp;color=8B5CF6" alt="Repo size">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933?style=flat-square&amp;labelColor=0F1216&amp;logo=node.js&amp;logoColor=white" alt="Node">
  <img src="https://img.shields.io/badge/react-19.3-61DAFB?style=flat-square&amp;labelColor=0F1216&amp;logo=react&amp;logoColor=06181f" alt="React">
  <img src="https://img.shields.io/badge/three.js-r187-D8DEE3?style=flat-square&amp;labelColor=0F1216" alt="Three.js">
  <img src="https://img.shields.io/badge/vite-8.3-646CFF?style=flat-square&amp;labelColor=0F1216&amp;logo=vite&amp;logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/urdf--loader-0.13-4B5563?style=flat-square&amp;labelColor=0F1216" alt="urdf-loader">
  <img src="https://img.shields.io/badge/jszip-3.10-F7DF1E?style=flat-square&amp;labelColor=0F1216" alt="JSZip">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/build-single--file-67C99B?style=flat-square&amp;labelColor=0F1216" alt="Single file build">
  <img src="https://img.shields.io/badge/DeepSeek-optional-6096F8?style=flat-square&amp;labelColor=0F1216" alt="DeepSeek optional">
  <img src="https://img.shields.io/badge/coordinate-Z--up-E5B567?style=flat-square&amp;labelColor=0F1216" alt="Z-up">
  <img src="https://img.shields.io/badge/platform-Windows-0078D6?style=flat-square&amp;labelColor=0F1216&amp;logo=windows&amp;logoColor=white" alt="Windows">
</p>

<p align="center">
  <img src="docs/images/hero.png" alt="URDF Inspector 工作台" width="100%" />
</p>

把 SolidWorks 导出的机器人包拖进来，先看模型和结构，再看哪里有问题。质量和关节参数可以直接改，改完把完整的 zip 导出去。

<img src="docs/images/cards.png" alt="导入、检查、编辑" width="100%" />

## 功能

- 导入 `.zip`、`.urdf`、`.xacro`，自动在压缩包里找 URDF 和网格
- 支持 STL、DAE、OBJ、GLB、GLTF
- 关节滑块驱动模型：revolute 显示角度，prismatic 显示位移，fixed 不显示滑块
- 静态检查结构、关节、质量、惯性、几何和网格引用；网格加载失败也会写回诊断
- 编辑 link 质量（可按比例缩放惯量），编辑关节模式、上下限、effort、velocity
- 导出修改后的完整 zip，保留原来的 `meshes/`、`launch/`、`package.xml`
- 可选接入 DeepSeek 做解释和检查报告；没填 Key 时用本地模式回答
- 深色/浅色主题，独立设置页；返回工作台不会丢模型和视角

没有现成模型时，可以点顶部的「加载演示模型」看看。

## 截图

拖动关节滑块：

![拖动滑块驱动关节](docs/images/joint-slider.gif)

Link 参数和白天主题：

| Link 结构 | 白天主题 |
| --- | --- |
| <img src="docs/images/link-structure.png" alt="Link 结构" width="100%" /> | <img src="docs/images/light-theme.png" alt="白天主题" width="100%" /> |

诊断结果（这个模型有两条警告）：

<img src="docs/images/validation.png" alt="诊断结果" width="100%" />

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

## 检查项

| 类型 | 内容 |
| --- | --- |
| 结构 | 根元素、重复 link/joint、父子 link 是否存在、自环、多父节点、根 link 数量 |
| 关节 | 类型、axis 是否为零、limit 是否缺失/顺序/数值、continuous 误用上下限、effort/velocity |
| 质量惯性 | 质量缺失或非正、惯量主对角非法 |
| 几何资源 | inertial/visual/collision 缺失、geometry 类型、mesh 格式、mesh 文件、加载失败 |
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
dist/URDF_Inspector.html        自包含构建产物
```

## License

MIT © 2026 Nous