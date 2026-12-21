import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import URDFLoader from 'urdf-loader';
import ViewCube from './ViewCube';
import { createViewMotion } from '../lib/camera-view';
import { createTurntable, finishShowcase } from '../lib/showcase';
import { isLinkFrameVisible, resolveAssetPath } from '../lib/urdf';
import { createMeshEdgeQueue, GEOMETRY_EDGE_NAME } from '../lib/mesh-edges';

const UNRESOLVED_MESH = 'urdf-inspector:unresolved:';

// 单选 Link 用青绿，关节支链用蓝色。提高着色比例以免浅色网格冲淡选中状态。
const LINK_HIGHLIGHT = { color: '#178976', mix: 0.96, emissive: '#005740', intensity: 0.32 };
const JOINT_HIGHLIGHT = { color: '#326bc8', mix: 0.95, emissive: '#1846a3', intensity: 0.36 };

/**
 * Resolve meshes before urdf-loader strips package names. Repair malformed
 * transforms for rendering only; diagnostics still examine the original XML.
 */
function prepareViewerXml(xml, urdfPath, assets) {
  try {
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    if (document.querySelector('parsererror')) return xml;
    const isVector = value => {
      if (value === null || value === undefined) return false;
      const parts = String(value).trim().split(/\s+/);
      return parts.length === 3 && parts.every(part => Number.isFinite(Number(part)));
    };
    let changed = false;
    document.querySelectorAll('mesh[filename]').forEach(node => {
      const reference = node.getAttribute('filename');
      const resolved = resolveAssetPath(urdfPath, reference, assets);
      const path = resolved || UNRESOLVED_MESH + encodeURIComponent(reference);
      if (path !== reference) {
        node.setAttribute('filename', path);
        changed = true;
      }
    });
    document.querySelectorAll('origin').forEach(node => {
      for (const attribute of ['xyz', 'rpy']) {
        const raw = node.getAttribute(attribute);
        if (raw !== null && !isVector(raw)) {
          node.setAttribute(attribute, '0 0 0');
          changed = true;
        }
      }
    });
    document.querySelectorAll('axis').forEach(node => {
      const raw = node.getAttribute('xyz');
      if (raw !== null && !isVector(raw)) {
        node.setAttribute('xyz', '1 0 0');
        changed = true;
      }
    });
    return changed ? new XMLSerializer().serializeToString(document) : xml;
  } catch {
    return xml;
  }
}

