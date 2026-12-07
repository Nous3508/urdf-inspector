import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Box, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Download, ExternalLink, Eye, EyeOff, FileCode2, FolderOpen, Gauge, Grid3X3, ImagePlus, Info, Layers3, Maximize2, Minimize2, Moon, PanelLeft, Play, RefreshCw, RotateCcw, Settings2, SlidersHorizontal, Sparkles, Sun, Upload, Wifi, WifiOff, X } from 'lucide-react';
import { DiagnosticPanel, JointMotion, SceneTree } from './components/InspectionPanels';
import { LinkEditForm, JointEditForm } from './components/PropertyEditors';
import RobotViewport from './components/RobotViewport';
import AiPlanModal from './components/AiPlanModal';
import Markdown from './lib/markdown';
import { buildAssetUrls, decodeText, readFolderFiles, readInputFile, revokeAssetUrls } from './lib/archive';
import { loadModelFile, MODEL_EXTENSIONS } from './lib/model-file';
import { defaultJointRange, parseUrdf, createAssetIndex, resolveAssetPath, updateUrdfJoint, updateUrdfLinkMass, rotateJointLocalX } from './lib/urdf';
import { TABLE_SCHEMA, normalizePlan } from './lib/ai-plan';
import JSZip from 'jszip';

const DEMO_URDF = `<?xml version="1.0"?>
<robot name="URDF Inspector Demo">
  <link name="base_link"><inertial><mass value="2.4"/><inertia ixx="0.02" ixy="0" ixz="0" iyy="0.03" iyz="0" izz="0.04"/></inertial><visual><geometry><box size="0.4 0.4 0.18"/></geometry><material name="base"><color rgba="0.29 0.33 0.34 1"/></material></visual></link>
  <link name="link_1"><inertial><mass value="1.1"/><inertia ixx="0.01" ixy="0" ixz="0" iyy="0.02" iyz="0" izz="0.02"/></inertial><visual><geometry><cylinder radius="0.09" length="0.7"/></geometry><material name="steel"><color rgba="0.48 0.52 0.54 1"/></material></visual></link>
  <link name="link_2"><inertial><mass value="0.8"/><inertia ixx="0.01" ixy="0" ixz="0" iyy="0.01" iyz="0" izz="0.01"/></inertial><visual><geometry><box size="0.65 0.16 0.16"/></geometry><material name="arm"><color rgba="0.70 0.73 0.72 1"/></material></visual></link>
  <link name="tool"><inertial><mass value="0.25"/><inertia ixx="0.002" ixy="0" ixz="0" iyy="0.002" iyz="0" izz="0.002"/></inertial><visual><geometry><box size="0.22 0.22 0.22"/></geometry><material name="tool"><color rgba="0.53 0.35 0.22 1"/></material></visual></link>
  <joint name="joint_1" type="revolute"><parent link="base_link"/><child link="link_1"/><origin xyz="0 0 0.09"/><axis xyz="0 0 1"/><limit lower="-3.14" upper="3.14" effort="10" velocity="2"/></joint>
  <joint name="joint_2" type="revolute"><parent link="link_1"/><child link="link_2"/><origin xyz="0 0 0.35"/><axis xyz="0 1 0"/><limit lower="-1.57" upper="1.57" effort="10" velocity="2"/></joint>
  <joint name="joint_3" type="prismatic"><parent link="link_2"/><child link="tool"/><origin xyz="0.44 0 0"/><axis xyz="1 0 0"/><limit lower="0" upper="0.2" effort="10" velocity="0.1"/></joint>
</robot>`;

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0';
const REPO_URL = 'https://github.com/Nous3508/urdf-inspector';
const AUTHOR_URL = 'https://github.com/Nous3508';
const VERSION_SOURCES = [
  'https://raw.githubusercontent.com/Nous3508/urdf-inspector/main/package.json',
  'https://cdn.jsdelivr.net/gh/Nous3508/urdf-inspector@main/package.json',
];
const DEFAULT_API_BASE = 'https://api.deepseek.com';
const DEFAULT_API_MODEL = 'deepseek-flash';
const DEFAULT_REASONING_EFFORT = 'high';
const REASONING_EFFORTS = [
  { value: 'high', label: 'high · 高（默认）' },
  { value: 'low', label: 'low · 低' },
  { value: 'max', label: 'max · 最高' },
  { value: 'none', label: 'none · 关闭思考' },
];

function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function openExternal(url) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

