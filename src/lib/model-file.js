import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';

const occtWasm = typeof __OCCT_WASM_BASE64__ !== 'undefined' ? __OCCT_WASM_BASE64__ : '';

export const MODEL_EXTENSIONS = ['stl', 'obj', 'ply', 'glb', 'gltf', 'dae', '3mf', 'stp', 'step'];

const DEFAULT_COLOR = 0x9fb3c8;

function modelMaterial(color = DEFAULT_COLOR) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: 0.08,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });
}

function ensureMaterials(root, shadows = true) {
  root.traverse(object => {
    if (!object.isMesh) return;
    object.castShadow = shadows;
    object.receiveShadow = shadows;
    if (!object.material) object.material = modelMaterial();
  });
}

function countStats(root) {
  let meshes = 0;
  let triangles = 0;
  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;
    meshes += 1;
    const geometry = object.geometry;
    if (geometry.index) triangles += geometry.index.count / 3;
    else if (geometry.attributes.position) triangles += geometry.attributes.position.count / 3;
  });
  return { meshes, triangles: Math.round(triangles) };
}

function hadWasmInline(value) {
  return typeof value === 'string' && value.length > 0;
}

async function parseStep(buffer) {
  const { default: createOcct } = await import('occt-import-js');
  if (!hadWasmInline(occtWasm)) throw new Error('STEP 解析器缺少 WASM');
  const base64 = occtWasm.includes(',') ? occtWasm.split(',')[1] : occtWasm;
  const binary = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  const occt = await createOcct({ wasmBinary: binary.buffer });
  const result = occt.ReadStepFile(new Uint8Array(buffer), null);
  if (!result?.success) throw new Error('STEP 解析失败，文件可能不是有效的 AP203/AP214/AP242 模型');
  const group = new THREE.Group();
  const material = modelMaterial();
  result.meshes.forEach(mesh => {
    const geometry = new THREE.BufferGeometry();
    const position = mesh.attributes?.position?.array;
    if (!position) return;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    const normal = mesh.attributes?.normal?.array;
    if (normal) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    if (mesh.index?.array) geometry.setIndex(new THREE.Uint32BufferAttribute(mesh.index.array, 1));
    if (!normal) geometry.computeVertexNormals();
    const object = new THREE.Mesh(geometry, material);
    object.castShadow = false;
    object.receiveShadow = false;
    group.add(object);
  });
  return group;
}

export async function loadModelFile(file, onStatus) {
  const extension = (file.name.split('.').pop() || '').toLowerCase();
  if (!MODEL_EXTENSIONS.includes(extension)) {
    throw new Error(`不支持的文件格式 .${extension || '?'}`);
  }
  onStatus?.(`读取 ${extension.toUpperCase()}…`);
  const buffer = await file.arrayBuffer();
  let object;
  let shadows = true;
  if (extension === 'stl') {
    const geometry = new STLLoader().parse(buffer);
    geometry.computeVertexNormals();
    object = new THREE.Mesh(geometry, modelMaterial());
  } else if (extension === 'obj') {
    object = new OBJLoader().parse(new TextDecoder().decode(buffer));
  } else if (extension === 'ply') {
    const geometry = new PLYLoader().parse(buffer);
    geometry.computeVertexNormals();
    object = new THREE.Mesh(geometry, modelMaterial());
  } else if (extension === 'glb' || extension === 'gltf') {
    const gltf = await new GLTFLoader().parseAsync(buffer, '');
    object = gltf.scene;
  } else if (extension === 'dae') {
    const collada = new ColladaLoader().parse(new TextDecoder().decode(buffer), '');
    object = collada.scene;
  } else if (extension === '3mf') {
    object = new ThreeMFLoader().parse(buffer);
  } else {
    onStatus?.('解析 STEP，首次使用需要编译 OCCT…');
    object = await parseStep(buffer);
    shadows = false;
  }

  ensureMaterials(object, shadows);
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const dimensions = box.getSize(new THREE.Vector3());
  const maxDimension = Math.max(dimensions.x, dimensions.y, dimensions.z);
  const stats = countStats(object);
  const root = new THREE.Group();
  root.name = 'standalone-model';
  root.add(object);
  if (maxDimension > 0) {
    root.scale.setScalar(1.6 / maxDimension);
    root.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(root);
    const center = scaledBox.getCenter(new THREE.Vector3());
    root.position.sub(center);
  }
  return {
    object: root,
    name: file.name,
    format: extension.toUpperCase(),
    fileSize: file.size,
    dimensions: dimensions.toArray(),
    meshes: stats.meshes,
    triangles: stats.triangles,
  };
}