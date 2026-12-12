import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import JSZip from 'jszip';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = path.join(root, 'tests', 'fixtures', 'bad.urdf');
const stlFixture = path.join(root, 'tests', 'fixtures', 'sample.stl');
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const pagePath = path.join(root, 'dist', 'index.html');

if (!existsSync(pagePath)) {
  console.error('缺少 dist/index.html，请先运行 npm run build');
  process.exit(1);
}

const edgeCandidates = [
  process.env.EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const edgePath = edgeCandidates.find(candidate => existsSync(candidate));
if (!edgePath) {
  console.error('找不到 Edge，可通过 EDGE_PATH 指定 msedge.exe');
  process.exit(1);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const getFreePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const profile = mkdtempSync(path.join(tmpdir(), 'urdf-inspector-smoke-'));
const port = await getFreePort();
const edge = spawn(edgePath, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--no-first-run',
  '--no-default-browser-check',
  '--allow-file-access-from-files',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  '--window-size=1400,900',
  pathToFileURL(pagePath).href,
], { stdio: 'ignore' });

let ws;
try {
  let target;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      target = targets.find(item => item.type === 'page' && item.url.includes('index.html'));
      if (target) break;
    } catch { }
    await sleep(250);
  }
  assert(target, 'Edge 没有在 20 秒内打开页面');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let requestId = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++requestId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`CDP 超时：${method}`));
      }
    }, 10000);
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.result?.exceptionDetails) {
      throw new Error(result.result.exceptionDetails.text || '页面脚本异常');
    }
    return result.result?.result?.value;
  };
  const waitFor = async (expression, timeout = 8000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await sleep(200);
    }
    throw new Error(`等待条件超时：${expression}`);
  };

  await send('Runtime.enable');
  await send('DOM.enable');
  await waitFor("!!document.querySelector('canvas') || !!document.querySelector('.viewport-fatal')", 60000);
  await sleep(300);

  const shell = JSON.parse(await evaluate(`JSON.stringify({
    title: document.title,
    root: document.getElementById('root')?.children.length ?? -1,
    canvas: !!document.querySelector('canvas'),
    importInput: !!document.querySelector('input[type=file]')
  })`));
  assert(shell.title === 'URDF Inspector', `标题不对：${shell.title}`);
  assert(shell.root > 0, 'React 根节点没有内容');
  assert(shell.canvas, '缺少三维画布：' + (await evaluate("document.querySelector('.viewport-fatal')?.innerText || document.body.innerText.slice(0, 200)")));
  assert(shell.importInput, '缺少文件导入 input');
  console.log('PASS 页面加载');

  await evaluate("document.querySelector('.welcome-demo').click()");
  await waitFor(`document.querySelector('.workspace-head h1')?.innerText.includes('Demo')`);
  await waitFor(`document.querySelectorAll('.joint-row').length === 3`);
  await evaluate(`document.querySelector('.diagnostics-trigger')?.click()`);
  await waitFor(`!!document.querySelector('.inspection-diagnostics .diagnostic-heading')`, 5000);
  const demo = JSON.parse(await evaluate(`JSON.stringify({
    robot: document.querySelector('.workspace-head h1')?.innerText,
    joints: document.querySelectorAll('.joint-row').length,
    score: document.querySelector('.inspection-diagnostics .diagnostic-heading')?.innerText.replace(/\\s+/g, ' '),
    canvasWidth: document.querySelector('canvas')?.getBoundingClientRect().width ?? 0
  })`));
  await evaluate(`document.querySelector('.inspection-tabs button')?.click()`);
  assert(demo.robot?.includes('Demo'), `演示模型名称不对：${demo.robot}`);
  // 关节与 Link 同在一棵树，展开的连接行紧邻它的子 Link。
  assert(await evaluate("document.querySelector('.joint-row .structure-object[title=joint_1]').closest('.structure-row').nextElementSibling.querySelector('.structure-object').title === 'link_1'"), '关节后方缺少对应子 Link');
  assert(demo.joints === 3, `关节数不对：${demo.joints}`);
  assert(demo.score?.includes('通过'), `诊断未通过：${demo.score}`);
  assert(demo.canvasWidth > 300, `画布过窄：${demo.canvasWidth}`);
  console.log('PASS 演示模型：4 links / 3 joints / 0 warning');

  // 通过输入事件进入真正的数字编辑流程，避免直接修改 DOM 造成假阳性。
  const inputNumber = async (selector, text) => {
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').select()');
    await send('Input.insertText', { text });
  };
  const pressEnter = async () => {
    const event = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await send('Input.dispatchKeyEvent', { ...event, type: 'rawKeyDown' });
    await send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
  };

  await evaluate("document.querySelector('.structure-object[title=link_1]').click()");
  await waitFor("!!document.querySelector('.inspection-editor-mass input') && !!document.querySelector('.inspection-frame-toggle input')");
  assert(!await evaluate("!!document.querySelector('.inspection-editor select, .inspection-editor-actions')"), 'Link 参数栏应直接编辑');
  assert(!await evaluate("document.querySelector('.inspection-frame-toggle input').checked"), '刚导入时局部坐标系应关闭');
  await evaluate("document.querySelector('.inspection-frame-toggle input').click()");
  await evaluate("document.querySelector('.structure-object[title=link_2]').click()");
  assert(!await evaluate("document.querySelector('.inspection-frame-toggle input').checked"), '其他 Link 的坐标系同时被打开');
  await evaluate("document.querySelector('.structure-object[title=link_1]').click()");
  assert(await evaluate("document.querySelector('.inspection-frame-toggle input').checked"), '切换回来丢失局部坐标系设置');
  assert(!await evaluate("!!document.querySelector('.header-export')"), '坐标系是视口设置');

  await inputNumber('.inspection-editor-mass input', '1.75');
  assert(!await evaluate("!!document.querySelector('.header-export')"), '数字编辑中途不应保存');
  await pressEnter();
  await waitFor("!!document.querySelector('.header-export')");
  // 用真实设置入口切换布局，确认已修改模型、局部开关和同一块 WebGL 画布得以保留。
  await evaluate("window.originalCanvas = document.querySelector('.viewport-canvas')");
  for (const layout of ['immersive', 'precision']) {
    await evaluate("document.querySelector('.settings-button').click()");
    const choice = '[data-choice=' + layout + ']';
    await waitFor(`!!document.querySelector('${choice}')`);
    await evaluate(`document.querySelector('${choice}').click()`);
    await waitFor(`localStorage.getItem('urdf-inspector-layout') === '${layout}'`);
    await evaluate("document.querySelector('.settings-topbar .settings-back').click()");
    await waitFor("!document.querySelector('.settings-overlay')");
    assert(await evaluate(`document.querySelector('.inspection-shell').dataset.layout === '${layout}'`), '布局没有切换');
    assert(await evaluate("document.documentElement.dataset.theme === 'light'"), '布局改变了主题');
    assert(await evaluate("document.querySelector('.viewport-canvas') === window.originalCanvas"), '布局重建了画布');
    assert(await evaluate("document.querySelector('.inspection-frame-toggle input').checked"), '布局丢失了坐标系开关');
    assert(await evaluate("document.querySelector('.inspection-editor-mass input').value === '1.75'"), '布局丢失了已修改的质量');
  }
  console.log('PASS 外观设置、模型编辑和画布保留');
  await evaluate("document.querySelector('.inspection-link-posture button').click()");
  await waitFor("document.querySelector('.inspection-link-posture button').innerText === '恢复原姿态'");
  await evaluate("document.querySelector('.header-export').click()");
  await waitFor("document.querySelector('.inspection-export-review')?.open");
  const firstReview = await evaluate("document.querySelector('.inspection-export-body').innerText");
  assert(firstReview.includes('1.1 kg') && firstReview.includes('1.75 kg') && firstReview.includes('ixx') && firstReview.includes('姿态 RPY'), '清单缺少质量、惯量或姿态');
  await evaluate("document.querySelector('.inspection-export-actions button').click()");
  await waitFor("!document.querySelector('.inspection-export-review')");
  assert(await evaluate("!!document.querySelector('.header-export')"), '取消导出后应保留改动');
  await evaluate("document.querySelector('.inspection-link-posture button').click()");
  await waitFor("document.querySelector('.inspection-link-posture button').innerText.includes('翻转 180°')");

  // 模拟属性栏的延迟对焦恰好发生在用户打开结构树菜单之后。
  await evaluate(`(() => {
    const request = window.requestAnimationFrame;
    const pending = [];
    window.requestAnimationFrame = callback => pending.push(callback);
    try {
      document.querySelector('.inspection-related').click();
    } finally {
      window.requestAnimationFrame = request;
    }
    window.pendingInspectorFrames = pending;
  })()`);
  await waitFor("!!document.querySelector('.inspection-motion') && !!document.querySelector('.inspection-editor select')");
  await waitFor("document.querySelector('.inspection-object h2')?.innerText === 'joint_1'");
  // 超出原上限的下限单独提交应报错，同组补齐上限后则可以原子保存。
  await inputNumber('.inspection-editor-pair input[title="-3.14"]', '4');
  await pressEnter();
  await waitFor("document.querySelector('.inspection-editor [role=alert]')?.innerText.includes('运动下限不能大于上限')");
  await inputNumber('.inspection-editor-pair input[title="3.14"]', '5');
  await pressEnter();
  await waitFor("!document.querySelector('.inspection-editor [role=alert]')");
  await evaluate("document.querySelector('.header-export').click()");
  await waitFor("document.querySelector('.inspection-export-review')?.open");
  const review = await evaluate("document.querySelector('.inspection-export-body').innerText");
  assert(review.includes('4 rad') && review.includes('5 rad') && !review.includes('姿态 RPY'), '导出清单缺少新限位或仍含已经恢复的姿态');

  // 保留真实打包过程，截取用于下载的 Blob 以校验 ZIP 内的源码。
  await evaluate(`(() => {
    HTMLAnchorElement.prototype.click = function () {
      window.downloadedUrdf = fetch(this.href).then(async response =>
        Array.from(new Uint8Array(await response.arrayBuffer())));
    };
    document.querySelector('.inspection-export-actions button:last-child').click();
  })()`);
  await waitFor("!document.querySelector('.inspection-export-review, .header-export')");
  const zipBytes = await evaluate("window.downloadedUrdf");
  const exportedZip = await JSZip.loadAsync(Uint8Array.from(zipBytes));
  const exportedXml = await exportedZip.file('demo.urdf').async('string');
  assert(exportedXml.includes('<mass value="1.75"') && exportedXml.includes('lower="4" upper="5"'), '导出的文件缺少自动保存的参数');
  console.log('PASS 右栏：局部坐标系、质量自动保存、即时翻转及恢复、限位校验与导出核对');

  // Link 行的右键入口关联传入关节，孤立与恢复都不会提交参数。
  await evaluate("document.querySelector('.structure-object[title=link_2]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 110, clientY: 210 }))");
  await waitFor("document.querySelector('.inspection-tree-menu [role=menuitem]')?.innerText === '孤立显示'");
  await evaluate(`(() => {
    const pending = window.pendingInspectorFrames;
    delete window.pendingInspectorFrames;
    pending.forEach(callback => callback(performance.now()));
  })()`);
  await waitFor("document.querySelector('.inspection-tree-menu [role=menuitem]')?.innerText === '孤立显示'");
  await evaluate("document.querySelector('.inspection-tree-menu [role=menuitem]').click()");
  await waitFor("document.querySelector('.inspection-isolation span')?.title === 'joint_2'");
  assert(!await evaluate("!!document.querySelector('.header-export')"), '孤立显示不应创建修改');
  await evaluate("document.querySelector('.inspection-isolation button').click()");
  await waitFor("!document.querySelector('.inspection-isolation')");
  console.log('PASS 结构树：右键孤立对应关节并恢复完整视图');

  const documentNode = await send('DOM.getDocument', { depth: -1 });
  const inputNode = await send('DOM.querySelector', { nodeId: documentNode.result.root.nodeId, selector: 'input[type=file]' });
  assert(inputNode.result?.nodeId, '找不到导入 input 的 DOM 节点');
  await send('DOM.setFileInputFiles', { nodeId: inputNode.result.nodeId, files: [fixture] });
  await waitFor(`document.querySelector('.workspace-head h1')?.innerText === 'Bad Fixture'`, 10000);
  await evaluate(`document.querySelector('.diagnostics-trigger')?.click()`);
  await waitFor(`!!document.querySelector('.inspection-diagnostics .diagnostic-heading')`, 10000);
  const bad = await evaluate(`JSON.stringify({
    cycle: document.querySelector('.inspection-diagnostics')?.innerText.includes('运动树存在环'),
    inertia: document.querySelector('.inspection-diagnostics')?.innerText.includes('不是正定矩阵'),
    passed: document.querySelector('.inspection-diagnostics .diagnostic-heading')?.innerText.includes('通过')
  })`);
  const badResult = JSON.parse(bad);
  assert(badResult.cycle, '没有报出运动树环');
  assert(badResult.inertia, '没有报出惯性矩阵非正定');
  assert(!badResult.passed, '坏 URDF 不应显示通过');
  await evaluate(`document.querySelector('button.diagnostic-item[title="定位 base"]')?.click()`);
  await waitFor(`document.querySelector('.inspection-object h2')?.innerText === 'base'`, 5000);
  // 脱离根节点的环也能点击检查。标注不能沿环递归更新世界矩阵。
  await evaluate("document.querySelector('.structure-object[title=a]').click()");
  await waitFor("document.querySelector('.inspection-object h2')?.innerText === 'a' && document.querySelector('.callout')?.hidden");
  console.log('PASS 坏 URDF：环 + 非正定惯性 + 跳转到 Link + 环上标注');

  await evaluate("document.querySelector('.settings-button')?.click()");
  await waitFor("document.body.innerText.includes('关于程序')");
  await evaluate("[...document.querySelectorAll('.settings-nav button')].find(node => node.textContent.includes('关于程序'))?.click()");
  await waitFor("document.querySelector('.settings-content')?.innerText.includes('检查更新')");
  const about = await evaluate("document.querySelector('.settings-content')?.innerText || ''");
  assert(about.includes('Nous'), '关于页缺少作者信息');
  assert(about.includes('v' + version), '关于页版本号不对');
  assert(about.includes('检查更新'), '关于页缺少检查更新入口');
  console.log('PASS 关于页：作者 / 版本 / 检查更新');

  await evaluate("[...document.querySelectorAll('.settings-nav button')].find(node => node.textContent.includes('联网服务'))?.click()");
  await waitFor("document.body.innerText.includes('DuckDuckGo 搜索')");
  const providers = await evaluate("document.querySelector('.settings-content')?.innerText || ''");
  assert(providers.includes('DuckDuckGo 搜索'), '缺少 DuckDuckGo 选项');
  assert(providers.includes('无需 Key'), 'DuckDuckGo 选项没有说明无需 Key');
  await evaluate("[...document.querySelectorAll('.provider-choice-grid button')].find(node => node.textContent.includes('DeepSeek'))?.click()");
  await waitFor("!!document.getElementById('deepseek-key')");
  const deepseekSettings = await evaluate("document.querySelector('.settings-content')?.innerText || ''");
  assert(deepseekSettings.includes('思考强度'), '缺少思考强度设置');
  const model = await evaluate("document.querySelector('input[list=deepseek-models]')?.value");
  assert(model === 'deepseek-flash', '默认模型不是 deepseek-flash：' + model);
  const effort = await evaluate("[...document.querySelectorAll('.settings-field select')].map(node => node.value).join(',')");
  assert(effort.includes('high'), '默认思考强度不是 high：' + effort);
  console.log('PASS 联网服务：DuckDuckGo 默认 / DeepSeek 可切换 / 思考强度 high');

  await evaluate("document.querySelector('.settings-topbar .settings-back')?.click()");
  await sleep(300);
  const documentNode2 = await send('DOM.getDocument', { depth: -1 });
  const modelInput = await send('DOM.querySelector', { nodeId: documentNode2.result.root.nodeId, selector: 'input[accept*=".stl"]' });
  assert(modelInput.result?.nodeId, '找不到单文件模型输入');
  await send('DOM.setFileInputFiles', { nodeId: modelInput.result.nodeId, files: [stlFixture] });
  await waitFor("!!document.querySelector('.inspection-preview')", 15000);
  const preview = await evaluate("document.querySelector('.inspection-preview')?.innerText || ''");
  // 预览文件名出现在工作台顶栏，文件信息栏保留几何统计。
  const previewName = await evaluate("document.querySelector('.workspace-head h1')?.innerText || ''");
  assert(previewName.includes('sample.stl'), '预览标题没有文件名：' + previewName);
  assert(preview.includes('三角面'), '预览面板缺少三角形统计');
  assert(await evaluate("!!document.querySelector('canvas')"), '单文件预览没有画布');
  console.log('PASS 单文件 STL 预览');

  const folderUrdf = '<robot name="Folder Smoke"><link name="base_link"><visual><geometry><mesh filename="package://pkg/meshes/sample.STL" /></geometry></visual></link></robot>';
  const folderUrdfB64 = Buffer.from(folderUrdf).toString('base64');
  const stlB64 = readFileSync(stlFixture).toString('base64');
  const folderResult = await evaluate(`(async () => {
    const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
    const urdfFile = new File([decode('${folderUrdfB64}')], 'model.urdf', { type: 'application/xml' });
    const stlFile = new File([decode('${stlB64}')], 'sample.STL', { type: 'model/stl' });
    Object.defineProperty(urdfFile, 'webkitRelativePath', { value: 'pkg/urdf/model.urdf' });
    Object.defineProperty(stlFile, 'webkitRelativePath', { value: 'pkg/meshes/sample.STL' });
    const transfer = new DataTransfer();
    transfer.items.add(urdfFile);
    transfer.items.add(stlFile);
    const input = document.querySelector('input[webkitdirectory]');
    input.files = transfer.files;
    const count = input.files.length;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return count;
  })()`);
  assert(folderResult === 2, '文件夹输入没有接收文件');
  await waitFor("document.querySelector('.workspace-head h1')?.innerText === 'Folder Smoke'", 15000);
  assert(!(await evaluate("!!document.querySelector('.package-hint')")), '文件夹导入后仍然提示缺少网格');
  console.log('PASS 文件夹导入：package:// 路径');

  console.log('SMOKE OK');
} catch (error) {
  console.error('SMOKE FAILED:', error.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { }
  if (process.platform === 'win32' && edge.pid) {
    try { execFileSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
  } else {
    try { edge.kill(); } catch { }
  }
  try { rmSync(profile, { recursive: true, force: true }); } catch { }
}
