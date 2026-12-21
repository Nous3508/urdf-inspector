import { Euler, Matrix3, Matrix4, Vector3 } from 'three';
import { computeMeshInertia, parseStl } from './inertia.js';
import { resolveAssetPath } from './urdf.js';

function triple(text, fallback = '0 0 0') {
  const a = (text ?? fallback).trim().split(/\s+/).map(Number);
  if (a.length !== 3 || !a.every(Number.isFinite)) throw Error('可视几何变换无效');
  return a;
}

// 先按单位质量计算各几何体中心惯量，再用体积分配 Link 总质量。
async function part(shape, index, path, urls) {
  const radius = Number(shape.getAttribute('radius'));
  const length = Number(shape.getAttribute('length'));
  const diagonal = (volume, a, b, c) => ({ volume, inertia: [a, 0, 0, b, 0, c], centroid: [0, 0, 0] });
  if (shape.tagName === 'box') {
    const [x, y, z] = triple(shape.getAttribute('size'));
    if (Math.min(x, y, z) > 0)
      return diagonal(x * y * z, (y * y + z * z) / 12, (x * x + z * z) / 12, (x * x + y * y) / 12);
  }
  if (shape.tagName === 'cylinder' && radius > 0 && length > 0) {
    const a = (3 * radius ** 2 + length ** 2) / 12;
    return diagonal(Math.PI * radius ** 2 * length, a, a, radius ** 2 / 2);
  }
  if (shape.tagName === 'sphere' && radius > 0) {
    const a = 0.4 * radius ** 2;
    return diagonal((4 * Math.PI * radius ** 3) / 3, a, a, a);
  }
  const file = shape.getAttribute('filename');
  if (!file?.toLowerCase().endsWith('.stl')) throw Error('仅支持有效的长方体、圆柱、球体或封闭 STL');
  const url = urls.get(resolveAssetPath(path, file, index));
  if (!url) throw Error('未找到 STL 文件');
  const points = parseStl(new Uint8Array(await (await fetch(url)).arrayBuffer()));
  if (!points) throw Error('STL 解析失败');
  const scale = triple(shape.getAttribute('scale'), '1 1 1');
  for (let i = 0; i < points.length; i++) points[i] *= scale[i % 3];
  const data = computeMeshInertia(points, 1);
  if (!data.ok) throw Error(data.reason);
  return data;
}

export async function estimate(xml, link, index, path, urls) {
  if (!(link.mass > 0)) throw Error('请先填写有效质量');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const record = [...doc.documentElement.children].find(
    (n) => n.tagName === 'link' && n.getAttribute('name') === link.name,
  );
  const visuals = [...record.children].filter((n) => n.tagName === 'visual');
  if (!visuals.length) throw Error('缺少可视几何');
  const parts = [];
  const center = new Vector3();
  let total = 0;
  for (const visual of visuals) {
    const shape = visual.querySelector('geometry > *');
    if (!shape) throw Error('可视几何为空');
    const { volume, inertia, centroid } = await part(shape, index, path, urls);
    const origin = visual.querySelector('origin');
    const rot = new Euler(...triple(origin?.getAttribute('rpy')), 'ZYX');
    const R = new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromEuler(rot));
    const p = new Vector3(...centroid).applyMatrix3(R).add(new Vector3(...triple(origin?.getAttribute('xyz'))));
    const [a, b, c, d, e, f] = inertia;
    const I = new Matrix3().set(a, b, c, b, d, e, c, e, f).premultiply(R).multiply(R.clone().transpose());
    parts.push({ volume, p, I });
    center.addScaledVector(p, volume);
    total += volume;
  }
  center.divideScalar(total);
  // 平行轴定理把各中心张量平移至组合质心。交叠体积按独立实体累加。
  const result = [0, 0, 0, 0, 0, 0];
  for (const { volume, p, I } of parts) {
    const [x, y, z] = p.sub(center).toArray();
    const offset = [y * y + z * z, -x * y, -x * z, x * x + z * z, -y * z, x * x + y * y];
    [0, 1, 2, 4, 5, 8].forEach((k, i) => {
      result[i] += ((I.elements[k] + offset[i]) * link.mass * volume) / total;
    });
  }
  if (!result.every(Number.isFinite)) throw Error('几何尺寸无效');
  return { centroid: center.toArray(), inertia: result };
}
