# URDF Inspector

一个本地优先的 URDF 验证与三维检查工作台，适用于 SolidWorks to URDF 导出的机器人模型包。

## 已实现功能

- 导入 `.zip`、`.urdf`、`.xacro` 文件，ZIP 中自动识别 URDF 与 mesh 资源
- 支持 STL、DAE、OBJ、GLB、GLTF 网格显示
- Three.js 三维模型查看，左键或中键旋转、滚轮缩放、右键平移
- 网格、坐标轴、线框模式切换，实体着色、平面着色、线框、半透明检查四种渲染方式
- 关节列表、父子 link、axis、origin、limit、effort 参数查看，关节滑块实时驱动模型
- Link 质量、visual、collision、mesh、inertial 参数查看
- 静态检查根节点、重复名称、父子 link、关节类型、axis、limit、质量、惯性和网格资源引用
- 导出本地验证报告
- 可选接入 DeepSeek API，用于解释 URDF 和生成检查报告（Key 只保存在当前页面内存中）
- 资源加载失败、网格格式不支持、空网格会进入验证错误
- 直接使用 URDF 坐标系，XY 为水平面、Z 轴向上，初始视角以 base_link 的 Z 轴为上方向
- 支持 SolidWorks 风格中键旋转和模型全屏查看
- 可切换黑夜和白天主题，默认使用深灰黑夜主题
- 支持显示全部或指定 link 的局部坐标系
- 模型窗口左下角显示动态世界坐标方向标
- 可直接编辑 link 质量，默认按质量比例缩放惯量张量
- 可编辑关节连续/限位/移动/固定模式及上下限、最大力和速度
- 修改后可导出完整编辑后的 URDF 压缩包
- Link 展开时高亮对应子 link，base_link 坐标系与左下角基准坐标合并显示
- 作者标识：Nous

## 启动

需要 Node.js `^20.19.0` 或 `>=22.12.0`（Vite 8 的运行要求）。

### 方式一：双击打开（日常使用）

```bash
npm install
npm run build
```

构建完成后会生成两个内容相同的自包含页面：

- `dist/URDF_Inspector.html`
- `dist/index.html`

它们的 JS 与 CSS 全部内联在 HTML 里，**直接双击即可打开**，不需要 Node.js 或本地服务器，也可以单独复制给其他人使用。

也可以双击项目根目录的 `start-urdf-inspector.bat`，它会直接打开已构建的 `dist/URDF_Inspector.html`。

### 方式二：开发模式

```bash
npm ci
npm run dev
```

浏览器打开终端输出的地址（默认 `http://127.0.0.1:5173`）。修改源码后页面会热更新。

## DeepSeek

在右侧 AI 助手中展开 `DeepSeek API 设置`，输入 API Key。API 请求从浏览器直接发送到 DeepSeek，项目没有单独的后端代理。Key 只保存在当前页面内存中，刷新页面后需要重新输入。

## 导入建议

压缩包尽量保留 SolidWorks to URDF 导出的原始目录结构，例如：

```text
robot_package.zip
├── urdf/
│   └── robot.urdf
├── meshes/
├── textures/
├── launch/
└── package.xml
```

每个压缩包会优先加载 `urdf/` 目录下的 URDF；没有该目录时按文件名中的 `robot`、`model`、`description` 依次选择，最后回退到第一个 `.urdf`。多个 URDF 目前只加载一个。

## 已知限制

- `.xacro` 只会当作普通 XML 读取，不会展开宏和 include；含 xacro 标签的模型请在导入前先执行 `xacro` 生成 `.urdf`，界面会给出对应警告。
- DAE 模型的贴图需要与模型一起打包；由于文件通过 blob URL 加载，DAE 内部引用外部贴图时可能无法自动解析。
- 暂不渲染 collision 几何体。
- 网格路径支持 `package://`、相对路径和绝对路径；绝对路径会按文件名做唯一匹配兜底，文件名重复时仍可能匹配失败。