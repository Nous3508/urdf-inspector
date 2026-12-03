const isFiniteNumber = value => Number.isFinite(value);

function parseBinaryStl(bytes) {
  if (bytes.byteLength < 84) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  if (!count || count > 5000000 || bytes.byteLength < 84 + count * 50) return null;
  const vertices = new Float64Array(count * 9);
  let offset = 84;
  for (let i = 0; i < count; i += 1) {
    offset += 12;
    for (let j = 0; j < 9; j += 1) {
      vertices[i * 9 + j] = view.getFloat32(offset, true);
      offset += 4;
    }
    offset += 2;
  }
  return vertices;
}

function parseAsciiStl(bytes) {
  const text = new TextDecoder('utf-8').decode(bytes);
  const values = [];
  const regex = /vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g;
  let match;
  while ((match = regex.exec(text))) values.push(Number(match[1]), Number(match[2]), Number(match[3]));
  if (values.length < 9 || values.length % 9 !== 0) return null;
  return Float64Array.from(values);
}

export function parseStl(bytes) {
  const binary = parseBinaryStl(bytes);
  if (binary) return binary;
  return parseAsciiStl(bytes);
}

function edgeKey(a, b) {
  const first = `${a[0].toFixed(4)},${a[1].toFixed(4)},${a[2].toFixed(4)}`;
  const second = `${b[0].toFixed(4)},${b[1].toFixed(4)},${b[2].toFixed(4)}`;
  return first < second ? `${first}|${second}` : `${second}|${first}`;
}

export function isWatertight(vertices) {
  if (!vertices || vertices.length < 36 || vertices.length % 9 !== 0) return false;
  const edges = new Map();
  const checkPoint = (x, y, z) => isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(z);
  for (let i = 0; i < vertices.length; i += 9) {
    const a = [vertices[i], vertices[i + 1], vertices[i + 2]];
    const b = [vertices[i + 3], vertices[i + 4], vertices[i + 5]];
    const c = [vertices[i + 6], vertices[i + 7], vertices[i + 8]];
    if (!checkPoint(...a) || !checkPoint(...b) || !checkPoint(...c)) return false;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = edgeKey(p, q);
      const count = (edges.get(key) || 0) + 1;
      if (count > 2) return false;
      edges.set(key, count);
    }
  }
  for (const count of edges.values()) if (count !== 2) return false;
  return true;
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function addOuter(matrix, vector, scale) {
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) matrix[i][j] += scale * vector[i] * vector[j];
  }
}

function geometryFromVertices(vertices) {
  if (!isWatertight(vertices)) return { ok: false, reason: '网格不是封闭的（存在开放边或非流形边）' };
  const covariance = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const moment = [0, 0, 0];
  let volume = 0;
  for (let i = 0; i < vertices.length; i += 9) {
    const a = [vertices[i], vertices[i + 1], vertices[i + 2]];
    const b = [vertices[i + 3], vertices[i + 4], vertices[i + 5]];
    const c = [vertices[i + 6], vertices[i + 7], vertices[i + 8]];
    const signed = dot(a, cross(b, c)) / 6;
    if (Math.abs(signed) < 1e-15) continue;
    volume += signed;
    const sum = [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]];
    for (let k = 0; k < 3; k += 1) moment[k] += signed * sum[k] / 4;
    for (const point of [a, b, c]) addOuter(covariance, point, signed / 20);
    addOuter(covariance, sum, signed / 20);
  }
  if (Math.abs(volume) < 1e-12) return { ok: false, reason: '网格体积为 0，无法估算' };
  if (volume < 0) {
    volume = -volume;
    for (let i = 0; i < 3; i += 1) {
      moment[i] = -moment[i];
      for (let j = 0; j < 3; j += 1) covariance[i][j] = -covariance[i][j];
    }
  }
  return { ok: true, volume, moment, covariance };
}

function inertiaFromGeometry(geometry, mass) {
  const numericMass = Number(mass);
  if (!Number.isFinite(numericMass) || numericMass <= 0) return { ok: false, reason: '质量必须大于 0' };
  const { volume, moment, covariance } = geometry;
  if (!Number.isFinite(volume) || volume <= 0) return { ok: false, reason: '网格体积无效' };
  const centroid = moment.map(value => value / volume);
  const density = numericMass / volume;
  const trace = covariance[0][0] + covariance[1][1] + covariance[2][2];
  const inertia = covariance.map((row, i) => row.map((value, j) => density * ((i === j ? trace : 0) - value)));
  const c2 = dot(centroid, centroid);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      inertia[i][j] -= numericMass * ((i === j ? c2 : 0) - centroid[i] * centroid[j]);
    }
  }
  return {
    ok: true,
    volume,
    mass: numericMass,
    centroid,
    inertia: [inertia[0][0], inertia[0][1], inertia[0][2], inertia[1][1], inertia[1][2], inertia[2][2]],
  };
}

export function computeMeshInertia(vertices, mass) {
  const geometry = geometryFromVertices(vertices);
  if (!geometry.ok) return geometry;
  return inertiaFromGeometry(geometry, mass);
}

export function estimateInertiaFromStls(buffers, mass) {
  if (!buffers?.length) return { ok: false, reason: '没有可用的 STL 网格' };
  const total = { volume: 0, moment: [0, 0, 0], covariance: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] };
  for (const buffer of buffers) {
    const vertices = parseStl(buffer);
    if (!vertices) return { ok: false, reason: 'STL 解析失败' };
    const geometry = geometryFromVertices(vertices);
    if (!geometry.ok) return geometry;
    total.volume += geometry.volume;
    for (let i = 0; i < 3; i += 1) {
      total.moment[i] += geometry.moment[i];
      for (let j = 0; j < 3; j += 1) total.covariance[i][j] += geometry.covariance[i][j];
    }
  }
  return inertiaFromGeometry(total, mass);
}