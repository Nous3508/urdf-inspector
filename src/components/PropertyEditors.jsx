import { useState } from 'react';
import { RotateCw } from 'lucide-react';

// 使用 URDF 类型值提交，界面描述用于解释各类型的运动约定。
const JOINT_TYPES = [
  ['fixed', '固定'],
  ['revolute', '限位旋转'],
  ['continuous', '连续旋转'],
  ['prismatic', '直线移动'],
  ['planar', '平面运动'],
  ['floating', '自由运动'],
];

const XYZ = ['X', 'Y', 'Z'];
const RPY = ['滚转', '俯仰', '偏航'];
const INERTIA_COMPONENTS = ['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'];

// 输入中的空值和科学计数法只留在控件里。成组的分量和限位作为一次修改校验及保存。
function NumberFields({ fields, layout, onSave, onSaveError }) {
  const [draft, setDraft] = useState({});
  const [error, setError] = useState('');
  const clearDraft = () => {
    setDraft({});
    setError('');
  };
  const save = reportOutsideEditor => {
    if (!Object.keys(draft).length) return;
    try {
      onSave(draft);
      clearDraft();
    } catch (problem) {
      setError(problem.message);
      if (reportOutsideEditor) onSaveError(problem.message);
    }
  };

  // 依据已保存数值的长度排版，输入中途不重排列，保留光标和当前草稿。
  const longest = Math.max(...fields.map(field => String(field.value ?? '').length));
  const digits = longest > 12 ? 'extended' : longest > 9 ? 'long' : longest > 6 ? 'medium' : 'short';
  return <div className="inspection-number-group" onBlur={event => {
    const destination = event.relatedTarget;
    if (destination instanceof Node && event.currentTarget.contains(destination)) return;
    save(!destination?.closest?.('.inspection-editor'));
  }} onKeyDown={event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      save(false);
    } else if (event.key === 'Escape' && Object.keys(draft).length) {
      event.stopPropagation();
      clearDraft();
    }
  }}>
    <div className={layout} data-digits={digits}>
      {fields.map(({ name, label, unit, value, accessibleLabel }) => (
        <label className="inspection-editor-field" key={name}>
          <span>{label}{unit && <small> · {unit}</small>}</span>
          <input
            type="number" step="any" inputMode="decimal"
            aria-label={accessibleLabel}
            aria-invalid={Boolean(error && Object.hasOwn(draft, name))}
            value={draft[name] ?? value ?? ''}
            title={String(draft[name] ?? value ?? '')}
            onChange={event => {
              const value = event.target.value;
              setDraft(current => ({ ...current, [name]: value }));
              setError('');
            }}
          />
        </label>
      ))}
    </div>
    {error && <p className="inspection-editor-error" role="alert">{error}</p>}
  </div>;
}

// 保留三分量的顺序。离开这一组输入时只合并改过的分量。
function VectorField({ label, unit, components, values, onSave, onSaveError, accessory }) {
  return (
    <fieldset className="inspection-editor-fields">
      <legend><span>{label}{unit && <small> · {unit}</small>}</span>{accessory}</legend>
      <NumberFields
        layout="inspection-editor-vector"
        fields={components.map((component, index) => ({
          name: component,
          label: component,
          value: values[index],
          accessibleLabel: [label, component, unit].filter(Boolean).join(' '),
        }))}
        onSave={draft => onSave(components.map((component, index) => draft[component] ?? values[index]))}
        onSaveError={onSaveError}
      />
    </fieldset>
  );
}

// 在狭窄的显示列里用短数字，提示和无障碍文本保留完整值。
function ReadoutValue({ value }) {
  const full = String(value ?? '—');
  const numeric = Number(full);
  if (full.length <= 12 || !Number.isFinite(numeric)) return <dd>{full}</dd>;
  const short = Number(numeric.toPrecision(7)).toString();
  const shown = short.length <= 12 ? short : numeric.toExponential(5);
  return <dd title={full} aria-label={full}>{shown}</dd>;
}

// 只读参数按分量显示，保留解析后的数值精度，修改质量后跟随已保存的张量更新。
function InertiaReadout({ link }) {
  if (!link.inertial) return <p className="inspection-editor-help">当前 Link 未配置惯性参数。</p>;
  return (
    <section className="inspection-inertia" aria-label="质心与惯性张量">
      <h4>质心 <small>· m</small></h4>
      <dl className="inspection-inertia-center">
        {XYZ.map((axis, index) => <div key={axis}><dt>{axis}</dt><ReadoutValue value={link.inertialOrigin[index]} /></div>)}
      </dl>
      <h4>惯性张量 <small>· kg·m²</small></h4>
      {link.inertia ? <dl className="inspection-inertia-values">
        {INERTIA_COMPONENTS.map(component => <div key={component}><dt>{component}</dt><ReadoutValue value={link.inertia[component]} /></div>)}
      </dl> : <p className="inspection-editor-help">惯性张量未配置。</p>}
    </section>
  );
}

