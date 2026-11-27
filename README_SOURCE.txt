URDF Inspector 完整源码工程 · Nous

目录内容
- src/              React + Three.js 源代码
- scripts/          构建后处理（把产物内联成可双击的单个 HTML）
- package.json      项目依赖与命令
- package-lock.json 固定依赖版本
- vite.config.js    Vite 构建配置
- dist/             已构建的 Web 发布文件

环境要求
- Node.js ^20.19.0 或 >=22.12.0（Vite 8 的要求）

开发启动
1. 安装 Node.js 20.19+ 或 22.12+
2. 在本目录执行 npm ci
3. 执行 npm run dev
4. 浏览器打开终端显示的本地地址

重新构建
npm run build

构建产物 dist/index.html 与 dist/URDF_Inspector.html 是自包含单文件，
JS 与 CSS 已内联，可以直接双击打开，不需要本地服务器。