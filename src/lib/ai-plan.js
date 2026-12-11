export const ASSISTANT_SCHEMA = `每条回复只输出一个 JSON 对象，包含 reply 和 plan。
reply 为给用户看的中文答复，可以使用 Markdown。
回答问题、诊断、解释图片或提供修改建议时，plan 必须为 null。
用户明确给出修改指令或要求生成当前 URDF 的修改计划时，plan 才使用以下格式
{
  "reply": "已生成修改计划，请核对差异。",
  "plan": {
    "links": [{ "name": "L_L1", "mass": 0.685 }],
    "joints": [{ "name": "L_J1", "type": "revolute", "lower": -3.14, "upper": 3.14 }]
  }
}
规则：
- 对话上下文和附图可用于理解用户请求。若当前消息只有图片，且图片是待写入的 URDF 参数表，则按表格生成计划。其他图片可直接解释。
- links 只允许 name、mass，质量统一为 kg。joints 只允许 name、type、lower、upper。
- type 只能是 continuous、revolute、prismatic、fixed 之一。
- 旋转关节的限位统一为 rad，移动关节为 m。若输入使用度或毫米，先换算。
- name 必须来自当前 URDF，大小写保持一致，每个对象最多出现一次。
- 只填写用户明确要求或参数表中明确给出的字段。缺少关键值时在 reply 询问。省略未修改的字段。
- 生成的是待审阅的计划。在 reply 中不要声称已应用。不要使用 Markdown 围栏包裹 JSON。`;

// 搜索服务只处理问题。对明确写入参数的请求给出设置入口，避免将它作为搜索词发送。
export function requestsModelEdit(text) {
  if (/^(?:请问\s*)?(?:如何|怎么|怎样|为什么|是否|how\b|why\b)/i.test(text)) return false;
  return /(?:生成|创建|制定)(?:一份|一个|批量)?\s*(?:参数)?修改计划|(?:把|将).+(?:改|修改|设|调整)(?:为|成|到)|(?:按|根据).+(?:表格|参数表).*(?:改|应用)|(?:^|[，。；:\s])(?:更改|修改|设置|调整|改)\s*.+(?:为|成|到)\s*\S|^(?:please\s+)?(?:set|change|update|apply)\s+/i.test(text);
}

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

// 空值代表省略，避免模型返回 null 时被转换成零限位。
const finite = value => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export function normalizePlan(raw, report) {
  const links = new Map((report?.links || []).map(link => [link.name.toLowerCase(), link]));
  const joints = new Map((report?.joints || []).map(joint => [joint.name.toLowerCase(), joint]));
  const linkChanges = new Map();
  for (const row of Array.isArray(raw?.links) ? raw.links : []) {
    const name = String(row?.name || '').trim();
    const target = links.get(name.toLowerCase());
    const mass = finite(row?.mass);
    if (target && mass !== null && mass > 0) linkChanges.set(target.name, { name: target.name, mass });
  }
  const jointChanges = new Map();
  for (const row of Array.isArray(raw?.joints) ? raw.joints : []) {
    const name = String(row?.name || '').trim();
    const target = joints.get(name.toLowerCase());
    if (!target) continue;
    const change = { name: target.name };
    const requestedType = String(row?.type || '').trim().toLowerCase();
    const type = Object.hasOwn(JOINT_TYPES, requestedType) ? JOINT_TYPES[requestedType] : undefined;
    if (type) change.type = type;
    for (const key of ['lower', 'upper']) {
      const value = finite(row?.[key]);
      if (value !== null) change[key] = value;
    }
    if (Object.keys(change).length > 1) jointChanges.set(target.name, { ...jointChanges.get(target.name), ...change });
  }
  return { links: [...linkChanges.values()], joints: [...jointChanges.values()] };
}

export function parseAssistantResponse(content, report) {
  const text = typeof content === 'string' ? content.trim() : '';
  const json = text.replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
  let response;
  try {
    response = JSON.parse(json);
  } catch {
    // 兼容返回普通文本的接口。只有符合约定的结构才进入修改预览。
    return { text: text || '没有收到有效回答。' };
  }
  if (!response || typeof response.reply !== 'string' || !Object.hasOwn(response, 'plan')) {
    return { text: text || '没有收到有效回答。' };
  }
  const reply = response.reply.trim();
  if (!response.plan) return { text: reply || '没有收到有效回答。' };
  if (!report) return { text: '请先导入 URDF，再提出修改要求。' };

  const plan = normalizePlan(response.plan, report);
  if (!plan.links.length && !plan.joints.length) {
    return { text: '修改计划没有匹配到当前模型的可修改字段。请核对对象名称和数值。' };
  }
  return { text: reply || '已生成修改计划，请核对差异。', plan };
}

export const formatLimit = value => value === undefined || value === null ? '—' : Number(value).toFixed(4);