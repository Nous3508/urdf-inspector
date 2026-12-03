import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Box, CheckCircle2, ChevronDown, CircleHelp, Download, ExternalLink, Eye, EyeOff, FileArchive, FileCode2, FolderOpen, Gauge, Grid3X3, ImagePlus, Info, Layers3, Link2, Maximize2, Minimize2, Moon, Play, RefreshCw, RotateCcw, Settings2, SlidersHorizontal, Sparkles, Sun, Upload, Wifi, WifiOff, X, Zap } from 'lucide-react';
import RobotViewport from './components/RobotViewport';
import AiPlanModal from './components/AiPlanModal';
import Markdown from './lib/markdown';
import { buildAssetUrls, decodeText, readFolderFiles, readInputFile, revokeAssetUrls } from './lib/archive';
import { loadModelFile, MODEL_EXTENSIONS } from './lib/model-file';
import { defaultJointRange, formatJointValue, parseUrdf, resolveAssetPath, updateUrdfJoint, updateUrdfLinkMass, updateUrdfLinkInertia, rotateJointLocalX } from './lib/urdf';
import { estimateInertiaFromStls } from './lib/inertia';
import { TABLE_SCHEMA, normalizePlan } from './lib/ai-plan';
import JSZip from 'jszip';

const DEMO_URDF = `<?xml version="1.0"?>
<robot name="URDF Inspector Demo">
  <link name="base_link"><inertial><mass value="2.4"/><inertia ixx="0.02" ixy="0" ixz="0" iyy="0.03" iyz="0" izz="0.04"/></inertial><visual><geometry><box size="0.4 0.4 0.18"/></geometry><material name="base"><color rgba="0.12 0.65 0.58 1"/></material></visual></link>
  <link name="link_1"><inertial><mass value="1.1"/><inertia ixx="0.01" ixy="0" ixz="0" iyy="0.02" iyz="0" izz="0.02"/></inertial><visual><geometry><cylinder radius="0.09" length="0.7"/></geometry><material name="steel"><color rgba="0.45 0.63 0.86 1"/></material></visual></link>
  <link name="link_2"><inertial><mass value="0.8"/><inertia ixx="0.01" ixy="0" ixz="0" iyy="0.01" iyz="0" izz="0.01"/></inertial><visual><geometry><box size="0.65 0.16 0.16"/></geometry><material name="arm"><color rgba="0.80 0.82 0.85 1"/></material></visual></link>
  <link name="tool"><inertial><mass value="0.25"/><inertia ixx="0.002" ixy="0" ixz="0" iyy="0.002" iyz="0" izz="0.002"/></inertial><visual><geometry><box size="0.22 0.22 0.22"/></geometry><material name="tool"><color rgba="0.93 0.68 0.28 1"/></material></visual></link>
  <joint name="joint_1" type="revolute"><parent link="base_link"/><child link="link_1"/><origin xyz="0 0 0.09"/><axis xyz="0 0 1"/><limit lower="-3.14" upper="3.14" effort="10" velocity="2"/></joint>
  <joint name="joint_2" type="revolute"><parent link="link_1"/><child link="link_2"/><origin xyz="0 0 0.35"/><axis xyz="0 1 0"/><limit lower="-1.57" upper="1.57" effort="10" velocity="2"/></joint>
  <joint name="joint_3" type="prismatic"><parent link="link_2"/><child link="tool"/><origin xyz="0.44 0 0"/><axis xyz="1 0 0"/><limit lower="0" upper="0.2" effort="10" velocity="0.1"/></joint>
</robot>`;

const severityMeta = {
  error: { label: '错误', className: 'danger', icon: X },
  warning: { label: '警告', className: 'warning', icon: Info },
};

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
    setTheme('dark');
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
              <label className="settings-toggle-row"><span><CircleHelp size={14} />显示世界坐标轴</span><input type="checkbox" checked={showAxes} onChange={event => setShowAxes(event.target.checked)} /><i /></label>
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

function JointRow({ joint, value, onChange, selected, onSelect, onHover }) {
  const [min, max] = defaultJointRange(joint);
  const step = joint.type === 'prismatic' ? 0.001 : 0.01;
  const span = max - min;
  const percent = span > 0 ? ((value - min) / span) * 100 : 0;
  return <div className={`joint-row ${selected ? 'selected' : ''}`} onClick={onSelect} onMouseEnter={() => onHover?.(joint.name)} onMouseLeave={() => onHover?.('')}>
    <div className="joint-row-head"><div className="joint-name"><span className="joint-dot" />{joint.name}</div><Badge tone={joint.type === 'fixed' ? 'muted' : 'teal'}>{joint.type}</Badge></div>
    <div className="joint-meta"><span>{joint.parent}</span><Link2 size={12} /><span>{joint.child}</span></div>
    {selected && joint.type !== 'fixed' && <div className="joint-slider-line"><input aria-label={`${joint.name} angle`} type="range" min={min} max={max} step={step} value={value} style={{ '--progress': `${Math.max(0, Math.min(100, percent))}%` }} onChange={event => onChange(Number(event.target.value))} /><output>{formatJointValue(joint, value)}</output></div>}
  </div>;
}

