import { useSelectionMotion } from './useSelectionMotion';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Box, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, CircleDot, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { defaultJointRange, formatJointValue } from '../lib/urdf';

export function PaneDivider({ side, targetId, label }) {
  const dividerRef = useRef(null);
  const dragRef = useRef(null);
  const direction = side === 'left' ? 1 : -1;
  const property = '--wb-' + side + '-width';
  const storageKey = 'urdf-inspector-pane-' + side;

  useEffect(() => {
    const divider = dividerRef.current;
    const grid = divider.parentElement;
    const pane = document.getElementById(targetId);
    if (!pane) return undefined;
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(saved) && saved > 0) grid.style.setProperty(property, saved + 'px');
    } catch {
      // 本地 HTML 在少数浏览器配置中无法写入存储，拖动仍在本次会话生效。
    }
    const observer = new ResizeObserver(() => {
      const { min, max } = paneLimits(grid, side);
      divider.setAttribute('aria-valuemin', String(min));
      divider.setAttribute('aria-valuemax', String(max));
      divider.setAttribute('aria-valuenow', String(Math.round(pane.getBoundingClientRect().width)));
    });
    observer.observe(pane);
    return () => {
      observer.disconnect();
      delete grid.dataset.resizing;
    };
  }, [property, side, storageKey, targetId]);

  // 只改布局变量。拖动时 ResizeObserver 负责刷新画布，不重算机器人模型。
  function resize(grid, requestedWidth) {
    const { min, max } = paneLimits(grid, side);
    const width = Math.round(Math.min(max, Math.max(min, requestedWidth)));
    grid.style.setProperty(property, width + 'px');
    return width;
  }

  function save(width) {
    try { localStorage.setItem(storageKey, String(width)); } catch { /* storage can be unavailable */ }
  }

  function onPointerDown(event) {
    if (!event.isPrimary || event.button !== 0) return;
    const divider = event.currentTarget;
    const pane = document.getElementById(targetId);
    if (!pane) return;
    divider.setPointerCapture(event.pointerId);
    divider.focus({ preventScroll: true });
    dragRef.current = { pointerId: event.pointerId, start: event.clientX, width: pane.getBoundingClientRect().width };
    divider.parentElement.dataset.resizing = side;
  }

  function onPointerMove(event) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.current = resize(event.currentTarget.parentElement, drag.width + (event.clientX - drag.start) * direction);
  }

  function onDragEnd(event) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.current !== undefined) save(drag.current);
    dragRef.current = null;
    delete event.currentTarget.parentElement.dataset.resizing;
  }

  function onKeyDown(event) {
    const grid = event.currentTarget.parentElement;
    const pane = document.getElementById(targetId);
    if (!pane) return;
    const step = event.shiftKey ? 40 : 16;
    const width = pane.getBoundingClientRect().width;
    const { min, max } = paneLimits(grid, side);
    const next = {
      ArrowLeft: width - step * direction,
      ArrowRight: width + step * direction,
      Home: min,
      End: max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    save(resize(grid, next));
  }

  return <div
    ref={dividerRef}
    className={'inspection-divider inspection-divider-' + side}
    tabIndex={0}
    role="separator"
    aria-label={label}
    aria-orientation="vertical"
    aria-controls={targetId}
    title={label}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onLostPointerCapture={onDragEnd}
    onKeyDown={onKeyDown}
  />;
}

function paneLimits(grid, side) {
  const css = getComputedStyle(grid);
  const minimum = Number.parseFloat(css.getPropertyValue('--wb-' + side + '-min'));
  const maximum = Number.parseFloat(css.getPropertyValue('--wb-' + side + '-max'));
  const percentage = Number.parseFloat(css.getPropertyValue('--wb-' + side + '-percent'));
  return { min: minimum, max: Math.max(minimum, Math.floor(Math.min(maximum, grid.clientWidth * percentage / 100))) };
}