function compareVersions(left, right) {
  const parse = value => String(value).replace(/^v/, '').split('.').map(part => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const x = a[index] || 0;
    const y = b[index] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function Badge({ children, tone = 'muted' }) { return <span className={`badge ${tone}`}>{children}</span>; }
function SectionHeading({ icon: Icon, title, detail }) { return <div className="section-heading"><span className="section-icon"><Icon size={16} /></span><div><h3>{title}</h3>{detail && <p>{detail}</p>}</div></div>; }
function SettingsPage({
  theme, setTheme,
  renderMode, setRenderMode,
  showGrid, setShowGrid,
  showAxes, setShowAxes,
  showLinkFrames, setShowLinkFrames,
  apiProvider, setApiProvider,
  apiKey, setApiKey,
  apiModel, setApiModel,
  apiReasoningEffort, setApiReasoningEffort,
  apiBaseUrl, setApiBaseUrl,
  rememberApiKey, setRememberApiKey,
  initialSection = 'appearance',
  onBack,
}) {
  const [section, setSection] = useState(initialSection);
  const [update, setUpdate] = useState({ status: 'idle' });
  const [showKey, setShowKey] = useState(false);
  const [connection, setConnection] = useState({ status: 'idle', message: '' });

  useEffect(() => {
    setConnection({ status: 'idle', message: '' });
  }, [apiProvider]);

  const checkUpdate = async () => {
    setUpdate({ status: 'checking' });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      let latest = '';
      let lastError = null;
      for (const source of VERSION_SOURCES) {
        try {
          const response = await fetch(source, { cache: 'no-store', signal: controller.signal });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const metadata = await response.json();
          if (!metadata?.version) throw new Error('版本文件缺少 version');
          latest = String(metadata.version).replace(/^v/, '');
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!latest) throw lastError || new Error('无法读取版本信息');
      setUpdate({
        status: 'done',
        latest,
        url: `${REPO_URL}/releases/latest`,
        newer: compareVersions(latest, APP_VERSION) > 0,
      });
    } catch (error) {
      setUpdate({
        status: 'error',
        message: error?.name === 'AbortError' ? '连接 GitHub 超时' : (error?.message || '网络错误'),
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const testConnection = async () => {
    const key = apiKey.trim();
    if (!key) {
      setConnection({ status: 'error', message: '先填入 API Key' });
      return;
    }
    setConnection({ status: 'testing', message: '' });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const base = (apiBaseUrl.trim() || DEFAULT_API_BASE).replace(/\/+$/, '');
      const model = apiModel.trim() || DEFAULT_API_MODEL;
      const payload = {
        model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
        temperature: 0,
        stream: false,
      };
      if (apiReasoningEffort) payload.reasoning_effort = apiReasoningEffort;
      const response = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(detail?.error?.message || `HTTP ${response.status}`);
      }
      setConnection({ status: 'ok', message: `连接成功，${model} 可用` });
    } catch (error) {
      setConnection({
        status: 'error',
        message: error?.name === 'AbortError' ? '连接超时（15 秒）' : (error?.message || '网络错误'),
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const clearKey = () => {
    setApiKey('');
    setRememberApiKey(false);
    setConnection({ status: 'idle', message: '' });
  };

  const resetSettings = () => {
    if (!window.confirm('恢复默认设置？API Key 也会被清除。')) return;
    setTheme('light');
    setRenderMode('solid');
    setShowGrid(true);
    setShowAxes(true);
    setShowLinkFrames(false);
    setApiModel(DEFAULT_API_MODEL);
    setApiReasoningEffort(DEFAULT_REASONING_EFFORT);
    setApiBaseUrl(DEFAULT_API_BASE);
    setApiProvider('duckduckgo');
    clearKey();
  };

  return <div className="settings-screen">
    <header className="settings-topbar"><button className="settings-back" onClick={onBack}>← 返回工作台</button><div><strong>URDF Inspector 设置</strong><small>Configuration · Nous</small></div><span className="settings-version">v{APP_VERSION}</span></header>
    <div className="settings-layout">
      <aside className="settings-nav">
        <div className="settings-nav-label">SETTINGS</div>
        <button className={section === 'appearance' ? 'active' : ''} onClick={() => setSection('appearance')}><Sun size={15} />外观与主题</button>
        <button className={section === 'viewport' ? 'active' : ''} onClick={() => setSection('viewport')}><Box size={15} />模型显示</button>
        <button className={section === 'assistant' ? 'active' : ''} onClick={() => setSection('assistant')}><Bot size={15} />联网服务</button>
        <button className={section === 'about' ? 'active' : ''} onClick={() => setSection('about')}><Info size={15} />关于程序</button>
      </aside>
      <main className="settings-content"><div className="settings-section-anim" key={section}>
        {section === 'appearance' && <section className="settings-section">
          <div className="settings-heading"><span className="section-icon"><Sun size={16} /></span><div><h1>外观与主题</h1><p>调整界面主题和工作区的视觉层级。</p></div></div>
          <div className="settings-card">
            <label>主题模式</label>
            <div className="theme-choice-grid">
              <button className={theme === 'dark' ? 'selected' : ''} onClick={() => setTheme('dark')}><span className="theme-preview dark-preview" /><strong>黑夜模式</strong><small>深石墨灰界面</small></button>
              <button className={theme === 'light' ? 'selected' : ''} onClick={() => setTheme('light')}><span className="theme-preview light-preview" /><strong>白天模式</strong><small>高对比浅色界面</small></button>
            </div>
            <div className="settings-actions">
              <button className="settings-back" onClick={resetSettings}>恢复默认设置</button>
              <span className="settings-hint">主题、渲染、视图开关和联网服务都会恢复默认。</span>
            </div>
          </div>
        </section>}

        {section === 'viewport' && <section className="settings-section">
          <div className="settings-heading"><span className="section-icon"><Box size={16} /></span><div><h1>模型显示</h1><p>选择模型视窗的渲染方式和辅助显示项。</p></div></div>
          <div className="settings-card settings-form">
            <label>渲染方式
              <select value={renderMode} onChange={event => setRenderMode(event.target.value)}>
                <option value="solid">实体着色</option>
                <option value="flat">平面着色</option>
                <option value="wireframe">线框模式</option>
                <option value="xray">半透明检查</option>
              </select>
            </label>
            <div className="settings-toggle-list">
              <label className="settings-toggle-row"><span><Grid3X3 size={14} />显示网格</span><input type="checkbox" checked={showGrid} onChange={event => setShowGrid(event.target.checked)} /><i /></label>
              <label className="settings-toggle-row"><span><CircleHelp size={14} />显示方向标</span><input type="checkbox" checked={showAxes} onChange={event => setShowAxes(event.target.checked)} /><i /></label>
              <label className="settings-toggle-row"><span><Layers3 size={14} />显示 Link 坐标系</span><input type="checkbox" checked={showLinkFrames} onChange={event => setShowLinkFrames(event.target.checked)} /><i /></label>
            </div>
            <div className="settings-info"><strong>坐标约定</strong><span>直接匹配 URDF 坐标系，XY 为水平面，Z 轴朝上。</span></div>
          </div>
        </section>}

        {section === 'assistant' && <section className="settings-section">
          <div className="settings-heading"><span className="section-icon"><Bot size={16} /></span><div><h1>联网服务</h1><p>默认使用 DuckDuckGo 搜索，无需 Key；也可以切换到 DeepSeek 做生成式回答。</p></div></div>
          <div className="settings-card">
            <label>联网模式</label>
            <div className="provider-choice-grid">
              <button className={apiProvider === 'duckduckgo' ? 'selected' : ''} onClick={() => setApiProvider('duckduckgo')}>
                <strong>DuckDuckGo 搜索</strong>
                <small>免费 · 无需 Key · 摘要与链接</small>
              </button>
              <button className={apiProvider === 'deepseek' ? 'selected' : ''} onClick={() => setApiProvider('deepseek')}>
                <strong>DeepSeek</strong>
                <small>按量付费 · 需要 Key · 生成式回答</small>
              </button>
            </div>
          </div>

          {apiProvider === 'duckduckgo' && <div className="settings-card settings-form">
            <div className="settings-info"><strong>搜索模式</strong><span>问题会发送到 DuckDuckGo Instant Answer API，返回摘要和相关链接；不会生成回答，也不需要 API Key。</span></div>
            <div className="settings-info"><strong>本地能力</strong><span>验证报告和关节复核仍由本地解析结果生成，不依赖网络。</span></div>
            <div className="settings-info"><strong>结果标注</strong><span>助手会把搜索结果标记为「来自 DuckDuckGo，不是模型生成」，避免和本地诊断混淆。</span></div>
          </div>}

          {apiProvider === 'deepseek' && <>
            <div className="settings-card settings-form">
              <div className="settings-field">
                <div className="settings-label-row"><label htmlFor="deepseek-key">API Key</label><button className="about-link" onClick={() => openExternal('https://platform.deepseek.com/api_keys')}>获取 Key <ExternalLink size={11} /></button></div>
                <div className="password-field">
                  <input id="deepseek-key" type={showKey ? 'text' : 'password'} value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="sk-..." autoComplete="off" spellCheck="false" />
                  <button type="button" className="icon-button" onClick={() => setShowKey(value => !value)} aria-label={showKey ? '隐藏 Key' : '显示 Key'}>{showKey ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                </div>
                <small className="settings-hint">只用于 DeepSeek 请求，不会上传到其他服务器。</small>
              </div>
              <div className="settings-grid">
                <label className="settings-field">模型
                  <input list="deepseek-models" value={apiModel} onChange={event => setApiModel(event.target.value)} placeholder={DEFAULT_API_MODEL} spellCheck="false" />
                </label>
                <label className="settings-field">接口地址
                  <input value={apiBaseUrl} onChange={event => setApiBaseUrl(event.target.value)} placeholder={DEFAULT_API_BASE} spellCheck="false" />
                </label>
              </div>
              <label className="settings-field">思考强度
                <select value={apiReasoningEffort} onChange={event => setApiReasoningEffort(event.target.value)}>
                  {REASONING_EFFORTS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
                <small className="settings-hint">默认 high；none 关闭思考，low / high / max 开启并调整强度。是否生效取决于模型和接口。</small>
              </label>
              <datalist id="deepseek-models"><option value="deepseek-flash" /><option value="deepseek-v4-pro" /></datalist>
              <label className="settings-check">
                <input type="checkbox" checked={rememberApiKey} onChange={event => setRememberApiKey(event.target.checked)} />
                <span><strong>在本机记住 Key</strong><small>写入浏览器 localStorage，明文保存；共享电脑不建议勾选。</small></span>
              </label>
              <div className="settings-actions">
                <button className="primary-button" onClick={testConnection} disabled={connection.status === 'testing' || !apiKey.trim()}><Wifi size={13} />{connection.status === 'testing' ? '连接中…' : '测试连接'}</button>
                <button className="settings-back" onClick={clearKey} disabled={!apiKey && !rememberApiKey}>清除 Key</button>
              </div>
              {connection.status !== 'idle' && <div className={`connection-status ${connection.status}`}>
                {connection.status === 'ok' ? <Wifi size={13} /> : connection.status === 'error' ? <WifiOff size={13} /> : <RefreshCw className="spin" size={13} />}
                <span>{connection.status === 'testing' ? '正在连接 DeepSeek…' : connection.message}</span>
              </div>}
            </div>
            <div className="settings-card settings-form">
              <div className="settings-info"><strong>请求时机</strong><span>只有点击发送、生成报告或复核关节时才请求 DeepSeek；不会自动上传模型或诊断结果。</span></div>
              <div className="settings-info"><strong>本地回退</strong><span>未配置 Key 时，助手根据本地解析结果给出证据清单，功能不依赖联网。</span></div>
            </div>
          </>}
        </section>}

        {section === 'about' && <section className="settings-section">
          <div className="settings-heading"><span className="section-icon"><Info size={16} /></span><div><h1>关于程序</h1><p>本地优先的 URDF 检查与可视化工具。</p></div></div>
          <div className="settings-card about-card">
            <div className="about-head"><div className="about-mark"><Box size={22} /></div><div><strong>URDF Inspector</strong><span>v{APP_VERSION} · MIT License</span></div></div>
            <p className="about-copy">在本地解析、渲染并检查 SolidWorks to URDF 导出的模型包；模型、诊断和编辑都不会上传到服务器。</p>
            <div className="about-rows">
              <div className="about-row"><span>作者</span><button className="about-link" onClick={() => openExternal(AUTHOR_URL)}>Nous · @Nous3508 <ExternalLink size={11} /></button></div>
              <div className="about-row"><span>项目</span><button className="about-link" onClick={() => openExternal(REPO_URL)}>github.com/Nous3508/urdf-inspector <ExternalLink size={11} /></button></div>
              <div className="about-row"><span>许可证</span><button className="about-link" onClick={() => openExternal(`${REPO_URL}/blob/main/LICENSE`)}>MIT <ExternalLink size={11} /></button></div>
              <div className="about-row"><span>版本</span><code>v{APP_VERSION}</code></div>
            </div>
            <div className="about-update">
              <div><strong>检查更新</strong><span>手动查询 GitHub Releases，不会在后台联网。</span></div>
              <button className="ghost-button" onClick={checkUpdate} disabled={update.status === 'checking'}><RefreshCw size={13} className={update.status === 'checking' ? 'spin' : ''} />{update.status === 'checking' ? '检查中…' : '检查更新'}</button>
            </div>
            {update.status === 'done' && (update.newer
              ? <div className="update-result available"><span>发现新版本 v{update.latest}。</span><button className="about-link" onClick={() => openExternal(update.url)}>打开下载页 <ExternalLink size={11} /></button></div>
              : <div className="update-result ok">已是最新版本（v{APP_VERSION}）。</div>)}
            {update.status === 'error' && <div className="update-result error">检查失败：{update.message}。请检查网络后重试。</div>}
          </div>
        </section>}
      </div></main>
    </div>
  </div>;
}

function jointEvidence(report) {
  if (!report) return [];
  const links = new Map(report.links.map(link => [link.name, link]));
  return report.joints.map(joint => {
    const child = links.get(joint.child);
    return {
      name: joint.name,
      type: joint.type,
      parent: joint.parent,
      child: joint.child,
      axis: joint.axis.map(value => Number(value).toFixed(2)).join(', '),
      axisElement: Boolean(joint.raw?.querySelector?.(':scope > axis')),
      limit: joint.limit
        ? `lower=${joint.limit.lower ?? '—'} upper=${joint.limit.upper ?? '—'} effort=${joint.limit.effort ?? '—'} velocity=${joint.limit.velocity ?? '—'}`
        : 'none',
      dynamics: Boolean(joint.dynamics),
      childMass: child?.mass ?? null,
      childGeometry: child?.visualGeometryDetail || child?.visualGeometryType || '无几何',
      childJointCount: report.joints.filter(other => other.parent === joint.child).length,
      childHasCollision: Boolean(child?.collision),
    };
  });
}

function buildJointReviewPrompt(report) {
  if (!report) return '';
  const rows = jointEvidence(report).map(item => {
    const flags = [];
    if (item.axisElement) flags.push('axis 元素存在');
    if (item.dynamics) flags.push('dynamics 存在');
    return `- ${item.name} | type=${item.type} | ${item.parent} → ${item.child} | axis=${item.axis}${flags.length ? ` | ${flags.join('，')}` : ''} | ${item.limit} | child mass=${item.childMass ?? '—'} | child geometry=${item.childGeometry} | child 下接关节=${item.childJointCount} | child collision=${item.childHasCollision ? '有' : '无'}`;
  });
  const issues = report.issues.slice(0, 12).map(issue => `- ${issue.code}: ${issue.message}`).join('\n');
  return [
    '请复核以下 URDF 的关节 type 是否可能配错，重点找“本该运动却被配成 fixed”的关节。',
    '你只能根据 URDF 证据推断，无法知道 CAD 里的真实装配意图。请分高/中/低置信度，写出依据；没有证据就明确说不确定。',
    '特别关注：关节名称、child 的几何形状（圆柱/轮子等）、axis、limit、child 下面是否还接着运动关节、fixed 关节是否残留 axis/limit/dynamics。',
    '',
    `机器人：${report.robotName}`,
    '关节清单：',
    ...rows,
    '',
    issues ? `静态检查已有结果：\n${issues}` : '静态检查没有发现问题。',
    '',
    '请输出：',
    '1. 可疑关节列表：名称 / 当前 type / 建议 type / 置信度 / 依据',
    '2. 无法仅凭 URDF 判断的 fixed 关节',
    '3. 建议人工在 CAD 里核对的具体项',
  ].join('\n');
}

function buildJointReviewLocal(report) {
  if (!report) return '还没有导入模型。';
  const fixed = report.joints.filter(joint => joint.type === 'fixed');
  if (!fixed.length) return '当前模型没有 fixed 关节，本地没有可复核的对象。';
  const links = new Map(report.links.map(link => [link.name, link]));
  const lines = fixed.map(joint => {
    const child = links.get(joint.child);
    const signals = [];
    if (joint.raw?.querySelector?.(':scope > axis')) signals.push('axis');
    if (joint.limit) signals.push('limit');
    if (joint.dynamics) signals.push('dynamics');
    const shape = child?.visualGeometryDetail || child?.visualGeometryType || '无几何';
    if (signals.length) return `- ${joint.name}（${joint.parent} → ${joint.child}）带有 ${signals.join('/')}，子 link 几何为 ${shape}：疑似本应可动，建议优先核对。`;
    return `- ${joint.name}（${joint.parent} → ${joint.child}）没有任何 axis/limit/dynamics，子 link 几何为 ${shape}：在 URDF 里与正常 fixed 无法区分，需要看 CAD 装配意图。`;
  });
  return [
    '未配置 DeepSeek API Key，先给出本地能看到的证据：',
    ...lines,
    '',
    '如果要让大肥鱼结合关节名、几何形状和整条运动链做 AI 复核，请填入 Key 后再次点击「复核关节类型」。',
  ].join('\n');
}

function decodeHtml(text) {
  if (!text) return '';
  const node = document.createElement('textarea');
  node.innerHTML = text;
  return node.value;
}

async function searchDuckDuckGo(query, signal) {
  const endpoint = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const response = await fetch(endpoint, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  const sections = [];
  if (data.AbstractText) {
    const source = data.AbstractURL ? `\n\n[来源](${data.AbstractURL})` : '';
    sections.push(`**${decodeHtml(data.Heading) || '摘要'}**\n\n${decodeHtml(data.AbstractText)}${source}`);
  }
  const topics = [];
  const collect = items => (items || []).forEach(item => {
    if (item.Topics) collect(item.Topics);
    else if (item.Text && item.FirstURL) topics.push(item);
  });
  collect(data.RelatedTopics);
  (data.Results || []).forEach(item => {
    if (item.Text && item.FirstURL) topics.push(item);
  });
  if (topics.length) {
    sections.push('**相关结果**\n\n' + topics.slice(0, 5).map(item => `- [${decodeHtml(item.Text)}](${item.FirstURL})`).join('\n'));
  }
  if (!sections.length) {
    sections.push(`没有找到可用的即时摘要。可以[在 DuckDuckGo 中搜索](${`https://duckduckgo.com/?q=${encodeURIComponent(query)}`})。`);
  }
  sections.push('*以上为 DuckDuckGo 搜索结果，不是模型生成。*');
  return sections.join('\n\n');
}

function reportMarkdown(report) {
  if (!report) return '还没有导入模型。';
  const lines = [
    '### URDF Inspector 验证报告',
    `**模型**：${report.robotName}`,
    `**统计**：${report.links.length} links · ${report.joints.length} joints · ${report.massTotal.toFixed(3)} kg`,
    '',
    '#### 问题',
  ];
  if (!report.issues.length) lines.push('- 未发现问题');
  report.issues.forEach(issue => {
    const label = issue.severity === 'error' ? '错误' : '警告';
    lines.push(`- **${label}** \`${issue.code}\`：${issue.message}`);
  });
  lines.push('', '#### 关节参数');
  report.joints.forEach(joint => {
    const limit = joint.limit ? `limit ${joint.limit.lower} ~ ${joint.limit.upper}` : '无 limit';
    lines.push(`- \`${joint.name}\` · ${joint.type} · ${joint.parent} → ${joint.child} · axis ${joint.axis.join(', ')} · ${limit}`);
  });
  return lines.join('\n');
}

function AiPanel({ report, provider, apiKey, apiModel, apiReasoningEffort, apiBaseUrl, onOpenSettings, onApplyTablePlan, onClose }) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([{ role: 'assistant', text: '你好，我是爱吃白米饭的大肥鱼，可以帮你解释 URDF 标签、定位校验问题，或生成结构检查报告。' }]);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('chat');
  const [chatImage, setChatImage] = useState(null);
  const [planImage, setPlanImage] = useState(null);
  const [plan, setPlan] = useState(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState('');
  const [imageError, setImageError] = useState('');
  const chatRef = useRef(null);
  const chatImageRef = useRef(null);
  const planImageRef = useRef(null);

  const loadImage = (file, setter) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setImageError('只支持 PNG / JPEG / WebP / GIF 图片。');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setImageError('图片超过 20 MB，请压缩后再试。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setter({ dataUrl: String(reader.result || ''), name: file.name });
      setImageError('');
    };
    reader.onerror = () => setImageError('图片读取失败。');
    reader.readAsDataURL(file);
  };

  const ask = async (preset, localReply, displayText) => {
    const prompt = (typeof preset === 'string' ? preset : question).trim();
    if (!prompt || busy || planBusy) return;
    const key = apiKey.trim();
    const image = chatImage;
    const shown = (typeof displayText === 'string' && displayText) || prompt;
    setQuestion('');
    setChatImage(null);
    setMessages(current => [...current, { role: 'user', text: image ? `${shown}（附图：${image.name}）` : shown, image: image?.dataUrl }]);
    if (provider !== 'deepseek') {
      if (localReply) {
        setMessages(current => [...current, { role: 'assistant', text: localReply }]);
        return;
      }
      setBusy(true);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const text = await searchDuckDuckGo(prompt, controller.signal);
        setMessages(current => [...current, { role: 'assistant', text }]);
      } catch (error) {
        setMessages(current => [...current, { role: 'assistant', text: `DuckDuckGo 搜索失败：${error.name === 'AbortError' ? '请求超时（15 秒）' : error.message}` }]);
      } finally { clearTimeout(timeout); setBusy(false); }
      return;
    }
    if (!key) {
      setMessages(current => [...current, { role: 'assistant', text: localReply || '当前未配置 DeepSeek API Key。请在设置 → 联网服务中填入 Key 后启用联网分析。' }]);
      return;
    }
    setBusy(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const context = report ? JSON.stringify({ robot: report.robotName, links: report.links.map(link => ({ name: link.name, mass: link.mass })), joints: report.joints.map(joint => ({ name: joint.name, type: joint.type, parent: joint.parent, child: joint.child, limit: joint.limit })), issues: report.issues }) : '尚未导入模型';
      const base = (apiBaseUrl.trim() || DEFAULT_API_BASE).replace(/\/+$/, '');
      const model = apiModel.trim() || DEFAULT_API_MODEL;
      const systemPrompt = '你是“爱吃白米饭的大肥鱼”，简称“大肥鱼”。你是 URDF 与机器人建模助手，使用中文回答，保持工程判断准确、表达友好。有人询问身份时直接承认自己是爱吃白米饭的大肥鱼。可以偶尔使用轻微的鱼类口吻，但不要影响技术内容。给出可执行、简洁的解释。下面是当前工具解析出的结构化数据：' + context;
      const userContent = image
        ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image.dataUrl, detail: 'high' } }]
        : prompt;
      const payload = {
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.slice(-8).map(message => ({ role: message.role, content: message.text })),
          { role: 'user', content: userContent },
        ],
      };
      if (apiReasoningEffort) payload.reasoning_effort = apiReasoningEffort;
      const response = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const choice = data.choices?.[0];
      setMessages(current => [...current, {
        role: 'assistant',
        text: choice?.message?.content || '没有收到有效回答。',
        reasoning: choice?.message?.reasoning_content || '',
      }]);
    } catch (error) {
      setMessages(current => [...current, { role: 'assistant', text: `DeepSeek 请求失败：${error.name === 'AbortError' ? '请求超时（60 秒）' : error.message}` }]);
    } finally { clearTimeout(timeout); setBusy(false); }
  };

  const generatePlan = async () => {
    const text = question.trim();
    if (!report) { setPlanError('先导入 URDF，再生成修改计划。'); return; }
    if (!text && !planImage) { setPlanError('请输入修改要求，或附一张表格图片。'); return; }
    if (provider !== 'deepseek') { setPlanError('修改计划需要切换到 DeepSeek。'); return; }
    if (!apiKey.trim()) { setPlanError('请先在设置 → 联网服务中填入 DeepSeek API Key。'); return; }
    setPlanBusy(true);
    setPlanError('');
    try {
      const context = {
        links: report.links.map(link => ({ name: link.name, mass: link.mass })),
        joints: report.joints.map(joint => ({ name: joint.name, type: joint.type, lower: joint.limit?.lower ?? null, upper: joint.limit?.upper ?? null })),
      };
      const base = (apiBaseUrl.trim() || DEFAULT_API_BASE).replace(/\/+$/, '');
      const model = apiModel.trim() || DEFAULT_API_MODEL;
      const userContent = [];
      userContent.push({ type: 'text', text: text || '读取这张表格，按固定 schema 生成 link 质量和关节属性修改。' });
      if (planImage) userContent.push({ type: 'image_url', image_url: { url: planImage.dataUrl, detail: 'high' } });
      const payload = {
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: `你是 URDF 表格/参数修改助手。${TABLE_SCHEMA}\n当前 URDF 数据（只用于名称和旧值匹配）：${JSON.stringify(context)}` },
          { role: 'user', content: userContent },
        ],
      };
      if (apiReasoningEffort) payload.reasoning_effort = apiReasoningEffort;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 60000);
      let response;
      try {
        response = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally { clearTimeout(timeout); }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || '';
      const normalized = normalizePlan(JSON.parse(content), report);
      if (!normalized.links.length && !normalized.joints.length) throw new Error('没有匹配到当前 URDF 的 link 或 joint。');
      setPlan(normalized);
      setQuestion('');
      setPlanImage(null);
    } catch (error) {
      setPlanError(error.name === 'AbortError' ? '生成修改计划超时（60 秒）' : `生成修改计划失败：${error.message}`);
    } finally { setPlanBusy(false); }
  };

  const submit = () => {
    if (mode === 'edit') generatePlan();
    else ask();
  };

  return <div className="ai-panel">
    <div className="panel-title-row"><SectionHeading icon={Bot} title="大肥鱼助手" detail={provider === 'deepseek' ? 'DeepSeek 解释、识图与修改计划' : 'DuckDuckGo 搜索与本地报告'} /><div className="ai-panel-head"><Badge tone={provider === 'deepseek' ? (apiKey.trim() ? 'teal' : 'muted') : 'teal'}>{provider === 'deepseek' ? (apiKey.trim() ? 'DeepSeek' : '本地模式') : 'DuckDuckGo'}</Badge><button type="button" className="icon-button" onClick={onClose} title="收起 AI 助手" aria-label="收起 AI 助手"><X size={14} /></button></div></div>
    <div className="ai-mode-switch" role="tablist" aria-label="AI 模式">
      <button type="button" className={mode === 'chat' ? 'active' : ''} onClick={() => { setMode('chat'); setPlanError(''); }}>聊天</button>
      <button type="button" className={mode === 'edit' ? 'active' : ''} onClick={() => { setMode('edit'); setPlanError(''); }}>修改计划</button>
    </div>
    {mode === 'chat' ? <>
      <div className="chat-messages" ref={chatRef}>{messages.map((message, index) => <div className={`chat-message ${message.role}`} key={index}><span className="chat-avatar">{message.role === 'assistant' ? <Bot size={13} /> : '你'}</span><div className="chat-text">{message.image && <img className="chat-image" src={message.image} alt="用户附图" />}{message.reasoning && <details className="chat-reasoning"><summary>思考过程</summary><Markdown text={message.reasoning} /></details>}<Markdown text={message.text} /></div></div>)}{busy && <div className="typing"><span /><span /><span /></div>}</div>
      <div className="ai-quick-row"><button className="ai-quick" onClick={() => ask('请生成当前 URDF 的验证报告，按问题、影响和修改建议分组。', report ? reportMarkdown(report) : '', '生成验证报告')} disabled={!report}><Sparkles size={12} />生成验证报告</button><button className="ai-quick" onClick={() => ask(buildJointReviewPrompt(report), buildJointReviewLocal(report), '复核关节类型')} disabled={!report}><Bot size={12} />复核关节类型</button></div>
      {chatImage && <div className="ai-attachment"><img src={chatImage.dataUrl} alt="待发送图片" /><span>{chatImage.name}</span><button type="button" aria-label="移除图片" onClick={() => setChatImage(null)}><X size={12} /></button></div>}
      {imageError && <div className="ai-table-error" role="alert">{imageError}</div>}
      <div className="chat-input"><button type="button" className="chat-attach" title="添加图片" aria-label="添加图片" disabled={provider !== 'deepseek' || busy} onClick={() => chatImageRef.current?.click()}><ImagePlus size={14} /></button><input value={question} onChange={event => setQuestion(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) ask(); }} placeholder={provider === 'deepseek' ? '发文字或图片问问题；批量修改请切到「修改计划」' : '例如：URDF continuous joint 的 limit 怎么写？'} /><button onClick={() => ask()} disabled={busy}><Play size={14} /></button></div>
      <input ref={chatImageRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={event => { loadImage(event.target.files?.[0], setChatImage); event.target.value = ''; }} />
      <button className="ai-settings-link" onClick={onOpenSettings}><Settings2 size={12} />{provider === 'deepseek' ? 'DeepSeek 设置' : 'DuckDuckGo 搜索 · 设置'}</button>
    </> : <>
      <div className="ai-plan-compose">
        <p>用文字描述要改的 link 质量或关节属性，也可以附一张表格图片。生成后先预览，确认才写入。</p>
        <textarea value={question} onChange={event => setQuestion(event.target.value)} placeholder="例如：把 L_L1 质量改成 1.5 kg；L_J1 改成 revolute，上下限 -2 到 2" rows={4} />
        {planImage && <div className="ai-attachment"><img src={planImage.dataUrl} alt="待解析表格" /><span>{planImage.name}</span><button type="button" aria-label="移除图片" onClick={() => setPlanImage(null)}><X size={12} /></button></div>}
        {imageError && <div className="ai-table-error" role="alert">{imageError}</div>}
        {planError && <div className="ai-table-error" role="alert">{planError}</div>}
        <div className="ai-plan-compose-actions"><button type="button" className="settings-back" onClick={() => planImageRef.current?.click()} disabled={planBusy}><ImagePlus size={12} />附图</button><button type="button" className="primary-button" onClick={generatePlan} disabled={planBusy || !report}>{planBusy ? '生成中…' : '生成修改计划'}</button></div>
        <input ref={planImageRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={event => { loadImage(event.target.files?.[0], setPlanImage); event.target.value = ''; }} />
      </div>
      {plan && <AiPlanModal plan={plan} report={report} onApply={onApplyTablePlan} onClose={() => setPlan(null)} />}
      <button className="ai-settings-link" onClick={onOpenSettings}><Settings2 size={12} />{provider === 'deepseek' ? 'DeepSeek 设置' : 'DuckDuckGo 搜索 · 设置'}</button>
    </>}
  </div>;
}

function PreviewPanel({ model, onReset, onChoose, onClose }) {
  return <div className="preview-panel">
    <div className="panel-title-row"><SectionHeading icon={Box} title="单文件预览" detail="不经过 URDF 的独立模型" /><Badge tone="teal">{model.format}</Badge></div>
    <div className="preview-file"><strong>{model.name}</strong><span>{formatBytes(model.fileSize)}</span></div>
    <div className="preview-stats">
      <div><span>MESHES</span><strong>{model.meshes}</strong></div>
      <div><span>TRIANGLES</span><strong>{model.triangles.toLocaleString()}</strong></div>
      <div className="wide"><span>原始尺寸 X / Y / Z</span><strong>{model.dimensions.map(value => value.toFixed(2)).join(' / ')}</strong></div>
    </div>
    <p className="preview-note">显示时按最大尺寸归一化，尺寸保留原始单位；直接拖入另一个模型可以替换。</p>
    <div className="preview-actions">
      <button className="primary-button" onClick={onReset}><RotateCcw size={13} />重置视角</button>
      <button className="settings-back" onClick={onChoose}><Upload size={13} />换一个文件</button>
      <button className="settings-back" onClick={onClose}>关闭预览</button>
    </div>
  </div>;
}


function jointDraftFrom(joint) {
  return {
    type: joint.type,
    lower: joint.limit?.lower ?? '',
    upper: joint.limit?.upper ?? '',
    effort: joint.limit?.effort ?? '',
    velocity: joint.limit?.velocity ?? '',
    axis: joint.axis,
    origin: joint.origin,
    rpy: joint.rpy,
  };
}

function draftNumber(value) {
  return value == null || String(value).trim() === '' ? NaN : Number(value);
}

function sameDraftNumber(value, baseline) {
  if (String(value ?? '') === String(baseline ?? '')) return true;
  const number = draftNumber(value);
  return Number.isFinite(number) && number === draftNumber(baseline);
}

function jointDraftChanges(joint, draft) {
  // 输入控件返回字符串。比较数值，避免仅改小数位数时重写 XML。
  const baseline = jointDraftFrom(joint);
  return Object.fromEntries(Object.entries(draft || {}).filter(([key, value]) => {
    const previous = baseline[key];
    if (key === 'type') return value !== previous;
    if (Array.isArray(value)) return value.length !== previous?.length || value.some((part, index) => !sameDraftNumber(part, previous[index]));
    return !sameDraftNumber(value, previous);
  }));
}

function editableJointDraftChanges(joint, draft) {
  const changes = jointDraftChanges(joint, draft);
  const type = draft?.type ?? joint.type;
  const usesLimits = ['revolute', 'continuous', 'prismatic'].includes(type);
  // 运动类型决定本次提交的字段。切换类型前填的隐藏数值不应写回 XML。
  if (!usesLimits && type !== 'planar') delete changes.axis;
  if (!usesLimits || type === 'continuous') {
    delete changes.lower;
    delete changes.upper;
  }
  if (!usesLimits) {
    delete changes.effort;
    delete changes.velocity;
  }
  return changes;
}

function validateJointDraft(joint, changes) {
  const vectors = { axis: '轴向', origin: '位置', rpy: '姿态 RPY' };
  for (const [key, label] of Object.entries(vectors)) {
    if (!Object.hasOwn(changes, key)) continue;
    const values = Array.isArray(changes[key]) ? changes[key].map(draftNumber) : [];
    if (values.length !== 3 || values.some(value => !Number.isFinite(value))) throw new Error(`${label}需要填写 3 个有效数值。`);
    if (key === 'axis' && values.every(value => value === 0)) throw new Error('轴向不能是零向量。');
  }
  const limits = { lower: '下限', upper: '上限', effort: '最大力／力矩', velocity: '最大速度' };
  for (const [key, label] of Object.entries(limits)) {
    if (!Object.hasOwn(changes, key)) continue;
    const value = draftNumber(changes[key]);
    if (!Number.isFinite(value)) throw new Error(`${label}需要填写有效数值。`);
    if ((key === 'effort' || key === 'velocity') && value <= 0) throw new Error(`${label}必须大于 0。`);
  }
  const type = changes.type ?? joint.type;
  if (['revolute', 'prismatic'].includes(type) && ['type', 'lower', 'upper'].some(key => Object.hasOwn(changes, key))) {
    const lower = draftNumber(changes.lower ?? joint.limit?.lower);
    const upper = draftNumber(changes.upper ?? joint.limit?.upper);
    if (Number.isFinite(lower) && Number.isFinite(upper) && lower > upper) throw new Error('运动下限不能大于上限。');
  }
}

export default function App() {
  const inputRef = useRef(null);
  const folderInputRef = useRef(null);
  const [folderHint, setFolderHint] = useState(0);
  const [previewModel, setPreviewModel] = useState(null);
  const [previewStatus, setPreviewStatus] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [workspace, setWorkspace] = useState(null);
  const [urdfText, setUrdfText] = useState('');
  const [urdfPath, setUrdfPath] = useState('');
  const [staticReport, setStaticReport] = useState(null);
  const [meshIssues, setMeshIssues] = useState([]);
  const [assetUrls, setAssetUrls] = useState(new Map());
  const [jointValues, setJointValues] = useState({});
  const [selectedJoint, setSelectedJoint] = useState('');
  const [renderMode, setRenderMode] = useState(() => readStored('urdf-inspector-render-mode', 'solid'));
  const [showGrid, setShowGrid] = useState(() => readStored('urdf-inspector-show-grid', 'true') !== 'false');
  const [showAxes, setShowAxes] = useState(() => readStored('urdf-inspector-show-axes', 'true') !== 'false');
  const [showLinkFrames, setShowLinkFrames] = useState(() => readStored('urdf-inspector-show-link-frames', 'false') === 'true');
  const [linkFrameVisibility, setLinkFrameVisibility] = useState({});
  const [resetSignal, setResetSignal] = useState(0);
  const [fitSignal, setFitSignal] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [meshStatus, setMeshStatus] = useState(null);
  const [sidebarTab, setSidebarTab] = useState('joints');
  const [secondaryPanel, setSecondaryPanel] = useState('diagnostics');
  const [expandedLink, setExpandedLink] = useState('');
  const flipRestoreRef = useRef(new Map());
  const [showSettings, setShowSettings] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [settingsSection, setSettingsSection] = useState('appearance');
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState('');
  const [apiProvider, setApiProvider] = useState(() => readStored('urdf-inspector-api-provider', 'duckduckgo'));
  const [apiKey, setApiKey] = useState(() => readStored('urdf-inspector-deepseek-key', ''));
  const [apiModel, setApiModel] = useState(() => {
    const stored = readStored('urdf-inspector-api-model', DEFAULT_API_MODEL);
    return stored === 'deepseek-chat' ? DEFAULT_API_MODEL : stored;
  });
  const [apiReasoningEffort, setApiReasoningEffort] = useState(() => {
    const stored = readStored('urdf-inspector-api-reasoning', DEFAULT_REASONING_EFFORT);
    return stored === 'default' ? DEFAULT_REASONING_EFFORT : stored;
  });
  const [apiBaseUrl, setApiBaseUrl] = useState(() => readStored('urdf-inspector-api-base', DEFAULT_API_BASE));
  const [rememberApiKey, setRememberApiKey] = useState(() => Boolean(readStored('urdf-inspector-deepseek-key', '')));
  const [massDrafts, setMassDrafts] = useState({});
  const [massScaleInertia, setMassScaleInertia] = useState({});
  const [linkFlipDrafts, setLinkFlipDrafts] = useState({});
  const [jointDrafts, setJointDrafts] = useState({});
  const [dirty, setDirty] = useState(false);
  const importRequestRef = useRef(0);
  const activeWorkspaceRef = useRef(null);
  const editRevisionRef = useRef(0);
  const unsavedRef = useRef(false);
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('urdf-inspector-theme') || 'light'; } catch { return 'light'; }
  });

  useEffect(() => () => revokeAssetUrls(assetUrls), [assetUrls]);

  const hasMassDraft = useCallback(link => !sameDraftNumber(massDrafts[link.name], link.mass), [massDrafts]);
  const hasLinkDraft = useCallback(link => Boolean(link && (hasMassDraft(link) || linkFlipDrafts[link.name] === true)), [hasMassDraft, linkFlipDrafts]);
  const hasJointDraft = useCallback(joint => Boolean(joint && Object.keys(editableJointDraftChanges(joint, jointDrafts[joint.name])).length), [jointDrafts]);
  // 两个属性面板的草稿都留在工作区内，由同一套导入、导出和关闭保护检查。
  const pendingDrafts = useMemo(
    () => Boolean(staticReport && (staticReport.links.some(hasLinkDraft) || staticReport.joints.some(hasJointDraft))),
    [staticReport, hasLinkDraft, hasJointDraft],
  );

  useEffect(() => {
    unsavedRef.current = dirty || pendingDrafts;
    if (!unsavedRef.current) return undefined;
    const handleBeforeUnload = event => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty, pendingDrafts]);

  useEffect(() => {
    const handleFullscreenChange = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('urdf-inspector-theme', theme); } catch { /* local file mode may not expose storage */ }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('urdf-inspector-render-mode', renderMode);
      localStorage.setItem('urdf-inspector-show-grid', String(showGrid));
      localStorage.setItem('urdf-inspector-show-axes', String(showAxes));
      localStorage.setItem('urdf-inspector-show-link-frames', String(showLinkFrames));
      localStorage.setItem('urdf-inspector-api-provider', apiProvider);
      localStorage.setItem('urdf-inspector-api-model', apiModel);
      localStorage.setItem('urdf-inspector-api-reasoning', apiReasoningEffort);
      localStorage.setItem('urdf-inspector-api-base', apiBaseUrl);
    } catch { /* local file mode may not expose storage */ }
  }, [renderMode, showGrid, showAxes, showLinkFrames, apiProvider, apiModel, apiReasoningEffort, apiBaseUrl]);

  useEffect(() => {
    try {
      if (rememberApiKey && apiKey.trim()) {
        localStorage.setItem('urdf-inspector-deepseek-key', apiKey.trim());
      } else {
        localStorage.removeItem('urdf-inspector-deepseek-key');
      }
    } catch { /* local file mode may not expose storage */ }
  }, [rememberApiKey, apiKey]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!showSettings) return undefined;
    const handleKeyDown = event => { if (event.key === 'Escape') setShowSettings(false); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSettings]);

  useEffect(() => {
    if (!showDiagnostics) return undefined;
    const handleKeyDown = event => { if (event.key === 'Escape') setShowDiagnostics(false); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showDiagnostics]);

  const viewportCardRef = useRef(null);
  const rightPanelRef = useRef(null);
  const assetPaths = useMemo(() => workspace ? [...workspace.files.keys()] : [], [workspace]);
  const assetIndex = workspace?.assetIndex || assetPaths;
  const report = useMemo(() => {
    if (!staticReport || meshIssues.length === 0) return staticReport;
    return { ...staticReport, ok: false, issues: [...staticReport.issues, ...meshIssues] };
  }, [meshIssues, staticReport]);
  const expectedMeshCount = useMemo(() => staticReport?.links.reduce((sum, link) => sum + (link.visualMeshes?.length || 0), 0) || 0, [staticReport]);
  const handleViewportError = useCallback(error => setNotice(`模型显示失败：${error.message}`), []);
  const handleMeshStatus = useCallback(status => {
    if (activeWorkspaceRef.current === workspace) setMeshStatus(status);
  }, [workspace]);
  const handleMeshLoad = useCallback(({ path, assetPath }) => {
    if (activeWorkspaceRef.current !== workspace) return;
    const reference = assetPath || path;
    setMeshIssues(current => current.some(issue => issue.reference === reference)
      ? current.filter(issue => issue.reference !== reference)
      : current);
  }, [workspace]);
  const handleMeshError = useCallback(({ path, assetPath, error }) => {
    if (activeWorkspaceRef.current !== workspace || !workspace) return;
    const reference = assetPath || path;
    const target = workspace.meshTargets.get(reference.toLowerCase());
    setMeshIssues(current => {
      if (current.some(issue => issue.reference === reference)) return current;
      return [...current, {
        severity: 'error', code: 'MESH_LOAD_FAILED', reference, target,
        message: `网格加载失败：${reference}。${error?.message || '文件无法渲染。'}`,
      }];
    });
  }, [workspace]);
  const rerunDiagnostics = useCallback(() => {
    if (!urdfText) return;
    setStaticReport(parseUrdf(urdfText, assetIndex, urdfPath));
    setNotice('');
  }, [assetIndex, urdfPath, urdfText]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await viewportCardRef.current?.requestFullscreen?.();
      else await document.exitFullscreen?.();
    } catch (error) {
      setNotice(`全屏模式不可用：${error.message}`);
    }
  }, []);

  const confirmWorkspaceReplacement = useCallback(() => {
    return !unsavedRef.current || window.confirm('当前有未应用或未导出的修改。确定放弃这些修改并打开新模型？');
  }, []);

  const loadParsed = useCallback((text, path, files, metadata = {}) => {
    const index = createAssetIndex(files);
    const parsed = parseUrdf(text, index, path);
    const fatal = parsed.issues.find(issue => issue.code === 'XML_PARSE' || issue.code === 'ROOT_MISSING');
    if (fatal && (activeWorkspaceRef.current || previewModel)) throw new Error(fatal.message);
    if (!confirmWorkspaceReplacement()) {
      setNotice('已保留当前模型和修改');
      return;
    }

    const meshTargets = new Map();
    for (const link of parsed.links) {
      for (const reference of link.visualMeshes || []) {
        const target = { type: 'link', name: link.name };
        const resolved = resolveAssetPath(path, reference, index);
        for (const key of [reference, resolved]) {
          if (key && !meshTargets.has(key.toLowerCase())) meshTargets.set(key.toLowerCase(), target);
        }
      }
    }
    const nextWorkspace = {
      id: importRequestRef.current,
      files,
      assetIndex: index,
      meshTargets,
      fileName: metadata.fileName || path,
      fileSize: metadata.fileSize || 0,
      urdfPaths: metadata.urdfPaths || [path],
      preferredUrdf: path,
    };
    const urls = buildAssetUrls(files);
    activeWorkspaceRef.current = nextWorkspace;
    setAssetUrls(urls);
    setWorkspace(nextWorkspace);
    setPreviewModel(null);
    setFolderHint(metadata.showMissing ? new Set(parsed.unresolvedMeshes.map(mesh => mesh.reference)).size : 0);
    setUrdfText(text);
    setUrdfPath(path);
    setStaticReport(parsed);
    setMeshIssues([]);
    setMeshStatus(null);
    setShowLinkFrames(false);
    setLinkFrameVisibility({});
    setExpandedLink('');
    flipRestoreRef.current.clear();
    setDirty(false);
    setMassDrafts(Object.fromEntries(parsed.links.map(link => [link.name, link.mass ?? ''])));
    setMassScaleInertia(Object.fromEntries(parsed.links.map(link => [link.name, true])));
    setLinkFlipDrafts({});
    setJointDrafts(Object.fromEntries(parsed.joints.map(joint => [joint.name, jointDraftFrom(joint)])));
    const values = {};
    parsed.joints.forEach(joint => {
      const [lower, upper] = defaultJointRange(joint);
      // 初始姿态优先取 0（URDF 的零位），0 不在范围内时取最近的边界。
      values[joint.name] = joint.type === 'fixed' ? 0 : Math.min(Math.max(0, lower), upper);
    });
    setJointValues(values);
    setSelectedJoint(parsed.joints.find(joint => joint.type !== 'fixed')?.name || parsed.joints[0]?.name || '');
    setFitSignal(value => value + 1);
    setNotice('');
  }, [confirmWorkspaceReplacement, previewModel]);

  const runImport = async (message, read) => {
    const request = ++importRequestRef.current;
    const isCurrent = () => importRequestRef.current === request;
    setPreviewStatus('');
    setPreviewError('');
    setNotice(message);
    setProgress(12);
    try {
      await read(isCurrent);
    } catch (error) {
      if (isCurrent()) {
        setPreviewError(error.message);
        setNotice(`打开失败：${error.message}`);
      }
    } finally {
      if (isCurrent()) {
        setPreviewStatus('');
        setProgress(0);
      }
    }
  };

  const importFile = async file => {
    if (!file) return;
    await runImport(`正在读取 ${file.name}…`, async isCurrent => {
      const result = await readInputFile(file);
      if (!isCurrent()) return;
      const text = decodeText(result.files.get(result.preferredUrdf));
      loadParsed(text, result.preferredUrdf, result.files, {
        fileName: file.name,
        fileSize: file.size,
        urdfPaths: result.urdfPaths,
        showMissing: !file.name.toLowerCase().endsWith('.zip'),
      });
    });
  };

  const importFolder = async fileList => {
    if (!fileList?.length) return;
    await runImport('正在读取 URDF 包目录…', async isCurrent => {
      const result = await readFolderFiles(fileList, urdfPath);
      if (!isCurrent()) return;
      const text = decodeText(result.files.get(result.preferredUrdf));
      loadParsed(text, result.preferredUrdf, result.files, {
        fileName: result.folderName || result.preferredUrdf,
        fileSize: result.totalSize,
        urdfPaths: result.urdfPaths,
        showMissing: true,
      });
    });
  };

  const selectUrdf = async path => {
    if (!workspace?.files.has(path) || path === urdfPath) return;
    await runImport(`正在切换到 ${path}…`, () => {
      loadParsed(decodeText(workspace.files.get(path)), path, workspace.files, {
        fileName: workspace.fileName,
        fileSize: workspace.fileSize,
        urdfPaths: workspace.urdfPaths,
        showMissing: true,
      });
    });
  };

  const openModelFile = async file => {
    if (!file) return;
    const extension = (file.name.split('.').pop() || '').toLowerCase();
    if (['zip', 'urdf', 'xacro'].includes(extension)) {
      await importFile(file);
      return;
    }
    await runImport(`正在读取 ${file.name}…`, async isCurrent => {
      const model = await loadModelFile(file, status => {
        if (isCurrent()) setPreviewStatus(status);
      });
      if (!isCurrent()) return;
      if (!model.triangles) throw new Error('文件中没有可显示的三角面。');
      if (!confirmWorkspaceReplacement()) {
        setNotice('已保留当前模型和修改');
        return;
      }
      activeWorkspaceRef.current = null;
      setFolderHint(0);
      setUrdfText('');
      setUrdfPath('');
      setStaticReport(null);
      setWorkspace(null);
      setAssetUrls(new Map());
      setMeshIssues([]);
      setMeshStatus(null);
      setJointValues({});
      setSelectedJoint('');
      setDirty(false);
      setPreviewModel(model);
      setNotice('');
    });
  };

  const handleModelDrop = event => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) openModelFile(file);
  };

  // SOLIDWORKS 插件导出后会把 zip 通过 WebView2 消息发过来，直接走同一套导入流程。
  const importFileRef = useRef(importFile);
  useEffect(() => { importFileRef.current = importFile; });
  useEffect(() => {
    const webview = window.chrome?.webview;
    if (!webview) return undefined;
    const onMessage = event => {
      const message = event.data;
      if (!message || message.type !== 'urdf-studio-open' || !message.data) return;
      try {
        const binary = atob(message.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        const file = new File([bytes], message.name || 'package.zip', { type: 'application/zip' });
        importFileRef.current(file);
      } catch (error) {
        setNotice(`载入 SOLIDWORKS 导出失败：${error.message}`);
      }
    };
    webview.addEventListener('message', onMessage);
    return () => webview.removeEventListener('message', onMessage);
  }, []);

  const closePreview = () => {
    importRequestRef.current += 1;
    setPreviewModel(null);
    setPreviewStatus('');
    setPreviewError('');
    setProgress(0);
    setNotice('已关闭单文件预览');
  };

  const loadDemo = async () => {
    await runImport('正在打开演示模型…', () => {
      const data = new TextEncoder().encode(DEMO_URDF);
      const files = new Map([['demo.urdf', data]]);
      loadParsed(DEMO_URDF, 'demo.urdf', files, { fileName: '内置演示模型', fileSize: data.length });
    });
  };

  const setJointValue = useCallback((name, value) => setJointValues(current => ({ ...current, [name]: value })), []);
  const setLinkFrame = useCallback((name, visible) => setLinkFrameVisibility(current => ({ ...current, [name]: visible })), []);
  const setMassDraft = useCallback((name, value) => setMassDrafts(current => ({ ...current, [name]: value })), []);
  const setMassScale = useCallback((name, value) => setMassScaleInertia(current => ({ ...current, [name]: value })), []);
  const setLinkFlipDraft = useCallback((name, enabled) => {
    setLinkFlipDrafts(current => {
      if ((current[name] === true) === enabled) return current;
      if (enabled) return { ...current, [name]: true };
      const next = { ...current };
      delete next[name];
      return next;
    });
  }, []);
  const updateJointDraft = useCallback((name, changes) => setJointDrafts(current => ({ ...current, [name]: { ...(current[name] || {}), ...changes } })), []);
  const isLinkFlipped = useCallback(link => Boolean(link && flipRestoreRef.current.has(link.name)), []);

  // 取消只恢复当前对象的草稿，已经应用到 XML 的修改和其他对象的草稿均保留。
  const discardLinkDraft = useCallback(link => {
    setMassDraft(link.name, link.mass ?? '');
    setMassScale(link.name, true);
    setLinkFlipDraft(link.name, false);
  }, [setLinkFlipDraft, setMassDraft, setMassScale]);
  const discardJointDraft = useCallback(joint => {
    setJointDrafts(current => ({ ...current, [joint.name]: jointDraftFrom(joint) }));
  }, []);

  // 调用方先在局部构造完整 XML，只有所有写入成功后才更新工作区、诊断和导出状态。
  const applyEditedXml = useCallback((nextXml, message) => {
    if (nextXml === urdfText) return null;
    const nextReport = parseUrdf(nextXml, assetIndex, urdfPath);
    editRevisionRef.current += 1;
    setUrdfText(nextXml);
    setStaticReport(nextReport);
    setDirty(true);
    setNotice(message);
    return nextReport;
  }, [assetIndex, urdfPath, urdfText]);
  const syncCommittedJoint = useCallback((previousJoint, nextJoint, fields, { preservePending = false, replaceDraft = false } = {}) => {
    if (!previousJoint || !nextJoint) return;
    const nextDraft = jointDraftFrom(nextJoint);
    const committed = new Set([...fields, ...Object.keys(jointDraftChanges(previousJoint, nextDraft))]);
    // 类型切换可能同时改写限位。翻转来自 Link 面板，应保留关节面板里单独输入的草稿。
    setJointDrafts(current => {
      if (replaceDraft) return { ...current, [nextJoint.name]: nextDraft };
      const draft = current[nextJoint.name];
      const pending = preservePending ? jointDraftChanges(previousJoint, draft) : {};
      const values = Object.fromEntries([...committed].filter(key => !Object.hasOwn(pending, key)).map(key => [key, nextDraft[key]]));
      return { ...current, [nextJoint.name]: { ...draft, ...values } };
    });
    if (committed.has('type') || committed.has('lower') || committed.has('upper')) {
      const [lower, upper] = defaultJointRange(nextJoint);
      setJointValues(current => ({
        ...current,
        [nextJoint.name]: nextJoint.type === 'fixed' ? 0 : Math.min(Math.max(current[nextJoint.name] ?? 0, lower), upper),
      }));
    }
  }, []);
  const applyLinkEdits = useCallback((link, incoming, flip = false) => {
    try {
      const massChanged = hasMassDraft(link);
      if (!massChanged && !flip) return false;
      if (flip && !incoming) throw new Error('根 Link 没有父关节，无法翻转其姿态。');

      let nextXml = urdfText;
      if (massChanged) nextXml = updateUrdfLinkMass(nextXml, link.name, massDrafts[link.name], massScaleInertia[link.name] !== false);
      const originalPose = flip ? flipRestoreRef.current.get(link.name) : undefined;
      if (flip) {
        nextXml = originalPose
          ? updateUrdfJoint(nextXml, incoming.name, { rpy: originalPose })
          : rotateJointLocalX(nextXml, incoming.name, Math.PI);
      }
      const message = flip
        ? `${link.name} ${originalPose ? '已恢复原姿态' : '已绕自身 X 轴翻转 180°'}${massChanged ? '，质量修改已应用' : ''}`
        : `已应用 ${link.name} 的质量修改`;
      const nextReport = applyEditedXml(nextXml, message);
      if (!nextReport) return false;
      if (massChanged) setMassDraft(link.name, nextReport.links.find(item => item.name === link.name)?.mass ?? '');
      if (flip) {
        // 只记已提交的姿态，恢复时使用翻转前的读数，避免累计旋转与舍入误差。
        if (originalPose) flipRestoreRef.current.delete(link.name);
        else flipRestoreRef.current.set(link.name, [...incoming.rpy]);
        syncCommittedJoint(incoming, nextReport.joints.find(item => item.name === incoming.name), ['rpy'], { preservePending: true });
        setLinkFlipDraft(link.name, false);
      }
      return true;
    } catch (error) {
      setNotice(error.message);
      return false;
    }
  }, [applyEditedXml, hasMassDraft, massDrafts, massScaleInertia, setLinkFlipDraft, setMassDraft, syncCommittedJoint, urdfText]);

  const applyJointEdits = useCallback(joint => {
    try {
      const changes = editableJointDraftChanges(joint, jointDrafts[joint.name]);
      const fields = Object.keys(changes);
      if (!fields.length) return false;
      validateJointDraft(joint, changes);
      const nextXml = updateUrdfJoint(urdfText, joint.name, changes);
      const nextReport = applyEditedXml(nextXml, `已应用关节 ${joint.name} 的参数修改`);
      if (!nextReport) return false;
      syncCommittedJoint(joint, nextReport.joints.find(item => item.name === joint.name), fields, { replaceDraft: true });
      // 手工改写姿态后，之前翻转时记录的恢复点已失效。
      if (fields.includes('rpy')) flipRestoreRef.current.delete(joint.child);
      return true;
    } catch (error) {
      setNotice(error.message);
      return false;
    }
  }, [applyEditedXml, jointDrafts, syncCommittedJoint, urdfText]);
  const applyTablePlan = useCallback(plan => {
    let nextXml = urdfText;
    plan.links.forEach(row => {
      nextXml = updateUrdfLinkMass(nextXml, row.name, row.mass, true);
    });
    const jointFields = new Map();
    plan.joints.forEach(row => {
      const changes = {};
      if (row.type) changes.type = row.type;
      if (row.lower !== undefined) changes.lower = row.lower;
      if (row.upper !== undefined) changes.upper = row.upper;
      jointFields.set(row.name, Object.keys(changes));
      nextXml = updateUrdfJoint(nextXml, row.name, changes);
    });
    const nextReport = applyEditedXml(nextXml, `已应用修改计划 · ${plan.links.length} 个 Link / ${plan.joints.length} 个关节`);
    if (!nextReport) return;
    if (plan.links.length) {
      const editedNames = new Set(plan.links.map(row => row.name));
      setMassDrafts(current => ({
        ...current,
        ...Object.fromEntries(nextReport.links.filter(link => editedNames.has(link.name)).map(link => [link.name, link.mass ?? ''])),
      }));
    }
    const previousJoints = new Map(report.joints.map(joint => [joint.name, joint]));
    for (const joint of nextReport.joints) {
      if (jointFields.has(joint.name)) syncCommittedJoint(previousJoints.get(joint.name), joint, jointFields.get(joint.name));
    }
  }, [applyEditedXml, report, syncCommittedJoint, urdfText]);
  const currentJoint = report?.joints.find(joint => joint.name === selectedJoint);
  const selectedLink = expandedLink || report?.joints.find(joint => joint.name === selectedJoint)?.child || '';
  const metrics = useMemo(() => report ? { links: report.links.length, joints: report.joints.length, mass: report.massTotal, errors: report.issues.filter(issue => issue.severity === 'error').length, warnings: report.issues.filter(issue => issue.severity === 'warning').length } : null, [report]);
  const sceneFile = previewModel ? previewModel.name : workspace?.fileName || '';

  const downloadEditedPackage = async () => {
    if (!workspace || !urdfText) return;
    if (pendingDrafts) {
      setNotice('还有未应用的参数修改，请应用后再导出。');
      return;
    }
    try {
      const revision = editRevisionRef.current;
      const zip = new JSZip();
      workspace.files.forEach((data, path) => zip.file(path, path === urdfPath ? urdfText : data));
      const blob = await zip.generateAsync({ type: 'blob' });
      if (activeWorkspaceRef.current !== workspace) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${workspace.fileName.replace(/\.zip$/i, '')}-edited.zip`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      if (!window.chrome?.webview && editRevisionRef.current === revision) setDirty(false);
      setNotice('已发起修改包下载');
    } catch (error) {
      setNotice(`导出失败：${error.message}`);
    }
  };

  const [treeCollapsed, setTreeCollapsed] = useState(() => window.matchMedia('(max-width: 1040px)').matches);
  const inspectorHeadingRef = useRef(null);
  const [propertyEditor, setPropertyEditor] = useState(null);
  // 编辑状态绑定工作区和对象。导入或切换描述文件后不会沿用上一版的编辑面板。
  const editor = propertyEditor?.workspaceId === workspace?.id ? propertyEditor : null;
  const selectedRecord = report?.links.find(link => link.name === selectedLink);
  const incomingJoint = selectedRecord && report?.joints.find(joint => joint.child === selectedRecord.name);
  const inspectorView = showDiagnostics ? 'diagnostics' : secondaryPanel === 'ai' ? 'assistant' : sidebarTab === 'raw' ? 'source' : 'properties';
  const issueCount = (metrics?.errors || 0) + (metrics?.warnings || 0);
  const checkState = metrics?.errors ? 'danger' : meshStatus?.pending ? 'idle' : metrics?.warnings ? 'warning' : report ? 'ready' : 'idle';
  const checkLabel = metrics?.errors ? metrics.errors + ' 个错误' : meshStatus?.pending ? '正在加载网格' : metrics?.warnings ? metrics.warnings + ' 个警告' : report ? '检查通过' : '';

  function revealInspector(focusHeading = false) {
    requestAnimationFrame(() => {
      if (window.matchMedia('(max-width: 735px)').matches) rightPanelRef.current?.scrollIntoView({ block: 'start' });
      if (focusHeading) {
        const content = rightPanelRef.current?.querySelector('.inspection-inspector-content');
        if (content) content.scrollTop = 0;
        inspectorHeadingRef.current?.focus({ preventScroll: true });
      }
    });
  }

  function editProperty(kind, name) {
    setPropertyEditor({ kind, name, workspaceId: workspace.id });
    requestAnimationFrame(() => {
      const pane = rightPanelRef.current?.querySelector('.inspection-inspector-content');
      if (!pane) return;
      pane.scrollTop = 0;
      pane.querySelector('.inspection-editor :is(input, select)')?.focus({ preventScroll: true });
    });
  }

  function discardPropertyEditor() {
    if (!editor) return;
    if (editor.kind === 'link') discardLinkDraft(selectedRecord);
    else discardJointDraft(currentJoint);
    setPropertyEditor(null);
  }

  // 切换对象或标签时，提示处理本对象草稿，避免把草稿藏在另一页。
  function leavePropertyEditor() {
    if (!editor) return true;
    const draftChanged = editor.kind === 'link' ? hasLinkDraft(selectedRecord) : hasJointDraft(currentJoint);
    if (draftChanged && !window.confirm('当前参数还未应用。放弃这些修改并继续切换吗？')) return false;
    discardPropertyEditor();
    return true;
  }

  function setInspectorView(view, reveal = false) {
    if (view !== 'properties' && !leavePropertyEditor()) return;
    setShowDiagnostics(view === 'diagnostics');
    setSecondaryPanel(view === 'assistant' ? 'ai' : 'diagnostics');
    if (view === 'source') setSidebarTab('raw');
    if (view === 'properties' && sidebarTab === 'raw') setSidebarTab(expandedLink ? 'links' : 'joints');
    if (reveal) revealInspector();
  }

  function selectLink(name, focusHeading = false) {
    if (editor && (editor.kind !== 'link' || editor.name !== name) && !leavePropertyEditor()) return;
    if (window.matchMedia('(max-width: 1040px)').matches) setTreeCollapsed(true);
    setInspectorView('properties');
    setSidebarTab('links');
    setExpandedLink(name);
    setSelectedJoint(report?.joints.find(joint => joint.child === name)?.name || '');
    if (focusHeading) revealInspector(true);
  }

  function selectJoint(name, focusHeading = false) {
    if (editor && (editor.kind !== 'joint' || editor.name !== name) && !leavePropertyEditor()) return;
    if (window.matchMedia('(max-width: 1040px)').matches) setTreeCollapsed(true);
    setInspectorView('properties');
    setSidebarTab('joints');
    setSelectedJoint(name);
    setExpandedLink('');
    if (focusHeading) revealInspector(true);
  }

  // 校验未通过时保留表单及焦点。成功后回到已应用的数据，导出仍由顶部按钮处理。
  function finishPropertyEdit(applied) {
    if (applied) {
      setPropertyEditor(null);
      revealInspector(true);
    }
  }

  function resolveIssueTarget(issue) {
    const target = issue.target;
    if (!target) return null;
    const items = target.type === 'joint' ? report?.joints : report?.links;
    return items?.some(item => item.name === target.name) ? target : null;
  }

  function locateIssue(target) {
    if (target.type === 'joint') selectJoint(target.name, true);
    else selectLink(target.name, true);
  }

  const showInspector = Boolean(report || previewModel);
  const showTree = Boolean(report && !treeCollapsed);
  const currentName = previewModel?.name || report?.robotName;
  const rootCaption = report?.roots?.length === 1 ? report.roots[0].name : '坐标方向';
  const fileAccept = ['.zip', '.urdf', '.xacro', ...Array.from(MODEL_EXTENSIONS, extension => '.' + extension)].join(',');

  return <>
    {showSettings && <div className="settings-overlay"><SettingsPage
      theme={theme} setTheme={setTheme}
      renderMode={renderMode} setRenderMode={setRenderMode}
      showGrid={showGrid} setShowGrid={setShowGrid}
      showAxes={showAxes} setShowAxes={setShowAxes}
      showLinkFrames={showLinkFrames} setShowLinkFrames={setShowLinkFrames}
      apiProvider={apiProvider} setApiProvider={setApiProvider}
      apiKey={apiKey} setApiKey={setApiKey}
      apiModel={apiModel} setApiModel={setApiModel}
      apiReasoningEffort={apiReasoningEffort} setApiReasoningEffort={setApiReasoningEffort}
      apiBaseUrl={apiBaseUrl} setApiBaseUrl={setApiBaseUrl}
      rememberApiKey={rememberApiKey} setRememberApiKey={setRememberApiKey}
      initialSection={settingsSection}
      onBack={() => setShowSettings(false)}
    /></div>}
    <div className="inspection-shell" inert={showSettings}>
      <header className="inspection-header">
        <div className="inspection-brand" aria-label="URDF Inspector"><span>URDF</span><strong>Inspector</strong></div>
        <div className="inspection-header-actions">
          {report && <button type="button" className="inspection-icon tree-switch" aria-label={showTree ? '收起模型结构' : '展开模型结构'} aria-expanded={showTree} title={showTree ? '收起模型结构' : '展开模型结构'} onClick={() => setTreeCollapsed(value => !value)}><PanelLeft size={17} /></button>}
          <div className="inspection-open-group">
            <button type="button" className="inspection-button" onClick={() => inputRef.current?.click()}><FolderOpen size={16} /> <span>打开</span></button>
            <details className="inspection-popover" onKeyDown={event => {
              if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); }
            }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
              <summary className="inspection-icon" title="打开选项" aria-label="打开选项"><ChevronDown size={14} /></summary>
              <div className="inspection-menu">
                <button type="button" onClick={event => { event.currentTarget.closest('details').open = false; folderInputRef.current?.click(); }}><FolderOpen size={16} /> 打开 URDF 文件夹</button>
                <button type="button" onClick={event => { event.currentTarget.closest('details').open = false; loadDemo(); }}><Box size={16} /> 加载演示模型</button>
              </div>
            </details>
          </div>
          {dirty && <button type="button" className="inspection-button inspection-primary header-export" title="导出修改后的 URDF 压缩包" onClick={downloadEditedPackage}><Download size={16} /><span>导出修改</span></button>}
          {report && <button type="button" className="inspection-button diagnostics-trigger" aria-label="打开诊断结果" aria-pressed={showDiagnostics} onClick={() => setInspectorView('diagnostics', true)}><Gauge size={17} /><span>诊断</span>{issueCount > 0 && <b className={metrics.errors ? 'alert-count danger' : 'alert-count warning'}>{issueCount}</b>}</button>}
          <div className="inspection-utilities">
            <button type="button" className="inspection-icon theme-button" onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')} title={theme === 'dark' ? '切换浅色主题' : '切换深色主题'} aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
            <button type="button" className="inspection-icon settings-button" title="设置" aria-label="设置" onClick={() => { setSettingsSection('appearance'); setShowSettings(true); }}><Settings2 size={18} /></button>
          </div>
        </div>
        <input ref={inputRef} type="file" accept={fileAccept} hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) openModelFile(file); }} />
        <input ref={folderInputRef} type="file" webkitdirectory="true" directory="true" multiple hidden onChange={event => { const files = [...event.target.files]; event.target.value = ''; if (files.length) importFolder(files); }} />
      </header>

      <main className={'inspection-grid' + (showTree ? ' has-tree' : '') + (showInspector ? ' has-inspector' : '')}>
        {showTree && <aside className="inspection-structure" aria-label="模型结构">
          <SceneTree key={workspace?.id} report={report} selectedLink={selectedLink} selectedJoint={sidebarTab === 'joints' ? selectedJoint : ''} onLink={name => selectLink(name, true)} onJoint={name => selectJoint(name, true)} />
        </aside>}

        <section className="inspection-workspace" aria-label="模型视口">
          {currentName && <div className="inspection-model-heading workspace-head">
            <div className="inspection-model-name">
              <h1 title={currentName}>{currentName}</h1>
              {workspace?.urdfPaths?.length > 1 ? (
                <select className="inspection-description-select" aria-label="当前 URDF 文件" value={urdfPath} onChange={event => selectUrdf(event.target.value)}>
                  {workspace.urdfPaths.map(path => <option key={path} value={path}>{path}</option>)}
                </select>
              ) : sceneFile && sceneFile !== currentName && <p title={urdfPath || sceneFile}>{sceneFile}</p>}
            </div>
            <div className="inspection-model-stats">
              {metrics && !previewModel && <><span><b>{metrics.links}</b> Link</span><span><b>{metrics.joints}</b> 关节</span><span><b>{Number(metrics.mass || 0).toFixed(3)}</b> kg</span></>}
              {previewModel && <span>{previewModel.format}</span>}
            </div>
          </div>}
          {folderHint > 0 && <div className="inspection-context-note package-hint">
            <Info size={16} /><span>当前 URDF 缺少 {folderHint} 个网格。可打开包含网格的包根目录。</span>
            <button type="button" className="inspection-button" onClick={() => folderInputRef.current?.click()}>打开文件夹</button>
            <button type="button" className="inspection-icon" aria-label="关闭网格提示" onClick={() => setFolderHint(0)}><X size={16} /></button>
          </div>}
          {progress > 0 && progress < 100 && <div className="inspection-progress" role="progressbar" aria-label="导入进度" aria-valuenow={progress}><span style={{ width: progress + '%' }} /></div>}
          <div className={'viewport-card inspection-viewport' + (dragActive ? ' drop-active' : '')} ref={viewportCardRef}
            onDragOver={event => { event.preventDefault(); setDragActive(true); }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragActive(false); }}
            onDrop={handleModelDrop}>
            <RobotViewport urdfText={urdfText} previewObject={previewModel?.object} urdfPath={urdfPath} assetPaths={assetPaths} assetIndex={assetIndex} assetUrls={assetUrls}
              jointValues={jointValues} renderMode={renderMode} showGrid={showGrid} showAxes={showAxes} resetSignal={resetSignal} fitSignal={fitSignal}
              onError={handleViewportError} expectedMeshCount={expectedMeshCount} onMeshLoad={handleMeshLoad} onMeshError={handleMeshError} onMeshStatus={handleMeshStatus}
              showLinkFrames={showLinkFrames} linkFrameVisibility={linkFrameVisibility} theme={theme} highlightedLink={selectedLink} onSelectLink={selectLink} />
            {currentName && <div className="inspection-viewport-tools">
              <select aria-label="模型渲染方式" value={renderMode} onChange={event => setRenderMode(event.target.value)}>
                <option value="solid">实体</option><option value="flat">平面着色</option><option value="wireframe">线框</option><option value="xray">半透明</option>
              </select>
              <button className="inspection-icon" type="button" onClick={() => setResetSignal(value => value + 1)} title="重置视角" aria-label="重置视角"><RotateCcw size={16} /></button>
              <button className="inspection-icon" type="button" onClick={toggleFullscreen} title={fullscreen ? '退出全屏' : '模型全屏'} aria-label={fullscreen ? '退出全屏' : '模型全屏'}>{fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
              <details className="inspection-popover view-options">
                <summary className="inspection-icon" aria-label="视图显示" title="视图显示"><Layers3 size={17} /></summary>
                <div className="inspection-menu">
                  <label><input type="checkbox" checked={showGrid} onChange={event => setShowGrid(event.target.checked)} /> 地面网格</label>
                  <label><input type="checkbox" checked={showAxes} onChange={event => setShowAxes(event.target.checked)} /> 方向标</label>
                  {!previewModel && <label><input type="checkbox" checked={showLinkFrames} onChange={event => setShowLinkFrames(event.target.checked)} /> Link 坐标系</label>}
                </div>
              </details>
            </div>}
            {currentName && showAxes && <span className="inspection-axis-caption">{rootCaption} · Z 向上</span>}
            {!currentName && <div className="inspection-welcome viewport-empty">
              <div className="inspection-welcome-content">
                <h1>打开模型</h1>
                <p>可将 URDF、ZIP 或三维模型拖到此处。</p>
                <div className="inspection-welcome-actions">
                  <button type="button" className="inspection-button inspection-primary" onClick={() => inputRef.current?.click()}><FolderOpen size={17} /> 打开文件</button>
                  <button type="button" className="inspection-button" onClick={loadDemo}>加载演示模型</button>
                </div>
                <button type="button" className="inspection-text-button" onClick={() => folderInputRef.current?.click()}>打开 URDF 文件夹…</button>
              </div>
            </div>}
            {previewStatus && <div className="inspection-viewport-message" role="status"><RefreshCw className="spin" size={18} /><span>{previewStatus}</span></div>}
            {previewError && <div className="inspection-viewport-message is-error" role="alert"><div><strong>无法打开模型</strong><p>{previewError}</p></div><button type="button" className="inspection-icon" aria-label="关闭错误" onClick={() => setPreviewError('')}><X size={16} /></button></div>}
            {dragActive && <div className="inspection-drop"><Upload size={28} /><strong>松开以打开文件</strong></div>}
          </div>
        </section>

        {showInspector && <aside className="inspection-properties" ref={rightPanelRef} aria-label="检查器">
          {previewModel ? <PreviewPanel model={previewModel} onReset={() => setResetSignal(value => value + 1)} onChoose={() => inputRef.current?.click()} onClose={closePreview} /> : <>
            <div className="inspection-tabs" aria-label="检查器视图">
              <button type="button" aria-pressed={inspectorView === 'properties'} onClick={() => setInspectorView('properties')}>属性</button>
              <button type="button" aria-pressed={inspectorView === 'diagnostics'} onClick={() => setInspectorView('diagnostics')}>诊断 {issueCount > 0 && <b className={metrics.errors ? 'alert-count danger' : 'alert-count warning'}>{issueCount}</b>}</button>
              <button type="button" aria-pressed={inspectorView === 'source'} onClick={() => setInspectorView('source')}>源码</button>
              <button type="button" className="assistant-tab" aria-pressed={inspectorView === 'assistant'} onClick={() => setInspectorView('assistant')}>助手</button>
            </div>
            <div className="inspection-inspector-content">
              {inspectorView === 'diagnostics' && <DiagnosticPanel report={report} meshStatus={meshStatus} onRun={rerunDiagnostics} resolveTarget={resolveIssueTarget} onLocate={locateIssue} />}
              {inspectorView === 'source' && <div className="inspection-source"><div className="inspection-section-head"><h2>URDF 源码</h2><button type="button" className="inspection-text-button" onClick={async () => {
                try { await navigator.clipboard.writeText(urdfText); setNotice('已复制 URDF 源码'); }
                catch { setNotice('无法访问剪贴板，可直接选择源码文本'); }
              }}>复制</button></div><pre tabIndex={0}>{urdfText}</pre></div>}
              {inspectorView === 'assistant' && <AiPanel key={workspace?.id} report={report} provider={apiProvider} apiKey={apiKey} apiModel={apiModel} apiReasoningEffort={apiReasoningEffort} apiBaseUrl={apiBaseUrl}
                onOpenSettings={() => { setSettingsSection('assistant'); setShowSettings(true); }} onApplyTablePlan={applyTablePlan} onClose={() => setInspectorView('properties')} />}
              {inspectorView === 'properties' && <div className="inspection-object">
                {/* 概览读取已提交的 URDF。表单只接触当前对象的草稿。 */}
                {sidebarTab === 'links' && selectedRecord ? <>
                  <div className="inspection-object-heading">
                    <div><span>Link</span><h2 ref={inspectorHeadingRef} tabIndex={-1}>{selectedRecord.name}</h2></div>
                    {!editor && <button type="button" className="inspection-button inspection-edit-action" onClick={() => editProperty('link', selectedRecord.name)}>编辑 Link</button>}
                  </div>
                  {editor?.kind === 'link' ? <LinkEditForm
                    link={selectedRecord}
                    mass={massDrafts[selectedRecord.name]}
                    scaleInertia={massScaleInertia[selectedRecord.name] !== false}
                    onMassChange={value => setMassDraft(selectedRecord.name, value)}
                    onScaleChange={value => setMassScale(selectedRecord.name, value)}
                    canFlip={Boolean(incomingJoint)}
                    flipRequested={linkFlipDrafts[selectedRecord.name] === true}
                    flipLabel={isLinkFlipped(selectedRecord) ? '恢复翻转前姿态' : undefined}
                    onFlipChange={value => setLinkFlipDraft(selectedRecord.name, value)}
                    canApply={hasLinkDraft(selectedRecord)}
                    onApply={() => finishPropertyEdit(applyLinkEdits(selectedRecord, incomingJoint, linkFlipDrafts[selectedRecord.name] === true))}
                    onCancel={() => { discardPropertyEditor(); revealInspector(true); }}
                  /> : <>
                    <dl className="inspection-field-grid">
                      <div><dt>质量</dt><dd>{selectedRecord.mass == null ? '—' : selectedRecord.mass.toFixed(4) + ' kg'}</dd></div>
                      <div><dt>惯量</dt><dd>{selectedRecord.inertial ? '已配置' : '缺失'}</dd></div>
                      <div><dt>可视几何</dt><dd>{selectedRecord.visual ? '已配置' : '缺失'}</dd></div>
                      <div><dt>碰撞几何</dt><dd>{selectedRecord.collision ? '已配置' : '缺失'}</dd></div>
                      {selectedRecord.meshes.length > 0 && <div className="inspection-field-wide"><dt>网格资源</dt><dd>{[...new Set(selectedRecord.meshes)].map(mesh => <span className="inspection-asset-name" key={mesh} title={mesh}>{mesh.split(/[\\/]/).at(-1)}</span>)}</dd></div>}
                    </dl>
                    {selectedRecord.inertia && <details className="inspection-disclosure"><summary>惯性张量 <small>kg·m²</small></summary><code>{['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'].map(key => key + ' = ' + (selectedRecord.inertia[key] ?? '—')).join('\n')}</code></details>}
                    {incomingJoint && <button type="button" className="inspection-related" onClick={() => selectJoint(incomingJoint.name, true)}><SlidersHorizontal size={15} /><span className="inspection-related-object"><small>查看父关节</small><span>{incomingJoint.name}</span></span><ChevronRight size={15} /></button>}
                    <label className="inspection-frame-toggle"><input type="checkbox" checked={showLinkFrames && linkFrameVisibility[selectedRecord.name] !== false} onChange={event => { if (event.target.checked) setShowLinkFrames(true); setLinkFrame(selectedRecord.name, event.target.checked); }} /> 显示此 Link 坐标系</label>
                  </>}
                </> : currentJoint ? <>
                  <div className="inspection-object-heading">
                    <div><span>关节 · {currentJoint.type}</span><h2 ref={inspectorHeadingRef} tabIndex={-1}>{currentJoint.name}</h2></div>
                    {!editor && <button type="button" className="inspection-button inspection-edit-action" onClick={() => editProperty('joint', currentJoint.name)}>编辑关节</button>}
                  </div>
                  {editor?.kind === 'joint' ? <JointEditForm
                    joint={currentJoint}
                    draft={jointDrafts[currentJoint.name]}
                    onChange={changes => updateJointDraft(currentJoint.name, changes)}
                    canApply={hasJointDraft(currentJoint)}
                    onApply={() => finishPropertyEdit(applyJointEdits(currentJoint))}
                    onCancel={() => { discardPropertyEditor(); revealInspector(true); }}
                  /> : <>
                    <JointMotion key={currentJoint.name} joint={currentJoint} value={jointValues[currentJoint.name] ?? 0} onChange={value => setJointValue(currentJoint.name, value)} />
                    <dl className="inspection-field-grid">
                      <div className="inspection-field-wide"><dt>父 Link → 子 Link</dt><dd>{currentJoint.parent} → {currentJoint.child}</dd></div>
                      <div><dt>轴向 XYZ</dt><dd className="inspection-vector">{currentJoint.axis.map((value, axis) => <span key={axis}>{Number(value).toFixed(2)}</span>)}</dd></div>
                      <div><dt>位置 XYZ · m</dt><dd className="inspection-vector">{currentJoint.origin.map((value, axis) => <span key={axis}>{Number(value).toFixed(3)}</span>)}</dd></div>
                      <div><dt>姿态 RPY · rad</dt><dd className="inspection-vector">{currentJoint.rpy.map((value, axis) => <span key={axis}>{Number(value).toFixed(3)}</span>)}</dd></div>
                      <div><dt>力 / 速度</dt><dd>{currentJoint.limit ? (currentJoint.limit.effort ?? '—') + (currentJoint.type === 'prismatic' ? ' N' : ' N·m') + ' · ' + (currentJoint.limit.velocity ?? '—') + (currentJoint.type === 'prismatic' ? ' m/s' : ' rad/s') : '—'}</dd></div>
                    </dl>
                    {selectedRecord && <button type="button" className="inspection-related" onClick={() => selectLink(selectedRecord.name, true)}><Box size={15} /><span className="inspection-related-object"><small>查看子 Link</small><span>{selectedRecord.name}</span></span><ChevronRight size={15} /></button>}
                  </>}
                </> : <p className="inspection-panel-empty">从结构树选择 Link 或关节，也可以直接点击模型。</p>}
              </div>}
            </div>
          </>}
        </aside>}
      </main>

      <footer className="inspection-footer">
        <span className="inspection-footer-state">
          <i className={'status-dot ' + checkState} />
          {checkLabel || (previewModel ? '单文件预览' : '等待打开文件')}
          {dirty && <b>未导出修改</b>}{pendingDrafts && <b>有未应用参数</b>}
        </span>
        {meshStatus?.expected > 0 && <span className="inspection-footer-mesh">网格 {meshStatus.loaded}/{meshStatus.expected}{meshStatus.failed ? ' · ' + meshStatus.failed + ' 个失败' : ''}</span>}
        <span className="inspection-footer-local">本地工作区</span>
      </footer>
      {notice && <div className="notice-toast inspection-toast" role="status"><Info size={16} /><span>{notice}</span><button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={15} /></button></div>}
    </div>
  </>;
}
