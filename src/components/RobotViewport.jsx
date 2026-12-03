import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import URDFLoader from 'urdf-loader';
import { resolveAssetPath } from '../lib/urdf';

function rewriteAssetReferences(xml, urdfPath, assetPaths) {
  return xml.replace(/(filename\s*=\s*["'])(.*?)(["'])/gi, (match, prefix, reference, suffix) => {
    const resolved = resolveAssetPath(urdfPath, reference, assetPaths);
    const found = assetPaths.find(path => path.toLowerCase() === resolved.toLowerCase());
    return found ? `${prefix}${found}${suffix}` : match;
  });
}

/**
 * 网格加载前把非法的 origin/axis 归零。
 * urdf-loader 遇到 "0 0" 这类残缺向量会算出 NaN 变换，导致整个模型的包围盒变成 NaN，
 * 相机随之中招、视口直接空白。静态检查仍然会把这些值报出来，但视图先保证能看。
 */
function sanitizeForViewer(xml) {
  try {
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    if (document.querySelector('parsererror')) return xml;
    const isVector = value => {
      if (value === null || value === undefined) return false;
      const parts = String(value).trim().split(/\s+/);
      return parts.length === 3 && parts.every(part => Number.isFinite(Number(part)));
    };
    let changed = false;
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

function applyRenderMode(root, mode) {
  root.traverse(object => {
    if (object.isMesh && object.material) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => {
        material.wireframe = mode === 'wireframe';
        material.flatShading = mode === 'flat';
        material.transparent = mode === 'xray';
        material.opacity = mode === 'xray' ? 0.32 : 1;
        material.depthWrite = mode !== 'xray';
        material.needsUpdate = true;
      });
    }
  });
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
  assetUrls,
  jointValues,
  showGrid,
  showAxes,
  resetSignal,
  fitSignal = 0,
  onLoad,
  onError,
  expectedMeshCount = 0,
  onMeshLoad,
  onMeshError,
  onMeshStatus,
  showLinkFrames = false,
  linkFrameVisibility = {},
  renderMode = 'solid',
  theme = 'dark',
  upAxis = 'z',
  highlightedLink = '',
}) {
  const mountRef = useRef(null);
  const sceneRef = useRef(null);
  const robotRef = useRef(null);
  const previewRef = useRef(null);
  const previewFitRef = useRef(null);
  const robotFitRef = useRef(null);
  const userInteractedRef = useRef(false);
  const orbitRef = useRef(null);
  const cameraRef = useRef(null);
  const frameRef = useRef(null);
  const linkAxesRef = useRef(new Map());
  const gizmoGroupRef = useRef(null);
  const gizmoSceneRef = useRef(null);
  const highlightedMaterialsRef = useRef([]);
  const fittedSignalRef = useRef(-1);
  const fittedCameraRef = useRef(null);
  const rendererRef = useRef(null);
  const [fatal, setFatal] = useState('');

  const measureRobotBounds = root => {
    // 只统计可见网格的几何包围盒，避免把坐标轴、辅助线或空对象算进去。
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    const meshBox = new THREE.Box3();
    root.traverse(object => {
      if (!object.isMesh || object.visible === false || !object.geometry) return;
      if (!object.geometry.attributes?.position?.count) return;
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      if (!object.geometry.boundingBox) return;
      meshBox.copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld);
      bounds.union(meshBox);
    });
    return bounds.isEmpty() ? new THREE.Box3().setFromObject(root) : bounds;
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
    scene.background = new THREE.Color('#071014');
    sceneRef.current = scene;
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 1000);
    camera.up.set(0, 0, 1);
    camera.position.set(2.4, 2.8, 1.8);
    cameraRef.current = camera;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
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
    const rim = new THREE.PointLight('#6096F8', 0.85, 10);
    rim.name = 'helper-rim';
    rim.position.set(-3, 2, -2);
    scene.add(rim);

    const grid = new THREE.GridHelper(5, 20, '#1d4f54', '#11272d');
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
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

    const resize = () => {
      const width = mount.clientWidth || 640;
      const height = mount.clientHeight || 520;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    resize();

    const animate = () => {
      frameRef.current = requestAnimationFrame(animate);
      try {
        orbit.update();
        const drawingSize = new THREE.Vector2();
        renderer.getDrawingBufferSize(drawingSize);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, drawingSize.x, drawingSize.y);
        renderer.clear();
        renderer.render(scene, camera);
        renderer.clearDepth();
        const gizmoSize = Math.min(Math.round(104 * Math.min(window.devicePixelRatio, 2)), Math.round(drawingSize.x * 0.2), Math.round(drawingSize.y * 0.2));
        const gizmoMargin = Math.round(16 * Math.min(window.devicePixelRatio, 2));
        const target = orbit.target;
        gizmoCamera.position.copy(camera.position).sub(target).normalize().multiplyScalar(3);
        gizmoCamera.up.copy(camera.up);
        gizmoCamera.lookAt(0, 0, 0);
        const baseLink = robotRef.current?.links?.base_link || robotRef.current?.links?.baseLink || robotRef.current?.links?.BaseLink;
        if (baseLink) {
          // 场景已经是 Z-up，方向标直接跟随 base_link 的世界姿态即可；
          // 之前额外叠加的 X 轴 90° 旋转会让 Y 显示为朝上，与 Z-up 约定相反。
          const baseQuaternion = new THREE.Quaternion();
          baseLink.getWorldQuaternion(baseQuaternion);
          gizmoGroup.quaternion.copy(baseQuaternion);
        }
        gizmoCamera.updateProjectionMatrix();
        renderer.setScissor(gizmoMargin, gizmoMargin, gizmoSize, gizmoSize);
        renderer.setViewport(gizmoMargin, gizmoMargin, gizmoSize, gizmoSize);
        renderer.setScissorTest(true);
        renderer.render(gizmoScene, gizmoCamera);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, drawingSize.x, drawingSize.y);
      } catch (error) {
        cancelAnimationFrame(frameRef.current);
        onError?.(error);
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(frameRef.current);
      resizeObserver.disconnect();
      orbit.removeEventListener('start', markInteraction);
      orbit.dispose();
      renderer.dispose();
      rendererRef.current = null;
      mount.removeChild(renderer.domElement);
      scene.clear();
      gizmoScene.clear();
      gizmoSceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const isLight = theme === 'light';
    scene.background.set(isLight ? '#B4BFC8' : '#141518');
    const grid = scene.getObjectByName('helper-grid');
    if (grid?.material) {
      const materials = Array.isArray(grid.material) ? grid.material : [grid.material];
      materials.forEach(material => {
        // GridHelper bakes dark teal vertex colors; turn them off so the grid can
        // follow the theme instead of staying dark in light mode.
        material.vertexColors = false;
        material.color?.set(isLight ? '#8E9BA5' : '#3E454C');
        material.opacity = isLight ? 0.82 : 0.55;
        material.needsUpdate = true;
      });
    }
    const ambient = scene.getObjectByName('helper-ambient');
    if (ambient) ambient.intensity = isLight ? 1.35 : 1.65;
    const key = scene.getObjectByName('helper-key');
    if (key) key.intensity = isLight ? 2.2 : 2.35;
    const rim = scene.getObjectByName('helper-rim');
    if (rim) rim.intensity = isLight ? 0.45 : 0.9;
    const floor = scene.getObjectByName('helper-floor');
    if (floor?.material) floor.material.opacity = isLight ? 0.1 : 0.22;
  }, [theme]);

  useEffect(() => {
    if (gizmoGroupRef.current) gizmoGroupRef.current.quaternion.identity();
  }, [upAxis]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !rendererRef.current) return undefined;
    if (!urdfText) {
      if (robotRef.current) {
        scene.remove(robotRef.current);
        disposeObject(robotRef.current);
        robotRef.current = null;
      }
      return undefined;
    }
    if (robotRef.current) {
      scene.remove(robotRef.current);
      disposeObject(robotRef.current);
    }
    robotRef.current = null;

    const rewritten = rewriteAssetReferences(urdfText, urdfPath, assetPaths);
    const viewerXml = sanitizeForViewer(rewritten);
    const loader = new URDFLoader();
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
      if (loadedMeshes + failedMeshes >= expectedMeshCount) {
        setMeshRevision(value => value + 1);
        requestAnimationFrame(() => {
          if (!disposed && isNewImport) applyFit();
        });
      }
    };
    loader.loadMeshCb = (path, manager, material, done) => {
      const clean = path.split('?')[0];
      const assetPath = assetPaths.find(candidate => candidate.toLowerCase() === clean.toLowerCase()) || resolveAssetPath(urdfPath, clean, assetPaths);
      const url = assetUrls.get(assetPath) || assetUrls.get(clean);
      if (!url) {
        const error = new Error(`找不到网格文件 ${path}`);
        finishMesh(path, assetPath, null, error);
        done(null, error);
        return;
      }
      if (/\.stl$/i.test(assetPath)) {
        new STLLoader(manager).load(url, geometry => {
          geometry.computeVertexNormals();
          const mesh = new THREE.Mesh(geometry, material || new THREE.MeshStandardMaterial({ color: '#a7b7bc', metalness: 0.45, roughness: 0.42 }));
          const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          meshMaterials.filter(Boolean).forEach(item => { item.side = THREE.DoubleSide; });
          finishMesh(path, assetPath, mesh);
          done(mesh);
        }, undefined, error => { finishMesh(path, assetPath, null, error); done(null, error); });
      } else if (/\.dae$/i.test(assetPath)) {
        new ColladaLoader(manager).load(url, result => { finishMesh(path, assetPath, result.scene); done(result.scene); }, undefined, error => { finishMesh(path, assetPath, null, error); done(null, error); });
      } else if (/\.obj$/i.test(assetPath)) {
        new OBJLoader(manager).load(url, result => {
          if (material) result.traverse(child => { if (child.isMesh) child.material = material; });
          finishMesh(path, assetPath, result);
          done(result);
        }, undefined, error => { finishMesh(path, assetPath, null, error); done(null, error); });
      } else if (/\.(glb|gltf)$/i.test(assetPath)) {
        new GLTFLoader(manager).load(url, result => { finishMesh(path, assetPath, result.scene); done(result.scene); }, undefined, error => { finishMesh(path, assetPath, null, error); done(null, error); });
      } else {
        const error = new Error(`暂不支持网格格式 ${assetPath}`);
        finishMesh(path, assetPath, null, error);
        done(null, error);
      }
    };

    const fitCamera = () => {
      const robot = robotRef.current;
      const camera = cameraRef.current;
      const orbit = orbitRef.current;
      if (!robot || !camera || !orbit) return false;
      robot.updateMatrixWorld(true);
      const bounds = measureRobotBounds(robot);
      if (bounds.isEmpty()) return false;
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const sphereRadius = Math.max(size.length() / 2, 0.01);
      const verticalFov = THREE.MathUtils.degToRad(camera.fov);
      const aspect = camera.aspect || 1;
      const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
      const limitingFov = Math.min(verticalFov, horizontalFov);
      // 包围球完整进入视锥所需的距离；1.12 留一点边距。
      const distance = sphereRadius / Math.sin(limitingFov / 2) * 1.12;
      const direction = new THREE.Vector3(0.12, 1, 0.12).normalize();
      const linkAxisSize = Math.max(sphereRadius * 0.12, 0.02);
      linkAxesRef.current.forEach(helper => helper.scale.setScalar(linkAxisSize));
      camera.up.set(0, 0, 1);
      camera.position.copy(center).addScaledVector(direction, distance);
      camera.near = Math.max(sphereRadius / 1000, 0.0001);
      camera.far = Math.max(distance + sphereRadius * 10, 100);
      camera.lookAt(center);
      camera.updateProjectionMatrix();
      orbit.target.copy(center);
      orbit.minDistance = Math.max(sphereRadius / 100, 0.001);
      orbit.maxDistance = Math.max(distance * 8, 1);
      orbit.update();
      return true;
    };

    const isNewImport = fittedSignalRef.current !== fitSignal || fittedCameraRef.current !== cameraRef.current;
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
      if (['base_link', 'baseLink', 'BaseLink'].includes(name)) return;
      const helper = new THREE.AxesHelper(1);
      helper.name = `link-axis:${name}`;
      helper.raycast = () => {};
      helper.visible = showLinkFrames && linkFrameVisibility[name] !== false;
      link.add(helper);
      linkAxesRef.current.set(name, helper);
    });
    // Keep the original URDF transform. The renderer is configured as Z-up.
    robot.rotation.x = 0;
    robot.traverse(object => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    scene.add(robot);
    applyRenderMode(robot, renderMode);
    if (isNewImport) {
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
    return () => {
      disposed = true;
      fitTimers.forEach(timer => clearTimeout(timer));
      if (robotFitRef.current === fitCamera) robotFitRef.current = null;
      if (robotRef.current === robot) {
        scene.remove(robot);
        disposeObject(robot);
        robotRef.current = null;
      }
    };
  }, [urdfText, urdfPath, assetPaths, assetUrls, expectedMeshCount, onLoad, onError, onMeshLoad, onMeshError, onMeshStatus, upAxis]);

  useEffect(() => {
    linkAxesRef.current.forEach((helper, name) => {
      helper.visible = showLinkFrames && linkFrameVisibility[name] !== false;
    });
  }, [showLinkFrames, linkFrameVisibility, robotReady]);

  useEffect(() => {
    highlightedMaterialsRef.current.forEach(({ object, material }) => {
      object.material = material;
    });
    highlightedMaterialsRef.current = [];
    const link = robotRef.current?.links?.[highlightedLink];
    if (!link) return;

    const highlightOwnLink = node => {
      node.children.forEach(child => {
        // A link object contains its downstream joints and links. Stop at
        // those boundaries so selecting one link cannot color its children.
        if (child.isURDFJoint || child.isURDFLink) return;
        if (child.isMesh && child.material) {
          const originalMaterial = child.material;
          const cloneMaterial = Array.isArray(originalMaterial)
            ? originalMaterial.map(material => material.clone())
            : originalMaterial.clone();
          const materials = Array.isArray(cloneMaterial) ? cloneMaterial : [cloneMaterial];
          materials.forEach(material => {
            material.color?.set('#6096F8');
            material.emissive?.set('#6096F8');
            if ('emissiveIntensity' in material) material.emissiveIntensity = 0.8;
          });
          highlightedMaterialsRef.current.push({ object: child, material: originalMaterial });
          child.material = cloneMaterial;
        }
        highlightOwnLink(child);
      });
    };
    highlightOwnLink(link);
  }, [highlightedLink, robotReady, meshRevision, renderMode]);

  useEffect(() => {
    const robot = robotRef.current;
    if (!robot) return;
    Object.entries(jointValues || {}).forEach(([name, value]) => {
      if (robot.joints[name]) robot.joints[name].setJointValue(value);
    });
  }, [jointValues]);

  useEffect(() => {
    const robot = robotRef.current;
    if (robot) applyRenderMode(robot, renderMode);
    if (previewRef.current) applyRenderMode(previewRef.current, renderMode);
    const grid = sceneRef.current?.getObjectByName('helper-grid');
    const axes = sceneRef.current?.getObjectByName('helper-axes');
    if (grid) grid.visible = showGrid;
    if (axes) axes.visible = false;
    if (gizmoSceneRef.current) gizmoSceneRef.current.visible = showAxes;
  }, [renderMode, showGrid, showAxes]);

  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const orbit = orbitRef.current;
    if (!scene || !camera || !orbit || !previewObject) return undefined;
    if (robotRef.current) {
      scene.remove(robotRef.current);
      disposeObject(robotRef.current);
      robotRef.current = null;
    }
    previewObject.updateMatrixWorld(true);
    scene.add(previewObject);
    previewRef.current = previewObject;
    const fit = () => {
      const bounds = new THREE.Box3().setFromObject(previewObject);
      if (bounds.isEmpty()) return;
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const sphereRadius = Math.max(size.length() / 2, 0.01);
      const verticalFov = THREE.MathUtils.degToRad(camera.fov);
      const aspect = camera.aspect || 1;
      const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
      const distance = sphereRadius / Math.sin(Math.min(verticalFov, horizontalFov) / 2) * 1.12;
      const direction = new THREE.Vector3(0.12, 1, 0.12).normalize();
      camera.up.set(0, 0, 1);
      camera.position.copy(center).addScaledVector(direction, distance);
      camera.near = Math.max(sphereRadius / 1000, 0.0001);
      camera.far = Math.max(distance + sphereRadius * 10, 100);
      camera.lookAt(center);
      camera.updateProjectionMatrix();
      orbit.target.copy(center);
      orbit.minDistance = Math.max(sphereRadius / 100, 0.001);
      orbit.maxDistance = Math.max(distance * 8, 1);
      orbit.update();
    };
    previewFitRef.current = fit;
    fit();
    applyRenderMode(previewObject, renderMode);
    return () => {
      scene.remove(previewObject);
      if (previewRef.current === previewObject) previewRef.current = null;
      previewFitRef.current = null;
      disposeObject(previewObject);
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

  return <div className="viewport-shell" ref={mountRef}>{fatal && <div className="viewport-fatal"><strong>三维视图不可用</strong><span>{fatal}</span></div>}</div>;
}