function buildTree(links, joints, folded) {
  const children = new Map();
  const incoming = new Set();
  const names = new Set(links.map(link => link.name));
  const detached = [];
  for (const [index, joint] of joints.entries()) {
    const edge = { joint, index };
    if (!names.has(joint.parent) || !names.has(joint.child)) {
      detached.push({ ...edge, depth: 0 });
      continue;
    }
    if (!children.has(joint.parent)) children.set(joint.parent, []);
    children.get(joint.parent).push(edge);
    incoming.add(joint.child);
  }
  const roots = links.filter(link => !incoming.has(link.name)).map(link => link.name);
  const rows = [];
  const reachableJoints = new Set();
  const seen = new Set();

  function visit(root, connected) {
    const stack = [{ name: root, depth: 0, hidden: false }];
    while (stack.length) {
      const { name, edge, depth, hidden } = stack.pop();
      // 关节是树的一条边。环或多个父关节仍可检查，每个 Link 只展开一次。
      if (edge) {
        if (!hidden) rows.push({ ...edge, depth });
        if (connected && !seen.has(name)) reachableJoints.add(edge.joint.name);
      }
      if (seen.has(name)) continue;
      seen.add(name);
      const descendants = children.get(name) || [];
      if (!hidden) rows.push({ name, depth, branch: descendants.length > 0 });
      for (let index = descendants.length - 1; index >= 0; index--) {
        const descendant = descendants[index];
        stack.push({
          name: descendant.joint.child,
          edge: descendant,
          depth: depth + 1,
          hidden: hidden || folded.has(name),
        });
      }
    }
  }

  for (const root of roots) visit(root, true);
  for (const name of names) visit(name, false);
  // 端点缺失的关节仍可选中，便于从结构树定位有效性问题。
  return { rows: rows.concat(detached), reachableJoints };
}

// 树和检查器共用中间省略，保留 URDF 命名中区分左右、级数的末尾字符。
export function StructureName({ name }) {
  const characters = Array.from(name);
  if (characters.length <= 15) return <span className="structure-name">{name}</span>;
  return <span className="structure-name">
    <span className="structure-name-prefix">{characters.slice(0, -11).join('')}</span>
    <span className="structure-name-tail">{characters.slice(-11).join('')}</span>
  </span>;
}

