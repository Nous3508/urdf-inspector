import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { formatLimit } from '../lib/ai-plan';

export default function AiPlanModal({ plan, report, scaleInertia, onApply, onClose }) {
  const [error, setError] = useState('');
  const dialogRef = useRef(null);

  useEffect(() => {
    // 自动弹窗时默认聚焦首个关闭按钮，避免发送消息的回车误触确认。
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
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

  return <dialog className="ai-plan-modal" ref={dialogRef} aria-label="批量修改确认"
    onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="ai-plan-head"><strong>批量修改确认</strong><button type="button" aria-label="关闭" onClick={onClose}><X size={15} /></button></div>
      <p className="ai-plan-note">请核对名称、单位和数值，确认后写入当前工作区。
        {plan.links.length > 0 && (scaleInertia ? '原质量有效时，已有惯量将按质量比例缩放。' : '修改质量时将保留原惯量。')}
      </p>
      <div className="ai-plan-body">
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
      </div>
      {error && <div className="ai-table-error" role="alert">{error}</div>}
      <div className="ai-plan-actions"><button type="button" className="settings-back" onClick={onClose}>取消</button><button type="button" className="primary-button" onClick={apply}>确认并应用全部</button></div>
  </dialog>;
}