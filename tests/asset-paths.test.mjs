import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssetIndex, resolveAssetPath } from '../src/lib/asset-paths.js';

test('package URLs respect names when imported packages share a mesh filename', () => {
  const index = createAssetIndex([
    'workspace/wrong_pkg/meshes/arm.stl',
    'workspace/desired_pkg/meshes/arm.stl',
  ]);
  const urdfPath = 'workspace/wrong_pkg/urdf/model.urdf';
  assert.equal(
    resolveAssetPath(urdfPath, 'package://desired_pkg/meshes/arm.stl', index),
    'workspace/desired_pkg/meshes/arm.stl',
  );
  assert.equal(resolveAssetPath(urdfPath, 'package://unknown_pkg/meshes/arm.stl', index), null);
});

test('absolute CAD paths use fallback only when the filename is unambiguous', () => {
  const path = 'C:\\CAD\\work\\body.stl';
  assert.equal(resolveAssetPath('urdf/model.urdf', path, ['meshes/body.stl']), 'meshes/body.stl');
  assert.equal(resolveAssetPath('urdf/model.urdf', path, ['a/body.stl', 'b/body.stl']), null);
});

test('a bare archive may retain package URLs without the package directory', () => {
  assert.equal(
    resolveAssetPath('urdf/model.urdf', 'package://arm/meshes/arm.stl', ['meshes/arm.stl']),
    'meshes/arm.stl',
  );
});