function applyRenderMode(root, mode, edgeQueue) {
  const wireframe = mode === 'wireframe';
  const flatShading = mode === 'flat';
  const transparent = mode === 'xray';
  const opacity = transparent ? 0.32 : 1;
  const showEdges = mode === 'edges';
  const meshesNeedingEdges = [];
  root.traverse(object => {
    if (!object.isMesh || !object.material) return;
    const edges = object.children.find(child => child.name === GEOMETRY_EDGE_NAME);
    if (edges) {
      edges.visible = showEdges;
    } else if (showEdges && object.geometry?.attributes.position && !object.isSkinnedMesh && !object.isInstancedMesh) {
      meshesNeedingEdges.push(object);
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach(material => {
      if (material.wireframe === wireframe && material.flatShading === flatShading
          && material.transparent === transparent && material.opacity === opacity
          && material.depthWrite === !transparent) return;
      material.wireframe = wireframe;
      material.flatShading = flatShading;
      material.transparent = transparent;
      material.opacity = opacity;
      material.depthWrite = !transparent;
      material.needsUpdate = true;
    });
  });
  // 保留各模式原有折边效果。大网格的折边生成由队列交给后台线程。
  meshesNeedingEdges.forEach(mesh => edgeQueue.ensure(mesh));
}

// URDFLink 同时包含自身外观和下游关节，隐藏外观节点可以保留整棵运动树。
const linkVisuals = link => link?.children.filter(child => child.isURDFVisual) ?? [];

function isVisibleInScene(object) {
  for (let current = object; current; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
}

// 只测量当前 Link 的外观，排除关节下游、坐标轴和隐藏的零件。锚点保存在局部坐标系。
function linkAnchor(link) {
  const bounds = new THREE.Box3();
  for (const visual of linkVisuals(link)) {
    if (isVisibleInScene(visual)) bounds.expandByObject(visual);
  }
  if (bounds.isEmpty()) return null;
  const point = link.worldToLocal(bounds.getCenter(new THREE.Vector3()));
  return { node: link, point, radius: bounds.getSize(new THREE.Vector3()).length() / 2 };
}

// 渲染结束后复用世界变换投影一次。平移或试动关节不会重新测量网格或触发 React 渲染。
function positionLabel(element, anchor, camera, size, point, inset) {
  if (!element) return;
  if (!anchor) {
    element.hidden = true;
    return;
  }
  point.copy(anchor.point).applyMatrix4(anchor.node.matrixWorld);
  const distance = Math.max(0.01, point.distanceTo(camera.position));
  point.project(camera);
  const x = (point.x + 1) * size.x / 2;
  const y = (1 - point.y) * size.y / 2;
  element.hidden = !Number.isFinite(x + y) || Math.abs(point.z) > 1
    || x < inset + 4 || x > size.x - inset - 4 || y < 4 || y > size.y - 4 || size.x - inset * 2 < 340 || size.y < 180;
  if (element.hidden) return;

  // 靠近边缘时折向内侧，并给上方工具栏和下方方向标留出空间。
  const visibleHeight = camera.isOrthographicCamera
    ? camera.top - camera.bottom
    : 2 * Math.tan(camera.fov * Math.PI / 360) * distance;
  const radius = anchor.radius * size.y / visibleHeight;
  const reach = Math.min(150, size.y * 0.26, Math.max(46, Math.round(radius * 0.58)));
  // 首次显示优先靠近外侧。经过中心线时保留方向，空间不足再折返。
  const sideSpace = inset + Math.min(205, (size.x - 2 * inset) * 0.46);
  anchor.left ??= x < size.x / 2;
  if (x < sideSpace) anchor.left = false;
  if (size.x - x < sideSpace) anchor.left = true;
  const left = anchor.left;
  const below = y < reach + 80 && y + reach + 27 < size.y;
  element.classList.toggle('to-left', left);
  element.classList.toggle('to-bottom', below);
  element.style.setProperty('--reach', reach + 'px');
  element.style.setProperty('--available', Math.max(64, (left ? x : size.x - x) - inset - 100) + 'px');
  element.style.transform = 'translate(' + x + 'px,' + y + 'px)';
}

function renderedJoint(robot, name) {
  const joint = name && robot.joints?.[name];
  // 有环的 URDF 可能保留无法挂到机器人根节点的关节。只遍历场景里的支链。
  return joint?.isURDFJoint && robot.getObjectById(joint.id) === joint ? joint : null;
}

function clearHighlight(entries) {
  entries.forEach(({ object, original, highlight }) => {
    object.material = original;
    const materials = Array.isArray(highlight) ? highlight : [highlight];
    materials.forEach(material => material?.dispose());
  });
  entries.length = 0;
}

function frameBounds(bounds, camera, orbit, showcase = false) {
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.01);
  const verticalFov = THREE.MathUtils.degToRad(camera.fov);
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * (camera.aspect || 1));
  // 启动展示留出较少对焦边距，让零件细节在入口页清晰可见。
  const distance = radius / Math.sin(Math.min(verticalFov, horizontalFov) / 2) * (showcase ? 0.94 : 1.12);
  const direction = new THREE.Vector3(0.7, 1, showcase ? 0.48 : 0.62).normalize();
  camera.up.set(0, 0, 1);
  camera.position.copy(center).addScaledVector(direction, distance);
  camera.near = Math.max(radius / 1000, 0.0001);
  camera.far = Math.max(distance + radius * 10, 100);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  orbit.target.copy(center);
  orbit.minDistance = Math.max(radius / 100, 0.001);
  orbit.maxDistance = Math.max(distance * 8, 1);
  orbit.update();
  return radius;
}

function disposeObject(root) {
  root.traverse(object => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    materials.forEach(material => {
      Object.values(material).forEach(value => { if (value?.isTexture) value.dispose(); });
      material.dispose?.();
    });
  });
}

