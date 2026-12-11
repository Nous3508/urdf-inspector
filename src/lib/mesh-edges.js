import { BufferAttribute, BufferGeometry, EdgesGeometry, LineBasicMaterial, LineSegments } from 'three';
import EdgeWorker from './mesh-edges.worker.js?worker&inline';

export const GEOMETRY_EDGE_NAME = 'helper-geometry-edge';
const EDGE_ANGLE = 23;
const WORKER_VERTEX_THRESHOLD = 30000;

// 每次传一份网格副本，原顶点缓冲区仍供主线程继续绘制。
function copyPositions(position) {
  if (!position.isInterleavedBufferAttribute && !position.normalized && position.itemSize === 3) return position.array.slice();
  const positions = new Float32Array(position.count * 3);
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const offset = vertex * 3;
    positions[offset] = position.getX(vertex);
    positions[offset + 1] = position.getY(vertex);
    positions[offset + 2] = position.getZ(vertex);
  }
  return positions;
}

export function createMeshEdgeQueue(isEdgeMode, redraw) {
  const waiting = new Set();
  let worker = null;
  let workerUnavailable = false;
  let activeMesh = null;
  let frame = null;
  let needsRedraw = false;

  function attach(mesh, geometry) {
    const lines = new LineSegments(
      geometry,
      new LineBasicMaterial({ color: '#3f5863', transparent: true, opacity: 0.71 }),
    );
    lines.name = GEOMETRY_EDGE_NAME;
    lines.visible = isEdgeMode();
    lines.raycast = () => {};
    mesh.add(lines);
    needsRedraw = true;
  }
  function addSync(mesh) {
    attach(mesh, new EdgesGeometry(mesh.geometry, EDGE_ANGLE));
  }

  function startWorker() {
    const instance = new EdgeWorker();
    instance.onmessage = ({ data: { edges } }) => {
      if (worker !== instance || !activeMesh) return;
      const mesh = activeMesh;
      activeMesh = null;
      if (edges) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(edges, 3));
        attach(mesh, geometry);
      } else if (isEdgeMode()) {
        addSync(mesh);
      }
      schedule();
    };
    instance.onerror = event => {
      if (worker !== instance) return;
      event.preventDefault();
      workerUnavailable = true;
      instance.terminate();
      worker = null;
      if (activeMesh) waiting.add(activeMesh);
      activeMesh = null;
      schedule();
    };
    return instance;
  }

  function schedule() {
    if (activeMesh || frame !== null) return;
    if (!isEdgeMode()) waiting.clear();
    if (!waiting.size) {
      // 成批提交折边，避免每个网格返回时都触发一次完整的 WebGL 绘制。
      if (needsRedraw) redraw();
      needsRedraw = false;
      return;
    }
    const mesh = waiting.values().next().value;
    waiting.delete(mesh);
    if (!workerUnavailable) {
      try {
        worker ??= startWorker();
        const positions = copyPositions(mesh.geometry.getAttribute('position'));
        const index = mesh.geometry.getIndex()?.array.slice() ?? null;
        activeMesh = mesh;
        const transfer = index ? [positions.buffer, index.buffer] : [positions.buffer];
        worker.postMessage({ positions, index, angle: EDGE_ANGLE }, transfer);
        return;
      } catch {
        // 离线浏览器若阻止 Worker，则在主线程分帧回退。
        workerUnavailable = true;
        worker?.terminate();
        worker = null;
        activeMesh = null;
      }
    }
    activeMesh = mesh;
    frame = requestAnimationFrame(() => {
      frame = null;
      activeMesh = null;
      if (isEdgeMode()) addSync(mesh);
      schedule();
    });
  }

  return {
    ensure(mesh) {
      if (mesh.geometry.getAttribute('position').count < WORKER_VERTEX_THRESHOLD) {
        addSync(mesh);
      } else if (mesh !== activeMesh) {
        // 同一网格可能在加载和刷新高亮时被多次访问。Set 保证只排队一次。
        waiting.add(mesh);
        schedule();
      }
    },
    cancel() {
      // 切换文件时回收旧模型的任务，避免已卸载的网格收到迟到的折边。
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      waiting.clear();
      needsRedraw = false;
      activeMesh = null;
      worker?.terminate();
      worker = null;
    },
  };
}
