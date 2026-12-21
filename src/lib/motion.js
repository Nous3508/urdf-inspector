import { Matrix4, Vector3, Euler } from 'three';
import { defaultJointRange } from './urdf.js';

export const movable = (j) => ['continuous', 'revolute', 'prismatic'].includes(j.type);
const vector = (a) => new Vector3(...a);
const position = (m) => new Vector3().setFromMatrixPosition(m);

// 从末端回溯到根；拒绝环、重复父关节和未实现的耦合运动。
function chain(report, tip) {
  const path = [],
    seen = new Set();
  while (true) {
    if (seen.has(tip)) throw Error('关节链存在环');
    seen.add(tip);
    const parents = report.joints.filter((j) => j.child === tip);
    if (!parents.length) return path.reverse();
    const [j] = parents;
    if (parents.length > 1 || !report.links.some((l) => l.name === j.parent)) throw Error('父关节无效');
    if (j.raw?.querySelector('mimic') || (!movable(j) && j.type !== 'fixed'))
      throw Error('暂不支持联动或多自由度关节');
    const axis = vector(j.axis).normalize();
    if (movable(j) && !axis.length()) throw Error('关节轴无效');
    const origin = new Matrix4().makeRotationFromEuler(new Euler(...j.rpy, 'ZYX')).setPosition(...j.origin);
    path.push({ j, origin, axis });
    tip = j.parent;
  }
}

// URDF 先应用固定变换，再沿局部轴运动。
function move(m, { j, origin, axis }, q) {
  m.multiply(origin);
  if (j.type === 'fixed') return;
  if (j.type === 'prismatic')
    m.multiply(new Matrix4().makeTranslation(...axis.clone().multiplyScalar(q).toArray()));
  else m.multiply(new Matrix4().makeRotationAxis(axis, q));
}

// 每个质心对祖先关节累加抵消重力所需的力矩，移动副投影为力。
export function gravity(report, values) {
  const result = new Map(report.joints.map((j) => [j.name, 0]));
  for (const link of report.links) {
    const path = chain(report, link.name);
    const m = new Matrix4();
    const pivots = path.map((step) => {
      move(m, step, values[step.j.name] ?? 0);
      return [step.j, position(m), step.axis.clone().transformDirection(m)];
    });
    const com = vector(link.inertialOrigin).applyMatrix4(m);
    const force = new Vector3(0, 0, link.mass * 9.80665);
    for (const [j, p, a] of pivots) {
      const load = j.type === 'prismatic' ? force : com.clone().sub(p).cross(force);
      result.set(j.name, link.mass > 0 ? result.get(j.name) + a.dot(load) : NaN);
    }
  }
  return result;
}

// 固定种子使同一模型重复显示相同的可达位置，不改动实际预览角度。
export function workspacePoints(report, tip, count = 6000) {
  const path = chain(report, tip);
  if (!path.some((s) => movable(s.j))) throw Error('所选链没有可动关节');
  for (const { j } of path) {
    if (
      movable(j) &&
      j.type !== 'continuous' &&
      !(
        j.limit?.lower?.trim() &&
        j.limit?.upper?.trim() &&
        Number(j.limit.upper) > Number(j.limit.lower) &&
        [j.limit.upper, j.limit.lower].every((x) => Number.isFinite(+x))
      )
    )
      throw Error(j.name + ' 缺少有效上下限');
  }
  const points = new Float32Array(count * 3);
  let seed = 42;
  for (let i = 0; i < count; i++) {
    const m = new Matrix4();
    for (const step of path) {
      const [lo, hi] = defaultJointRange(step.j);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      move(m, step, lo + ((hi - lo) * seed) / 4294967296);
    }
    position(m).toArray(points, i * 3);
  }
  return points;
}

// 仅按命名配对。局部参考系可能不同，因此只报告差异，不自动改动。
export function symmetry(report, axis) {
  const rows = [];
  // 镜像前后均变换基向量，避免直接对欧拉角逐项比较。
  const signs = [1, 1, 1];
  signs[axis] = -1;
  const S = new Matrix4().makeScale(...signs);
  const rotation = (a) => new Matrix4().makeRotationFromEuler(new Euler(...(a ?? [0, 0, 0]), 'ZYX'));
  const rotated = (a, b) => {
    const right = rotation(b).elements;
    return S.clone()
      .multiply(rotation(a))
      .multiply(S)
      .elements.some((x, i) => Math.abs(x - right[i]) > 1e-5);
  };
  const near = (a, b) =>
    a === b || (a != null && b != null && Math.abs(a - b) <= 1e-6 + 1e-4 * Math.max(Math.abs(a), Math.abs(b)));
  for (const list of [report.links, report.joints]) {
    const pairs = new Map();
    for (const item of list) {
      const match = item.name.match(/^(left|right|l|r)(?=[_.-]|\d)|[_.-](left|right|l|r)$/i);
      if (!match) continue;
      const key = item.name.replace(match[0], '*').toLowerCase();
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key)[/^l/i.test(match[1] || match[2]) ? 0 : 1] = item;
    }
    for (const [l, r] of pairs.values()) {
      const diff = [];
      const mirror = (v) => v.map((x, i) => (i === axis ? -x : x));
      if (!l || !r) diff.push('缺少配对');
      else if (list === report.links) {
        if (rotated(l.inertialRpy, r.inertialRpy)) diff.push('惯性系朝向');
        if (!near(l.mass, r.mass)) diff.push('质量');
        if (mirror(l.inertialOrigin).some((x, i) => !near(x, r.inertialOrigin[i]))) diff.push('局部质心');
        if (
          ['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'].some((k) => {
            const sign = k.split('xyz'[axis]).length === 2 ? -1 : 1;
            return l.inertia?.[k] == null || r.inertia?.[k] == null
              ? l.inertia?.[k] !== r.inertia?.[k]
              : !near(sign * l.inertia[k], r.inertia[k]);
          })
        )
          diff.push('局部惯量');
      } else {
        if (rotated(l.rpy, r.rpy)) diff.push('局部姿态');
        if (l.type !== r.type) diff.push('类型');
        if (mirror(l.origin).some((x, i) => !near(x, r.origin[i]))) diff.push('局部位置');
        if (['lower', 'upper', 'velocity', 'effort'].some((k) => !near(l.limit?.[k], r.limit?.[k])))
          diff.push('限位');
        if (
          movable(l) &&
          Math.abs(vector(mirror(l.axis)).normalize().dot(vector(r.axis).normalize())) < 0.99999
        )
          diff.push('轴线');
      }
      rows.push({ l, r, diff });
    }
  }
  return rows;
}
