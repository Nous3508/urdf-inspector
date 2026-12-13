import { useState } from 'react';
import useReviewDialog from './useReviewDialog';
import { Download, X } from 'lucide-react';
import { buildExportChanges } from '../lib/export-changes';

export default function ExportReview({ original, current, onConfirm, onClose }) {
  const dialogRef = useReviewDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const changes = buildExportChanges(original, current);

  const confirm = async () => {
    setError('');
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  };

  return <dialog className="inspection-export-review" ref={dialogRef} aria-labelledby="inspection-export-heading"
    onCancel={event => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
    <header className="inspection-export-head">
      <div>
        <h2 id="inspection-export-heading" tabIndex={-1}>确认导出修改</h2>
        <p>请核对相对导入文件的参数变化。</p>
      </div>
      <button type="button" className="inspection-icon" aria-label="关闭" disabled={busy} onClick={onClose}><X size={16} /></button>
    </header>
    <div className="inspection-export-body">
      {changes.length ? changes.map(({ kind, name, fields }) => (
        <section className="inspection-export-object" key={kind + ':' + name}>
          <h3><span>{kind}</span><code>{name}</code></h3>
          <table>
            <thead><tr><th scope="col">参数</th><th scope="col">修改前</th><th scope="col">修改后</th></tr></thead>
            <tbody>{fields.map(({ label, before, after }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{before}</td>
                <td>{after}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )) : <p className="inspection-panel-empty">当前参数与导入时一致。</p>}
    </div>
    {error && <p className="inspection-editor-error" role="alert">{error}</p>}
    <footer className="inspection-export-actions">
      <button type="button" className="inspection-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className="inspection-button inspection-primary" disabled={busy} onClick={confirm}>
        <Download size={14} />{busy ? '正在打包…' : '确认导出'}
      </button>
    </footer>
  </dialog>;
}
