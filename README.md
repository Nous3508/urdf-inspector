<div align="center">

# URDF Inspector

**把 SolidWorks 导出的 URDF 摊开来看。**

本地优先的 URDF 验证、三维检查与参数编辑工作台 · *Local-first URDF validation & 3D inspection studio*

[![License](https://img.shields.io/badge/license-MIT-6096F8?style=flat-square)](LICENSE)
![Node](https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933?style=flat-square&logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/react-19.3-61DAFB?style=flat-square&logo=react&logoColor=06181f)
![Three.js](https://img.shields.io/badge/three.js-r187-000000?style=flat-square)
![Vite](https://img.shields.io/badge/vite-8.3-646CFF?style=flat-square&logo=vite&logoColor=white)
![Single file](https://img.shields.io/badge/build-single%20file-67C99B?style=flat-square)

<img src="docs/images/hero.png" alt="URDF Inspector 工作台" width="100%" />

</div>

> 先看它长什么样，再看它哪里错了。

---

## 为什么会有这个工具

从 SolidWorks 导出一套 URDF 包，目录通常是齐的：`urdf/`、`meshes/`、`textures/`、`launch/`、`package.xml`。但文件齐全不代表模型正确，你依然要回答一堆问题：

- `package://` 网格路径在压缩包里真的对得上吗？
- `base_link` 的 133 kg 是模型问题还是导出问题？
- 这个 `joint` 的 `lower` 是不是大于 `upper` 了？
- 明明是 `continuous` 关节，为什么还带着上下限？
- 改完质量之后，惯量张量要不要一起缩放？

URDF Inspector 就是为这些问题准备的。把整个 zip 拖进来，模型、结构、参数和诊断结果同时展开；改完质量或关节参数，可以直接把修改后的完整压缩包带走。

---

## 一分钟看懂

| 你做什么 | 它做什么 |
| --- | --- |
| 拖入 `.zip` / `.urdf` | 自动挑出 URDF，扫描 mesh 与资源，按原始目录结构加载 |
| 看模型 | Three.js 渲染 STL / DAE / OBJ / GLB / GLTF，直接使用 URDF 坐标系（Z-up） |
| 拖右侧滑块 | revolute 按角度、prismatic 按位移实时驱动模型，fixed 不显示无效滑块 |
| 看诊断 | 结构、关节、质量、惯性、几何、网格引用、加载失败，一次性列出 |
| 改质量 / 关节 | 支持质量比例缩放惯量，以及关节模式、上下限、effort、velocity 编辑 |
| 点导出 | 把修改后的 URDF 连同原始 mesh、launch、package.xml 一起打包下载 |
| 问大肥鱼 | 可选接入 DeepSeek，按 Markdown 渲染回答；没有 Key 也能本地解释 |

---

## 功能

### 📦 一个压缩包，直接开箱

- 支持 `.zip`、`.urdf`、`.xacro` 导入，优先选择 `urdf/` 目录下的描述文件。
- 网格格式：STL、DAE、OBJ、GLB、GLTF。
- 路径解析兼容 `package://`、相对路径、绝对路径；绝对路径会对不上时按文件名唯一匹配兜底。
- 按 XML 声明自动识别编码（UTF-8 / GBK 等）。
- 网格加载失败、格式不支持、空网格都会进入诊断，而不是静默消失。

### 🧭 坐标不撒谎

- 直接使用 URDF 世界坐标：XY 水平、Z 向上，不做额外的 −90° 旋转。
- 初始视角以 `base_link` 的 Z 轴为上方向。
- 左下角方向标跟随 `base_link` 姿态，与世界坐标合并显示。
- 左键或中键旋转（贴近 SolidWorks 习惯）、滚轮缩放、右键平移；提供手动重置视角与全屏。

### 🎛 关节滑块

- 右侧关节列表展示类型与父子 link，选中后展开滑块和完整参数。
- 拖动滑块实时更新模型，不在视窗里接管关节拖动，避免鼠标命中错位。
- 普通编辑不会重置相机；只有导入新模型才自动对焦。

<img src="docs/images/joint-slider.gif" alt="拖动滑块驱动关节" width="78%" />

### 🩺 静态验证

导入即检查，问题按错误 / 警告分级；网格加载失败也会回流到诊断结果。

| 类别 | 覆盖内容 |
| --- | --- |
| 结构 | XML 解析、根元素、重复 link/joint、父子 link 是否存在、自环、多父节点、根 link 数量 |
| 关节 | 类型合法性、axis 零向量、limit 缺失/顺序/数值、continuous 误用上下限、effort/velocity 缺失 |
| 质量与惯性 | 质量缺失或非正、惯量主对角非法 |
| 几何与资源 | inertial/visual/collision 缺失、geometry 类型、mesh 格式、mesh 文件是否存在、加载失败 |
| 其他 | xacro 未展开、origin 的 xyz/rpy 无法解析、0 个 link |

<img src="docs/images/validation.png" alt="诊断结果示例" width="100%" />

### ✏️ 改完就能带走

- 直接编辑 Link 质量，可选按质量比例自动缩放惯量张量。
- 编辑关节模式（continuous / revolute / prismatic / fixed）、上下限、最大力与最大速度。
- 修改后重新解析、重新检查，并支持导出完整修改包——保留原来的 `meshes/`、`launch/`、`package.xml` 结构。
- 切换到 continuous 时会自动清掉不适用的 `lower/upper`。

### 🤖 大肥鱼助手

- 可选填写 DeepSeek API Key，Key 只保存在当前页面内存里，请求从浏览器直连 DeepSeek。
- 没有 Key 时进入本地模式，仍可基于解析结果回答结构问题。
- 回复按 Markdown 渲染：标题、列表、粗体、代码块都能正常阅读。
- 请求带 30 秒超时，失败时给出明确错误，不会一直转圈。

### 🎨 两套主题，一个设置页

- 默认深石墨黑夜主题，另有高对比白天主题，主题会持久化。
- 设置是独立全屏页面，涵盖外观、模型显示、AI 助手与关于信息；返回工作台不会丢失模型和视角。

---

## 更多截图

| Link 结构与惯性参数 | 白天主题 |
| --- | --- |
| <img src="docs/images/link-structure.png" alt="Link 结构" width="100%" /> | <img src="docs/images/light-theme.png" alt="白天主题" width="100%" /> |

---

## 快速开始

### 方式一：直接打开（不需要 Node）

仓库里已经带了构建好的单文件页面：

```text
dist/URDF_Inspector.html
```

双击即可，也可以双击 `start-urdf-inspector.bat`。JS 与 CSS 全部内联在 HTML 里，不依赖本地服务器。

> 为什么强调「单文件」：浏览器在 `file://` 下会以 CORS 为由拦截 `<script type="module">`，所以构建脚本会把产物转成普通脚本，并放到 `</body>` 之前，保证 `#root` 已经就绪。

### 方式二：从源码运行

```bash
git clone https://github.com/Nous3508/urdf-inspector.git
cd urdf-inspector
npm ci
npm run dev
```

打开终端输出的地址（默认 `http://127.0.0.1:5173`）。

需要 Node.js `^20.19.0` 或 `>=22.12.0`（Vite 8 的要求）。

### 重新构建

```bash
npm run build
```

`scripts/inline-build.mjs` 会把 Vite 产物合并成 `dist/index.html` 与 `dist/URDF_Inspector.html`，并移除不再被引用的 assets。

---

## 项目结构

```text
src/
├── App.jsx                     工作台、面板、诊断与设置页
├── components/
│   └── RobotViewport.jsx       Three.js 场景、网格加载、坐标系与高亮
├── lib/
│   ├── urdf.js                 URDF 解析、静态检查、质量/关节编辑
│   ├── archive.js              ZIP 读取、资源 URL、文本解码
│   └── markdown.jsx            AI 回复的轻量 Markdown 渲染
├── styles.css                  全部界面样式
└── main.jsx

scripts/
└── inline-build.mjs            构建后内联成可双击的单文件 HTML

dist/
├── URDF_Inspector.html         自包含构建产物（可直接双击）
└── index.html                  同一份内容，便于静态托管
```

---

## 已知限制

- `.xacro` 只会当作普通 XML 读取，不会展开宏与 include；请先执行 `xacro` 生成 `.urdf`，界面会给出 `XACRO_UNEXPANDED` 警告。
- DAE 模型通过 blob URL 加载，内部引用外部贴图时可能无法解析；建议把贴图路径直接写进模型或使用内嵌贴图。
- 暂不渲染 collision 几何体（但仍会检查其存在性与资源引用）。
- 一个压缩包只加载一个 URDF（优先 `urdf/` 目录）。
- AI 面板的 Markdown 渲染覆盖常用子集，表格会按普通文本显示。
- 没有后端：DeepSeek Key 只存在当前页面内存中，刷新即失效。

---

## License

[MIT](LICENSE) © 2026 Nous

<div align="center">
<sub>Built with React · Three.js · urdf-loader · Vite</sub>
</div>