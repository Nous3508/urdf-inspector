import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Users, X } from 'lucide-react';

// 内置头像由本页取景工具保存。强制内联以支持双击单文件启动。
import user from '../assets/user.webp?inline';
import assistant from '../assets/assistant.webp?inline';

const defaults = { user, assistant };
const labels = { user: '我的头像', assistant: '助手头像' };
const storageKey = 'urdf-inspector-avatars';
const size = 192;

// 只保存裁剪后的缩略图。原图、对话和模型数据都不进入头像偏好。
function readAvatars() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return Object.fromEntries(Object.keys(defaults)
      .filter(role => /^data:image\/(webp|png);base64,/.test(saved?.[role]))
      .map(role => [role, saved[role]]));
  } catch {
    return {};
  }
}

export function useChatAvatars() {
  const [custom, setCustom] = useState(readAvatars);
  const [warning, setWarning] = useState('');
  function saveAvatar(role, image) {
    // 不传角色时恢复全部头像，单独恢复时保留另一方的选择。
    const next = role ? { ...custom } : {};
    if (image) next[role] = image;
    else if (role) delete next[role];
    setCustom(next);
    try {
      if (Object.keys(next).length) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setWarning('');
    } catch {
      setWarning('无法写入本机存储，本次头像修改仅在当前窗口生效。');
    }
  }
  return { avatars: { ...defaults, ...custom }, saveAvatar, warning };
}

// 将取景中心限制在原图内，拖到边缘或缩小后都不会留下空边。
function frame(image, zoom, x, y) {
  const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom;
  const clamp = (center, length) => Math.max(side / 2, Math.min(length - side / 2, center ?? length / 2));
  return { zoom, side, x: clamp(x, image.naturalWidth), y: clamp(y, image.naturalHeight) };
}

function AvatarCrop({ role, file, onSave, onClose }) {
  const modal = useRef(null);
  const canvas = useRef(null);
  const drag = useRef(null);
  const [image, setImage] = useState(null);
  const [crop, setCrop] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = modal.current;
    dialog.showModal();
    const url = URL.createObjectURL(file);
    const photo = new Image();
    photo.onload = () => {
      setCrop(frame(photo, 1));
      setImage(photo);
    };
    photo.onerror = () => setError('无法读取这张图片，请更换文件。');
    photo.src = url;
    return () => {
      photo.onload = photo.onerror = null;
      URL.revokeObjectURL(url);
      dialog.close();
    };
  }, [file]);

  // 显示和提交使用同一张画布，圆形蒙版只在界面生效。
  useEffect(() => {
    if (!image || !crop) return;
    const { side, x, y } = crop;
    const ctx = canvas.current.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, x - side/2, y - side/2, side, side, 0, 0, size, size);
  }, [image, crop]);

  const move = (dx, dy) => setCrop(current => {
    // 把指针位移从屏幕像素换回原图像素，缩放后保持拖拽手感一致。
    const ratio = current.side / canvas.current.getBoundingClientRect().width;
    return frame(image, current.zoom, current.x - dx * ratio, current.y - dy * ratio);
  });
  return <dialog className="avatar-dialog" ref={modal} aria-labelledby="avatar-heading"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2 id="avatar-heading">调整{labels[role]}</h2>
      <button type="button" className="inspection-icon" onClick={onClose} aria-label="关闭"><X size={16} /></button>
    </header>
    {error ? <p role="alert">{error}</p> : <>
      <canvas ref={canvas} width={size} height={size} tabIndex={0} aria-label="头像取景，拖动或按方向键移动"
        onPointerDown={event => {
          if (!image || !event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={event => {
          if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          move(event.clientX - drag.current.x, event.clientY - drag.current.y);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={event => {
          const offset = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[event.key];
          if (!image || !offset) return;
          event.preventDefault();
          move(...offset);
        }} />
      <label><Minus size={15} /><input type="range" min="1" max="5" step="0.01" aria-label="头像缩放"
        disabled={!image} value={crop?.zoom ?? 1} onChange={event => setCrop(frame(image, Number(event.target.value), crop.x, crop.y))} /><Plus size={15} /></label>
      <p className="settings-hint">拖动图片调整位置，滑动缩放。</p>
    </>}
    <footer>
      <button type="button" className="inspection-button" onClick={onClose}>取消</button>
      <button type="button" className="inspection-button inspection-primary" disabled={!image}
        onClick={() => { onSave(role, canvas.current.toDataURL('image/webp', 0.93)); onClose(); }}>使用头像</button>
    </footer>
  </dialog>;
}

export function AvatarSettings({ avatars, onSave, warning }) {
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const picker = useRef(null);
  const selectedRole = useRef(null);
  function choose(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type) || file.size > 20 * 1024 * 1024) {
      setError('请选择 20 MB 以内的 PNG、JPEG、WebP 或 GIF 图片。');
      return;
    }
    setError('');
    setEditing({ role: selectedRole.current, file });
  }

  return <section className="settings-section">
    <div className="settings-heading"><span className="section-icon"><Users size={16} /></span><h1>对话头像</h1></div>
    <div className="settings-card">
      {Object.entries(labels).map(([role, label]) => <div className="avatar-row" key={role}>
        <img src={avatars[role]} alt="" />
        <strong>{label}</strong>
        {avatars[role] !== defaults[role] && <button type="button" className="inspection-text-button"
          aria-label={'恢复默认' + label} onClick={() => onSave(role)}>恢复默认</button>}
        <button type="button" className="settings-back" aria-label={'更换' + label}
          onClick={() => { selectedRole.current = role; picker.current.click(); }}>更换图片</button>
      </div>)}
      <input type="file" ref={picker} accept="image/png,image/jpeg,image/webp,image/gif" hidden
        onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }} />
      <span className="settings-hint">仅在本机保存裁剪后的头像。发送消息时不会附带头像。</span>
      {(error || warning) && <p role="alert">{error || warning}</p>}
    </div>
    {editing && <AvatarCrop {...editing} onSave={onSave} onClose={() => setEditing(null)} />}
  </section>;
}