// 缺失或非正质量不参与分母。大量 Link 时不渲染难以操作的细小分段。
function MassDistribution({ links, selected, onSelect }) {
  const [hovered, setHovered] = useState(null);
  if (links.length > 48) return null;
  const valid = links.filter(link => Number.isFinite(link.mass) && link.mass > 0);
  if (valid.length < 2) return null;
  const total = valid.reduce((sum, link) => sum + link.mass, 0);
  const item = valid.find(link => link.name === hovered) ?? selected;
  const share = link => (100 * link.mass / total).toFixed(2) + '%';

  return <div className="mass-plot" onMouseLeave={() => setHovered(null)} onBlur={() => setHovered(null)}>
    <div><span>{hovered ? item.name : '质量分布'}</span>
      <strong>{item.mass > 0 ? (hovered ? '' : '当前占比 ') + share(item) : '无有效质量'}</strong>
    </div>
    <div className="mass-bars" role="group" aria-label="有效质量分布，选择 Link">
      {valid.map(link => (
        <button key={link.name} type="button" style={{ flexGrow: link.mass / total }}
          aria-pressed={selected.name === link.name} aria-label={link.name + ' ' + share(link)}
          title={link.name + ' · ' + link.mass + ' kg'}
          onClick={() => onSelect(link.name, true)}
          onMouseEnter={() => setHovered(link.name)} onFocus={() => setHovered(link.name)}>
          <i />
        </button>
      ))}
    </div>
  </div>;
}

// 姿态按钮直接修改父关节。根 Link 没有父关节，因此不提供翻转操作。
export function LinkEditForm({ link, links, onSelect, scaleInertia, onMassSave, onScaleChange, canFlip, flipped, onFlip, onSaveError }) {
  return (
    <section className="inspection-editor inspection-link-editor" aria-label={'Link 参数 ' + link.name}>
      <h3>质量与惯量</h3>
      <NumberFields
        layout="inspection-editor-mass"
        fields={[{ name: 'mass', label: '质量', unit: 'kg', value: link.mass }]}
        onSave={draft => onMassSave(draft.mass)}
        onSaveError={onSaveError}
      />
      {link.inertia && link.mass > 0 && <label className="inspection-editor-check">
        <input type="checkbox" checked={scaleInertia} onChange={event => onScaleChange(event.target.checked)} />
        <span>按质量比例缩放已有惯量</span>
      </label>}
      <MassDistribution links={links} selected={link} onSelect={onSelect} />
      <InertiaReadout link={link} />
      {canFlip && (
        <section className="inspection-link-posture">
          <div className="inspection-section-head">
            <h3>姿态</h3>
            <button type="button" className="inspection-button" onClick={onFlip}>
              <RotateCw size={13} aria-hidden="true" />{flipped ? '恢复原姿态' : '绕自身 X 轴翻转 180°'}
            </button>
          </div>
          <p className="inspection-editor-help">翻转会带动此 Link 及其子级。</p>
        </section>
      )}
    </section>
  );
}

// 试动与写入 URDF 的定义分开。切换类型后只展示该类型使用的字段。
export function JointEditForm({ joint, onSave, onSaveError }) {
  const { type, axis } = joint;
  const knownType = JOINT_TYPES.some(([value]) => value === type);
  const hasMotionLimits = ['revolute', 'continuous', 'prismatic'].includes(type);
  const hasPositionLimits = hasMotionLimits && type !== 'continuous';
  const linear = type === 'prismatic';
  const canReverseAxis = axis.every(Number.isFinite);
  const saveInstantly = changes => {
    try {
      onSave(changes);
    } catch (error) {
      onSaveError(error.message);
    }
  };
  const limit = (name, label, unit) => ({ name, label, unit, value: joint.limit?.[name] });
  const positionUnit = linear ? 'm' : 'rad';

  return (
    <section className="inspection-editor" aria-label={'关节参数 ' + joint.name}>
      <h3>关节参数</h3>
      <label className="inspection-editor-field">
        <span>关节类型</span>
        <select value={type} onChange={event => saveInstantly({ type: event.target.value })}>
          {!knownType && <option value={type}>{type || '未指定'}</option>}
          {JOINT_TYPES.map(([value, label]) => <option key={value} value={value}>{value} · {label}</option>)}
        </select>
      </label>
      {(hasMotionLimits || type === 'planar') && (
        <VectorField
          label={type === 'planar' ? '平面法向' : '运动轴向'}
          components={XYZ} values={axis}
          onSave={axis => onSave({ axis })} onSaveError={onSaveError}
          accessory={(
            <button type="button" className="inspection-text-button" disabled={!canReverseAxis}
              onClick={() => saveInstantly({ axis: axis.map(value => -value) })}>反转轴向</button>
          )}
        />
      )}
      <VectorField label="位置" unit="m" components={XYZ} values={joint.origin}
        onSave={origin => onSave({ origin })} onSaveError={onSaveError} />
      <VectorField label="姿态 RPY" unit="rad" components={RPY} values={joint.rpy}
        onSave={rpy => onSave({ rpy })} onSaveError={onSaveError} />
      {hasMotionLimits && (
        <fieldset className="inspection-editor-fields" key={type}>
          <legend>运动限制</legend>
          {hasPositionLimits && <NumberFields
            layout="inspection-editor-pair"
            fields={[limit('lower', '下限', positionUnit), limit('upper', '上限', positionUnit)]}
            onSave={onSave} onSaveError={onSaveError}
          />}
          <div className="inspection-editor-pair">
            <NumberFields fields={[limit('effort', linear ? '最大推力' : '最大力矩', linear ? 'N' : 'N·m')]}
              onSave={onSave} onSaveError={onSaveError} />
            <NumberFields fields={[limit('velocity', '最大速度', linear ? 'm/s' : 'rad/s')]}
              onSave={onSave} onSaveError={onSaveError} />
          </div>
          {type === 'continuous' && <p className="inspection-editor-help">连续旋转关节没有位置上下限。</p>}
        </fieldset>
      )}
    </section>
  );
}
