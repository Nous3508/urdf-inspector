import { useLayoutEffect, useRef } from 'react';

// 扁平树中，连续且深度更大的行就是当前分支。长分支只淡入可见区域，避免逐行重排。
function childrenOf(button) {
  const parent = button.closest('.structure-row');
  const rows = [];
  for (let row = parent.nextElementSibling; row && +row.dataset.depth > +parent.dataset.depth; row = row.nextElementSibling) {
    rows.push(row);
    if (rows.length > 24) break;
  }
  return rows;
}

export function useBranchMotion(folded, setFolded, filter) {
  const opening = useRef(null);
  const closing = useRef(new Map());

  // 搜索、切换模型或卸载时，旧动画不得继续提交折叠状态。
  useLayoutEffect(() => {
    const pending = closing.current;
    return () => {
      for (const animations of pending.values()) animations.forEach(a => a.cancel());
      pending.clear();
    };
  }, [filter]);

  useLayoutEffect(() => {
    const button = opening.current;
    opening.current = null;
    if (!button?.isConnected) return;
    const rows = childrenOf(button);
    for (const [i, row] of rows.entries()) {
      row.animate([{ opacity: 0, transform: 'translateY(-5px)' }, { opacity: 1, transform: 'none' }],
        { duration: 155, delay: Math.min(i, 6) * 12, easing: 'ease-out', fill: 'backwards' });
    }
  }, [folded]);

  return (name, button) => {
    const pending = closing.current;
    // 再次点击撤回未完成的折叠。
    if (pending.has(name)) {
      pending.get(name).forEach(a => a.cancel());
      pending.delete(name);
      return;
    }
    const expand = folded.has(name);
    const commit = () => setFolded(previous => {
      const next = new Set(previous);
      if (expand) next.delete(name);
      else next.add(name);
      return next;
    });
    if (!button.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return commit();
    if (expand) {
      opening.current = button;
      return commit();
    }
    const rows = childrenOf(button);
    if (!rows.length || rows.length > 24) return commit();
    const animations = rows.map(row => row.animate(
      [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-5px)' }],
      { duration: 110, easing: 'ease-in', fill: 'forwards' },
    ));
    pending.set(name, animations);
    Promise.all(animations.map(a => a.finished)).then(() => {
      if (pending.get(name) !== animations) return;
      pending.delete(name);
      if (button.isConnected) commit();
    }, () => { /* 取消时保留展开状态。 */ });
  };
}
