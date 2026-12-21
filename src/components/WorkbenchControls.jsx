import { useSelectionMotion } from './useSelectionMotion';
import { Activity } from 'lucide-react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  CircleAlert,
  CircleDot,
  FileBox,
  FileCode2,
  FolderOpen,
  Folders,
  MessageSquare,
  Scan,
  SlidersHorizontal,
  TriangleAlert,
  Mouse,
  Orbit,
  LoaderCircle,
} from 'lucide-react';
import { StructureName } from './InspectionPanels';

// 缩略图沿用当前主题，明确区分工具栏位置和检查器导航方向。
const layouts = [
  ['precision', '精密工作台', '固定三栏，顶部切换属性与诊断'],
  ['immersive', '沉浸视窗', '半透明侧栏，右侧纵向切换工具'],
];

// 以静态矢量图预览模型和两侧面板，避免为设置页再创建两个 WebGL 场景。
function ArmPreview() {
  return <svg viewBox="0 0 146 108" fill="none" strokeLinejoin="round" strokeLinecap="round">
    <g stroke="currentColor" strokeWidth=".65" opacity=".18">
      {[-3,-2,-1,0,1,2,3].map(i => <g key={i} transform={'translate(' + (i * 17) + ' 0)'}>
        <path d="M16 76l85 32M12 108l85-32" />
      </g>)}
    </g>
    <ellipse cx="62" cy="94" rx="28" ry="5" fill="currentColor" opacity=".12" />
    <path d="M41 85q19-7 38 0v8q-19 7-38 0Z" fill="var(--wb-muted)" />
    <path d="M44 86l6-14h20l6 14q-16 7-32 0Z" fill="#9ca9ad" />
    <path d="M51 76h18v8q-9 3-18 0Z" fill="#cdd5d5" />
    <g stroke="#667578" strokeWidth="19">
      <path d="M60 72L41 35l58 12" />
      <path d="M60 72L41 35l58 12" stroke="#c3cccd" strokeWidth="16" />
      <path d="M55 70L37 32l63 12" stroke="#e1e6e5" strokeWidth="5" />
    </g>
    <path d="M43 35l54 11" stroke="#0f977d" strokeWidth="13" />
    <path d="M44 31l53 11" stroke="#55c4a8" strokeWidth="4" />
    <path d="M99 46l14 15" stroke="#aebabb" strokeWidth="11" />
    <path d="M112 62l9-7M114 61l4 9 5 2m-4-16 8 4 2 5" stroke="var(--wb-muted)" strokeWidth="4" />
    {[[60,72,12],[41,35,12],[99,46,9]].map(([x,y,r]) => <g key={x}>
      <circle cx={x} cy={y} r={r} fill="#e4e9ea" stroke="#8b969b" />
      <circle cx={x} cy={y} r={r*.67} fill="#627174" />
      <circle cx={x} cy={y} r={r*.46} fill="#a8b6b8" />
    </g>)}
  </svg>;
}