function LinkEditor({ link, incoming, mass, scaleInertia, jointDraft, onMassChange, onScaleChange, onApplyAll, onJointChange, onFlipLink }) {
  const axisValue = index => (jointDraft?.axis || incoming.axis)[index];
  const originValue = index => (jointDraft?.origin || incoming.origin)[index];
  const rpyValue = index => (jointDraft?.rpy || incoming.rpy)[index];
  const updateAxis = (index, value) => {
    const axis = [...(jointDraft?.axis || incoming.axis)];
    axis[index] = value;
    onJointChange({ axis });
  };
  const updateOrigin = (index, value) => {
    const origin = [...(jointDraft?.origin || incoming.origin)];
    origin[index] = value;
    onJointChange({ origin });
  };
  const updateRpy = (index, value) => {
    const rpy = [...(jointDraft?.rpy || incoming.rpy)];
    rpy[index] = value;
    onJointChange({ rpy });
  };
  const vectorInputs = (labels, getter, setter) => <div className="editor-axis-inputs">{labels.map((label, index) => <label key={label}><em>{label}</em><input type="number" step="0.001" value={getter(index)} onChange={event => setter(index, event.target.value)} /></label>)}</div>;

  return <>
    <div className="link-editor">
      <div className="editor-title">质量 / 惯量</div>
      <label><span>质量 <em>kg</em></span><input type="number" min="0.000001" step="0.0001" value={mass ?? ''} onChange={event => onMassChange(event.target.value)} /></label>
      <label className="editor-check"><input type="checkbox" checked={scaleInertia} onChange={event => onScaleChange(event.target.checked)} /><span>按质量比例自动缩放惯量</span></label>
      <small>质量变化时，封闭 STL 会按均匀密度重算质心/惯量；非封闭网格不写估算值。</small>
    </div>
    <div className="link-pose-tools">
      <div className="editor-title">Link 网格姿态</div>
      <p>旋转这个 link 的父关节坐标系，link 本身和后续子 link 会一起翻转。再点一次可撤销。</p>
      <button type="button" className="settings-back link-flip-button" onClick={onFlipLink}>绕自身 X 轴翻 180°</button>
    </div>
    {incoming && <div className="joint-editor">
      <div className="editor-title">关联关节 · {incoming.name}</div>
      <div className="editor-axis-row">
        <div className="editor-axis-head"><span>旋转轴 XYZ</span><button type="button" className="axis-flip" onClick={() => onJointChange({ axis: (jointDraft?.axis || incoming.axis).map(value => -Number(value)) })}>反向</button></div>
        {vectorInputs(['X', 'Y', 'Z'], axisValue, updateAxis)}
      </div>
      <small className="axis-hint">轴向只决定关节正转方向，不改变零位姿态。</small>
      <div className="editor-vector-row"><span>关节位置 XYZ</span>{vectorInputs(['X', 'Y', 'Z'], originValue, updateOrigin)}</div>
      <div className="editor-vector-row"><span>关节 RPY</span>{vectorInputs(['R', 'P', 'Y'], rpyValue, updateRpy)}</div>
      <label><span>运动模式</span><select value={jointDraft?.type || incoming.type} onChange={event => onJointChange({ type: event.target.value })}><option value="continuous">continuous · 连续</option><option value="revolute">revolute · 限位旋转</option><option value="prismatic">prismatic · 移动</option><option value="fixed">fixed · 固定</option></select></label>
      <div className="editor-two-col"><label><span>下限</span><input type="number" step="0.001" disabled={(jointDraft?.type || incoming.type) === 'continuous'} value={jointDraft?.lower ?? ''} onChange={event => onJointChange({ lower: event.target.value })} /></label><label><span>上限</span><input type="number" step="0.001" disabled={(jointDraft?.type || incoming.type) === 'continuous'} value={jointDraft?.upper ?? ''} onChange={event => onJointChange({ upper: event.target.value })} /></label></div>
      <div className="editor-two-col"><label><span>最大力/推力</span><input type="number" step="0.01" value={jointDraft?.effort ?? ''} onChange={event => onJointChange({ effort: event.target.value })} /></label><label><span>最大速度</span><input type="number" step="0.01" value={jointDraft?.velocity ?? ''} onChange={event => onJointChange({ velocity: event.target.value })} /></label></div>
      <small>旋转关节 rad；移动关节 m。</small>
    </div>}
    <button className="editor-apply" onClick={onApplyAll}>应用修改</button>
    <small>质量、惯性与关节参数会一起写入当前 URDF。</small>
  </>;
}

function Diagnostics({ report, onRun, meshStatus }) {
  const errors = report?.issues.filter(issue => issue.severity === 'error') || [];
  const warnings = report?.issues.filter(issue => issue.severity === 'warning') || [];
  return <div className="diagnostics-panel">
    <div className="panel-title-row"><SectionHeading icon={Gauge} title="诊断结果" detail="结构与参数静态检查" /><button className="icon-button" onClick={onRun} title="重新检查"><RotateCcw size={15} /></button></div>
    {!report ? <div className="empty-state compact"><Sparkles size={24} /><p>导入 URDF 后开始检查</p></div> : <>
      <div className="diagnostic-summary"><div className={`score-ring ${errors.length ? 'bad' : warnings.length ? 'warn' : 'good'}`}><strong>{errors.length ? '需修复' : warnings.length ? '可改进' : meshStatus?.pending ? '加载中' : '通过'}</strong><span>{errors.length ? `${errors.length} error` : `${warnings.length} warning`}</span></div><div className="diagnostic-copy"><strong>{errors.length ? '发现结构性问题' : warnings.length ? '模型可以加载' : meshStatus?.pending ? '正在加载网格资源' : 'URDF 配置完整'}</strong><span>{report.links.length} links · {report.joints.length} joints · {report.massTotal?.toFixed(3) ?? '—'} kg</span>{meshStatus?.expected > 0 && <em className="mesh-status">网格 {meshStatus.loaded}/{meshStatus.expected}{meshStatus.failed ? ` · ${meshStatus.failed} failed` : ''}</em>}</div></div>
      {report.issues.length === 0 ? <div className="success-row"><CheckCircle2 size={15} />未发现静态配置问题</div> : <div className="issue-list">{report.issues.map((issue, index) => { const Meta = severityMeta[issue.severity] || severityMeta.warning; const Icon = Meta.icon; return <div className={`issue-row ${Meta.className}`} key={`${issue.code}-${index}`}><Icon size={14} /><div><strong>{Meta.label} · {issue.code}</strong><p>{issue.message}</p></div></div>; })}</div>}
    </>}
  </div>;
}

