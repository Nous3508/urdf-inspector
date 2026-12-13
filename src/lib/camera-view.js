import { MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';

// 以当前观察点为球心，在 Z 向上的轨道上插值。越过 ±π 时沿较短方向转动。
export function createViewMotion(orbit, scheduleRender) {
  const camera = orbit.object;
  const offset = new Vector3();
  let motion = null;
  let parallel = 0;
  const transition = new PerspectiveCamera();
  const orthographic = new OrthographicCamera();

  // OrbitControls 始终控制原相机。标准视图以观察点处的高度确定比例，平移与滚轮手感保持一致。
  function projection() {
    if (!parallel) return camera;
    const distance = camera.position.distanceTo(orbit.target);
    const height = distance * Math.tan(MathUtils.degToRad(camera.fov / 2));
    const view = parallel === 1 ? orthographic : transition;
    view.quaternion.copy(camera.quaternion);
    view.position.copy(camera.position);
    if (view.isOrthographicCamera) {
      const aspect = camera.view?.enabled ? camera.view.width / camera.view.fullWidth : 1;
      view.right = height * camera.aspect * aspect;
      view.left = -view.right;
      view.top = height;
      view.bottom = -height;
      view.near = -camera.far;
      view.far = camera.far;
    } else {
      // 过渡时缩小视场角并等比例后移，保持观察点处的尺寸不变，最终切入平行投影。
      const scale = Math.max(0.001, 1 - parallel);
      const extra = distance * (1 / scale - 1);
      view.translateZ(extra);
      view.fov = MathUtils.radToDeg(2 * Math.atan(height * scale / distance));
      view.aspect = camera.aspect;
      view.view = camera.view;
      view.near = Math.max(camera.near, distance / scale - camera.far);
      view.far = camera.far + extra;
    }
    view.updateProjectionMatrix();
    return view;
  }

  function start(direction) {
    // 先清除手动旋转和平移残余的阻尼，再恢复点击时的目标和观察距离。
    const target = orbit.target.clone();
    const position = camera.position.clone();
    const damping = orbit.enableDamping;
    orbit.enableDamping = false;
    orbit.update();
    orbit.enableDamping = damping;
    orbit.target.copy(target);
    camera.position.copy(position);

    offset.subVectors(position, target);
    const yaw = Math.atan2(offset.y, offset.x);
    const pitch = Math.atan2(offset.z, Math.hypot(offset.x, offset.y));
    // 顶视与底视约定 +Y 朝右，使极点处也有确定的朝向。
    const delta = (direction.x || direction.y ? Math.atan2(direction.y, direction.x) : 0) - yaw;
    motion = {
      yaw, pitch, radius: offset.length(), from: parallel,
      turn: Math.atan2(Math.sin(delta), Math.cos(delta)),
      tilt: Math.atan2(direction.z, Math.hypot(direction.x, direction.y)) - pitch,
      start: performance.now(),
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 320,
    };
    scheduleRender();
  }

  // 只在主视窗的绘制回调里推进。快速连点会从当前帧转向新的目标。
  function advance(now) {
    if (!motion) return;
    const { yaw, pitch, turn, tilt, radius, start, duration } = motion;
    const t = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
    const eased = t * t * (3 - 2 * t);
    parallel = motion.from + (1 - motion.from) * eased;
    if (!motion.interrupted) {
      const a = yaw + turn * eased;
      const b = pitch + tilt * eased;
      offset.set(Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b));
      camera.position.copy(orbit.target).addScaledVector(offset, radius);
    }
    if (t < 1) scheduleRender();
    else motion = null;
  }

  return {
    start, advance, projection,
    // 鼠标接管时仅完成投影渐变，不再写入用户正在控制的相机位置。
    interrupt() { if (motion) motion.interrupted = true; },
    reset() { motion = null; parallel = 0; },
  };
}
