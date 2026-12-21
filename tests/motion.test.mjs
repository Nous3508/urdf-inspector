import test from 'node:test';
import assert from 'node:assert/strict';
import { gravity, workspacePoints, symmetry } from '../src/lib/motion.js';
import { computeMeshInertia } from '../src/lib/inertia.js';

// 2 kg 质点，力臂 1 m，绕 Y 轴从水平转至竖直。
const zero = [0, 0, 0];
const hinge = {
  name: 'j',
  parent: 'base',
  child: 'arm',
  origin: zero,
  rpy: zero,
  type: 'continuous',
  axis: [0, 1, 0],
};
const tip = { ...hinge, name: 'end', type: 'fixed', parent: 'arm', child: 'tip', origin: [1, 0, 0] };
const links = ['base', 'arm', 'tip'].map((name) => ({ name, mass: 2, inertialOrigin: zero }));
const report = { links, joints: [hinge, tip] };
test('gravity sign, vertical pose and prismatic force', () => {
  assert.equal(gravity(report, {}).get('j'), -19.6133);
  assert.ok(Math.abs(gravity(report, { j: Math.PI / 2 }).get('j')) < 1e-10);
  const slide = { ...hinge, type: 'prismatic', axis: [0, 0, 1] };
  assert.equal(gravity({ links, joints: [slide, tip] }, {}).get('j'), 39.2266);
  assert.ok(
    Number.isNaN(
      gravity({ ...report, links: [...links.slice(0, 2), { ...links[2], mass: null }] }, {}).get('j'),
    ),
  );
});
test('tip traces a circle and invalid limits are rejected', () => {
  const points = workspacePoints(report, 'tip', 80);
  for (let i = 0; i < points.length; i += 3)
    assert.ok(Math.abs(Math.hypot(points[i], points[i + 2]) - 1) < 1e-6);
  assert.throws(
    () => workspacePoints({ links, joints: [{ ...hinge, type: 'revolute' }, tip] }, 'tip'),
    /上下限/,
  );
});
test('mirror comparison distinguishes mass and missing partners', () => {
  const pairs = symmetry(
    {
      links: [
        { ...links[0], name: 'L_1' },
        { ...links[0], name: 'R_1', mass: 3 },
        { ...links[1], name: 'left_arm' },
      ],
      joints: [],
    },
    0,
  );
  assert.deepEqual(
    pairs.map((p) => p.diff),
    [['质量'], ['缺少配对']],
  );
});
// 单位直角四面体的解析质心和中心惯量。
test('closed tetrahedron and open mesh', () => {
  const a = [1, 0, 0],
    b = [0, 1, 0],
    c = [0, 0, 1];
  const mesh = [a, b, c, zero, b, a, zero, c, b, zero, a, c].flat();
  const solid = computeMeshInertia(mesh, 1);
  assert.deepEqual(solid.centroid, [0.25, 0.25, 0.25]);
  assert.ok(Math.abs(solid.inertia[0] - 0.075) < 1e-10);
  assert.equal(computeMeshInertia(mesh.slice(9), 1).ok, false);
});
