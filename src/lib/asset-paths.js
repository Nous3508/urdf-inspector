export function normalizePath(value = '') {
  return value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\//, '');
}

export function posixNormalize(value = '') {
  const parts = normalizePath(value).split('/');
  const result = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') result.pop();
    else result.push(part);
  }
  return result.join('/');
}

export function createAssetIndex(filesOrPaths = []) {
  const entries = filesOrPaths instanceof Map ? [...filesOrPaths.entries()] : filesOrPaths.map(path => [path, null]);
  const paths = new Map();
  const basenames = new Map();
  const packageRoots = new Map();
  const manifestRoots = new Set();
  const add = (index, key, item) => {
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(item);
  };
  for (const [path, data] of entries) {
    const normalized = posixNormalize(path);
    const basename = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase();
    add(paths, normalized.toLowerCase(), { path, normalized });
    add(basenames, basename, { path, normalized });
    if (basename === 'package.xml' && data) {
      const xml = new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml');
      const manifest = xml.documentElement;
      const name = manifest?.tagName === 'package' ? [...manifest.children].find(child => child.tagName === 'name')?.textContent.trim() : '';
      const root = normalized.split('/').slice(0, -1).join('/');
      // A manifest with no usable package name still establishes a package boundary.
      manifestRoots.add(root);
      if (name) add(packageRoots, name, root);
    }
  }
  return { paths, basenames, packageRoots, manifestRoots };
}

export function asAssetIndex(assetPathsOrIndex) {
  return Array.isArray(assetPathsOrIndex) || assetPathsOrIndex instanceof Map ? createAssetIndex(assetPathsOrIndex) : assetPathsOrIndex;
}

function uniquePath(entries = []) {
  return entries.length === 1 ? entries[0].path : null;
}

function exactPath(index, normalized) {
  const matches = index.paths.get(normalized.toLowerCase()) || [];
  return uniquePath(matches.filter(entry => entry.normalized === normalized)) || uniquePath(matches);
}

export function resolveAssetPath(urdfPath, reference, assetPathsOrIndex = []) {
  const index = asAssetIndex(assetPathsOrIndex);
  if (!reference?.trim()) return null;
  const cleanRef = normalizePath(reference.trim().split('?')[0]);
  const urdfDirectory = posixNormalize(urdfPath).split('/').slice(0, -1).join('/');
  const packageRef = cleanRef.match(/^package:\/\/([^/]+)\/(.+)$/i);
  if (packageRef) {
    const [, name, resource] = packageRef;
    if (resource.split('/').includes('..')) return null;
    const packageFile = posixNormalize(resource);
    const declared = index.packageRoots.get(name);
    if (declared) {
      const containing = declared.filter(root => root === '' || urdfDirectory === root || urdfDirectory.startsWith(`${root}/`));
      const roots = containing.length === 1 ? containing : declared;
      const matches = roots.map(root => exactPath(index, posixNormalize(`${root}/${packageFile}`))).filter(Boolean);
      return matches.length === 1 ? matches[0] : null;
    }
    const basename = packageFile.split('/').pop().toLowerCase();
    const candidates = index.basenames.get(basename) || [];
    const namedPath = `${name}/${packageFile}`;
    const namedMatches = candidates.filter(({ normalized }) => {
      if (normalized !== namedPath && !normalized.endsWith(`/${namedPath}`)) return false;
      const root = normalized.slice(0, normalized.length - packageFile.length - 1);
      return !index.manifestRoots.has(root);
    });
    if (namedMatches.length) return uniquePath(namedMatches);
    // A bare archive can expose package contents directly at its root.
    if (index.manifestRoots.size || (urdfDirectory && urdfDirectory.toLowerCase() !== 'urdf')) return null;
    return exactPath(index, packageFile);
  }
  if (/^package:/i.test(cleanRef)) return null;
  const relative = exactPath(index, posixNormalize(`${urdfDirectory}/${cleanRef}`));
  if (relative) return relative;
  const direct = exactPath(index, posixNormalize(cleanRef));
  if (direct) return direct;
  const lower = cleanRef.toLowerCase();
  const candidates = index.basenames.get(lower.split('/').pop()) || [];
  const suffixMatches = candidates.filter(entry => entry.normalized.toLowerCase().endsWith(`/${lower}`));
  if (suffixMatches.length) return uniquePath(suffixMatches);
  // CAD exports can retain an absolute host path. Fall back only to an unambiguous basename.
  return uniquePath(candidates);
}
