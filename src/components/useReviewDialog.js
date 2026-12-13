import { useEffect, useRef } from 'react';

// 原生 dialog 默认聚焦第一个按钮。先读标题，让回车既不会关闭弹窗也不会提交修改。
export default function useReviewDialog() {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector('h2').focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return dialogRef;
}
