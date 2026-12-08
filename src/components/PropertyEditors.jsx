// 使用 URDF 类型值提交，界面描述用于解释各类型的运动约定。
const JOINT_TYPES = [
  ['fixed', '固定'],
  ['revolute', '限位旋转'],
  ['continuous', '连续旋转'],
  ['prismatic', '直线移动'],
  ['planar', '平面运动'],
  ['floating', '自由运动'],
];

const XYZ = [
  ['X', 'X'],
  ['Y', 'Y'],
  ['Z', 'Z'],
];

// RPY 按 URDF 的固定轴顺序标注，避免误把 Yaw 当作 Y 轴位置。
const RPY = [
  ['滚转', 'Roll'],
  ['俯仰', 'Pitch'],
  ['偏航', 'Yaw'],
];

const INERTIA_COMPONENTS = ['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'];

// 两个表单使用原生提交，Enter 与「应用修改」都经过同一入口。
function EditorActions({ canApply, onCancel }) {
  return (
    <div className="inspection-editor-actions">
      <button type="button" className="inspection-button" onClick={onCancel}>取消</button>
      <button type="submit" className="inspection-button inspection-primary" disabled={!canApply}>应用修改</button>
    </div>
  );
}

// 暂存字符串以容纳输入中的空值和小数，具体写回交给工作区。
function NumberField({ label, unit, value, onChange, required }) {
  return (
    <label className="inspection-editor-field">
      <span>{label}{unit && <small> · {unit}</small>}</span>
      <input
        type="number"
        step="any"
        inputMode="decimal"
        value={value ?? ''}
        required={required}
        onChange={event => onChange(event.target.value)}
      />
    </label>
  );
}

// 分量标签同时包含所在向量，方便键盘和读屏用户区分多组 X/Y/Z 输入。
function VectorField({ label, unit, components, values, onChange, accessory }) {
  return (
    <fieldset className="inspection-editor-fields">
      <legend>{label}{unit && <small> · {unit}</small>}</legend>
      <div className="inspection-editor-vector">
        {components.map(([caption, component], index) => (
          <label className="inspection-editor-field" key={component}>
            <span>{caption}</span>
            <input
              type="number"
              step="any"
              inputMode="decimal"
              aria-label={[label, component, unit].filter(Boolean).join(' ')}
              value={values[index] ?? ''}
              title={String(values[index] ?? '')}
              required
              onChange={event => {
                // 浅拷贝保留其余分量，也避免改动从当前模型借用的数组。
                const nextValues = [...values];
                nextValues[index] = event.target.value;
                onChange(nextValues);
              }}
            />
          </label>
        ))}
      </div>
      {accessory}
    </fieldset>
  );
}

// 这些数值直接读取已应用的惯量。草稿质量尚未提交时，仍展示原张量和质心。
function InertiaReadout({ link }) {
  if (!link.inertial) return <p className="inspection-editor-help">当前 Link 未配置惯性参数。</p>;
  return (
    <section className="inspection-inertia" aria-label="惯量与质心">
      <div className="inspection-inertia-center"><span>质心 XYZ <small>· m</small></span><code>{link.inertialOrigin.join(' / ')}</code></div>
      {link.inertia ? <>
        <h4>惯性张量 <small>· kg·m²</small></h4>
        <dl className="inspection-inertia-values">
          {INERTIA_COMPONENTS.map(component => <div key={component}><dt>{component}</dt><dd>{link.inertia[component] ?? '—'}</dd></div>)}
        </dl>
      </> : <p className="inspection-editor-help">惯性张量未配置。</p>}
    </section>
  );
}

