import { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';

const TABLE_SCHEMA = `只输出一个 JSON 对象，不要 Markdown，不要解释。结构必须严格如下：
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
- 只填写图片表格中明确出现的字段，不要猜测缺失值；没有的字段直接省略。
- name 必须来自给出的当前 URDF 名称，大小写保持一致。
- 不要输出 Markdown 代码围栏。`;

const readAsDataUrl = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(new Error('图片读取失败'));
  reader.readAsDataURL(file);
});

const finite = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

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

function normalizePlan(raw, report) {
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

const formatLimit = value => value === undefined || value === null ? '—' : Number(value).toFixed(4);

export default function AiTableImport({ report, provider, apiKey, apiModel, apiReasoningEffort, apiBaseUrl, onApply }) {
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  const chooseImage = () => {
    setError('');
    inputRef.current?.click();
  };

  const analyze = async file => {
    if (!file) return;
    setError('');
    if (provider !== 'deepseek') {
      setError('表格识别需要切换到 DeepSeek。');
      return;
    }
    if (!apiKey.trim()) {
      setError('请先在设置 → 联网服务中填入 DeepSeek API Key。');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('图片超过 20 MB，请压缩后再试。');
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await readAsDataUrl(file);
      const context = report ? {
        links: report.links.map(link => ({ name: link.name, mass: link.mass })),
        joints: report.joints.map(joint => ({ name: joint.name, type: joint.type, lower: joint.limit?.lower ?? null, upper: joint.limit?.upper ?? null })),
      } : null;
      const base = (apiBaseUrl.trim() || 'https://api.deepseek.com').replace(/\/+$/, '');
      const payload = {
        model: apiModel.trim() || 'deepseek-flash',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `你是 URDF 表格录入助手。${TABLE_SCHEMA}\n当前 URDF 数据（只用于名称和旧值匹配）：${JSON.stringify(context)}`,
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: '读取图片中的表格，按固定 schema 输出 link 质量和关节运动模式/上下限的可批量修改项。' },
              { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
            ],
          },
        ],
      };
      if (apiReasoningEffort) payload.reasoning_effort = apiReasoningEffort;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 60000);
      let response;
      try {
        response = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || '';
      const normalized = normalizePlan(JSON.parse(content), report);
      if (!normalized.links.length && !normalized.joints.length) {
        throw new Error('图片里没有匹配到当前 URDF 的 link 或 joint。');
      }
      setPlan(normalized);
    } catch (requestError) {
      setError(requestError.name === 'AbortError' ? '表格识别超时（60 秒）' : `表格识别失败：${requestError.message}`);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const apply = () => {
    try {
      onApply(plan);
      setPlan(null);
    } catch (applyError) {
      setError(applyError.message);
    }
  };

  return <>
    <button className="ai-quick" onClick={chooseImage} disabled={busy || !report}><ImagePlus size={12} />{busy ? '识别表格中…' : '表格批量修改'}</button>
    <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={event => analyze(event.target.files?.[0])} />
    {error && <div className="ai-table-error" role="alert">{error}</div>}
    {plan && <div className="ai-plan-backdrop" role="dialog" aria-modal="true" aria-label="批量修改确认">
      <div className="ai-plan-modal">
        <div className="ai-plan-head"><div><span className="eyebrow">AI TABLE PLAN</span><strong>批量修改确认</strong></div><button type="button" aria-label="关闭" onClick={() => setPlan(null)}><X size={15} /></button></div>
        <p className="ai-plan-note">图片已由 DeepSeek 转成结构化修改。请核对名称、单位和数值；确认后才会写入当前 URDF。</p>
        {plan.links.length > 0 && <div className="ai-plan-section"><h4>Link 质量 · {plan.links.length}</h4>
          <div className="ai-plan-table">{plan.links.map(row => {
            const old = report.links.find(link => link.name === row.name)?.mass;
            return <div className="ai-plan-row" key={row.name}><span>{row.name}</span><em>{old ?? '—'} → {row.mass} kg</em></div>;
          })}</div>
        </div>}
        {plan.joints.length > 0 && <div className="ai-plan-section"><h4>Joint 属性 · {plan.joints.length}</h4>
          <div className="ai-plan-table">{plan.joints.map(row => {
            const old = report.joints.find(joint => joint.name === row.name);
            const fields = [
              row.type && `type ${old?.type || '—'} → ${row.type}`,
              row.lower !== undefined && `lower ${formatLimit(old?.limit?.lower)} → ${formatLimit(row.lower)}`,
              row.upper !== undefined && `upper ${formatLimit(old?.limit?.upper)} → ${formatLimit(row.upper)}`,
            ].filter(Boolean);
            return <div className="ai-plan-row" key={row.name}><span>{row.name}</span><em>{fields.join(' · ')}</em></div>;
          })}</div>
        </div>}
        <div className="ai-plan-actions"><button type="button" className="settings-back" onClick={() => setPlan(null)}>取消</button><button type="button" className="primary-button" onClick={apply}>确认并应用全部</button></div>
      </div>
    </div>}
  </>;
}