import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { formatLimit } from '../lib/ai-plan';

export default function AiPlanModal({ plan, report, onApply, onClose }) {
  const [error, setError] = useState('');
  const closeRef = useRef(null);

  useEffect(() => {
    // 预览优先聚焦关闭按钮，退出时将焦点还给对话中的预览入口。
    const trigger = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  const apply = () => {
    try {
      onApply(plan);
      onClose();
    } catch (applyError) {
      setError(applyError.message);
    }
  };

  return <div className="ai-plan-backdrop" role="dialog" aria-modal="true" aria-label="批量修改确认" onKeyDown={event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  }}>
    <div className="ai-plan-modal">
      <div className="ai-plan-head"><div><span className="eyebrow">AI TABLE PLAN</span><strong>批量修改确认</strong></div><button ref={closeRef} type="button" aria-label="关闭" onClick={onClose}><X size={15} /></button></div>
      <p className="ai-plan-note">AI 已把输入转成结构化修改。请核对名称、单位和数值；确认后才会写入当前 URDF。</p>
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
      {error && <div className="ai-table-error" role="alert">{error}</div>}
      <div className="ai-plan-actions"><button type="button" className="settings-back" onClick={onClose}>取消</button><button type="button" className="primary-button" onClick={apply}>确认并应用全部</button></div>
    </div>
  </div>;
}