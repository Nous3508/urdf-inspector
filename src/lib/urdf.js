const MESH_EXTENSIONS = ['stl', 'dae', 'obj', 'glb', 'gltf'];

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

export function parseNumber(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function parseVector(value, fallback = [0, 0, 0]) {
  if (!value) return fallback;
  const values = value.trim().split(/\s+/).map(Number);
  return values.length === 3 && values.every(Number.isFinite) ? values : fallback;
}

function parseVectorStrict(value) {
  if (value === null || value === undefined) return null;
  const parts = String(value).trim().split(/\s+/);
  if (parts.length !== 3) return null;
  const numbers = parts.map(Number);
  return numbers.every(Number.isFinite) ? numbers : null;
}

/**
 * 对称 3x3 惯性矩阵的三个特征值（升序）。
 * 用解析解，避免为了一个检查引入数值库。
 */
function inertiaEigenvalues(ixx, ixy, ixz, iyy, iyz, izz) {
  const q = (ixx + iyy + izz) / 3;
  const b00 = ixx - q;
  const b11 = iyy - q;
  const b22 = izz - q;
  const p = Math.sqrt((b00 * b00 + b11 * b11 + b22 * b22 + 2 * (ixy * ixy + ixz * ixz + iyz * iyz)) / 6);
  if (!Number.isFinite(p) || p < 1e-12) return [q, q, q];
  const detB = b00 * (b11 * b22 - iyz * iyz) - ixy * (ixy * b22 - iyz * ixz) + ixz * (ixy * iyz - b11 * ixz);
  const r = Math.max(-1, Math.min(1, detB / (2 * p * p * p)));
  const phi = Math.acos(r) / 3;
  const first = q + 2 * p * Math.cos(phi);
  const third = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  const second = 3 * q - first - third;
  return [first, second, third].sort((a, b) => a - b);
}

function attrs(element) {
  if (!element) return {};
  return Object.fromEntries([...element.attributes].map(attribute => [attribute.name, attribute.value]));
}

function element(parent, name) {
  return parent?.querySelector(`:scope > ${name}`) || null;
}

function meshReference(link) {
  return [...link.querySelectorAll(':scope > visual > geometry > mesh, :scope > collision > geometry > mesh')]
    .map(mesh => mesh.getAttribute('filename')).filter(Boolean);
}

export function parseUrdf(xmlText, assetPaths = [], urdfPath = '') {
  const failureReport = (document, code, message) => ({
    ok: false,
    document,
    robotName: '',
    links: [],
    joints: [],
    roots: [],
    massTotal: 0,
    issues: [{ severity: 'error', code, message }],
    unresolvedMeshes: [],
  });
  const parser = new DOMParser();
  const document = parser.parseFromString(xmlText, 'application/xml');
  const parserError = document.querySelector('parsererror');
  const issues = [];
  if (parserError) {
    return failureReport(document, 'XML_PARSE', parserError.textContent.trim());
  }

  const robot = document.documentElement;
  if (!robot || robot.tagName.toLowerCase() !== 'robot') {
    return failureReport(document, 'ROOT_MISSING', '根元素必须是 <robot>。');
  }

  const robotName = robot.getAttribute('name') || 'unnamed_robot';
  const usesXacro = [...document.getElementsByTagName('*')].some(node => node.tagName.toLowerCase().startsWith('xacro:'));
  if (usesXacro) issues.push({ severity: 'warning', code: 'XACRO_UNEXPANDED', message: '文件包含 xacro 宏或 include，当前查看器不会展开 xacro；请先执行 xacro 生成 .urdf 后再导入。' });
  const links = [...robot.children].filter(node => node.tagName.toLowerCase() === 'link').map(link => {
    const inertial = element(link, 'inertial');
    const visualNodes = [...link.querySelectorAll(':scope > visual')];
    const visual = visualNodes[0] || null;
    const collision = element(link, 'collision');
    const visuals = visualNodes.map(node => {
      const geometry = element(node, 'geometry');
      const shape = element(geometry, '*');
      return {
        hasGeometry: Boolean(geometry),
        type: shape?.tagName?.toLowerCase() || null,
        filename: shape?.getAttribute('filename') || null,
      };
    });
    const visualGeometry = element(element(visual, 'geometry'), '*');
    const visualGeometryTag = visualGeometry?.tagName?.toLowerCase() || null;
    const visualGeometryDetail = visualGeometryTag === 'box'
      ? `box ${visualGeometry.getAttribute('size') || '?'}`
      : visualGeometryTag === 'cylinder'
        ? `cylinder r=${visualGeometry.getAttribute('radius') ?? '?'} l=${visualGeometry.getAttribute('length') ?? '?'}`
        : visualGeometryTag === 'sphere'
          ? `sphere r=${visualGeometry.getAttribute('radius') ?? '?'}`
          : visualGeometryTag === 'mesh'
            ? (visualGeometry.getAttribute('filename') || 'mesh')
            : null;
    const massElement = element(inertial, 'mass');
    const originElement = element(inertial, 'origin');
    const inertiaElement = element(inertial, 'inertia');
    const mass = parseNumber(massElement?.getAttribute('value'));
    const inertia = inertiaElement ? attrs(inertiaElement) : null;
    const meshes = meshReference(link);
    const visualMeshes = [...link.querySelectorAll(':scope > visual > geometry > mesh')]
      .map(mesh => mesh.getAttribute('filename')).filter(Boolean);
    const collisionMeshes = [...link.querySelectorAll(':scope > collision > geometry > mesh')]
      .map(mesh => mesh.getAttribute('filename')).filter(Boolean);
    return {
      name: link.getAttribute('name') || '',
      mass,
      massText: massElement?.getAttribute('value') ?? null,
      inertial: Boolean(inertial),
      inertialOrigin: parseVector(originElement?.getAttribute('xyz')),
      inertia,
      visual: Boolean(visual),
      visuals,
      collision: Boolean(collision),
      meshes,
      visualMeshes,
      collisionMeshes,
      visualGeometryType: visualGeometryTag,
      visualGeometryDetail,
      visualGeometryFilename: visualGeometry?.getAttribute('filename') || null,
    };
  });

  const joints = [...robot.children].filter(node => node.tagName.toLowerCase() === 'joint').map(joint => {
    const origin = element(joint, 'origin');
    const axis = element(joint, 'axis');
    const limit = element(joint, 'limit');
    const dynamics = element(joint, 'dynamics');
    return {
      name: joint.getAttribute('name') || '',
      type: joint.getAttribute('type') || '',
      parent: element(joint, 'parent')?.getAttribute('link') || '',
      child: element(joint, 'child')?.getAttribute('link') || '',
      origin: parseVector(origin?.getAttribute('xyz')),
      rpy: parseVector(origin?.getAttribute('rpy')),
      axis: parseVector(axis?.getAttribute('xyz'), [1, 0, 0]),
      limit: limit ? attrs(limit) : null,
      dynamics: dynamics ? attrs(dynamics) : null,
      raw: joint,
    };
  });

  const linkNames = new Set(links.map(link => link.name));
  if (!links.length) issues.push({ severity: 'error', code: 'NO_LINKS', message: 'URDF 中没有可用 link，模型无法显示。' });
  const jointNames = new Set();
  const duplicateLinks = links.filter((link, index) => links.findIndex(item => item.name === link.name) !== index).map(link => link.name);
  if (duplicateLinks.length) issues.push({ severity: 'error', code: 'DUPLICATE_LINK', message: `发现重复 link 名称：${[...new Set(duplicateLinks)].join('、')}` });
  for (const joint of joints) {
    if (jointNames.has(joint.name)) issues.push({ severity: 'error', code: 'DUPLICATE_JOINT', message: `发现重复 joint 名称：${joint.name}` });
    jointNames.add(joint.name);
    if (!linkNames.has(joint.parent)) issues.push({ severity: 'error', code: 'MISSING_PARENT', message: `关节 ${joint.name} 的 parent link 不存在：${joint.parent}` });
    if (!linkNames.has(joint.child)) issues.push({ severity: 'error', code: 'MISSING_CHILD', message: `关节 ${joint.name} 的 child link 不存在：${joint.child}` });
    if (!joint.type) issues.push({ severity: 'error', code: 'JOINT_TYPE', message: `关节 ${joint.name} 缺少 type 属性。` });
    else if (!['fixed', 'revolute', 'continuous', 'prismatic', 'floating', 'planar'].includes(joint.type)) issues.push({ severity: 'error', code: 'JOINT_TYPE', message: `关节 ${joint.name} 使用了未知类型：${joint.type}` });
    if (['revolute', 'continuous', 'prismatic'].includes(joint.type) && !joint.axis.some(value => Math.abs(value) > 1e-12)) issues.push({ severity: 'error', code: 'AXIS_ZERO', message: `关节 ${joint.name} 的 axis 不能为零向量。` });
    if (['revolute', 'prismatic', 'continuous'].includes(joint.type) && !joint.limit) issues.push({ severity: 'warning', code: 'LIMIT_MISSING', message: `关节 ${joint.name} 缺少 limit 配置。` });
    if (joint.limit) {
      const lower = parseNumber(joint.limit.lower);
      const upper = parseNumber(joint.limit.upper);
      if (joint.type !== 'continuous' && (lower === null || upper === null)) issues.push({ severity: 'warning', code: 'LIMIT_VALUE', message: `关节 ${joint.name} 的 lower/upper 不是有效数字。` });
      if (lower !== null && upper !== null && lower > upper) issues.push({ severity: 'error', code: 'LIMIT_ORDER', message: `关节 ${joint.name} 的 lower 大于 upper。` });
      if (joint.type === 'continuous' && (joint.limit.lower !== undefined || joint.limit.upper !== undefined)) issues.push({ severity: 'warning', code: 'CONTINUOUS_LIMIT', message: `连续关节 ${joint.name} 设置了 lower/upper，这两个参数对连续关节不生效。` });
      if (['revolute', 'prismatic', 'continuous'].includes(joint.type)) {
        const effort = parseNumber(joint.limit.effort);
        if (effort === null) issues.push({ severity: 'warning', code: 'EFFORT_MISSING', message: `关节 ${joint.name} 缺少有效的 effort（最大力/扭矩）。` });
        else if (effort <= 0) issues.push({ severity: 'warning', code: 'EFFORT_INVALID', message: `关节 ${joint.name} 的 effort 必须大于 0。` });
        const velocity = parseNumber(joint.limit.velocity);
        if (velocity === null) issues.push({ severity: 'warning', code: 'VELOCITY_MISSING', message: `关节 ${joint.name} 缺少有效的 velocity（最大速度）。` });
        else if (velocity <= 0) issues.push({ severity: 'warning', code: 'VELOCITY_INVALID', message: `关节 ${joint.name} 的 velocity 必须大于 0。` });
      }
    }
    if (joint.type === 'fixed') {
      const motionSignals = [];
      if (element(joint.raw, 'axis')) motionSignals.push('axis');
      if (joint.limit) motionSignals.push('limit');
      if (joint.dynamics) motionSignals.push('dynamics');
      if (motionSignals.length) issues.push({ severity: 'warning', code: 'FIXED_MOTION_CONFIG', message: `fixed 关节 ${joint.name} 带有 ${motionSignals.join('/')}，这些配置对 fixed 不生效；如果该 link 需要运动，type 可能应为 revolute、continuous 或 prismatic。` });
    }
    const originNode = element(joint.raw, 'origin');
    const originXyzRaw = originNode?.getAttribute('xyz');
    const originRpyRaw = originNode?.getAttribute('rpy');
    if (originXyzRaw !== null && originXyzRaw !== undefined && !parseVectorStrict(originXyzRaw)) issues.push({ severity: 'warning', code: 'ORIGIN_XYZ', message: `关节 ${joint.name} 的 origin xyz 无法解析：${originXyzRaw}` });
    if (originRpyRaw !== null && originRpyRaw !== undefined && !parseVectorStrict(originRpyRaw)) issues.push({ severity: 'warning', code: 'ORIGIN_RPY', message: `关节 ${joint.name} 的 origin rpy 无法解析：${originRpyRaw}` });
    if (joint.parent && joint.parent === joint.child) issues.push({ severity: 'error', code: 'JOINT_SELF', message: `关节 ${joint.name} 的 parent 与 child 是同一个 link。` });
  }

  // 显式环检测：URDF 的 joint 组成有向图，正常应是一棵树。
  const adjacency = new Map();
  for (const joint of joints) {
    if (!joint.parent || !joint.child || joint.parent === joint.child) continue;
    if (!linkNames.has(joint.parent) || !linkNames.has(joint.child)) continue;
    if (!adjacency.has(joint.parent)) adjacency.set(joint.parent, []);
    adjacency.get(joint.parent).push(joint.child);
  }
  const visitState = new Map();
  const path = [];
  const cycles = new Map();
  const canonicalCycle = nodes => {
    const rotations = nodes.map((_, index) => [...nodes.slice(index), ...nodes.slice(0, index)].join('>'));
    rotations.sort();
    return rotations[0];
  };
  const visit = name => {
    visitState.set(name, 'visiting');
    path.push(name);
    for (const next of adjacency.get(name) || []) {
      if (visitState.get(next) === 'visiting') {
        const start = path.indexOf(next);
        if (start !== -1) {
          const nodes = path.slice(start);
          const key = canonicalCycle(nodes);
          if (!cycles.has(key)) cycles.set(key, [...nodes, next]);
        }
      } else if (!visitState.get(next)) {
        visit(next);
      }
    }
    path.pop();
    visitState.set(name, 'done');
  };
  for (const link of links) if (!visitState.get(link.name)) visit(link.name);
  for (const cycle of cycles.values()) issues.push({ severity: 'error', code: 'JOINT_CYCLE', message: `运动树存在环：${cycle.join(' → ')}` });

  const childUsage = new Map();
  for (const joint of joints) if (joint.child) childUsage.set(joint.child, (childUsage.get(joint.child) || 0) + 1);
  for (const [name, count] of childUsage) {
    if (count > 1) issues.push({ severity: 'warning', code: 'CHILD_SHARED', message: `link ${name} 同时被 ${count} 个关节作为 child，运动树存在多个父节点。` });
  }

  const childLinks = new Set(joints.map(joint => joint.child));
  const roots = links.filter(link => !childLinks.has(link.name));
  if (roots.length !== 1) issues.push({ severity: 'warning', code: 'ROOT_COUNT', message: `模型识别到 ${roots.length} 个根 link，通常应为 1 个。` });

  const hasAnyCollision = links.some(link => link.collision);

  for (const link of links) {
    if (!link.inertial) issues.push({ severity: 'warning', code: 'INERTIAL_MISSING', message: `link ${link.name} 缺少 inertial 参数。` });
    if (link.inertial && (link.mass === null || link.mass <= 0)) issues.push({ severity: 'error', code: 'MASS_INVALID', message: `link ${link.name} 的质量必须是大于 0 的数值。` });
    if (!link.visual) issues.push({ severity: 'warning', code: 'VISUAL_MISSING', message: `link ${link.name} 没有 visual 几何体，三维模型中不会显示该 link。` });
    if (link.visual) {
      const multiple = link.visuals.length > 1;
      link.visuals.forEach((visualInfo, index) => {
        const suffix = multiple ? `（第 ${index + 1} 个 visual）` : '';
        if (!visualInfo.hasGeometry || !visualInfo.type) {
          issues.push({ severity: 'error', code: 'GEOMETRY_MISSING', message: `link ${link.name} 的 visual 缺少 geometry${suffix}。` });
          return;
        }
        if (visualInfo.type === 'mesh') {
          const filename = visualInfo.filename || '';
          const extension = filename.split('?')[0].split('.').pop()?.toLowerCase();
          if (!MESH_EXTENSIONS.includes(extension)) issues.push({ severity: 'error', code: 'MESH_FORMAT', message: `link ${link.name} 使用了当前查看器不支持的网格格式：${extension || 'unknown'}${suffix}。` });
        } else if (!['box', 'cylinder', 'sphere'].includes(visualInfo.type)) {
          issues.push({ severity: 'error', code: 'GEOMETRY_TYPE', message: `link ${link.name} 使用了未知 geometry 类型：${visualInfo.type || 'unknown'}${suffix}。` });
        }
      });
      if (hasAnyCollision && !link.collision) issues.push({ severity: 'warning', code: 'COLLISION_MISSING', message: `link ${link.name} 有 visual 但没有 collision，物理仿真时可能缺少碰撞体。` });
    }
    if (link.inertia) {
      const inertiaKeys = ['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'];
      const diagonalKeys = ['ixx', 'iyy', 'izz'];
      let inertiaNumeric = true;
      for (const key of inertiaKeys) {
        const raw = link.inertia[key];
        if (raw === undefined) {
          if (diagonalKeys.includes(key)) {
            issues.push({ severity: 'error', code: 'INERTIA_INVALID', message: `link ${link.name} 的 ${key} 惯量无效。` });
            inertiaNumeric = false;
          }
          continue;
        }
        const value = parseNumber(raw);
        if (value === null || (diagonalKeys.includes(key) && value < 0)) {
          issues.push({ severity: 'error', code: 'INERTIA_INVALID', message: `link ${link.name} 的 ${key} 惯量无效。` });
          inertiaNumeric = false;
        }
      }
      if (inertiaNumeric) {
        const [ixx, ixy, ixz, iyy, iyz, izz] = inertiaKeys.map(key => parseNumber(link.inertia[key], 0));
        const eigenvalues = inertiaEigenvalues(ixx, ixy, ixz, iyy, iyz, izz);
        const scale = Math.max(...eigenvalues.map(value => Math.abs(value)), 1e-12);
        const tolerance = scale * 1e-6;
        const formatted = eigenvalues.map(value => Number(value.toFixed(6)));
        if (eigenvalues[0] < -tolerance) {
          issues.push({ severity: 'error', code: 'INERTIA_NOT_POSITIVE', message: `link ${link.name} 的惯性矩阵不是正定矩阵（特征值 ${formatted.join(' / ')}）。` });
        } else if (eigenvalues[2] > eigenvalues[1] + eigenvalues[0] + tolerance) {
          issues.push({ severity: 'error', code: 'INERTIA_TRIANGLE', message: `link ${link.name} 的主惯量不满足三角不等式（${formatted.join(' / ')}）。` });
        }
      }
    }
  }

  const assetSet = new Set(assetPaths.map(path => normalizePath(path).toLowerCase()));
  const unresolvedMeshes = [];
  for (const link of links) {
    for (const reference of link.meshes) {
      const candidate = resolveAssetPath(urdfPath, reference, assetPaths);
      if (candidate && !assetSet.has(candidate.toLowerCase())) unresolvedMeshes.push({ link: link.name, reference, resolved: candidate });
    }
  }
  for (const item of unresolvedMeshes) issues.push({ severity: 'error', code: 'MESH_MISSING', message: `link ${item.link} 引用的网格未在导入文件中找到：${item.reference}` });

  const massTotal = links.reduce((sum, link) => sum + (link.mass || 0), 0);
  const valid = !issues.some(issue => issue.severity === 'error');
  return { ok: valid, document, robotName, links, joints, roots, massTotal, issues, unresolvedMeshes };
}

export function resolveAssetPath(urdfPath, reference, assetPaths = []) {
  const cleanRef = normalizePath(reference).replace(/^package:\/\/[^/]+\//, '');
  const relative = posixNormalize(`${urdfPath ? urdfPath.split('/').slice(0, -1).join('/') : ''}/${cleanRef}`);
  const normalizedPaths = assetPaths.map(path => normalizePath(path));
  const exact = normalizedPaths.find(path => path.toLowerCase() === relative.toLowerCase());
  if (exact) return exact;
  const direct = normalizedPaths.find(path => path.toLowerCase() === cleanRef.toLowerCase());
  if (direct) return direct;
  const suffix = normalizedPaths.find(path => path.toLowerCase().endsWith(`/${cleanRef.toLowerCase()}`));
  if (suffix) return suffix;
  // SolidWorks 等工具可能在 URDF 中写入绝对路径（Windows 盘符或 Linux 工作空间），
  // 导入压缩包后路径必然对不上，这里按文件名做一次唯一匹配兜底。
  const basename = cleanRef.split('/').pop().toLowerCase();
  const byBasename = normalizedPaths.filter(path => path.split('/').pop().toLowerCase() === basename);
  if (byBasename.length === 1) return byBasename[0];
  return relative;
}

export function formatJointValue(joint, angle) {
  if (joint.type === 'prismatic') return `${angle.toFixed(3)} m`;
  return `${(angle * 180 / Math.PI).toFixed(1)}°`;
}

export function defaultJointRange(joint) {
  const lower = parseNumber(joint.limit?.lower);
  const upper = parseNumber(joint.limit?.upper);
  if (joint.type === 'continuous') return [-Math.PI, Math.PI];
  if (lower !== null && upper !== null && lower < upper) return [lower, upper];
  return joint.type === 'prismatic' ? [-0.1, 0.1] : [-Math.PI, Math.PI];
}

export function isMeshPath(path) {
  const extension = path.split('?')[0].split('.').pop()?.toLowerCase();
  return MESH_EXTENSIONS.includes(extension);
}

function ensureChild(parent, name) {
  let child = [...parent.children].find(node => node.tagName.toLowerCase() === name);
  if (!child) {
    child = parent.ownerDocument.createElement(name);
    parent.appendChild(child);
  }
  return child;
}

function setAttributeIfDefined(element, name, value) {
  if (value !== undefined && value !== null && value !== '') element.setAttribute(name, String(value));
}

export function updateUrdfLinkMass(xmlText, linkName, mass, scaleInertia = true) {
  const document = new DOMParser().parseFromString(xmlText, 'application/xml');
  const link = [...document.querySelectorAll('link')].find(node => node.getAttribute('name') === linkName);
  if (!link) throw new Error(`找不到 link：${linkName}`);
  const inertial = ensureChild(link, 'inertial');
  const massElement = ensureChild(inertial, 'mass');
  const oldMass = Number(massElement.getAttribute('value'));
  const newMass = Number(mass);
  if (!Number.isFinite(newMass) || newMass <= 0) throw new Error('质量必须是大于 0 的数值。');
  massElement.setAttribute('value', newMass.toString());
  if (scaleInertia && Number.isFinite(oldMass) && oldMass > 0) {
    const inertiaElement = ensureChild(inertial, 'inertia');
    const ratio = newMass / oldMass;
    ['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'].forEach(name => {
      const oldValue = Number(inertiaElement.getAttribute(name));
      if (Number.isFinite(oldValue)) inertiaElement.setAttribute(name, (oldValue * ratio).toString());
    });
  }
  return new XMLSerializer().serializeToString(document);
}

export function updateUrdfLinkInertia(xmlText, linkName, { mass, com, inertia }) {
  const document = new DOMParser().parseFromString(xmlText, 'application/xml');
  const link = [...document.querySelectorAll('link')].find(node => node.getAttribute('name') === linkName);
  if (!link) throw new Error(`找不到 link：${linkName}`);
  const inertial = ensureChild(link, 'inertial');
  const massElement = ensureChild(inertial, 'mass');
  const nextMass = Number(mass);
  if (!Number.isFinite(nextMass) || nextMass <= 0) throw new Error('质量必须是大于 0 的数值。');
  massElement.setAttribute('value', String(nextMass));
  const formatValue = value => {
    const number = Number(value);
    if (!Number.isFinite(number) || Math.abs(number) < 1e-12) return '0';
    return String(Number(number.toPrecision(10)));
  };
  if (Array.isArray(com) && com.length === 3) {
    const origin = ensureChild(inertial, 'origin');
    origin.setAttribute('xyz', com.map(formatValue).join(' '));
  }
  if (Array.isArray(inertia) && inertia.length === 6) {
    const inertiaElement = ensureChild(inertial, 'inertia');
    ['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'].forEach((name, index) => {
      inertiaElement.setAttribute(name, formatValue(inertia[index]));
    });
  }
  return new XMLSerializer().serializeToString(document);
}

export function updateUrdfLinkVisualTransform(xmlText, linkName, changes) {
  const document = new DOMParser().parseFromString(xmlText, 'application/xml');
  const link = [...document.querySelectorAll('link')].find(node => node.getAttribute('name') === linkName);
  if (!link) throw new Error(`找不到 link：${linkName}`);
  const ensureOrigin = node => {
    let origin = [...node.children].find(child => child.tagName.toLowerCase() === 'origin');
    if (!origin) {
      origin = document.createElement('origin');
      node.insertBefore(origin, node.firstChild);
    }
    return origin;
  };
  for (const node of [...link.children].filter(child => ['visual', 'collision'].includes(child.tagName.toLowerCase()))) {
    const origin = ensureOrigin(node);
    if (changes.xyz) origin.setAttribute('xyz', changes.xyz.map(value => Number(value)).join(' '));
    if (changes.rpy) origin.setAttribute('rpy', changes.rpy.map(value => Number(value)).join(' '));
  }
  return new XMLSerializer().serializeToString(document);
}

export function rotateJointLocalX(xmlText, jointName, angle = Math.PI) {
  const document = new DOMParser().parseFromString(xmlText, 'application/xml');
  const joint = [...document.querySelectorAll('joint')].find(node => node.getAttribute('name') === jointName);
  if (!joint) throw new Error(`找不到 joint：${jointName}`);
  let origin = [...joint.children].find(child => child.tagName.toLowerCase() === 'origin');
  if (!origin) {
    origin = document.createElement('origin');
    joint.insertBefore(origin, joint.firstChild);
  }
  const [roll, pitch, yaw] = (origin.getAttribute('rpy') || '0 0 0').trim().split(/\s+/).map(Number);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  // URDF fixed-axis RPY: R = Rz(yaw) * Ry(pitch) * Rx(roll)
  const R = [
    [cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr],
    [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr],
    [-sp, cp * sr, cp * cr],
  ];
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const Rx = [[1, 0, 0], [0, ca, -sa], [0, sa, ca]];
  const next = R.map((row, i) => [0, 1, 2].map(j => row.reduce((sum, value, k) => sum + value * Rx[k][j], 0)));
  const nextPitch = Math.asin(Math.max(-1, Math.min(1, -next[2][0])));
  let nextRoll;
  let nextYaw;
  if (Math.abs(Math.cos(nextPitch)) > 1e-6) {
    nextRoll = Math.atan2(next[2][1], next[2][2]);
    nextYaw = Math.atan2(next[1][0], next[0][0]);
  } else {
    nextRoll = Math.atan2(-next[1][2], next[1][1]);
    nextYaw = 0;
  }
  const format = value => (Math.abs(value) < 1e-9 ? 0 : value).toFixed(6).replace(/\.?0+$/, '') || '0';
  origin.setAttribute('rpy', [nextRoll, nextPitch, nextYaw].map(format).join(' '));
  return new XMLSerializer().serializeToString(document);
}

export function updateUrdfJoint(xmlText, jointName, changes) {
  const document = new DOMParser().parseFromString(xmlText, 'application/xml');
  const joint = [...document.querySelectorAll('joint')].find(node => node.getAttribute('name') === jointName);
  if (!joint) throw new Error(`找不到 joint：${jointName}`);
  const nextType = changes.type || joint.getAttribute('type');
  if (changes.type) joint.setAttribute('type', changes.type);
  if (nextType === 'continuous') {
    // 连续关节不使用上下限，切换过去时一并清掉，避免导出后仍残留无效参数。
    const existingLimit = element(joint, 'limit');
    existingLimit?.removeAttribute('lower');
    existingLimit?.removeAttribute('upper');
  }
  const touchesLimit = changes.lower !== undefined || changes.upper !== undefined || changes.effort !== undefined || changes.velocity !== undefined;
  if (touchesLimit) {
    const limit = ensureChild(joint, 'limit');
    if (nextType !== 'continuous') {
      setAttributeIfDefined(limit, 'lower', changes.lower);
      setAttributeIfDefined(limit, 'upper', changes.upper);
    }
    setAttributeIfDefined(limit, 'effort', changes.effort);
    setAttributeIfDefined(limit, 'velocity', changes.velocity);
  }
  if (changes.axis) {
    const axis = ensureChild(joint, 'axis');
    axis.setAttribute('xyz', changes.axis.map(value => Number(value)).join(' '));
  }
  if (changes.origin || changes.rpy) {
    const origin = ensureChild(joint, 'origin');
    if (changes.origin) origin.setAttribute('xyz', changes.origin.map(value => Number(value)).join(' '));
    if (changes.rpy) origin.setAttribute('rpy', changes.rpy.map(value => Number(value)).join(' '));
  }
  return new XMLSerializer().serializeToString(document);
}