export function SceneTree({ report, selectedLink, selectedJoint, isolatedJoint, onLink, onJoint, onIsolateJoint }) {
  const listRef = useSelectionMotion('.structure-row.is-selected', selectedJoint ? 'joint:' + selectedJoint : 'link:' + selectedLink);
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState(() => new Set());
  const [contextMenu, setContextMenu] = useState(null);
  const menuRef = useRef(null);
  const filter = query.trim().toLocaleLowerCase();
  const matches = value => value.toLocaleLowerCase().includes(filter);
  const { rows, reachableJoints } = useMemo(() => buildTree(report.links, report.joints, filter ? new Set() : folded), [report.links, report.joints, filter, folded]);
  const visibleRows = rows.filter(row => row.joint
    ? [row.joint.name, row.joint.parent, row.joint.child].some(matches)
    : matches(row.name));
  const jointsByChild = useMemo(() => {
    const incoming = new Map();
    for (const joint of report.joints) {
      if (joint.name && reachableJoints.has(joint.name) && !incoming.has(joint.child)) {
        incoming.set(joint.child, joint.name);
      }
    }
    return incoming;
  }, [reachableJoints, report.joints]);

  useLayoutEffect(() => {
    if (!contextMenu) return undefined;
    const menu = menuRef.current;
    // 靠近窗口边缘时将菜单移回可见区域，键盘打开时也用同样的定位逻辑。
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(contextMenu.x, window.innerWidth - width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(contextMenu.y, window.innerHeight - height - 4)) + 'px';
    menu.querySelector('button').focus({ preventScroll: true });
    const dismiss = event => {
      if (!menu.contains(event.target)) setContextMenu(null);
    };
    const close = () => setContextMenu(null);
    const closeOnAnchorScroll = event => {
      // 只有菜单锚点移动时才关闭，属性和助手各自的滚动不会打断树操作。
      if (event.target === document || event.target.contains?.(contextMenu.trigger)) close();
    };
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', closeOnAnchorScroll, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', closeOnAnchorScroll, true);
    };
  }, [contextMenu]);

  function menuProps(name) {
    if (!name) return {};
    return {
      'aria-haspopup': 'menu',
      onContextMenu: event => {
        event.preventDefault();
        const trigger = event.currentTarget;
        const rect = trigger.getBoundingClientRect();
        const fromKeyboard = event.clientX === 0 && event.clientY === 0;
        setContextMenu({
          name, trigger,
          x: fromKeyboard ? rect.left : event.clientX,
          y: fromKeyboard ? rect.bottom : event.clientY,
        });
      },
      onKeyDown: event => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        const trigger = event.currentTarget;
        const rect = trigger.getBoundingClientRect();
        setContextMenu({ name, trigger, x: rect.left, y: rect.bottom });
      },
    };
  }

  function closeContextMenu() {
    setContextMenu(null);
    contextMenu.trigger.focus({ preventScroll: true });
  }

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
      <label className="structure-search">
        <Search size={15} />
        <input aria-label="查找 Link 或关节" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="查找 Link 或关节" />
      </label>
    </div>
    <div ref={listRef} className="structure-list" aria-label="Link 和关节">
      {visibleRows.length === 0 && <p className="structure-empty">{filter ? '没有找到匹配的对象' : '当前模型没有对象'}</p>}
      {visibleRows.map(row => {
        const depth = { '--tree-depth': filter ? 0 : Math.min(row.depth, 7) };
        if (row.joint) {
          const { joint } = row;
          const active = Boolean(selectedJoint) && selectedJoint === joint.name;
          return (
            <div className={'structure-row joint-row' + (active ? ' is-selected' : '')} key={'joint-' + row.index} style={depth}>
              <span className="tree-disclosure" aria-hidden="true" />
              <button className="structure-object" type="button" aria-pressed={active} onClick={() => onJoint(joint.name)} title={joint.name}
                {...menuProps(reachableJoints.has(joint.name) ? joint.name : '')}>
                <SlidersHorizontal size={14} /><StructureName name={joint.name || '未命名关节'} />
              </button>
            </div>
          );
        }
        const active = Boolean(selectedLink) && selectedLink === row.name;
        return (
          <div className={'structure-row link-row' + (active ? ' is-selected' : '')} key={'link-' + row.name} style={depth}>
            {row.branch && !filter ? (
              <button type="button" className="tree-disclosure" aria-label={(folded.has(row.name) ? '展开 ' : '折叠 ') + row.name} aria-expanded={!folded.has(row.name)} onClick={() => toggle(row.name)}>
                {folded.has(row.name) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </button>
            ) : <span className="tree-disclosure" aria-hidden="true" />}
            <button className="structure-object" type="button" aria-pressed={active} onClick={() => onLink(row.name)} title={row.name}
              {...menuProps(jointsByChild.get(row.name))}>
              <Box size={15} /><StructureName name={row.name || '未命名 Link'} />
            </button>
          </div>
        );
      })}
    </div>
    {contextMenu && <div
      className="inspection-menu inspection-tree-menu"
      role="menu"
      aria-label="关节显示"
      ref={menuRef}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setContextMenu(null); }}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        closeContextMenu();
      }}
    >
      <button type="button" role="menuitem" onClick={() => {
        closeContextMenu();
        onIsolateJoint(contextMenu.name);
      }}>{contextMenu.name === isolatedJoint ? '显示全部' : '孤立显示'}</button>
    </div>}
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
      {/* 每个滑条显示其物理量，关节名和负载由运动页提供。 */}
      <h3>{caption}</h3>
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