function DiagnosticsModal({ report, meshStatus, onRun, onClose }) {
  return <div className="diagnostics-modal-backdrop" onClick={onClose}>
    <div className="diagnostics-modal" role="dialog" aria-modal="true" aria-label="诊断结果" onClick={event => event.stopPropagation()}>
      <div className="diagnostics-modal-head"><div><span className="eyebrow">DIAGNOSTICS</span><strong>诊断结果</strong></div><button type="button" aria-label="关闭诊断结果" onClick={onClose}><X size={15} /></button></div>
      <Diagnostics report={report} meshStatus={meshStatus} onRun={onRun} />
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
      <div className="chat-input"><button type="button" className="chat-attach" title="添加图片" aria-label="添加图片" disabled={provider !== 'deepseek' || busy} onClick={() => chatImageRef.current?.click()}><ImagePlus size={14} /></button><input value={question} onChange={event => setQuestion(event.target.value)} onKeyDown={event => event.key === 'Enter' && ask()} placeholder={provider === 'deepseek' ? '发文字或图片问问题；批量修改请切到「修改计划」' : '例如：URDF continuous joint 的 limit 怎么写？'} /><button onClick={() => ask()} disabled={busy}><Play size={14} /></button></div>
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


export default function App() {
  const inputRef = useRef(null);
  const modelInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const [folderHint, setFolderHint] = useState(0);
  const [previewModel, setPreviewModel] = useState(null);
  const [previewStatus, setPreviewStatus] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [workspace, setWorkspace] = useState(null);
  const [urdfText, setUrdfText] = useState('');
  const [urdfPath, setUrdfPath] = useState('');
  const [report, setReport] = useState(null);
  const [assetUrls, setAssetUrls] = useState(new Map());
  const [jointValues, setJointValues] = useState({});
  const [selectedJoint, setSelectedJoint] = useState('');
  const [hoverJoint, setHoverJoint] = useState('');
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
  const [framePanelOpen, setFramePanelOpen] = useState(false);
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
  const [jointDrafts, setJointDrafts] = useState({});
  const [dirty, setDirty] = useState(false);
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('urdf-inspector-theme') || 'dark'; } catch { return 'dark'; }
  });

  useEffect(() => () => revokeAssetUrls(assetUrls), [assetUrls]);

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

  const lastSecondaryRef = useRef(secondaryPanel);

  useEffect(() => {
    // 展开 AI / 诊断时只滚动右栏自身，避免 scrollIntoView 连带滚动外层网格。
    if (lastSecondaryRef.current === secondaryPanel) return;
    lastSecondaryRef.current = secondaryPanel;
    const panel = rightPanelRef.current;
    if (!panel) return;
    const target = panel.querySelector(secondaryPanel === 'ai' ? '.ai-panel' : '.diagnostics-panel');
    if (!target) return;
    const delta = target.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    panel.scrollTo({ top: panel.scrollTop + delta, behavior: 'smooth' });
  }, [secondaryPanel]);

  const viewportCardRef = useRef(null);
  const rightPanelRef = useRef(null);
  const assetPaths = useMemo(() => workspace ? [...workspace.files.keys()] : [], [workspace]);
  const expectedMeshCount = useMemo(() => report?.links.reduce((sum, link) => sum + (link.visualMeshes?.length || 0), 0) || 0, [report]);
  const handleViewportError = useCallback(error => setNotice(`模型显示失败：${error.message}`), []);
  const handleMeshStatus = useCallback(status => setMeshStatus(status), []);
  const handleMeshLoad = useCallback(() => {}, []);
  const handleMeshError = useCallback(({ path, assetPath, error }) => {
    const code = `MESH_LOAD_FAILED:${assetPath || path}`;
    setReport(current => {
      if (!current || current.issues.some(issue => issue.code === code)) return current;
      return { ...current, ok: false, issues: [...current.issues, { severity: 'error', code, message: `网格加载失败：${assetPath || path}。${error?.message || '文件无法渲染。'}` }] };
    });
    setNotice(`发现网格加载失败：${assetPath || path}`);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await viewportCardRef.current?.requestFullscreen?.();
      else await document.exitFullscreen?.();
    } catch (error) {
      setNotice(`全屏模式不可用：${error.message}`);
    }
  }, []);

  const loadParsed = useCallback((text, path, files, metadata = {}) => {
    const paths = [...files.keys()];
    const parsed = parseUrdf(text, paths, path);
    const urls = buildAssetUrls(files);
    setAssetUrls(previous => { revokeAssetUrls(previous); return urls; });
    setWorkspace({ files, fileName: metadata.fileName || path, fileSize: metadata.fileSize || 0, urdfPaths: [path], preferredUrdf: path });
    setUrdfText(text);
    setUrdfPath(path);
    setReport(parsed);
    setMeshStatus(null);
    setShowLinkFrames(false);
    setLinkFrameVisibility({});
    setExpandedLink('');
    flipRestoreRef.current.clear();
    setHoverJoint('');
    setDirty(false);
    setMassDrafts(Object.fromEntries(parsed.links.map(link => [link.name, link.mass ?? ''])));
    setMassScaleInertia(Object.fromEntries(parsed.links.map(link => [link.name, true])));
    setJointDrafts(Object.fromEntries(parsed.joints.map(joint => [joint.name, {
      type: joint.type,
      lower: joint.limit?.lower ?? '',
      upper: joint.limit?.upper ?? '',
      effort: joint.limit?.effort ?? '',
      velocity: joint.limit?.velocity ?? '',
      axis: joint.axis,
    }])));
    const values = {};
    parsed.joints.forEach(joint => {
      const [lower, upper] = defaultJointRange(joint);
      // 初始姿态优先取 0（URDF 的零位），0 不在范围内时取最近的边界。
      values[joint.name] = joint.type === 'fixed' ? 0 : Math.min(Math.max(0, lower), upper);
    });
    setJointValues(values);
    setSelectedJoint(parsed.joints.find(joint => joint.type !== 'fixed')?.name || parsed.joints[0]?.name || '');
    setProgress(100);
    setFitSignal(value => value + 1);
    setNotice(`${parsed.ok ? '模型已加载并通过静态检查' : '模型已加载，请查看诊断结果'} · ${parsed.links.length} links / ${parsed.joints.length} joints`);
  }, []);

  const countMissingAssets = (text, path, files) => {
    const references = [...String(text).matchAll(/filename=["']([^"']+)["']/gi)].map(match => match[1]);
    const paths = [...files.keys()];
    const missing = new Set();
    references.forEach(reference => {
      const resolved = resolveAssetPath(path, reference, paths).toLowerCase();
      if (!paths.some(candidate => candidate.toLowerCase() === resolved)) missing.add(resolved);
    });
    return missing.size;
  };

  const importFile = async file => {
    if (!file) return;
    setPreviewModel(null); setPreviewStatus(''); setPreviewError('');
    setNotice('正在读取压缩包并扫描资源…'); setProgress(12);
    try {
      const result = await readInputFile(file); setProgress(42);
      const text = decodeText(result.files.get(result.preferredUrdf));
      const isZip = file.name.toLowerCase().endsWith('.zip');
      setFolderHint(isZip ? 0 : countMissingAssets(text, result.preferredUrdf, result.files));
      loadParsed(text, result.preferredUrdf, result.files, { fileName: file.name, fileSize: file.size });
    } catch (error) { setNotice(error.message); setProgress(0); }
  };

  const importFolder = async fileList => {
    if (!fileList?.length) return;
    setPreviewModel(null); setPreviewStatus(''); setPreviewError('');
    setNotice('正在读取模型包文件夹…'); setProgress(10);
    try {
      const result = await readFolderFiles(fileList, urdfPath);
      const text = decodeText(result.files.get(result.preferredUrdf));
      setFolderHint(countMissingAssets(text, result.preferredUrdf, result.files));
      loadParsed(text, result.preferredUrdf, result.files, {
        fileName: result.folderName || result.preferredUrdf,
        fileSize: result.totalSize,
      });
    } catch (error) {
      setNotice(error.message);
      setProgress(0);
    }
  };

  const openModelFile = async file => {
    if (!file) return;
    const extension = (file.name.split('.').pop() || '').toLowerCase();
    if (['zip', 'urdf', 'xacro'].includes(extension)) {
      await importFile(file);
      return;
    }
    if (!MODEL_EXTENSIONS.includes(extension)) {
      setNotice(`不支持的文件格式 .${extension || '?'}；可拖入 STL / STEP / OBJ / PLY / GLB / GLTF / DAE / 3MF`);
      return;
    }
    setPreviewModel(null);
    setPreviewError('');
    setPreviewStatus('准备读取模型…');
    setFolderHint(0);
    setUrdfText(''); setUrdfPath(''); setReport(null); setWorkspace(null); setJointValues({}); setSelectedJoint('');
    setProgress(0); setDirty(false);
    setNotice(`正在解析 ${file.name}`);
    try {
      const model = await loadModelFile(file, message => setPreviewStatus(message));
      setPreviewModel(model);
      setPreviewStatus('');
      setNotice(`已加载 ${model.format} 模型 · ${model.meshes} meshes · ${model.triangles.toLocaleString()} triangles`);
    } catch (error) {
      setPreviewStatus('');
      setPreviewError(error.message);
      setNotice(`模型加载失败：${error.message}`);
    }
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
        setNotice(`已从 SOLIDWORKS 载入 ${file.name}`);
      } catch (error) {
        setNotice(`载入 SOLIDWORKS 导出失败：${error.message}`);
      }
    };
    webview.addEventListener('message', onMessage);
    return () => webview.removeEventListener('message', onMessage);
  }, []);

  const closePreview = () => {
    setPreviewModel(null);
    setPreviewStatus('');
    setPreviewError('');
    setNotice('已关闭单文件预览');
  };

  const loadDemo = () => {
    setPreviewModel(null); setPreviewStatus(''); setPreviewError(''); setFolderHint(0);
    const files = new Map([['demo.urdf', new TextEncoder().encode(DEMO_URDF)] ]);
    loadParsed(DEMO_URDF, 'demo.urdf', files, { fileName: '内置演示模型', fileSize: new TextEncoder().encode(DEMO_URDF).length });
  };

  const setJointValue = useCallback((name, value) => setJointValues(current => ({ ...current, [name]: value })), []);
  const setLinkFrame = useCallback((name, visible) => setLinkFrameVisibility(current => ({ ...current, [name]: visible })), []);
  const setAllLinkFrames = useCallback(visible => {
    if (!report) return;
    setLinkFrameVisibility(Object.fromEntries(report.links.filter(link => !['base_link', 'baseLink', 'BaseLink'].includes(link.name)).map(link => [link.name, visible])));
  }, [report]);
  const setMassDraft = useCallback((name, value) => setMassDrafts(current => ({ ...current, [name]: value })), []);
  const setMassScale = useCallback((name, value) => setMassScaleInertia(current => ({ ...current, [name]: value })), []);
  const updateJointDraft = useCallback((name, changes) => setJointDrafts(current => ({ ...current, [name]: { ...(current[name] || {}), ...changes } })), []);
  const applyEditedXml = useCallback((nextXml, message) => {
    const nextReport = parseUrdf(nextXml, assetPaths, urdfPath);
    setUrdfText(nextXml);
    setReport(nextReport);
    setMeshStatus(null);
    setDirty(true);
    setNotice(message);
  }, [assetPaths, urdfPath]);
  const applyMassEdit = useCallback(link => {
    try {
      const nextXml = updateUrdfLinkMass(urdfText, link.name, massDrafts[link.name], massScaleInertia[link.name] !== false);
      applyEditedXml(nextXml, `${link.name} 质量参数已更新`);
    } catch (error) { setNotice(error.message); }
  }, [applyEditedXml, massDrafts, massScaleInertia, urdfText]);
  const applyJointEdit = useCallback(joint => {
    try {
      const draft = jointDrafts[joint.name] || {};
      const nextXml = updateUrdfJoint(urdfText, joint.name, draft);
      applyEditedXml(nextXml, `${joint.name} 运动模式与限制参数已更新`);
    } catch (error) { setNotice(error.message); }
  }, [applyEditedXml, jointDrafts, urdfText]);
  const meshBuffersForLink = useCallback(link => {
    const references = (link.collisionMeshes?.length ? link.collisionMeshes : link.visualMeshes) || [];
    const unique = [...new Set(references)];
    if (!unique.length || !workspace) return null;
    const buffers = [];
    for (const reference of unique) {
      const path = resolveAssetPath(urdfPath, reference, assetPaths);
      if (!/\.stl$/i.test(path)) return null;
      const key = [...workspace.files.keys()].find(candidate => candidate.toLowerCase() === path.toLowerCase());
      if (!key) return null;
      buffers.push(workspace.files.get(key));
    }
    return buffers;
  }, [assetPaths, urdfPath, workspace]);
  const applyLinkEdits = useCallback((link, incoming) => {
    try {
      const nextMass = Number(massDrafts[link.name]);
      const massChanged = Number.isFinite(nextMass) && Math.abs(nextMass - Number(link.mass)) > 1e-9;
      let nextXml = null;
      let estimated = false;
      let estimateError = '';
      if (massChanged && nextMass > 0) {
        const buffers = meshBuffersForLink(link);
        if (buffers) {
          const estimate = estimateInertiaFromStls(buffers, nextMass);
          if (!estimate.ok) estimateError = estimate.reason || '网格不适合估算';
          if (estimate.ok) {
            nextXml = updateUrdfLinkInertia(urdfText, link.name, { mass: nextMass, com: estimate.centroid, inertia: estimate.inertia });
            estimated = true;
          }
        }
      }
      if (!nextXml) nextXml = updateUrdfLinkMass(urdfText, link.name, massDrafts[link.name], massScaleInertia[link.name] !== false);
      if (incoming) nextXml = updateUrdfJoint(nextXml, incoming.name, jointDrafts[incoming.name] || {});
      applyEditedXml(nextXml, estimated ? `${link.name} 质量已更新；惯量按封闭网格均匀密度估算` : `${link.name} 的质量与${incoming ? '关节' : '惯性'}参数已更新${massChanged && estimateError ? `；未估算惯量：${estimateError}` : ''}`);
    } catch (error) { setNotice(error.message); }
  }, [applyEditedXml, urdfText, massDrafts, massScaleInertia, jointDrafts, meshBuffersForLink]);
  const flipLinkFrame = useCallback(link => {
    const incoming = report?.joints.find(joint => joint.child === link.name);
    if (!incoming) { setNotice('根 link 没有父关节，不能绕自身原点翻转。'); return; }
    try {
      const original = flipRestoreRef.current.get(link.name);
      const nextXml = original ? updateUrdfJoint(urdfText, incoming.name, { rpy: original }) : rotateJointLocalX(urdfText, incoming.name, Math.PI);
      const nextReport = applyEditedXml(nextXml, original ? `${link.name} 已回到原姿态` : `${link.name} 已翻 180°；再点一次回到原姿态`);
      if (original) flipRestoreRef.current.delete(link.name); else flipRestoreRef.current.set(link.name, [...incoming.rpy]);
      const nextJoint = nextReport.joints.find(joint => joint.name === incoming.name);
      if (nextJoint) setJointDrafts(current => ({ ...current, [nextJoint.name]: { ...(current[nextJoint.name] || {}), type: nextJoint.type, lower: nextJoint.limit?.lower ?? '', upper: nextJoint.limit?.upper ?? '', effort: nextJoint.limit?.effort ?? '', velocity: nextJoint.limit?.velocity ?? '', axis: nextJoint.axis, origin: nextJoint.origin, rpy: nextJoint.rpy } }));
    } catch (error) { setNotice(error.message); }
  }, [applyEditedXml, report, urdfText]);
  const applyTablePlan = useCallback(plan => {
    let nextXml = urdfText;
    let estimatedLinks = 0;
    plan.links.forEach(row => {
      const link = report?.links.find(item => item.name === row.name);
      let estimatedXml = null;
      if (link && Number(row.mass) > 0 && Math.abs(Number(row.mass) - Number(link.mass)) > 1e-9) {
        const buffers = meshBuffersForLink(link);
        if (buffers) {
          const estimate = estimateInertiaFromStls(buffers, Number(row.mass));
          if (estimate.ok) {
            estimatedXml = updateUrdfLinkInertia(nextXml, link.name, { mass: Number(row.mass), com: estimate.centroid, inertia: estimate.inertia });
            estimatedLinks += 1;
          }
        }
      }
      nextXml = estimatedXml || updateUrdfLinkMass(nextXml, row.name, row.mass, true);
    });
    plan.joints.forEach(row => {
      const changes = {};
      if (row.type) changes.type = row.type;
      if (row.lower !== undefined) changes.lower = row.lower;
      if (row.upper !== undefined) changes.upper = row.upper;
      nextXml = updateUrdfJoint(nextXml, row.name, changes);
    });
    applyEditedXml(nextXml, `AI 表格已应用：${plan.links.length} 个质量、${plan.joints.length} 个关节${estimatedLinks ? `；${estimatedLinks} 个惯量按网格估算` : ''}`);
  }, [applyEditedXml, urdfText, report, meshBuffersForLink]);
  const currentJoint = report?.joints.find(joint => joint.name === selectedJoint);
  const selectedLink = expandedLink || report?.joints.find(joint => joint.name === selectedJoint)?.child || '';
  const metrics = useMemo(() => report ? { links: report.links.length, joints: report.joints.length, mass: report.massTotal, errors: report.issues.filter(issue => issue.severity === 'error').length, warnings: report.issues.filter(issue => issue.severity === 'warning').length } : null, [report]);
  const hudJoint = report?.joints.find(joint => joint.name === (hoverJoint || selectedJoint)) || null;
  const statusTone = dirty ? 'warning' : previewModel ? 'preview' : !report ? 'idle' : metrics?.errors ? 'danger' : metrics?.warnings ? 'warning' : 'ready';
  const statusLabel = dirty ? '未导出修改' : previewModel ? '单文件预览' : !report ? '等待导入' : metrics?.errors ? `${metrics.errors} 个错误` : metrics?.warnings ? `${metrics.warnings} 个警告` : '检查通过';
  const statusTitle = dirty ? '存在未导出的修改' : previewModel ? '正在查看单文件模型' : !report ? '等待导入模型' : metrics?.errors ? '静态检查发现错误' : metrics?.warnings ? '静态检查通过，存在改进建议' : '静态检查通过';
  const sceneFile = previewModel ? previewModel.name : workspace?.fileName || '';
  const sceneMeta = previewModel
    ? `${previewModel.format} · ${previewModel.meshes} ${previewModel.meshes === 1 ? 'mesh' : 'meshes'} · ${previewModel.triangles.toLocaleString()} tris`
    : report ? `${report.links.length} links · ${report.joints.length} joints · ${Number(report.massTotal || 0).toFixed(3)} kg` : '';

  const downloadEditedPackage = async () => {
    if (!workspace || !urdfText) return;
    const zip = new JSZip();
    workspace.files.forEach((data, path) => zip.file(path, path === urdfPath ? urdfText : data));
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${workspace.fileName.replace(/\.zip$/i, '')}-edited.zip`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    setDirty(false);
    setNotice('已导出修改后的 URDF 压缩包');
  };

  return <>
    {showSettings && <div className="settings-overlay"><SettingsPage
      theme={theme}
      setTheme={setTheme}
      renderMode={renderMode}
      setRenderMode={setRenderMode}
      showGrid={showGrid}
      setShowGrid={setShowGrid}
      showAxes={showAxes}
      setShowAxes={setShowAxes}
      showLinkFrames={showLinkFrames}
      setShowLinkFrames={setShowLinkFrames}
      apiProvider={apiProvider}
      setApiProvider={setApiProvider}
      apiKey={apiKey}
      setApiKey={setApiKey}
      apiModel={apiModel}
      setApiModel={setApiModel}
      apiReasoningEffort={apiReasoningEffort}
      setApiReasoningEffort={setApiReasoningEffort}
      apiBaseUrl={apiBaseUrl}
      setApiBaseUrl={setApiBaseUrl}
      rememberApiKey={rememberApiKey}
      setRememberApiKey={setRememberApiKey}
      initialSection={settingsSection}
      onBack={() => setShowSettings(false)}
    /></div>}
    <div className={`app-shell theme-${theme}`} aria-hidden={showSettings || undefined}>
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Box size={18} /></div><div><strong>URDF <span>INSPECTOR</span></strong><small>Robot description validation studio · Nous</small></div></div>
      <div className="topbar-context">
        <span className={`status-pill ${statusTone}`} title={statusTitle} aria-label={statusTitle}><span className={`status-dot ${statusTone}`} /><span className="status-pill-label">{statusLabel}</span></span>
        {metrics && !previewModel && <span className="topbar-counts"><span>{metrics.links} links</span><span className="count-sep">/</span><span>{metrics.joints} joints</span><span className="count-sep">/</span><span>{Number(metrics.mass || 0).toFixed(3)} kg</span></span>}
      </div>
      <div className="top-actions">
        <div className="action-group">
          {!urdfText && !previewModel && <button className="ghost-button" onClick={loadDemo}><Sparkles size={14} /><span>加载演示模型</span></button>}
          <button className="ghost-button" onClick={() => modelInputRef.current?.click()}><Box size={14} /><span>打开模型</span></button>
          <button className="ghost-button" onClick={() => folderInputRef.current?.click()}><FolderOpen size={14} /><span>导入文件夹</span></button>
        </div>
        <span className="topbar-divider" aria-hidden="true" />
        <button className="ghost-button" disabled={!dirty} onClick={downloadEditedPackage} title="导出修改后的 URDF 压缩包"><Download size={14} /><span>导出修改包</span></button>
        <button className="primary-button" onClick={() => inputRef.current?.click()}><Upload size={15} /><span>导入 URDF 压缩包</span></button>
        <span className="topbar-divider" aria-hidden="true" />
        <button className="utility-button diagnostics-trigger" disabled={!report} onClick={() => setShowDiagnostics(true)} title={report ? `诊断结果：${metrics?.errors || 0} errors / ${metrics?.warnings || 0} warnings` : '导入模型后查看诊断结果'} aria-label="打开诊断结果"><Gauge size={16} />{(metrics?.errors || metrics?.warnings) ? <span className={`diag-badge ${metrics?.errors ? 'bad' : 'warn'}`}>{metrics.errors || metrics.warnings}</span> : null}</button>
        <button className="utility-button theme-button" onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')} title={theme === 'dark' ? '切换到白天模式' : '切换到黑夜模式'} aria-label={theme === 'dark' ? '切换到白天模式' : '切换到黑夜模式'}>{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
        <button className="utility-button settings-button" title="设置" aria-label="设置" onClick={() => { setSettingsSection('appearance'); setShowSettings(true); }}><Settings2 size={16} /></button>
        <input ref={inputRef} type="file" accept=".zip,.urdf,.xacro" hidden onChange={event => importFile(event.target.files?.[0])} /><input ref={modelInputRef} type="file" accept=".stl,.stp,.step,.obj,.ply,.glb,.gltf,.dae,.3mf" hidden onChange={event => openModelFile(event.target.files?.[0])} /><input ref={folderInputRef} type="file" webkitdirectory="true" directory="true" multiple hidden onChange={event => importFolder(event.target.files)} />
      </div>
    </header>
    <main className="main-grid">
      <aside className="left-rail">
        <div className="rail-top"><div className="eyebrow">WORKSPACE</div><div className="file-card">{previewModel ? <><Box size={18} /><div><strong>{previewModel.name}</strong><small>{previewModel.format} · {formatBytes(previewModel.fileSize)} · 单文件预览</small></div></> : workspace ? <><FileArchive size={18} /><div><strong>{workspace.fileName}</strong><small>{formatBytes(workspace.fileSize)} · {workspace.urdfPaths?.[0]}</small></div></> : <><FileCode2 size={18} /><div><strong>未导入项目</strong><small>拖入模型文件或 URDF 压缩包</small></div></>}</div></div>
        <div className="drop-zone" onClick={() => inputRef.current?.click()} onDragOver={event => event.preventDefault()} onDrop={handleModelDrop}><span className="drop-icon"><Upload size={19} /></span><strong>导入模型包 / 单文件</strong><span className="drop-formats"><b>URDF</b><b>ZIP</b><b>STL</b><b>STEP</b><b>OBJ</b><b>GLB</b></span><small>压缩包做静态检查 · 单文件直接预览</small><button type="button" className="drop-zone-folder" onClick={event => { event.stopPropagation(); folderInputRef.current?.click(); }}>选择已解压的 URDF 文件夹</button></div>
        {!previewModel && <div className="rail-section"><div className="eyebrow">SCENE</div><button className={`rail-item ${sidebarTab === 'joints' ? 'active' : ''}`} onClick={() => setSidebarTab('joints')}><SlidersHorizontal size={15} /><span>关节控制</span>{report && <Badge>{report.joints.length}</Badge>}</button><button className={`rail-item ${sidebarTab === 'links' ? 'active' : ''}`} onClick={() => setSidebarTab('links')}><Layers3 size={15} /><span>Link 结构</span>{report && <Badge>{report.links.length}</Badge>}</button><button className={`rail-item ${sidebarTab === 'raw' ? 'active' : ''}`} onClick={() => setSidebarTab('raw')}><FileCode2 size={15} /><span>URDF 源码</span></button></div>}
        {previewModel && <div className="rail-section preview-rail"><div className="eyebrow">MODEL</div><strong>{previewModel.format} · {previewModel.meshes} {previewModel.meshes === 1 ? 'mesh' : 'meshes'}</strong><span>{previewModel.triangles.toLocaleString()} triangles</span><span>{previewModel.dimensions.map(value => value.toFixed(2)).join(' / ')}</span></div>}
        <div className="rail-section"><div className="eyebrow">VIEW</div><label className="toggle-row"><span><Grid3X3 size={14} />显示网格</span><input type="checkbox" checked={showGrid} onChange={event => setShowGrid(event.target.checked)} /><i /></label><label className="toggle-row"><span><Zap size={14} />线框模式</span><input type="checkbox" checked={renderMode === 'wireframe'} onChange={event => setRenderMode(event.target.checked ? 'wireframe' : 'solid')} /><i /></label><label className="toggle-row"><span><CircleHelp size={14} />显示世界坐标轴</span><input type="checkbox" checked={showAxes} onChange={event => setShowAxes(event.target.checked)} /><i /></label>{!previewModel && <label className="toggle-row"><span><Layers3 size={14} />显示 Link 坐标系</span><input type="checkbox" checked={showLinkFrames} onChange={event => setShowLinkFrames(event.target.checked)} /><i /></label>}</div>
        <div className="rail-footer"><div className="tip"><Info size={14} /><p>{previewModel ? '左键或中键旋转，滚轮缩放，右键平移。拖入另一个模型可直接替换。' : '左键或中键旋转，滚轮缩放，右键平移。关节角度请使用右侧滑块调整。'}</p></div><span>v{APP_VERSION} · Nous</span></div>
      </aside>
      <section className="workspace">
        <div className="workspace-head">
          <div className="workspace-title">
            <div className="eyebrow-row"><span className="eyebrow">{previewModel ? 'MODEL PREVIEW' : 'WORKBENCH'}</span>{!previewModel && report && <span className={`workspace-state ${report.ok ? 'ok' : metrics?.errors ? 'bad' : 'warn'}`}>{report.ok ? 'STATIC CHECK PASSED' : 'CHECK ISSUES'}</span>}</div>
            <h1>{previewModel ? previewModel.name : report?.robotName || 'URDF 模型检查工作台'}</h1>
            <p>{previewModel ? `${previewModel.format} 单文件预览 · 显示比例已归一化` : '三维模型与坐标系预览 · Z-UP'}</p>
          </div>
          {previewModel ? <div className="workspace-stats"><div className="stat"><span>MESHES</span><strong>{previewModel.meshes}</strong></div><div className="stat"><span>TRIANGLES</span><strong>{previewModel.triangles.toLocaleString()}</strong></div><div className="stat"><span>X · Y · Z</span><strong>{previewModel.dimensions.map(value => value.toFixed(2)).join(' · ')}</strong></div></div> : metrics ? <div className="workspace-stats"><div className="stat"><span>LINKS</span><strong>{metrics.links}</strong></div><div className="stat"><span>JOINTS</span><strong>{metrics.joints}</strong></div><div className="stat"><span>MASS</span><strong>{Number(metrics.mass || 0).toFixed(3)}<em>kg</em></strong></div></div> : <span className="local-note"><CheckCircle2 size={13} />支持 URDF / ZIP · 单文件预览</span>}
        </div>
        {folderHint > 0 && <div className="package-hint"><Info size={14} /><span>当前只打开了 URDF 单文件，缺少 {folderHint} 个网格引用。请选择包含 <code>meshes/</code> 的包根目录。</span><button className="primary-button" onClick={() => folderInputRef.current?.click()}>选择包根目录</button><button className="settings-back" onClick={() => setFolderHint(0)}>忽略</button></div>}
        {progress > 0 && progress < 100 && <div className="loading-track"><span style={{ width: `${progress}%` }} /></div>}<div className={`viewport-card ${dragActive ? 'drop-active' : ''}`} ref={viewportCardRef} onDragOver={event => { event.preventDefault(); setDragActive(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragActive(false); }} onDrop={handleModelDrop}><RobotViewport urdfText={urdfText} previewObject={previewModel?.object} urdfPath={urdfPath} assetPaths={assetPaths} assetUrls={assetUrls} jointValues={jointValues} renderMode={renderMode} showGrid={showGrid} showAxes={showAxes} resetSignal={resetSignal} fitSignal={fitSignal} onError={handleViewportError} expectedMeshCount={expectedMeshCount} onMeshLoad={handleMeshLoad} onMeshError={handleMeshError} onMeshStatus={handleMeshStatus} showLinkFrames={showLinkFrames} linkFrameVisibility={linkFrameVisibility} theme={theme} highlightedLink={selectedLink} /><div className="viewport-frame" aria-hidden="true" />
          <div className="viewport-topbar">
            {sceneFile ? <div className="viewport-file"><span className="viewport-file-label">{previewModel ? 'SINGLE MODEL' : 'URDF SCENE'}</span><strong title={sceneFile}>{sceneFile}</strong><span className="viewport-file-meta">{sceneMeta}</span></div> : <div className="viewport-file is-empty"><span className="viewport-file-label">SCENE</span><strong>未载入模型</strong><span className="viewport-file-meta">拖入文件或从顶部导入</span></div>}
            <div className="viewport-tools"><select className="render-select" value={renderMode} onChange={event => setRenderMode(event.target.value)} aria-label="模型渲染方式"><option value="solid">实体着色</option><option value="flat">平面着色</option><option value="wireframe">线框模式</option><option value="xray">半透明检查</option></select><button className="tool-button" onClick={() => setResetSignal(value => value + 1)} title="重置视角"><RotateCcw size={14} /><span>重置视角</span></button><button className="tool-button" onClick={toggleFullscreen} title={fullscreen ? '退出全屏' : '模型全屏'}>{fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}<span>{fullscreen ? '退出全屏' : '模型全屏'}</span></button></div>
          </div>
          {hudJoint && <div className="viewport-joint-hud"><span className="hud-cap">{hoverJoint ? 'HOVER JOINT' : 'SELECTED JOINT'}</span><div className="hud-joint-line"><strong>{hudJoint.name}</strong><Badge tone={hudJoint.type === 'fixed' ? 'muted' : 'teal'}>{hudJoint.type}</Badge></div><span className="hud-value">{formatJointValue(hudJoint, jointValues[hudJoint.name] ?? 0)}</span></div>}<div className="axis-widget-caption">{previewModel ? 'STANDALONE MODEL · Z-UP' : report ? 'BASE_LINK · Z-UP' : 'SCENE · Z-UP'}</div>{!urdfText && !previewModel && <div className="viewport-empty"><div className="empty-stage"><div className="empty-orbit"><Box size={30} /></div><span className="eyebrow">NO MODEL LOADED</span><h2>拖入模型，开始检查</h2><p>URDF 压缩包会解析 link / joint 并做静态检查；STL / STEP / OBJ / GLB 直接预览。</p><div className="empty-actions"><button className="primary-button" onClick={loadDemo}><Sparkles size={14} />查看交互演示</button><button className="ghost-button" onClick={() => modelInputRef.current?.click()}><Box size={14} />打开模型文件</button></div><div className="empty-formats"><span>URDF</span><span>ZIP</span><span>XACRO</span><span>STL</span><span>STEP</span><span>OBJ</span><span>GLB</span></div><span className="empty-note"><CheckCircle2 size={12} />本地解析 · 文件不会上传</span></div></div>}{previewStatus && !previewModel && <div className="preview-loading"><RefreshCw className="spin" size={18} /><strong>{previewStatus}</strong><span>STEP 首次解析需要编译 OCCT，可能要几秒</span></div>}{previewError && <div className="preview-error"><strong>模型加载失败</strong><span>{previewError}</span><div><button className="primary-button" onClick={() => modelInputRef.current?.click()}>重新选择</button><button className="ghost-button" onClick={() => setPreviewError('')}>关闭</button></div></div>}{dragActive && <div className="viewport-drop-overlay"><Upload size={22} /><strong>松开以预览模型</strong><span>STL / STEP / OBJ / PLY / GLB / GLTF / DAE / 3MF</span></div>}</div>
      </section>
      <aside className={`right-panel ${!report && !previewModel ? 'is-empty' : ''} ${secondaryPanel === 'ai' ? 'ai-focus' : ''}`} ref={rightPanelRef}>{previewModel ? <PreviewPanel model={previewModel} onReset={() => setResetSignal(value => value + 1)} onChoose={() => modelInputRef.current?.click()} onClose={closePreview} /> : <>
        {sidebarTab === 'joints' && <div className="control-panel">
          <div className="panel-title-row"><SectionHeading icon={SlidersHorizontal} title="关节控制" detail="拖动滑块调整关节状态" />{report && <Badge>{`${report.joints.length} joints`}</Badge>}</div>
          {!report ? <div className="empty-state"><SlidersHorizontal size={24} /><p>导入模型后显示关节</p></div> : report.joints.length === 0 ? <div className="empty-state compact"><SlidersHorizontal size={24} /><p>该模型没有关节</p></div> : <>
            <div className="joint-list">{report.joints.map(joint => <JointRow key={joint.name} joint={joint} value={jointValues[joint.name] ?? 0} selected={selectedJoint === joint.name} onSelect={() => { setSelectedJoint(joint.name); setExpandedLink(''); }} onHover={setHoverJoint} onChange={value => setJointValue(joint.name, value)} />)}</div>
            {currentJoint && <div className="joint-detail">
              <div className="detail-head"><strong>{currentJoint.name}</strong><Badge tone="teal">{currentJoint.type}</Badge></div>
              <div className="detail-grid">
                <div><span>PARENT → CHILD</span><strong>{currentJoint.parent} → {currentJoint.child}</strong></div>
                <div><span>AXIS</span><strong>{currentJoint.axis.map(value => Number(value).toFixed(2)).join(' / ')}</strong></div>
                <div><span>ORIGIN XYZ</span><strong>{currentJoint.origin.map(value => Number(value).toFixed(3)).join(' / ')}</strong></div>
                <div><span>RPY</span><strong>{currentJoint.rpy.map(value => Number(value).toFixed(3)).join(' / ')}</strong></div>
                <div><span>LIMIT</span><strong>{currentJoint.limit ? `${currentJoint.limit.lower ?? '—'} ~ ${currentJoint.limit.upper ?? '—'}` : '无'}</strong></div>
                <div><span>EFFORT / VELOCITY</span><strong>{currentJoint.limit ? `${currentJoint.limit.effort ?? '—'} ${currentJoint.type === 'prismatic' ? 'N' : 'N·m'} · ${currentJoint.limit.velocity ?? '—'} ${currentJoint.type === 'prismatic' ? 'm/s' : 'rad/s'}` : '—'}</strong></div>
              </div>
            </div>}
          </>}
        </div>}
        {sidebarTab === 'links' && <div className="control-panel"><div className="panel-title-row"><SectionHeading icon={Layers3} title="Link 结构" detail="质量、惯性与坐标系" /></div>{!report ? <div className="empty-state"><Layers3 size={24} /><p>导入模型后显示 Link</p></div> : <><div className={`link-frame-control ${framePanelOpen ? 'open' : ''}`}><div className="frame-control-head"><div><strong>Link 坐标系</strong><small>{framePanelOpen ? '红 X · 绿 Y · 蓝 Z' : '已收起 · 点击展开'}</small></div><div className="frame-control-actions"><button type="button" onClick={() => setFramePanelOpen(value => !value)} aria-expanded={framePanelOpen}>{framePanelOpen ? '收起' : '展开'}</button>{framePanelOpen && <><button onClick={() => { setShowLinkFrames(true); setAllLinkFrames(true); }}>全选</button><button onClick={() => { setShowLinkFrames(false); setAllLinkFrames(false); }}>隐藏</button></>}</div></div>{framePanelOpen && <div className="frame-list">{report.links.filter(link => !['base_link', 'baseLink', 'BaseLink'].includes(link.name)).map(link => <label className="frame-row" key={`frame-${link.name}`}><input type="checkbox" checked={showLinkFrames && linkFrameVisibility[link.name] !== false} onChange={event => { setShowLinkFrames(true); setLinkFrame(link.name, event.target.checked); }} /><span>{link.name}</span></label>)}</div>}</div><div className="link-list">{report.links.map(link => <details open={expandedLink === link.name} className={`link-card ${selectedLink === link.name ? 'highlighted' : ''}`} key={link.name}><summary onClick={event => { event.preventDefault(); const next = expandedLink === link.name ? '' : link.name; setExpandedLink(next); if (next) { const incoming = report.joints.find(joint => joint.child === link.name); if (incoming) setSelectedJoint(incoming.name); } }}><span><Box size={14} />{link.name}</span><b>{link.mass?.toFixed(4) ?? '—'} kg</b><ChevronDown size={14} /></summary><div className="link-detail"><div><span>INERTIAL</span><strong>{link.inertial ? '已配置' : '缺失'}</strong></div><div><span>VISUAL</span><strong>{link.visual ? '已配置' : '缺失'}</strong></div><div><span>COLLISION</span><strong>{link.collision ? '已配置' : '缺失'}</strong></div><div><span>MESH</span><strong title={link.meshes.join('\n')}>{link.meshes.length ? (link.meshes.length > 1 ? `${link.meshes.length} meshes` : link.meshes[0]) : 'primitive / none'}</strong></div><div><span>GEOMETRY</span><strong title={link.visualGeometryDetail || ''}>{link.visualGeometryDetail || '—'}</strong></div><div><span>INERTIAL ORIGIN</span><strong>{link.inertial ? link.inertialOrigin.map(value => Number(value).toFixed(3)).join(' / ') : '—'}</strong></div></div>{link.inertia && <div className="link-inertia"><span>INERTIA TENSOR</span><code>{['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'].map(key => `${key}=${link.inertia[key] ?? '—'}`).join('  ')}</code></div>}<LinkEditor link={link} incoming={report.joints.find(joint => joint.child === link.name)} mass={massDrafts[link.name]} scaleInertia={massScaleInertia[link.name] !== false} jointDraft={jointDrafts[report.joints.find(joint => joint.child === link.name)?.name]} onMassChange={value => setMassDraft(link.name, value)} onScaleChange={value => setMassScale(link.name, value)} onApplyAll={() => applyLinkEdits(link, report.joints.find(joint => joint.child === link.name))} onFlipLink={() => flipLinkFrame(link)} onJointChange={changes => { const incoming = report.joints.find(joint => joint.child === link.name); if (incoming) updateJointDraft(incoming.name, changes); }} /></details>)}</div></>}</div>}
        {sidebarTab === 'raw' && <div className="control-panel raw-panel"><div className="panel-title-row"><SectionHeading icon={FileCode2} title="URDF 源码" detail="当前选中的描述文件" /><Badge>{urdfText ? `${urdfText.length} chars` : 'EMPTY'}</Badge></div><pre>{urdfText || '导入模型后显示源码。'}</pre></div>}
        {secondaryPanel === 'ai' ? <AiPanel report={report} provider={apiProvider} apiKey={apiKey} apiModel={apiModel} apiReasoningEffort={apiReasoningEffort} apiBaseUrl={apiBaseUrl} onOpenSettings={() => { setSettingsSection('assistant'); setShowSettings(true); }} onApplyTablePlan={applyTablePlan} onClose={() => setSecondaryPanel('diagnostics')} /> : <button className="collapsed-panel-bar" onClick={() => setSecondaryPanel('ai')}><span><Bot size={15} />AI 助手</span><small>URDF 解释与报告</small><ChevronDown size={15} /></button>}
</>}
      </aside>
    </main>
    {notice && <div className="notice-toast" role="status"><Info size={15} /><span>{notice}</span><button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={13} /></button></div>}
    <footer className="statusbar"><span className="status-group"><span className={`status-dot ${statusTone}`} />{previewModel ? 'PREVIEW' : report ? 'READY' : 'STANDBY'}<span className="status-muted">{previewModel ? '单文件模型预览' : report ? '静态检查已加载' : '等待模型'}</span></span><span className="status-group">{previewModel ? `${previewModel.meshes} mesh / ${previewModel.triangles} tris` : report ? `${report.links.length} links / ${report.joints.length} joints` : 'LOCAL WORKBENCH'}</span><span className="status-group">{workspace ? `${workspace.files.size} ${workspace.files.size === 1 ? 'file' : 'files'} scanned` : previewModel ? 'Standalone model' : 'No workspace loaded'}</span></footer>
    {showDiagnostics && <DiagnosticsModal report={report} meshStatus={meshStatus} onRun={() => report && setReport(parseUrdf(urdfText, assetPaths, urdfPath))} onClose={() => setShowDiagnostics(false)} />}
  </div>
  </>;
}
