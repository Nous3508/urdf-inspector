import JSZip from 'jszip';
import { normalizePath } from './urdf';

export async function readInputFile(file) {
  const files = new Map();
  if (file.name.toLowerCase().endsWith('.zip')) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.values(zip.files).filter(entry => !entry.dir);
    for (const entry of entries) {
      const path = normalizePath(entry.name);
      files.set(path, await entry.async('uint8array'));
    }
  } else {
    files.set(normalizePath(file.name), new Uint8Array(await file.arrayBuffer()));
  }
  const urdfPaths = [...files.keys()].filter(path => /\.(urdf|xacro)$/i.test(path));
  if (!urdfPaths.length) throw new Error('压缩包中没有找到 .urdf 或 .xacro 文件。');
  const preferred = urdfPaths.find(path => /(^|\/)urdf(\/|$)/i.test(path)) || urdfPaths.find(path => /robot|model|description/i.test(path)) || urdfPaths[0];
  return { files, urdfPaths, preferredUrdf: preferred };
}

export async function readFolderFiles(fileList, currentUrdfPath = '') {
  const files = new Map();
  let totalSize = 0;
  for (const file of fileList) {
    const path = normalizePath(file.webkitRelativePath || file.name);
    files.set(path, new Uint8Array(await file.arrayBuffer()));
    totalSize += file.size;
  }
  const urdfPaths = [...files.keys()].filter(path => /\.(urdf|xacro)$/i.test(path));
  if (!urdfPaths.length) throw new Error('文件夹中没有找到 .urdf 或 .xacro 文件。');
  const current = normalizePath(currentUrdfPath).toLowerCase();
  const currentName = current.split('/').pop();
  const preferred = (current && urdfPaths.find(path => {
    const lower = path.toLowerCase();
    return lower === current || lower.endsWith(`/${current}`) || (currentName && lower.endsWith(`/${currentName}`));
  })) || urdfPaths.find(path => /(^|\/)urdf(\/|$)/i.test(path)) || urdfPaths.find(path => /robot|model|description/i.test(path)) || urdfPaths[0];
  const folderName = fileList[0]?.webkitRelativePath?.split('/')[0] || '';
  return { files, urdfPaths, preferredUrdf: preferred, totalSize, folderName };
}

export function buildAssetUrls(files) {
  const urls = new Map();
  for (const [path, data] of files) {
    const lower = path.toLowerCase();
    const type = lower.endsWith('.stl') ? 'model/stl' : lower.endsWith('.dae') ? 'model/vnd.collada+xml' : lower.endsWith('.obj') ? 'text/plain' : lower.endsWith('.glb') ? 'model/gltf-binary' : lower.endsWith('.gltf') ? 'model/gltf+json' : lower.endsWith('.png') ? 'image/png' : lower.endsWith('.jpg') || lower.endsWith('.jpeg') ? 'image/jpeg' : 'application/octet-stream';
    urls.set(path, URL.createObjectURL(new Blob([data], { type })));
  }
  return urls;
}

export function revokeAssetUrls(urls) {
  urls?.forEach(url => URL.revokeObjectURL(url));
}

export function decodeText(data) {
  // 部分 SolidWorks/ROS 工程会用 GBK 等非 UTF-8 编码，先读 XML 声明再决定解码方式。
  const head = String.fromCharCode(...data.slice(0, 256));
  const declared = head.match(/<\?xml[^>]*encoding=["']([^"']+)["']/i)?.[1];
  const candidates = declared ? [declared, 'utf-8'] : ['utf-8'];
  for (const encoding of candidates) {
    try {
      return new TextDecoder(encoding).decode(data);
    } catch { /* 浏览器不支持该编码时回退到 UTF-8 */ }
  }
  return new TextDecoder('utf-8').decode(data);
}