export default function RobotViewport({
  urdfText,
  cloud,
  previewObject = null,
  urdfPath,
  assetPaths,
  assetIndex,
  assetUrls,
  jointValues,
  showGrid,
  showAxes,
  resetSignal,
  fitSignal = 0,
  showcase = false,
  showLabels = false,
  onLoad,
  onError,
  expectedMeshCount = 0,
  onMeshLoad,
  onMeshError,
  onMeshStatus,
  showLinkFrames = false,
  linkFrameVisibility = null,
  renderMode = 'solid',
  theme = 'dark',
  upAxis = 'z',
  highlightedLink = '',
  highlightedJoint = '',
  isolatedJoint = '',
  onSelectLink,
}) {
  const mountRef = useRef(null);
  const cubeRef = useRef(null);
  const viewMotionRef = useRef(null);
  const labelRef = useRef(null);
  const anchorRef = useRef(null);
  const sceneRef = useRef(null);
  const robotRef = useRef(null);
  const previewRef = useRef(null);
  const previewFitRef = useRef(null);
  const robotFitRef = useRef(null);
  const userInteractedRef = useRef(false);
  const showcaseRef = useRef(showcase);
  const orbitRef = useRef(null);
  const cameraRef = useRef(null);
  const scheduleRenderRef = useRef(null);
  const onSelectLinkRef = useRef(onSelectLink);
  const renderModeRef = useRef(renderMode);
  const edgeQueueRef = useRef(null);
  if (!edgeQueueRef.current) {
    edgeQueueRef.current = createMeshEdgeQueue(
      () => renderModeRef.current === 'edges',
      () => scheduleRenderRef.current?.(),
    );
  }
  const edgeQueue = edgeQueueRef.current;
  const linkAxesRef = useRef(new Map());
  const linkFrameScaleRef = useRef(1);
  const gizmoGroupRef = useRef(null);
  const gizmoSceneRef = useRef(null);
  const highlightedMaterialsRef = useRef([]);
  const fittedIsolationRef = useRef(null);
  const fittedSignalRef = useRef(-1);
  const fittedCameraRef = useRef(null);
  const rendererRef = useRef(null);
  const [fatal, setFatal] = useState('');

  useEffect(() => {
    onSelectLinkRef.current = onSelectLink;
  }, [onSelectLink]);

  useEffect(() => {
    renderModeRef.current = renderMode;
  }, [renderMode]);

  useEffect(() => {
    showcaseRef.current = showcase;
  }, [showcase]);

  const measureRobotBounds = root => {
    // 只统计可见网格的几何包围盒，避免把坐标轴、辅助线或空对象算进去。
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    const meshBox = new THREE.Box3();
    root.traverseVisible(object => {
      if (!object.isMesh || !object.geometry) return;
      if (!object.geometry.attributes?.position?.count) return;
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      if (!object.geometry.boundingBox) return;
      meshBox.copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld);
      bounds.union(meshBox);
    });
    return bounds;
  };
  const [robotReady, setRobotReady] = useState(0);
  const [meshRevision, setMeshRevision] = useState(0);

  function createAxisLabel(text, color) {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, 96, 96);
    context.fillStyle = color;
    context.font = 'bold 54px Arial';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 48, 48);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
    sprite.scale.setScalar(0.28);
    return sprite;
  }

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;
    const scene = new THREE.Scene();
    sceneRef.current = scene;
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 1000);
    camera.up.set(0, 0, 1);
    camera.position.set(2.8, 3.8, 2.6);
    cameraRef.current = camera;

    let renderer;
    try {
      // 画布透明，工作台负责背景。模型、网格和方向标仍由 WebGL 绘制。
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (error) {
      setFatal('当前浏览器无法创建 WebGL 上下文，三维视图不可用。请检查显卡驱动，或开启浏览器的硬件加速后重试。');
      onError?.(error);
      return undefined;
    }
    rendererRef.current = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.autoClear = false;
    mount.appendChild(renderer.domElement);
    renderer.domElement.className = 'viewport-canvas';

    // 暖色主光塑造曲面，冷色轮廓光分离相邻零件。布局只影响画布尺寸。
    const ambient = new THREE.HemisphereLight('#f2f5fc', '#48464a', 1.11);
    ambient.name = 'helper-ambient';
    scene.add(ambient);
    const key = new THREE.DirectionalLight('#fff5e9', 2.9);
    key.name = 'helper-key';
    key.position.set(-3, 4, 7);
    key.shadow.normalBias = 0.003;
    key.shadow.bias = -0.00017;
    key.castShadow = true;
    scene.add(key);
    const rim = new THREE.PointLight('#d9efff', 2, 10);
    rim.name = 'helper-rim';
    rim.position.set(1, -2, 1.5);
    scene.add(rim);

    const grid = new THREE.GridHelper(5, 16);
    grid.material.transparent = true;
    grid.material.depthWrite = false;
    grid.material.vertexColors = false;
    // 在网格本地坐标中淡化外圈，旋转视角时仍保持中心刻度清晰。
    grid.material.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec2 ground;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n ground = position.xz;'
      );
      shader.fragmentShader = 'varying vec2 ground;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'diffuseColor.a *= 1.0 - smoothstep(0.72, 2.45, length(ground));\n #include <opaque_fragment>'
      );
    };
    // URDF/SolidWorks world convention in this project is XY horizontal and Z-up.
    grid.rotation.x = Math.PI / 2;
    grid.name = 'helper-grid';
    scene.add(grid);
    const axes = new THREE.AxesHelper(0.55);
    axes.rotation.x = Math.PI / 2;
    axes.visible = false;
    axes.name = 'helper-axes';
    scene.add(axes);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ color: '#00181d', opacity: 0.22 }));
    floor.rotation.x = 0;
    floor.position.z = -0.001;
    floor.receiveShadow = true;
    floor.name = 'helper-floor';
    scene.add(floor);

    const gizmoScene = new THREE.Scene();
    gizmoSceneRef.current = gizmoScene;
    const gizmoGroup = new THREE.Group();
    gizmoGroupRef.current = gizmoGroup;
    const gizmoCamera = new THREE.OrthographicCamera(-1.15, 1.15, 1.15, -1.15, 0.1, 10);
    const gizmoAxes = new THREE.AxesHelper(0.72);
    gizmoGroup.add(gizmoAxes);
    const xLabel = createAxisLabel('X', '#f17474');
    const yLabel = createAxisLabel('Y', '#72d7a1');
    const zLabel = createAxisLabel('Z', '#78a9f5');
    xLabel.position.set(0.93, 0, 0);
    yLabel.position.set(0, 0.93, 0);
    zLabel.position.set(0, 0, 0.93);
    gizmoGroup.add(xLabel, yLabel, zLabel);
    gizmoScene.add(gizmoGroup);

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.08;
    orbit.screenSpacePanning = true;
    orbit.rotateSpeed = 0.75;
    orbit.panSpeed = 0.75;
    orbit.zoomSpeed = 1.0;
    orbit.enablePan = true;
    // Keep the full vertical range; horizontal rotation stays unlimited like a CAD turntable.
    orbit.minPolarAngle = 0;
    orbit.maxPolarAngle = Math.PI;
    orbit.minDistance = 0.02;
    orbit.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    // Middle-button rotation matches the common SolidWorks interaction.
    orbit.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
    orbit.mouseButtons.RIGHT = THREE.MOUSE.PAN;
    // 用户重新拖动或缩放时，立即把镜头控制权交还给鼠标。
    const markInteraction = () => {
      viewMotionRef.current?.interrupt();
      userInteractedRef.current = true;
    };
    orbit.addEventListener('start', markInteraction);
    // 空场景时把观察点放在原点附近，模型加载后会由 fitCamera 重新居中。
    orbit.target.set(0, 0, 0.4);
    orbitRef.current = orbit;

    const canvas = renderer.domElement;
    const logicalSize = new THREE.Vector2();
    let sideInset = 0;
    let displayedCamera = camera;
    const baseQuaternion = new THREE.Quaternion();

    let frame = null;
    let renderFailed = false;
    const labelPoint = new THREE.Vector3();
    const render = now => {
      frame = null;
      try {
        viewMotionRef.current?.advance(now);
        // Damping emits another change while the camera is still moving.
        orbit.update();
        renderer.getSize(logicalSize);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, logicalSize.x, logicalSize.y);
        renderer.clear();
        // 绘制、拾取和标注使用同一帧的投影，防止切换到平行投影后点错零件。
        displayedCamera = viewMotionRef.current.projection();
        renderer.render(scene, displayedCamera);
        cubeRef.current?.update(displayedCamera);
        positionLabel(labelRef.current, anchorRef.current, displayedCamera, logicalSize, labelPoint, sideInset);
        if (!gizmoScene.visible) return;
        const gizmoSize = Math.min(88, Math.floor((logicalSize.x - 2 * sideInset) * 0.26), Math.floor(logicalSize.y * 0.2));
        if (gizmoSize < 20) return;
        const gizmoMargin = 14;
        renderer.clearDepth();
        gizmoCamera.position.copy(camera.position).sub(orbit.target).normalize().multiplyScalar(3);
        gizmoCamera.up.copy(camera.up);
        gizmoCamera.lookAt(0, 0, 0);
        const root = robotRef.current;
        gizmoGroup.quaternion.copy(root ? root.getWorldQuaternion(baseQuaternion) : baseQuaternion.identity());
        renderer.setScissor(gizmoMargin + sideInset, gizmoMargin, gizmoSize, gizmoSize);
        renderer.setViewport(gizmoMargin + sideInset, gizmoMargin, gizmoSize, gizmoSize);
        renderer.setScissorTest(true);
        renderer.render(gizmoScene, gizmoCamera);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, logicalSize.x, logicalSize.y);
      } catch (error) {
        renderFailed = true;
        if (frame !== null) cancelAnimationFrame(frame);
        onError?.(error);
      }
    };
    const scheduleRender = () => {
      if (frame === null && !renderFailed) frame = requestAnimationFrame(render);
    };
    viewMotionRef.current = createViewMotion(orbit, scheduleRender);
    scheduleRenderRef.current = scheduleRender;
    orbit.addEventListener('change', scheduleRender);

    const resize = () => {
      const width = mount.clientWidth || 640;
      const height = mount.clientHeight || 520;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
      // 沉浸模式将画面延伸到玻璃侧栏边缘，构图和方向标仍按中间可见区域计算。
      const viewWidth = Math.min(width, mount.parentElement.clientWidth || width);
      sideInset = (width - viewWidth) / 2;
      camera.aspect = viewWidth / height;
      if (sideInset) camera.setViewOffset(viewWidth, height, -sideInset, 0, width, height);
      else camera.clearViewOffset();
      renderer.setSize(width, height, false);
      if (showcaseRef.current && !userInteractedRef.current) robotFitRef.current?.();
      scheduleRender();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    window.addEventListener('resize', resize);
    resize();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let clickStart = null;
    const startClick = event => {
      clickStart = event.isPrimary && event.button === 0
        ? { id: event.pointerId, x: event.clientX, y: event.clientY }
        : null;
    };
    const cancelClick = () => { clickStart = null; };
    const trackClick = event => {
      if (clickStart?.id === event.pointerId
          && Math.hypot(event.clientX - clickStart.x, event.clientY - clickStart.y) > 5) cancelClick();
    };
    const selectLink = event => {
      trackClick(event);
      const isClick = clickStart?.id === event.pointerId;
      cancelClick();
      const notify = onSelectLinkRef.current;
      const robot = robotRef.current;
      if (!isClick || !robot || !notify) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
      robot.updateMatrixWorld(true);
      raycaster.setFromCamera(pointer, displayedCamera);
      const hit = raycaster.intersectObject(robot, true).find(item => item.object.isMesh && isVisibleInScene(item.object));
      // 复用上面的单击判定。网格外的地面也算空白，拖动和其他鼠标键不会触发取消。
      if (!hit) {
        notify(null);
        return;
      }
      let link = hit.object;
      while (link && !link.isURDFLink) link = link.parent;
      if (link?.urdfName) notify(link.urdfName);
    };
    canvas.addEventListener('pointerdown', startClick);
    canvas.addEventListener('pointermove', trackClick);
    canvas.addEventListener('pointerup', selectLink);
    canvas.addEventListener('pointercancel', cancelClick);

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      viewMotionRef.current = null;
      scheduleRenderRef.current = null;
      edgeQueue.cancel();
      resizeObserver.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', startClick);
      canvas.removeEventListener('pointermove', trackClick);
      canvas.removeEventListener('pointerup', selectLink);
      canvas.removeEventListener('pointercancel', cancelClick);
      orbit.removeEventListener('change', scheduleRender);
      orbit.removeEventListener('start', markInteraction);
      orbit.dispose();
      disposeObject(grid);
      disposeObject(axes);
      disposeObject(floor);
      disposeObject(gizmoScene);
      renderer.dispose();
      rendererRef.current = null;
      mount.removeChild(canvas);
      scene.clear();
      gizmoScene.clear();
      gizmoSceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !rendererRef.current) return;
    const isLight = theme === 'light';
    const grid = scene.getObjectByName('helper-grid');
    grid.material.color.set(isLight ? '#757971' : '#a8b7bd');
    // 仅加强地面线条的对比度，保留远端淡出和模型本身的照明。
    grid.material.opacity = isLight ? 0.28 : 0.21;
    const floor = scene.getObjectByName('helper-floor');
    floor.material.opacity = isLight ? 0.08 : 0.18;
    const key = scene.getObjectByName('helper-key');
    const span = showcase ? 1.9 : 5;
    Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.radius = showcase ? 4 : 1;
    key.intensity = showcase ? 3.7 : 2.9;
    scene.getObjectByName('helper-ambient').intensity = showcase ? 0.96 : 1.11;
    scene.getObjectByName('helper-rim').intensity = showcase ? 10 : 2;
    scheduleRenderRef.current?.();

    // 导入后立即释放启动页的阴影贴图和分度盘。
    if (!showcase) return;
    floor.material.opacity = isLight ? 0.12 : 0.25;
    const stage = createTurntable(isLight);
    scene.add(stage);
    return () => {
      scene.remove(stage);
      disposeObject(stage);
    };
  }, [theme, showcase]);

  useEffect(() => {
    if (gizmoGroupRef.current) gizmoGroupRef.current.quaternion.identity();
    scheduleRenderRef.current?.();
  }, [upAxis]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !rendererRef.current) return undefined;
    if (!urdfText) {
      scheduleRenderRef.current?.();
      return undefined;
    }
    const viewerXml = prepareViewerXml(urdfText, urdfPath, assetIndex ?? assetPaths);
    const manager = new THREE.LoadingManager(() => scheduleRenderRef.current?.());
    const loader = new URDFLoader(manager);
    loader.parseVisual = true;
    loader.parseCollision = false;
    let loadedMeshes = 0;
    let failedMeshes = 0;
    let disposed = false;
    onMeshStatus?.({ expected: expectedMeshCount, loaded: 0, failed: 0, pending: expectedMeshCount });
    const finishMesh = (path, assetPath, object, error) => {
      if (disposed) return;
      if (error || !object) {
        failedMeshes += 1;
        onMeshError?.({ path, assetPath, error: error || new Error('网格没有返回可渲染对象') });
      } else {
        let hasRenderableGeometry = false;
        let hasVertices = false;
        object.traverse?.(child => {
          if (child.isMesh && child.geometry) {
            hasRenderableGeometry = true;
            if (child.geometry.attributes?.position?.count > 0) hasVertices = true;
          }
        });
        if (!hasRenderableGeometry || !hasVertices) {
          failedMeshes += 1;
          onMeshError?.({ path, assetPath, error: new Error('文件已读取，但没有找到可渲染的三角网格') });
        } else {
          loadedMeshes += 1;
          onMeshLoad?.({ path, assetPath });
        }
      }
      onMeshStatus?.({ expected: expectedMeshCount, loaded: loadedMeshes, failed: failedMeshes, pending: Math.max(0, expectedMeshCount - loadedMeshes - failedMeshes) });
      if (object) applyRenderMode(object, renderModeRef.current, edgeQueue);
      scheduleRenderRef.current?.();
      if (loadedMeshes + failedMeshes >= expectedMeshCount) {
        requestAnimationFrame(() => {
          if (!disposed && isNewImport) applyFit();
        });
      }
    };
    loader.loadMeshCb = (path, manager, material, done) => {
      const unresolved = path.startsWith(UNRESOLVED_MESH);
      const assetPath = unresolved ? null : path;
      const reference = unresolved ? decodeURIComponent(path.slice(UNRESOLVED_MESH.length)) : path;
      const complete = (object, error) => {
        if (disposed) {
          if (object) disposeObject(object);
          return;
        }
        // 网格挂到外观节点后再刷新选择，避免较晚到达的子网格保留原色。
        done(object, error);
        finishMesh(reference, assetPath, object, error);
        if (object && !error) setMeshRevision(value => value + 1);
      };
      const url = assetUrls.get(assetPath);
      if (!url) {
        complete(null, new Error(`找不到网格文件 ${reference}`));
        return;
      }
      const fail = error => complete(null, error);
      if (/\.stl$/i.test(assetPath)) {
        new STLLoader(manager).load(url, geometry => {
          geometry.computeVertexNormals();
          const mesh = new THREE.Mesh(geometry, material || new THREE.MeshStandardMaterial({ color: '#a7b7bc', metalness: 0.45, roughness: 0.42 }));
          const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          meshMaterials.filter(Boolean).forEach(item => { item.side = THREE.DoubleSide; });
          complete(mesh);
        }, undefined, fail);
      } else if (/\.dae$/i.test(assetPath)) {
        new ColladaLoader(manager).load(url, result => complete(result.scene), undefined, fail);
      } else if (/\.obj$/i.test(assetPath)) {
        new OBJLoader(manager).load(url, result => {
          if (material) result.traverse(child => { if (child.isMesh) child.material = material; });
          complete(result);
        }, undefined, fail);
      } else if (/\.(glb|gltf)$/i.test(assetPath)) {
        new GLTFLoader(manager).load(url, result => complete(result.scene), undefined, fail);
      } else {
        fail(new Error(`暂不支持网格格式 ${assetPath}`));
      }
    };

    const fitCamera = () => {
      const robot = robotRef.current;
      const camera = cameraRef.current;
      const orbit = orbitRef.current;
      if (!robot || !camera || !orbit) return false;
      const bounds = measureRobotBounds(robot);
      if (bounds.isEmpty()) return false;
      viewMotionRef.current?.reset();
      const radius = frameBounds(bounds, camera, orbit, showcase);
      // 坐标轴按当前可见模型的包围球放大，孤立关节时随新视野重算，不影响左下方向标。
      linkFrameScaleRef.current = Math.max(radius * 0.20, 0.03);
      linkAxesRef.current.forEach(helper => helper.scale.setScalar(linkFrameScaleRef.current));
      scheduleRenderRef.current?.();
      return true;
    };

    const isNewImport = showcase || fittedSignalRef.current !== fitSignal || fittedCameraRef.current !== cameraRef.current;
    if (isNewImport) userInteractedRef.current = false;
    // 仅在首次成功对焦时淡入画布，不移动相机，也不为动效持续重绘三维场景。
    let reveal = isNewImport && !showcase;
    const fitTimers = [];
    const applyFit = () => {
      if (disposed || userInteractedRef.current) return;
      if (fitCamera()) {
        if (reveal && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          rendererRef.current?.domElement.animate?.([{ opacity: .72 }, { opacity: 1 }],
            { duration: 230, easing: 'ease-out' });
        }
        reveal = false;
        fittedSignalRef.current = fitSignal;
        fittedCameraRef.current = cameraRef.current;
      }
    };
    robotFitRef.current = fitCamera;

    let robot;
    try {
      robot = loader.parse(viewerXml, '');
    } catch (error) {
      onError?.(error);
      return undefined;
    }
    if (showcase) finishShowcase(robot);
    robotRef.current = robot;
    setRobotReady(value => value + 1);
    linkAxesRef.current.clear();
    Object.entries(robot.links || {}).forEach(([name, link]) => {
      const helper = new THREE.AxesHelper(1);
      // Link 原点常位于零件内部。辅助线在实体之后绘制，不写入深度，也不参与拾取。
      helper.setColors(0xf05150, 0x20b36b, 0x368df5);
      helper.material.depthTest = false;
      helper.material.depthWrite = false;
      helper.material.transparent = true;
      helper.renderOrder = 10;
      helper.scale.setScalar(linkFrameScaleRef.current);
      helper.name = `link-axis:${name}`;
      helper.raycast = () => {};
      // 由可见性 effect 统一同步当前 Link 设置及关节孤立状态。
      helper.visible = false;
      link.add(helper);
      linkAxesRef.current.set(name, helper);
    });
    // Keep the original URDF transform. The renderer is configured as Z-up.
    robot.rotation.x = 0;
    robot.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    scene.add(robot);
    applyRenderMode(robot, renderModeRef.current, edgeQueue);
    if (isNewImport && !showcase) {
      // expectedMeshCount 有时拿不到（例如 XACRO 或路径没被计入），
      // 先延迟一次对焦；网格晚到时还有一次 1.2 秒后的兜底。
      if (expectedMeshCount === 0) fitTimers.push(setTimeout(applyFit, 250));
      fitTimers.push(setTimeout(applyFit, 1200));
    }
    onLoad?.(robot);

    const syncValues = () => {
      Object.entries(jointValues || {}).forEach(([name, value]) => {
        if (robot.joints[name]) robot.joints[name].setJointValue(value);
      });
    };
    syncValues();
    if (showcase) applyFit();
    scheduleRenderRef.current?.();
    return () => {
      disposed = true;
      edgeQueue.cancel();
      fitTimers.forEach(timer => clearTimeout(timer));
      if (robotFitRef.current === fitCamera) robotFitRef.current = null;
      if (robotRef.current === robot) {
        anchorRef.current = null;
        clearHighlight(highlightedMaterialsRef.current);
        scene.remove(robot);
        disposeObject(robot);
        robotRef.current = null;
        fittedIsolationRef.current = null;
        linkAxesRef.current.clear();
        scheduleRenderRef.current?.();
      }
    };
  }, [urdfText, showcase, urdfPath, assetPaths, assetIndex, assetUrls, expectedMeshCount, onLoad, onError, onMeshLoad, onMeshError, onMeshStatus, upAxis]);

  useEffect(() => {
    const robot = robotRef.current;
    if (!robot) return;
    const joint = renderedJoint(robot, isolatedJoint);
    const endpoints = joint ? new Set([joint.parent, ...joint.children.filter(child => child.isURDFLink)]) : null;
    for (const [name, link] of Object.entries(robot.links)) {
      const visible = !endpoints || endpoints.has(link);
      linkVisuals(link).forEach(visual => { visual.visible = visible; });
      const axes = linkAxesRef.current.get(name);
      if (axes) axes.visible = visible && isLinkFrameVisible(name, linkFrameVisibility, showLinkFrames);
    }

    // 度量可见网格后对焦，试动期间保持用户的相机视角。
    const fitted = fittedIsolationRef.current;
    if (joint !== fitted && (joint || fitted)) {
      if (robotFitRef.current?.() || !joint) fittedIsolationRef.current = joint;
    }
    scheduleRenderRef.current?.();
  }, [isolatedJoint, robotReady, meshRevision, showLinkFrames, linkFrameVisibility]);

  useEffect(() => {
    const robot = robotRef.current;
    if (!robot) return;
    const entries = highlightedMaterialsRef.current;
    clearHighlight(entries);
    applyRenderMode(robot, renderMode, edgeQueue);
    const joint = renderedJoint(robot, highlightedJoint);
    const link = robot.links?.[highlightedLink];
    const highlight = joint ? JOINT_HIGHLIGHT : LINK_HIGHLIGHT;
    const selectionColor = new THREE.Color(highlight.color);
    const highlightMesh = object => {
      if (!object.isMesh || !object.material) return;
      const original = object.material;
      const clone = material => {
        if (!material) return material;
        const result = material.clone();
        result.color?.lerp(selectionColor, highlight.mix);
        result.emissive?.set(highlight.emissive);
        if ('emissiveIntensity' in result) result.emissiveIntensity = highlight.intensity;
        return result;
      };
      const tinted = Array.isArray(original) ? original.map(clone) : clone(original);
      entries.push({ object, original, highlight: tinted });
      object.material = tinted;
    };
    // 关节会带动整条下游支链，单选 Link 时只着色它自己的外观。
    if (joint) joint.traverseVisible(highlightMesh);
    else linkVisuals(link).forEach(visual => visual.traverseVisible(highlightMesh));
    scheduleRenderRef.current?.();
  }, [highlightedLink, highlightedJoint, isolatedJoint, robotReady, meshRevision, renderMode]);

  // 标注开关独立于材质，切换时不重复克隆整条支链的材质。
  useEffect(() => {
    const robot = robotRef.current;
    anchorRef.current = null;
    if (showLabels && robot) {
      // 坏模型可能含未连接到根的环。只能从机器人根节点确认可达后再向上求世界矩阵。
      if (highlightedJoint) {
        const joint = renderedJoint(robot, highlightedJoint);
        if (joint) anchorRef.current = { node: joint, point: new THREE.Vector3(), radius: 0 };
      } else {
        const link = robot.links?.[highlightedLink];
        if (link?.isURDFLink && robot.getObjectById(link.id) === link) {
          link.updateWorldMatrix(true, false);
          anchorRef.current = linkAnchor(link);
        }
      }
    }
    scheduleRenderRef.current?.();
  }, [showLabels, highlightedLink, highlightedJoint, isolatedJoint, robotReady, meshRevision]);

  useEffect(() => {
    const robot = robotRef.current;
    if (!robot) return;
    Object.entries(jointValues || {}).forEach(([name, value]) => {
      if (robot.joints[name]) robot.joints[name].setJointValue(value);
    });
    scheduleRenderRef.current?.();
  }, [jointValues]);

  // 点云与机器人共用基座坐标，不参与拾取、网格计数或高亮。
  useEffect(()=>{
    const robot=robotRef.current;
    if(!robot || !cloud) return;
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(cloud,3));
    const material=new THREE.PointsMaterial({color:0x2386ec,size:3,sizeAttenuation:false,transparent:true,opacity:.48,depthWrite:false});
    const dots=new THREE.Points(geometry,material);
    dots.raycast=()=>{};
    robot.add(dots);
    scheduleRenderRef.current?.();
    return ()=>{
      dots.removeFromParent();
      geometry.dispose();
      material.dispose();
      scheduleRenderRef.current?.();
    };
  },[cloud,robotReady]);

  useEffect(() => {
    if (previewRef.current) applyRenderMode(previewRef.current, renderMode, edgeQueue);
    const grid = sceneRef.current?.getObjectByName('helper-grid');
    const axes = sceneRef.current?.getObjectByName('helper-axes');
    if (grid) grid.visible = showGrid;
    if (axes) axes.visible = false;
    if (gizmoSceneRef.current) gizmoSceneRef.current.visible = showAxes;
    scheduleRenderRef.current?.();
  }, [renderMode, showGrid, showAxes]);

  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const orbit = orbitRef.current;
    if (!scene || !camera || !orbit || !previewObject) return undefined;
    previewObject.updateMatrixWorld(true);
    scene.add(previewObject);
    previewRef.current = previewObject;
    const fit = () => {
      const bounds = new THREE.Box3().setFromObject(previewObject);
      if (bounds.isEmpty()) return;
      viewMotionRef.current?.reset();
      frameBounds(bounds, camera, orbit);
      scheduleRenderRef.current?.();
    };
    previewFitRef.current = fit;
    fit();
    applyRenderMode(previewObject, renderModeRef.current, edgeQueue);
    scheduleRenderRef.current?.();
    return () => {
      edgeQueue.cancel();
      scene.remove(previewObject);
      if (previewRef.current === previewObject) previewRef.current = null;
      previewFitRef.current = null;
      disposeObject(previewObject);
      scheduleRenderRef.current?.();
    };
  }, [previewObject]);

  useEffect(() => {
    if (!resetSignal) return;
    if (previewRef.current && cameraRef.current && orbitRef.current) {
      previewFitRef.current?.();
      return;
    }
    robotFitRef.current?.();
  }, [resetSignal]);

  // 立方体与画布并列，点击切角不会触发模型拾取或 OrbitControls 拖动。
  return <>
    {showAxes && !showcase && !fatal && <ViewCube ref={cubeRef} onView={direction => {
      userInteractedRef.current = true;
      viewMotionRef.current?.start(direction);
    }} />}
    <div className="viewport-shell" ref={mountRef}>
      {showLabels && (highlightedJoint || highlightedLink) && (
        <div className="callout" ref={labelRef} data-joint={!!highlightedJoint} aria-hidden="true">
          <svg viewBox="0 0 86 38" preserveAspectRatio="none" fill="none">
            <path d="M0 37 40 1H86" stroke="currentColor" vectorEffect="non-scaling-stroke" />
          </svg>
          <span>{highlightedJoint || highlightedLink}</span>
        </div>
      )}
      {fatal && <div className="viewport-fatal"><strong>三维视图不可用</strong><span>{fatal}</span></div>}
    </div>
  </>;
}
