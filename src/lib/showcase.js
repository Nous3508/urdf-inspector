import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// 分度盘独立于 URDF 场景树，只有启动页需要刻度和贴地阴影。
export function createTurntable(isLight) {
  const stage = new THREE.Group();

  const line = [];
  const circle = (r, a) => [Math.cos(a) * r, Math.sin(a) * r, 0.0001];
  for (let i = 0; i < 240; i++) {
    const a = (i * Math.PI) / 120;
    for (const r of [0.362, 0.506, 0.526]) line.push(...circle(r, a), ...circle(r, a + Math.PI / 120));
    line.push(...circle(0.506, a), ...circle(i % 10 === 0 ? 0.459 : i % 5 === 0 ? 0.478 : 0.49, a));
  }
  const buffer = new THREE.BufferGeometry();
  buffer.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  const marks = new THREE.LineSegments(
    buffer,
    new THREE.LineBasicMaterial({
      color: isLight ? '#456e62' : '#b2c7cd',
      transparent: true,
      opacity: isLight ? 0.44 : 0.32,
      depthWrite: false,
    })
  );
  stage.add(marks);
  // 细软的接触阴影独立于主光源，近距离旋转后仍贴在基座上。
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const shade = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
  [
    [0, 0.68],
    [0.54, 0.4],
    [0.595, 0.23],
    [0.66, 0.09],
    [0.8, 0.03],
    [1, 0],
  ].forEach(([p, v]) => shade.addColorStop(p, 'rgba(10,20,19,' + v + ')'));
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 512, 512);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.08, 1.08),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false })
  );
  stage.add(shadow);

  return stage;
}

// 只有启动页的展品有倒角和车削端面，实际载入的 URDF 仍显示文件定义的原始几何。
export function finishShowcase(robot) {
  const palette = {
    shell: ['#ebeae4', 42],
    alloy: ['#939fa4', 26],
    graphite: ['#283135', 40],
    inset: ['#39464b', 35],
    signal: ['#0b907c', 48],
  };
  const parts = [];
  // URDF 材质可能由多块几何共享，全部替换后再统一释放。
  const replaced = new Set();
  robot.traverse((mesh) => {
    if (mesh.isMesh) parts.push(mesh);
  });
  for (const mesh of parts) {
    const [x, y, z] = mesh.scale.toArray();
    const type = mesh.geometry.type;
    if (!['BoxGeometry', 'CylinderGeometry'].includes(type)) continue;
    const [paint, shine] = palette[mesh.material.name] || palette.shell;
    replaced.add(mesh.material);
    mesh.material = new THREE.MeshPhongMaterial({ color: paint, shininess: shine, specular: '#626262' });
    mesh.geometry.dispose();
    mesh.scale.setScalar(1);
    if (type === 'BoxGeometry') {
      mesh.geometry = new RoundedBoxGeometry(x, y, z, 3, Math.min(0.016, Math.min(x, y, z) * 0.33));
    } else {
      // urdf-loader 的圆柱以 Y 轴为轴线，X/Z 缩放给出半径。
      const h = y / 2;
      const r = x;
      const bevel = Math.min(0.007, h * 0.43, r * 0.18);
      const points = [new THREE.Vector2(0, -h)];
      for (const sign of [-1, 1]) {
        for (let i = 0; i <= 5; i++) {
          const a = ((sign < 0 ? 5 - i : i) * Math.PI) / 10;
          points.push(
            new THREE.Vector2(r - bevel + bevel * Math.cos(a), sign * (h - bevel + bevel * Math.sin(a)))
          );
        }
      }
      points.push(new THREE.Vector2(0, h));
      mesh.geometry = new THREE.LatheGeometry(points, r < 0.03 ? 24 : 96);
      // 小螺钉的内六角孔与两面止口，在旋转到背向时同样可见。
      if (r < 0.018) {
        const nut = new THREE.Mesh(
          new THREE.CylinderGeometry(r * 0.5, r * 0.5, y + 0.0008, 6),
          new THREE.MeshPhongMaterial({ color: '#111516' })
        );
        mesh.add(nut);
      } else if (r > 0.07) {
        for (const side of [-1, 1]) {
          const line = new THREE.Mesh(
            new THREE.TorusGeometry(r * 0.88, 0.0008, 6, 80),
            new THREE.MeshPhongMaterial({ color: '#737f80' })
          );
          line.rotation.x = Math.PI / 2;
          line.position.y = side * h;
          mesh.add(line);
        }
      }
    }
  }
  replaced.forEach((material) => material.dispose());
}
