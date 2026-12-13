/**
 * 把 Vite 的构建产物合并成一个自包含 HTML。
 *
 * `vite build` 默认输出 `<script type="module" src="...">`，浏览器在 file://
 * 下会以 CORS 为由拒绝加载模块脚本，双击 dist/index.html 只会得到白屏。
 * 这里把 JS 与 CSS 内联进 HTML，并用普通脚本（非 module）执行，这样构建产物
 * 可以直接双击打开，也可以放到任意静态服务器上。
 */
import { readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const distDir = join(projectRoot, 'dist');
const indexPath = join(distDir, 'index.html');

const distFile = reference => join(distDir, reference.replace(/^\.?\//, ''));
const escapeForScript = source => source.replace(/<\/script/gi, '<\\/script');
const escapeForStyle = source => source.replace(/<\/style/gi, '<\\/style');

let html = (await readFile(indexPath, 'utf8')).replace(/\r+\n/g, '\n');

const scriptMatch = html.match(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/i);
if (!scriptMatch) throw new Error('[inline-build] 没有找到带 src 的 script 标签，无法生成自包含页面。');

const scriptSource = await readFile(distFile(scriptMatch[1]), 'utf8');
// 普通脚本不支持 import.meta；构建产物里 Vite 的 asset helper 和 Emscripten
// 会用到它。运行时不依赖 import.meta.resolve，WASM 也通过 wasmBinary 传入。
const classicSource = scriptSource
  .replace(/import\.meta\.resolve/g, 'void 0')
  .replace(/import\.meta\.url/g, 'document.baseURI');
// 普通脚本不支持 import/export 语法；当前应用只有一个入口，正常情况下不会出现。
if (/^\s*(import|export)\b/m.test(scriptSource)) {
  throw new Error('[inline-build] 构建结果包含模块语法，无法内联为普通脚本。');
}

// 用一个函数包裹，避免压缩后的顶层变量与 window 自带的只读属性冲突。
// 用函数式替换，避免字符串里的 $&、$' 等被视为 replace 的特殊模式。
// 普通脚本会在解析到标签时立即执行，因此必须放到 </body> 之前，
// 否则执行时 #root 还没有被解析出来。
html = html.replace(scriptMatch[0], () => {
  const tag = `<script>\n(function () {\n${escapeForScript(classicSource)}\n})();\n</script>\n  `;
  return tag;
});
if (!html.includes('<script>')) throw new Error('[inline-build] 脚本内联失败。');

const styleMatch = html.match(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/i);
if (styleMatch) {
  const styleSource = await readFile(distFile(styleMatch[1]), 'utf8');
  html = html.replace(styleMatch[0], () => `<style>\n${escapeForStyle(styleSource)}\n</style>`);
}

// 把脚本标签从 <head> 移到 </body> 前，保证 DOM 就绪后再挂载 React。
const scriptStart = html.indexOf('<script>');
const scriptEnd = html.indexOf('</script>', scriptStart) + '</script>'.length;
if (scriptStart < html.indexOf('</head>')) {
  const scriptTag = html.slice(scriptStart, scriptEnd);
  html = html.slice(0, scriptStart) + html.slice(scriptEnd);
  html = html.replace('</body>', () => `  ${scriptTag}\n  </body>`);
}

html = html.replace(/\s+crossorigin(="[^"]*")?/gi, '');
html = html.replace(/<script\b[^>]*type="module"[^>]*>\s*<\/script>/gi, '');

// The standalone HTML carries its notices even when it is downloaded on its own.
const noticesPath = join(distDir, 'THIRD-PARTY-NOTICES.md');
const [appLicense, dependencies, urdfLicense, occtLicense] = await Promise.all([
  readFile(join(projectRoot, 'LICENSE'), 'utf8'),
  readFile(noticesPath, 'utf8'),
  readFile(join(projectRoot, 'licenses', 'urdf-loader-0.13.1.txt'), 'utf8'),
  readFile(join(projectRoot, 'node_modules', 'occt-import-js', 'dist', 'license.occt.txt'), 'utf8'),
]);
const notices = [
  '# URDF Inspector\n\n' + appLicense,
  dependencies,
  '## urdf-loader license\n\n' + urdfLicense,
  '## OpenCascade\n\nSource: https://github.com/kovacsv/occt-import-js/tree/0.0.23\n\n' + occtLicense,
].map(section => section.replace(/\r\n/g, '\n').split('\n').map(line => line.trimEnd()).join('\n').trim()).join('\n\n');
html = html.replace(/\s*<\/body>/, () =>
  '\n<script type="text/plain" id="third-party-notices">\n' + escapeForScript(notices) + '\n</script>\n</body>',
);
await writeFile(noticesPath, notices + '\n', 'utf8');

await writeFile(indexPath, html, 'utf8');
await writeFile(join(distDir, 'URDF_Inspector.html'), html, 'utf8');

// 已经内联的 JS/CSS 不再被引用，删掉以免发布目录里留一份重复产物。
await rm(distFile(scriptMatch[1]), { force: true });
if (styleMatch) await rm(distFile(styleMatch[1]), { force: true });

// assets 目录空了就一并删掉，让 dist 只保留可直接双击的页面。
const assetsDir = join(distDir, 'assets');
const remaining = await readdir(assetsDir).catch(() => []);
if (!remaining.length) await rm(assetsDir, { recursive: true, force: true });

console.log(`[inline-build] 自包含页面已生成：dist/index.html、dist/URDF_Inspector.html（${(html.length / 1024).toFixed(0)} KB）`);