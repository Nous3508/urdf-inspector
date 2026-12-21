// 对照导入时的参数和当前参数生成清单，取消或恢复后的中间操作不会出现在导出确认中。
const INERTIA_COMPONENTS = ['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'];

function valueForComparison(value) {
  if (value == null || String(value).trim() === '') return '未设置';
  const number = Number(value);
  return Number.isFinite(number) ? number : value;
}

function jointUnits(type) {
  if (type === 'prismatic') return ['m', 'N', 'm/s'];
  if (type === 'revolute' || type === 'continuous') return ['rad', 'N·m', 'rad/s'];
  return ['', '', ''];
}

function field(label, before, after, unit = '', afterUnit = unit) {
  const previousValue = valueForComparison(before);
  const nextValue = valueForComparison(after);
  if (previousValue === nextValue && (unit === afterUnit || previousValue === '未设置')) return null;
  const display = (value, numericUnit) => value === '未设置' || !numericUnit ? String(value) : String(value) + ' ' + numericUnit;
  return { label, before: display(previousValue, unit), after: display(nextValue, afterUnit) };
}

export function buildExportChanges(original, current) {
  const changes = [];
  const beforeLinks = new Map(original.links.map(link => [link.name, link]));
  const beforeJoints = new Map(original.joints.map(joint => [joint.name, joint]));

  for (const link of current.links) {
    const previous = beforeLinks.get(link.name);
    if (!previous) continue;
    const fields = [
      field('质量', previous.massText, link.massText, 'kg'),
      // 重算惯量时质心与惯性系也可能变化。
      field('质心 XYZ', previous.inertialOrigin?.join(' '), link.inertialOrigin?.join(' '), 'm'),
      field('惯性系 RPY', previous.inertialRpy?.join(' '), link.inertialRpy?.join(' '), 'rad'),
      ...INERTIA_COMPONENTS.map(key => field(key, previous.inertia?.[key], link.inertia?.[key], 'kg·m²')),
    ].filter(Boolean);
    if (fields.length) changes.push({ kind: 'Link', name: link.name, fields });
  }

  for (const joint of current.joints) {
    const previous = beforeJoints.get(joint.name);
    if (!previous) continue;
    const [beforePosition, beforeEffort, beforeVelocity] = jointUnits(previous.type);
    const [position, effort, velocity] = jointUnits(joint.type);
    const fields = [
      field('关节类型', previous.type, joint.type),
      field('运动轴向 XYZ', previous.axis.join(' '), joint.axis.join(' ')),
      field('位置 XYZ', previous.origin.join(' '), joint.origin.join(' '), 'm'),
      field('姿态 RPY', previous.rpy.join(' '), joint.rpy.join(' '), 'rad'),
      field('下限', previous.limit?.lower, joint.limit?.lower, beforePosition, position),
      field('上限', previous.limit?.upper, joint.limit?.upper, beforePosition, position),
      field('最大力／力矩', previous.limit?.effort, joint.limit?.effort, beforeEffort, effort),
      field('最大速度', previous.limit?.velocity, joint.limit?.velocity, beforeVelocity, velocity),
    ].filter(Boolean);
    if (fields.length) changes.push({ kind: '关节', name: joint.name, fields });
  }
  return changes;
}
