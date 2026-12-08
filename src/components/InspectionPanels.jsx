import { useMemo, useState } from 'react';
import { ArrowUpRight, Box, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, CircleDot, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { defaultJointRange, formatJointValue } from '../lib/urdf';

function buildTree(links, joints, folded) {
  const children = new Map();
  const incoming = new Set();
  const names = new Set(links.map(link => link.name));
  for (const joint of joints) {
    if (!names.has(joint.parent) || !names.has(joint.child)) continue;
    if (!children.has(joint.parent)) children.set(joint.parent, []);
    children.get(joint.parent).push(joint.child);
    incoming.add(joint.child);
  }
  const roots = links.filter(link => !incoming.has(link.name)).map(link => link.name);
  const rows = [];
  const seen = new Set();

  function visit(root) {
    const stack = [{ name: root, depth: 0, hidden: false }];
    while (stack.length) {
      const { name, depth, hidden } = stack.pop();
      if (seen.has(name)) continue;
      seen.add(name);
      const descendants = children.get(name) || [];
      if (!hidden) rows.push({ name, depth, branch: descendants.length > 0 });
      for (let index = descendants.length - 1; index >= 0; index--) {
        stack.push({ name: descendants[index], depth: depth + 1, hidden: hidden || folded.has(name) });
      }
    }
  }

  for (const root of roots) visit(root);
  for (const name of names) visit(name);
  return rows;
}

function StructureName({ name }) {
  const characters = Array.from(name);
  if (characters.length <= 15) return <span className="structure-name">{name}</span>;
  return <span className="structure-name">
    <span className="structure-name-prefix">{characters.slice(0, -11).join('')}</span>
    <span className="structure-name-tail">{characters.slice(-11).join('')}</span>
  </span>;
}

export function SceneTree({ report, selectedLink, selectedJoint, onLink, onJoint }) {
  const [mode, setMode] = useState('links');
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState(() => new Set());
  const filter = query.trim().toLocaleLowerCase();
  const matches = value => value.toLocaleLowerCase().includes(filter);
  const rows = useMemo(() => buildTree(report.links, report.joints, filter ? new Set() : folded), [report.links, report.joints, filter, folded]);
  const links = rows.filter(row => matches(row.name));
  const joints = report.joints.filter(joint => [joint.name, joint.parent, joint.child].some(matches));
  const visible = mode === 'links' ? links.length : joints.length;

  function toggle(name) {
    setFolded(previous => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  return <>
    <div className="structure-heading">
      <h2>模型结构</h2>
      <div className="inspection-segment" aria-label="结构显示">
        <button type="button" aria-pressed={mode === 'links'} onClick={() => setMode('links')}>Link <span>{report.links.length}</span></button>
        <button type="button" aria-pressed={mode === 'joints'} onClick={() => setMode('joints')}>关节 <span>{report.joints.length}</span></button>
      </div>
      <label className="structure-search">
        <Search size={15} />
        <input aria-label="查找 Link 或关节" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={mode === 'links' ? '查找 Link' : '查找关节'} />
      </label>
    </div>
    <div className="structure-list" aria-label={mode === 'links' ? 'Link 结构' : '关节列表'}>
      {visible === 0 && <p className="structure-empty">{filter ? '没有找到匹配的对象' : '当前模型没有此类对象'}</p>}
      {mode === 'links' ? links.map(row => (
        <div className={'structure-row' + (selectedLink === row.name ? ' is-selected' : '')} key={row.name} style={{ '--tree-depth': filter ? 0 : Math.min(row.depth, 7) }}>
          {row.branch && !filter ? (
            <button type="button" className="tree-disclosure" aria-label={(folded.has(row.name) ? '展开 ' : '折叠 ') + row.name} aria-expanded={!folded.has(row.name)} onClick={() => toggle(row.name)}>
              {folded.has(row.name) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : <span className="tree-disclosure" aria-hidden="true" />}
          <button className="structure-object" type="button" aria-pressed={selectedLink === row.name} onClick={() => onLink(row.name)} title={row.name}>
            <Box size={15} /><StructureName name={row.name || '未命名 Link'} />
          </button>
        </div>
      )) : joints.map((joint, index) => (
        <div className={'structure-row joint-row' + (selectedJoint === joint.name ? ' is-selected' : '')} key={joint.name + index}>
          <button className="structure-object" type="button" aria-pressed={selectedJoint === joint.name} onClick={() => onJoint(joint.name)} title={joint.name}>
            <SlidersHorizontal size={15} /><StructureName name={joint.name || '未命名关节'} /><small>{joint.type}</small>
          </button>
        </div>
      ))}
    </div>
  </>;
}

export function JointMotion({ joint, value, onChange }) {
  const [min, max] = defaultJointRange(joint);
  const [text, setText] = useState(null);
  const linear = joint.type === 'prismatic';
  const factor = linear ? 1 : 180 / Math.PI;
  const clamp = number => Math.min(max, Math.max(min, number));
  const caption = linear ? '位移' : '角度';
  const unit = linear ? 'm' : '°';

  function commit() {
    if (text?.trim() && Number.isFinite(Number(text))) onChange(clamp(Number(text) / factor));
    setText(null);
  }

  if (!['continuous', 'revolute', 'prismatic'].includes(joint.type)) return null;
  return <section className="inspection-motion">
    <div className="inspection-section-head">
      <h3>运动预览</h3>
      {/* 将当前值和回零排在一起。较窄的属性栏允许工具随标题换行。 */}
      <div className="inspection-motion-input">
        <label>
          <input type="number" aria-label={caption + ' ' + unit} step={linear ? '0.001' : '0.1'} value={text ?? Number((value * factor).toFixed(linear ? 4 : 2))} onChange={event => setText(event.target.value)} onBlur={commit} onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }} />
          <span>{unit}</span>
        </label>
        <button type="button" className="inspection-text-button" onClick={() => { setText(null); onChange(clamp(0)); }}><RotateCcw size={14} /> 回零</button>
      </div>
    </div>
    {/* 可见的当前值由数字输入提供。滑块同时向读屏提供带单位的值。 */}
    <input className="inspection-range" type="range" aria-valuetext={formatJointValue(joint, clamp(value))} style={{ '--motion-progress': ((max > min ? (clamp(value) - min) / (max - min) : 0) * 100) + '%' }} aria-label={joint.name + ' ' + caption} min={min} max={max} step={linear ? 0.001 : 0.01} value={clamp(value)} onChange={event => { setText(null); onChange(Number(event.target.value)); }} />
    <div className="inspection-motion-range"><span>{formatJointValue(joint, min)}</span><span>{formatJointValue(joint, max)}</span></div>
  </section>;
}

export function DiagnosticPanel({ report, meshStatus, onRun, resolveTarget, onLocate }) {
  const [filter, setFilter] = useState('all');
  const errors = report.issues.filter(issue => issue.severity === 'error');
  const warnings = report.issues.filter(issue => issue.severity === 'warning');
  const issues = filter === 'error' ? errors : filter === 'warning' ? warnings : [...errors, ...warnings];
  const summary = errors.length ? '需要修复' : meshStatus?.pending ? '正在加载网格' : warnings.length ? '可以查看，有警告' : '检查通过';

  return <section className="inspection-diagnostics" aria-label="诊断结果">
    <div className="diagnostic-heading">
      <div><h2>诊断结果</h2><p>{summary}</p></div>
      <button type="button" className="inspection-icon" aria-label="重新检查" title="重新检查" onClick={onRun}><RotateCcw size={16} /></button>
    </div>
    <div className="diagnostic-filters" aria-label="筛选诊断">
      <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>全部 <b>{errors.length + warnings.length}</b></button>
      <button type="button" className="diagnostic-error" aria-pressed={filter === 'error'} onClick={() => setFilter('error')}>错误 <b>{errors.length}</b></button>
      <button type="button" className="diagnostic-warning" aria-pressed={filter === 'warning'} onClick={() => setFilter('warning')}>警告 <b>{warnings.length}</b></button>
    </div>
    {meshStatus?.expected > 0 && <p className="diagnostic-mesh-status"><Box size={15} /> 网格 <b>{meshStatus.loaded}/{meshStatus.expected}</b>{meshStatus.failed > 0 && <span> · {meshStatus.failed} 个失败</span>}</p>}
    {issues.length === 0 && <p className="diagnostic-clear"><CheckCircle2 size={18} />{filter === 'all' ? '当前没有诊断项' : filter === 'error' ? '没有错误' : '没有警告'}</p>}
    <ul className="diagnostic-items">
      {issues.map((issue, index) => {
        const target = resolveTarget(issue);
        const isError = issue.severity === 'error';
        const Icon = isError ? CircleAlert : CircleDot;
        const content = <>
          <Icon size={16} />
          <span className="diagnostic-item-copy">
            <span className="diagnostic-item-title">{target?.name || (isError ? '模型错误' : '配置提醒')}</span>
            <span className="diagnostic-item-message">{issue.message}</span>
            <code>{issue.code.split(':')[0]}</code>
          </span>
          {target && <ArrowUpRight className="diagnostic-locate-icon" size={15} aria-hidden="true" />}
        </>;
        return <li key={issue.code + index} className={isError ? 'diagnostic-error' : 'diagnostic-warning'}>
          {target ? <button className="diagnostic-item" type="button" onClick={() => onLocate(target)} title={'定位 ' + target.name}>{content}</button> : <div className="diagnostic-item">{content}</div>}
        </li>;
      })}
    </ul>
  </section>;
}
