export const TABLE_SCHEMA = `只输出一个 JSON 对象，不要 Markdown，不要解释。结构必须严格如下：
{
  "links": [
    { "name": "L_L1", "mass": 0.685 }
  ],
  "joints": [
    { "name": "L_J1", "type": "revolute", "lower": -3.14, "upper": 3.14 }
  ]
}
规则：
- links 只允许 name、mass；mass 单位 kg。
- joints 只允许 name、type、lower、upper。
- type 只能是 continuous、revolute、prismatic、fixed 之一。
- 旋转关节的 lower/upper 单位 rad；移动关节单位 m。如果表头写的是度或毫米，先换算再输出。
- 只填写用户明确要求修改或表格中明确存在的字段，不要猜测缺失值；没有的字段直接省略。
- name 必须来自给出的当前 URDF 名称，大小写保持一致。
- 不要输出 Markdown 代码围栏。`;

const JOINT_TYPES = {
  continuous: 'continuous',
  revolute: 'revolute',
  prismatic: 'prismatic',
  fixed: 'fixed',
  '连续': 'continuous',
  '旋转': 'revolute',
  '转动': 'revolute',
  '移动': 'prismatic',
  '固定': 'fixed',
};

const finite = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export function normalizePlan(raw, report) {
  const links = new Map((report?.links || []).map(link => [link.name.toLowerCase(), link]));
  const joints = new Map((report?.joints || []).map(joint => [joint.name.toLowerCase(), joint]));
  const linkChanges = [];
  for (const row of Array.isArray(raw?.links) ? raw.links : []) {
    const name = String(row?.name || '').trim();
    const target = links.get(name.toLowerCase());
    const mass = finite(row?.mass);
    if (target && mass !== null && mass > 0) linkChanges.push({ name: target.name, mass });
  }
  const jointChanges = [];
  for (const row of Array.isArray(raw?.joints) ? raw.joints : []) {
    const name = String(row?.name || '').trim();
    const target = joints.get(name.toLowerCase());
    if (!target) continue;
    const change = { name: target.name };
    const type = JOINT_TYPES[String(row?.type || '').trim().toLowerCase()];
    if (type) change.type = type;
    for (const key of ['lower', 'upper']) {
      const value = finite(row[key]);
      if (value !== null) change[key] = value;
    }
    if (Object.keys(change).length > 1) jointChanges.push(change);
  }
  return { links: linkChanges, joints: jointChanges };
}

export const formatLimit = value => value === undefined || value === null ? '—' : Number(value).toFixed(4);