// 根 Link 没有父关节。其他 Link 的翻转只随提交写入，取消或取消勾选均可撤回暂存。
export function LinkEditForm({ link, mass, scaleInertia, onMassChange, onScaleChange, canFlip, flipRequested, flipLabel = '绕自身 X 轴翻转 180°', onFlipChange, canApply, onApply, onCancel, children }) {
  const massChanged = String(mass ?? '') !== String(link.mass ?? '');

  return (
    <form className="inspection-editor" aria-label={`Link 参数 ${link.name}`} onSubmit={event => {
      event.preventDefault();
      if (canApply) onApply();
    }}>
      <h3>质量与惯量</h3>
      <NumberField label="质量" unit="kg" value={mass} onChange={onMassChange} required={massChanged} />
      {link.inertia && link.mass > 0 && <label className="inspection-editor-check">
        <input type="checkbox" checked={scaleInertia} onChange={event => onScaleChange(event.target.checked)} />
        <span>按质量比例缩放已有惯量</span>
      </label>}
      <InertiaReadout link={link} />
      {canFlip && (
        <fieldset className="inspection-editor-fields">
          <legend>姿态</legend>
          <label className="inspection-editor-check">
            <input type="checkbox" checked={flipRequested} onChange={event => onFlipChange(event.target.checked)} />
            <span>{flipLabel}</span>
          </label>
          <p className="inspection-editor-help">应用后会改变父关节坐标系，并带动此 Link 及其子级。</p>
        </fieldset>
      )}
      {children}
      <EditorActions canApply={canApply} onCancel={onCancel} />
    </form>
  );
}

// 关节试动留在属性视图。这里编辑的是写入 URDF 的定义，而非当前角度或位移。
export function JointEditForm({ joint, draft, onChange, canApply, onApply, onCancel }) {
  const type = draft?.type ?? joint.type;
  const knownType = JOINT_TYPES.some(([value]) => value === type);
  const hasMotionLimits = ['revolute', 'continuous', 'prismatic'].includes(type);
  const hasPositionLimits = hasMotionLimits && type !== 'continuous';
  const linear = type === 'prismatic';
  const axis = draft?.axis ?? joint.axis;
  const canReverseAxis = axis.every(value => String(value).trim() !== '' && Number.isFinite(Number(value)));

  // 仅展示当前运动类型适用的数值，量纲随旋转或直线运动切换。
  const limitField = (key, label, unit) => (
    <NumberField
      label={label}
      unit={unit}
      value={draft?.[key] ?? joint.limit?.[key]}
      onChange={value => onChange({ [key]: value })}
    />
  );

  return (
    <form className="inspection-editor" aria-label={`关节参数 ${joint.name}`} onSubmit={event => {
      event.preventDefault();
      if (canApply) onApply();
    }}>
      <h3>关节参数</h3>
      <label className="inspection-editor-field">
        <span>关节类型</span>
        <select value={type} onChange={event => onChange({ type: event.target.value })}>
          {!knownType && <option value={type}>{type || '未指定'}</option>}
          {JOINT_TYPES.map(([value, label]) => <option key={value} value={value}>{value} · {label}</option>)}
        </select>
      </label>
      {(hasMotionLimits || type === 'planar') && (
        <VectorField
          label={type === 'planar' ? '平面法向' : '运动轴向'}
          components={XYZ}
          values={axis}
          onChange={values => onChange({ axis: values })}
          accessory={(
            <button type="button" className="inspection-text-button" disabled={!canReverseAxis} onClick={() => onChange({
              axis: axis.map(value => -Number(value)),
            })}>反转轴向</button>
          )}
        />
      )}
      <VectorField label="位置" unit="m" components={XYZ} values={draft?.origin ?? joint.origin} onChange={values => onChange({ origin: values })} />
      <VectorField label="姿态 RPY" unit="rad" components={RPY} values={draft?.rpy ?? joint.rpy} onChange={values => onChange({ rpy: values })} />
      {hasMotionLimits && (
        <fieldset className="inspection-editor-fields">
          <legend>运动限制</legend>
          <div className="inspection-editor-pair">
            {hasPositionLimits && limitField('lower', '下限', linear ? 'm' : 'rad')}
            {hasPositionLimits && limitField('upper', '上限', linear ? 'm' : 'rad')}
            {limitField('effort', linear ? '最大推力' : '最大力矩', linear ? 'N' : 'N·m')}
            {limitField('velocity', '最大速度', linear ? 'm/s' : 'rad/s')}
          </div>
          {type === 'continuous' && <p className="inspection-editor-help">连续旋转关节没有位置上下限。</p>}
        </fieldset>
      )}
      <EditorActions canApply={canApply} onCancel={onCancel} />
    </form>
  );
}
