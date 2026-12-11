import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import URDFLoader from 'urdf-loader';
import { isLinkFrameVisible, resolveAssetPath } from '../lib/urdf';
import { createMeshEdgeQueue, GEOMETRY_EDGE_NAME } from '../lib/mesh-edges';

const UNRESOLVED_MESH = 'urdf-inspector:unresolved:';

// 单选 Link 用青绿，关节支链用蓝色。提高着色比例以免浅色网格冲淡选中状态。
const LINK_HIGHLIGHT_LIGHT = { color: '#29886d', mix: 0.91, emissive: '#123c32', intensity: 0.4 };
const LINK_HIGHLIGHT_DARK = { color: '#3fae90', mix: 0.94, emissive: '#153d36', intensity: 0.52 };
const JOINT_HIGHLIGHT_LIGHT = { color: '#416fb9', mix: 0.76, emissive: '#29436d', intensity: 0.55 };
const JOINT_HIGHLIGHT_DARK = { color: '#6096f8', mix: 0.97, emissive: '#244c99', intensity: 0.65 };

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

    const ambient = new THREE.HemisphereLight('#e6f1f5', '#14181c', 1.7);
    ambient.name = 'helper-ambient';
    scene.add(ambient);
    const key = new THREE.DirectionalLight('#f5f9ff', 2.3);
    key.name = 'helper-key';
    key.position.set(4, 8, 6);
    key.castShadow = true;
    scene.add(key);
    const rim = new THREE.PointLight('#EFF3ED', 0.6, 10);
    rim.name = 'helper-rim';
    rim.position.set(-3, 2, -2);
    scene.add(rim);

    const grid = new THREE.GridHelper(5, 16);
    grid.material.transparent = true;
    grid.material.depthWrite = false;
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
    const markInteraction = () => { userInteractedRef.current = true; };
    orbit.addEventListener('start', markInteraction);
    // 空场景时把观察点放在原点附近，模型加载后会由 fitCamera 重新居中。
    orbit.target.set(0, 0, 0.4);
    orbitRef.current = orbit;

    const canvas = renderer.domElement;
    const logicalSize = new THREE.Vector2();
    const baseQuaternion = new THREE.Quaternion();

    let frame = null;
    let renderFailed = false;
    const render = () => {
      frame = null;
      try {
        // Damping emits another change while the camera is still moving.
        orbit.update();
        renderer.getSize(logicalSize);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, logicalSize.x, logicalSize.y);
        renderer.clear();
        renderer.render(scene, camera);
        if (!gizmoScene.visible) return;
        const gizmoSize = Math.min(88, Math.floor(logicalSize.x * 0.26), Math.floor(logicalSize.y * 0.2));
        if (gizmoSize < 20) return;
        const gizmoMargin = 14;
        renderer.clearDepth();
        gizmoCamera.position.copy(camera.position).sub(orbit.target).normalize().multiplyScalar(3);
        gizmoCamera.up.copy(camera.up);
        gizmoCamera.lookAt(0, 0, 0);
        const root = robotRef.current;
        gizmoGroup.quaternion.copy(root ? root.getWorldQuaternion(baseQuaternion) : baseQuaternion.identity());
        renderer.setScissor(gizmoMargin, gizmoMargin, gizmoSize, gizmoSize);
        renderer.setViewport(gizmoMargin, gizmoMargin, gizmoSize, gizmoSize);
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
    scheduleRenderRef.current = scheduleRender;
    orbit.addEventListener('change', scheduleRender);

    const resize = () => {
      const width = mount.clientWidth || 640;
      const height = mount.clientHeight || 520;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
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
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(robot, true).find(item => item.object.isMesh && isVisibleInScene(item.object));
      let link = hit?.object;
      while (link && !link.isURDFLink) link = link.parent;
      if (link?.urdfName) notify(link.urdfName);
    };
    canvas.addEventListener('pointerdown', startClick);
    canvas.addEventListener('pointermove', trackClick);
    canvas.addEventListener('pointerup', selectLink);
    canvas.addEventListener('pointercancel', cancelClick);

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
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
    if (!scene) return;
    const isLight = theme === 'light';
    const grid = scene.getObjectByName('helper-grid');
    if (grid?.material) {
      const materials = Array.isArray(grid.material) ? grid.material : [grid.material];
      materials.forEach(material => {
        // GridHelper bakes dark teal vertex colors; turn them off so the grid can
        // follow the theme instead of staying dark in light mode.
        material.vertexColors = false;
        material.color?.set(showcase ? '#6294a8' : isLight ? '#6B756F' : '#838D85');
        material.opacity = showcase ? 0.24 : isLight ? 0.19 : 0.14;
        material.needsUpdate = true;
      });
    }
    // 启动预览使用较柔和的轮廓光。打开文件后恢复检查模型使用的中性照明。
    const ambient = scene.getObjectByName('helper-ambient');
    if (ambient) {
      ambient.color.set(showcase ? '#d0d8df' : '#e6f1f5');
      ambient.intensity = showcase ? 1.25 : isLight ? 1.35 : 1.65;
    }
    const key = scene.getObjectByName('helper-key');
    if (key) key.intensity = showcase ? 2.65 : isLight ? 2.2 : 2.35;
    const rim = scene.getObjectByName('helper-rim');
    if (rim) {
      rim.position.set(...(showcase ? [-1.5, -1.2, 1.8] : [-3, 2, -2]));
      rim.color.set(showcase ? '#80dce9' : '#EFF3ED');
      rim.intensity = showcase ? 8 : isLight ? 0.38 : 0.58;
    }
    const floor = scene.getObjectByName('helper-floor');
    if (floor?.material) floor.material.opacity = showcase ? 0.3 : isLight ? 0.1 : 0.22;
    scheduleRenderRef.current?.();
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
      const radius = frameBounds(bounds, camera, orbit, showcase);
      linkFrameScaleRef.current = Math.max(radius * 0.12, 0.02);
      linkAxesRef.current.forEach(helper => helper.scale.setScalar(linkFrameScaleRef.current));
      scheduleRenderRef.current?.();
      return true;
    };

    const isNewImport = showcase || fittedSignalRef.current !== fitSignal || fittedCameraRef.current !== cameraRef.current;
    if (isNewImport) userInteractedRef.current = false;
    const fitTimers = [];
    const applyFit = () => {
      if (disposed || userInteractedRef.current) return;
      if (fitCamera()) {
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
    robotRef.current = robot;
    setRobotReady(value => value + 1);
    linkAxesRef.current.clear();
    Object.entries(robot.links || {}).forEach(([name, link]) => {
      const helper = new THREE.AxesHelper(1);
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
    const jointHighlight = theme === 'dark' ? JOINT_HIGHLIGHT_DARK : JOINT_HIGHLIGHT_LIGHT;
    const linkHighlight = theme === 'dark' ? LINK_HIGHLIGHT_DARK : LINK_HIGHLIGHT_LIGHT;
    const highlight = joint ? jointHighlight : linkHighlight;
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
  }, [highlightedLink, highlightedJoint, isolatedJoint, robotReady, meshRevision, renderMode, theme]);

  useEffect(() => {
    const robot = robotRef.current;
    if (!robot) return;
    Object.entries(jointValues || {}).forEach(([name, value]) => {
      if (robot.joints[name]) robot.joints[name].setJointValue(value);
    });
    scheduleRenderRef.current?.();
  }, [jointValues]);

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

  return <div className="viewport-shell" ref={mountRef}>
    {fatal && <div className="viewport-fatal"><strong>三维视图不可用</strong><span>{fatal}</span></div>}
  </div>;
}