export function LayoutChoices({ value, onChange }) {
  return (
    <fieldset className="layout-choices">
      <legend>工作台布局</legend>
      <div className="layout-options" data-selected={value}>
        {layouts.map(([id, name, hint]) => (
          <button key={id} type="button" data-choice={id} aria-pressed={id === value} onClick={() => onChange(id)}>
            <span className="layout-sample" aria-hidden="true">
              <i className="sample-tree" />
              <i className="sample-tools" />
              <ArmPreview />
              <i className="sample-inspector" />
            </span>
            <strong>
              {name}
              <span className="layout-check"><Check size={12} strokeWidth={2.5} /></span>
            </strong>
            <small>{hint}</small>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

// 两段连接的连杆构成 U 形负空间，标记和结构树沿用同一种等轴测角度。
export function BrandMark() {
  return (
    <svg className="inspection-mark" viewBox="0 0 34 36" fill="currentColor" aria-hidden="true">
      <path d="M1 9.6 7.6 5.8v15.4L17 26.6l9.4-5.4V5.8L33 9.6v15.6l-16 9.2-16-9.2Z" />
      <path opacity=".7" d="m10.3 4.3 6.7-3.8 6.7 3.8v7.6L17 15.8l-6.7-3.9Z" />
      <path d="m10.3 14.7 6.7 3.9 6.7-3.9v5L17 23.6l-6.7-3.9Z" />
    </svg>
  );
}

// 启动页共用文件入口和可交互的展品，切换布局无需重建三维视窗。
export function Welcome({ layout, onOpen, onFolder, onDemo }) {
  const immersive = layout === 'immersive';
  return (
    <div className="inspection-welcome viewport-empty">
      <div className="inspection-welcome-content">
        <h1>
          {immersive ? (
            '开始检查'
          ) : (
            <>
              URDF
              <br />
              Inspector
            </>
          )}
        </h1>
        <p>拖入 URDF、ZIP 或三维模型</p>
        <div className="file-buttons">
          <button className="welcome-open" onClick={onOpen}>
            <FolderOpen size={18} />
            打开文件
          </button>
          <button className="welcome-folder" onClick={onFolder}>
            <Folders size={18} />
            打开文件夹
          </button>
          <button className="welcome-demo" onClick={onDemo}>
            <Box size={17} />
            试用三轴机械臂
            <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
      <span className="start-hint">
        <Orbit size={16} />
        拖动旋转 <Mouse size={15} />
        滚轮缩放
      </span>
    </div>
  );
}

// 单文件优先显示模型名；同名 ZIP 只附扩展名，多个描述文件直接在标题区切换。
export function ModelTitle({ name, file, path, paths, onChoose }) {
  const extension = file?.replace(/\.[^.]+$/, '') === name ? file.slice(name.length) : '';
  return (
    <div className="workspace-head file-title">
      <FileBox size={17} />
      <h1 title={name}>{name}</h1>
      {paths?.length > 1 ? (
        <select
          value={path}
          onChange={(event) => onChoose(event.target.value)}
          title={path}
          aria-label="当前 URDF 文件"
        >
          {paths.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      ) : extension ? (
        <small title={path || file}>{extension}</small>
      ) : (
        file && file !== name && <span title={path || file}>{file}</span>
      )}
    </div>
  );
}

export function ModelStats({ metrics, preview }) {
  if (preview) return <div className="file-stats">{preview.format}</div>;
  if (!metrics) return null;
  return (
    <div className="file-stats">
      <span>
        <b>{metrics.links}</b> Link
      </span>
      <span>
        <b>{metrics.joints}</b> 关节
      </span>
      <span>
        <b>{Number(metrics.mass || 0).toFixed(3)}</b> kg
      </span>
    </div>
  );
}

// 底栏给出各等级的实际数量，点击任一统计都进入诊断页。
export function DiagnosticStatus({ metrics, pending, active, onOpen }) {
  const { errors, warnings } = metrics;
  return (
    <button
      type="button"
      className="diagnostics-trigger"
      onClick={onOpen}
      aria-pressed={active}
      title="打开诊断结果"
    >
      {errors > 0 && (
        <span className="errors">
          <CircleAlert size={14} />
          {errors} 个错误
        </span>
      )}
      {warnings > 0 && (
        <span>
          <TriangleAlert size={14} />
          {warnings} 个警告
        </span>
      )}
      {pending > 0 && (
        <span>
          <LoaderCircle className="spin" size={14} />
          正在加载网格
        </span>
      )}
      {!pending && !errors && !warnings && (
        <span>
          <Check size={14} />
          检查通过
        </span>
      )}
    </button>
  );
}

const views = [
  ['properties', '属性', SlidersHorizontal],
  ['motion', '运动', Activity],
  ['diagnostics', '诊断', TriangleAlert],
  ['source', '源码', FileCode2],
  ['assistant', '助手', MessageSquare],
];

// 同一组按钮在常驻布局横排，在悬浮布局沿右侧纵排。
export function InspectorTabs({ view, onChange, metrics }) {
  const tabsRef = useSelectionMotion('button[aria-pressed="true"]', view);
  const severity = metrics.errors ? 'error' : metrics.warnings ? 'warning' : '';
  return (
    <div ref={tabsRef} className="inspection-tabs" role="group" aria-label="检查器视图">
      {views.map(([id, name, Icon]) => (
        <button
          type="button"
          key={id}
          className={id === 'assistant' ? 'assistant-tab' : ''}
          aria-pressed={view === id}
          onClick={() => onChange(id)}
          title={name}
        >
          <Icon size={15} />
          <span>{name}</span>
          {id === 'diagnostics' && severity && <i className={severity} />}
        </button>
      ))}
    </div>
  );
}

// 在对象标题处直接给出关节和两端 Link。导航与模型选中逻辑共用一个入口。
export function SelectionHeading({
  link, links, joint, parent, onJoint, onLink, headingRef, onIsolate, isolated, canIsolate,
}) {
  // 缺失的端点仍要显示名称以便核对诊断，但不能跳转到不存在的对象。
  const hasParent = joint && links.some(item => item.name === joint.parent);
  const hasChild = joint && links.some(item => item.name === joint.child);
  const Icon = joint ? CircleDot : Box;
  const name = joint?.name || link?.name || '未命名';
  return (
    <div className="selection" data-joint={!!joint}>
      <div className="selection-title" data-long={name.length > 15}>
        <Icon size={21} />
        <h2 ref={headingRef} tabIndex={-1} title={name}>
          <StructureName name={name} />
        </h2>
        <small>{joint ? '关节' : 'Link'}</small>
        {joint && canIsolate && hasParent && hasChild && (
          <button
            className="inspection-icon"
            aria-label={isolated ? '显示全部' : '孤立关节'}
            title={isolated ? '显示全部' : '孤立关节'}
            onClick={() => onIsolate(joint.name)}
            aria-pressed={isolated}
          >
            <Scan size={16} />
          </button>
        )}
      </div>
      {joint ? (
        <div className="connection endpoints">
          <button
            disabled={!hasParent}
            onClick={() => onLink(joint.parent, true)}
            title={'查看父 Link ' + joint.parent}
          >
            <Box size={14} />
            <span>{joint.parent || '缺少父 Link'}</span>
          </button>
          <ArrowRight size={15} />
          <button
            disabled={!hasChild}
            onClick={() => onLink(joint.child, true)}
            title={'查看子 Link ' + joint.child}
          >
            <Box size={14} />
            <span>{joint.child || '缺少子 Link'}</span>
          </button>
        </div>
      ) : (
        parent && (
          <div className="connection">
            <span>父关节</span>
            <button
              className="inspection-related"
              onClick={() => onJoint(parent.name, true)}
              title={'查看父关节 ' + parent.name}
            >
              <span>{parent.name}</span>
              <ChevronRight size={14} />
            </button>
          </div>
        )
      )}
    </div>
  );
}

// 固定五个图标的位置，把当前模式名放在独立槽位中，避免点击后相邻按钮移位。
function Cube({ mode }) {
  const bounds = 'M11 1.6 20 6.6V16L11 21 2 16V6.6Z';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 22 23"
      width="18"
      height="18"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.45"
      strokeLinejoin="round"
    >
      <path
        d={bounds}
        fill="currentColor"
        fillOpacity={{ solid: 0.9, edges: 0.15, flat: 0.15, wireframe: 0, xray: 0.18 }[mode]}
      />
      {mode === 'flat' && <path fill="currentColor" stroke="none" d="m11 11.8 9-5.2V16l-9 5Z" />}
      {(mode === 'wireframe' || mode === 'xray') && (
        <path strokeDasharray={mode === 'xray' ? '2 2' : undefined} d="M11 1.6V11L2 16m9-5 9 5" />
      )}
      {mode === 'wireframe' && <path strokeWidth=".9" d="m2 6.6 9 14.4L20 6.6H2" />}
      <path stroke={mode === 'solid' ? 'var(--tool-face)' : 'currentColor'} d="m2 6.6 9 5.2 9-5.2m-9 5.2V21" />
    </svg>
  );
}

export function RenderModes({ modes, value, onChange, expanded = false }) {
  const selected = modes.find(([id]) => id === value);
  return (
    <div className={expanded ? "settings-modes" : "view-modes"} role="group" aria-label="模型渲染方式">
      {modes.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          aria-pressed={value === id}
          title={label}
          onClick={() => onChange(id)}
        >
          <Cube mode={id} />
          {expanded && label}
        </button>
      ))}
      {!expanded && <span aria-hidden="true">{selected?.[1]}</span>}
    </div>
  );
}
