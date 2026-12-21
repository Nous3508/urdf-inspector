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

  // 连点应取消未完成的折叠，正常折叠、展开后深层节点仍可用。
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const branch = "document.querySelector('.link-row .tree-disclosure[aria-expanded]')";
  await evaluate(branch + '.click();' + branch + '.click()');
  await sleep(200);
  assert(await evaluate("document.querySelectorAll('.joint-row').length === 3"), '连续点击后树节点丢失');
  await evaluate(branch + '.click()');
  await waitFor("document.querySelectorAll('.joint-row').length === 0");
  await evaluate(branch + '.click()');
  await waitFor("document.querySelectorAll('.joint-row').length === 3");
  await send('Emulation.setEmulatedMedia', { features: [] });
  console.log('PASS 模型树连点、折叠与展开');
  // 点击当前投影中心，检查切角、斜边和主面最终是否正对用户。画布存在也可能没有刷新。
  await waitFor("!!document.querySelector('.view-cube .corner[transform]')");
  assert(await evaluate("document.querySelectorAll('.view-cube g[role=button]').length === 26"), '视图立方体缺少方向');
  for (const direction of ['1,1,1', '1,1,0', '1,0,0']) {
    const selector = '.view-cube [data-direction="' + direction + '"]';
    const position = await evaluate(`(() => {
      const face = document.querySelector('${selector}');
      const { e: x, f: y } = face.getScreenCTM();
      return { x, y, hit: face.contains(document.elementFromPoint(x, y)) };
    })()`);
    assert(position.hit, '立方体无法选中 ' + direction);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: position.x, y: position.y, button: 'left', clickCount: 1 });
    }
    await waitFor(`(() => {
      const { e, f } = document.querySelector('${selector}').transform.baseVal[0].matrix;
      return Math.hypot(e, f) < 0.01;
    })()`);
  }
  await evaluate("document.querySelector('[aria-label=重置视角]').click()");
  console.log('PASS 视图立方体的角、边和主面切换');

  // 从视口左侧空白处拖动与单击，覆盖带指针捕获的真实拾取流程。
  const useBlankCanvas = async (dx = 0) => {
    const point = await evaluate(`(() => {
      const rect = document.querySelector('.inspection-viewport').getBoundingClientRect();
      return { x: rect.left + 24, y: rect.top + rect.height / 2 };
    })()`);
    const event = { ...point, button: 'left', clickCount: 1 };
    await send('Input.dispatchMouseEvent', { ...event, type: 'mousePressed', buttons: 1 });
    if (dx) await send('Input.dispatchMouseEvent', { ...event, type: 'mouseMoved', x: point.x + dx, buttons: 1 });
    await send('Input.dispatchMouseEvent', { ...event, type: 'mouseReleased', x: point.x + dx });
  };
  await evaluate("document.querySelector('.structure-object[title=link_1]').click()");
  await waitFor("!!document.querySelector('.link-row.is-selected') && !!document.querySelector('.callout')");
  await useBlankCanvas(16);
  assert(await evaluate("!!document.querySelector('.link-row.is-selected')"), '旋转误取消了 Link');
  await useBlankCanvas();
  await waitFor("!!document.querySelector('.inspection-object .inspection-panel-empty')");
  assert(!await evaluate("!!document.querySelector('.structure-row.is-selected, .callout')"), '取消 Link 后仍有选中行或标注');
  console.log('PASS 视口拖动保留选择，单击空白处取消选择');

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
  // 撤销回导入状态后恢复修改。运动页试动不得更改 XML。
  await evaluate("document.querySelector('.edit-history button').click()");
  await waitFor("!document.querySelector('.header-export')");
  await evaluate("document.querySelector('.edit-history button:last-child').click()");
  await waitFor("!!document.querySelector('.header-export')");
  await evaluate("document.querySelector('.inspection-tabs [title=运动]').click()");
  await waitFor("document.querySelectorAll('.inspection-motion').length===3");
  await evaluate("document.querySelector('.analysis-row button').click()");
  await waitFor("document.querySelector('.analysis-row button').textContent==='关闭'");
  // 从左树、右栏滑条和 Link 往返，保持运动页与原始顺序。
  const activeMotion = "document.querySelector('.analysis-joint[aria-current=true] strong')?.textContent";
  await evaluate("document.querySelector('.joint-row [title=joint_2]').click()");
  await waitFor(activeMotion + " === 'joint_2'");
  assert(await evaluate("[...document.querySelectorAll('.analysis-joint strong')].map(el=>el.textContent).join() === 'joint_1,joint_2,joint_3'"), '选中后关节顺序改变');
  await evaluate("document.querySelector('.analysis-joint:last-child input[type=range]').focus()");
  await waitFor("!!document.querySelector('.joint-row.is-selected button[title=joint_3]')");
  await evaluate("document.querySelector('.structure-object[title=link_1]').click()");
  await waitFor(activeMotion + " === 'joint_1'");
  assert(await evaluate("document.querySelector('.analysis-joint output').textContent.includes('N·m')"),'静态扭矩缺失');
  await evaluate("document.querySelector('.inspection-tabs [title=属性]').click()");
  await waitFor("document.querySelectorAll('.inspection-editor-mass input').length===1");
  console.log('PASS 撤销、重做和运动页');
  // 用内置组合几何覆盖重算、写入和撤销。
  await evaluate("document.querySelector('.analysis-pane button').click()");
  await waitFor("document.querySelectorAll('.analysis-pane output').length===6");
  await evaluate("document.querySelector('.analysis-pane button:last-child').click()");
  await waitFor("!document.querySelector('.analysis-pane output')");
  await evaluate("document.querySelector('.edit-history button').click()");
  await waitFor("!document.querySelector('.edit-history button:last-child').disabled");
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

    // 两种布局的滚动容器不同，横向滚动条都应能在源码第一行直接操作。
    // 两种布局下检查真实的选中标记，系统要求减少动态效果时也要保持可用。
    const checkMotion = async (preference, label) => {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: preference }] });
      return evaluate(`(async () => {
        document.querySelector('.inspection-tabs [title=${label}]').click();
        await new Promise(requestAnimationFrame);
        const tab = document.querySelector('.inspection-tabs [aria-pressed=true]');
        return tab.title === '${label}' && tab.getAnimations({subtree:true}).some(a => a.effect.pseudoElement === '::before');
      })()`);
    };
    assert(await checkMotion('no-preference', '运动'), layout + ' 页签标记没有过渡');
    assert(!await checkMotion('reduce', '属性'), layout + ' 未响应减少动态效果');
    await send('Emulation.setEmulatedMedia', { features: [] });
    await evaluate("document.querySelector('.inspection-tabs [title=源码]').click()");
    await waitFor("!!document.querySelector('.inspection-source pre')");
    const scrollsInPlace = await evaluate(`(() => {
      const pre = document.querySelector('.inspection-source pre');
      const pane = pre.closest('.inspection-inspector-content');
      pre.scrollLeft = 60;
      const atTop = pre.scrollLeft > 0 && pre.scrollTop === 0;
      pre.scrollTop = 80;
      return atTop && pre.scrollTop > 0 && pre.scrollLeft > 0 && pane.scrollHeight <= pane.clientHeight + 1;
    })()`);
    assert(scrollsInPlace, layout + ' 源码未在可见区域内独立双向滚动');
    await evaluate("document.querySelector('.inspection-tabs [title=属性]').click()");
    await waitFor("!!document.querySelector('.inspection-editor-mass input')");
  }
  console.log('PASS 外观设置、模型编辑和画布保留');
  await evaluate("document.querySelector('.inspection-link-posture button').click()");
  await waitFor("document.querySelector('.inspection-link-posture button').innerText === '恢复原姿态'");
  await evaluate("document.querySelector('.header-export').click()");
  await waitFor("document.querySelector('.inspection-export-review')?.open");
  // 确认窗打开时焦点落在静态标题，保留 Tab 进入可操作按钮的路径。
  assert(await evaluate("document.activeElement.id === 'inspection-export-heading'"), '导出确认初始焦点错误');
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
  await waitFor("!!document.querySelector('.inspection-editor select')");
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
  // 清除关节支链的高光时，不切换右栏也不退出孤立。
  await evaluate("document.querySelector('.inspection-tabs [title=源码]').click()");
  await useBlankCanvas();
  await waitFor("!document.querySelector('.structure-row.is-selected, .callout')");
  assert(await evaluate("!!document.querySelector('.inspection-source') && !!document.querySelector('.inspection-isolation')"), '取消选择改变了页签或孤立范围');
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

  // 在隔离的测试配置中重载演示模型。拦截接口以验证异步请求，不向外发送数据。
  await evaluate("document.querySelector('.settings-button').click()");
  await waitFor("!!document.querySelector('.settings-nav')");
  await evaluate("document.querySelector('.settings-nav button:nth-child(2)').click()");
  await waitFor("document.querySelector('#scale-inertia')?.checked");
  assert(await evaluate("document.querySelectorAll('.settings-modes button').length === 5"), '渲染选项未完整展示');
  await evaluate("document.querySelector('#scale-inertia').click()");
  await waitFor("localStorage.getItem('urdf-inspector-scale-inertia') === 'false'");
  await evaluate(`localStorage.setItem('urdf-inspector-api-provider', 'deepseek');
    localStorage.setItem('urdf-inspector-deepseek-key', 'offline-test-only')`);
  await send('Page.reload');
  await waitFor("!!document.querySelector('.welcome-demo')", 30000);
  await evaluate("document.querySelector('.welcome-demo').click()");
  await waitFor("!!document.querySelector('.assistant-tab')");
  const answer = {
    reply: ['质量对照', '| Link | 原质量 | 新质量 |', '|---|---:|---:|', '| **link_2** | 0.8 | 1.6 |'].join('\n'),
    plan: { links: [{ name: 'link_2', mass: 1.6 }], joints: [] },
  };
  const stub = { choices: [{ message: { reasoning_content: '核对单位', content: JSON.stringify(answer) } }] };
  await evaluate(`window.fetch = () => new Promise(resolve => {
    window.deliver = () => resolve({ ok: true, json: async () => (${JSON.stringify(stub)}) });
  }); document.querySelector('.assistant-tab').click()`);
  await waitFor("!!document.querySelector('.chat-input textarea')?.offsetWidth");
  await inputNumber('.chat-input textarea', '修改 link_2 的质量');
  await pressEnter();
  await waitFor("!!window.deliver");
  await evaluate("document.querySelector('.inspection-tabs button').click()");
  await waitFor("!document.querySelector('.chat-input textarea').offsetWidth");
  await evaluate('window.deliver()');
  await waitFor("!!document.querySelector('.md-table tbody strong')");
  assert(!await evaluate("!!document.querySelector('.ai-plan-modal')"), '后台答复打断了属性操作');
  await evaluate("document.querySelector('.assistant-tab').click()");
  await waitFor("document.querySelector('.ai-plan-modal')?.open");
  // 发送消息的回车不能意外触发关闭或确认，也不应禁用键盘焦点提示。
  assert(await evaluate("document.activeElement.id === 'ai-plan-heading'"), '批量确认初始焦点错误');
  await pressEnter();
  assert(await evaluate("!!document.querySelector('.ai-plan-modal[open]')"), '回车误关批量确认窗');
  assert(!await evaluate("!!document.querySelector('.header-export')"), '未经确认写入了修改');
  await evaluate("document.querySelector('.ai-plan-actions button').click()");
  await waitFor("!document.querySelector('.ai-plan-modal')");
  await evaluate("document.querySelector('.chat-reasoning summary').click()");
  await inputNumber('.chat-input textarea', '下一条草稿');
  await evaluate("document.querySelector('.settings-button').click()");
  await waitFor("!!document.querySelector('.settings-topbar')");
  await evaluate("document.querySelector('.settings-topbar .settings-back').click()");
  await waitFor("!document.querySelector('.settings-overlay')");
  assert(await evaluate(`document.querySelector('.chat-input textarea').value === '下一条草稿'
    && document.querySelector('.chat-reasoning').open
    && !document.querySelector('.ai-plan-modal')
    && [...document.querySelectorAll('.chat-avatar')].filter(img => img.naturalWidth > 0).length === 2`), '对话、头像或取消状态丢失');
  await evaluate("document.querySelector('.ai-review-plan').click()");
  await waitFor("document.querySelector('.ai-plan-modal')?.open");
  await evaluate("document.querySelector('.ai-plan-actions .primary-button').click()");
  await waitFor("!!document.querySelector('.header-export')");
  await evaluate("document.querySelector('.header-export').click()");
  await waitFor("document.querySelector('.inspection-export-review')?.open");
  const massReview = await evaluate("document.querySelector('.inspection-export-body').innerText");
  assert(massReview.includes('1.6 kg') && !massReview.includes('ixx'), '助手未遵守关闭惯量缩放的设置');
  console.log('PASS 助手保留对话、头像、Markdown 表格、自动确认窗及惯量偏好');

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
