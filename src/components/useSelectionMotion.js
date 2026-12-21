import { useLayoutEffect, useRef } from 'react';

// 只移动选中底色。文字、焦点、鼠标命中区域都保持在真实布局位置。
export function useSelectionMotion(selector, selection) {
  const group = useRef(null);
  const previous = useRef(null);

  useLayoutEffect(() => {
    const container = group.current;
    const next = container?.querySelector(selector);
    const last = previous.current;
    previous.current = next;
    if (!next || !last || next === last || !container.contains(last)) return;
    if (!next.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // 在同一帧读取旧行和新行，适应缩放、滚动以及检查器横竖布局切换。
    const from = last.getBoundingClientRect();
    const to = next.getBoundingClientRect();
    if (!to.width || !to.height || !from.width || !from.height) return;
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    // 跨过较多关节或跳到最下方的助手时，缩短滑行距离，避免扫过中间所有选项。
    const distance = Math.hypot(dx, dy);
    const fraction = Math.min(1, 112 / (distance || 1));
    const source = 'translate(' + dx * fraction + 'px,' + dy * fraction + 'px) scale(' +
      from.width / to.width + ',' + from.height / to.height + ')';
    const animation = next.animate([
      { transform: source, opacity: fraction < 1 ? 0 : 0.72 },
      { transform: 'none', opacity: 1 },
    ], { pseudoElement: '::before', duration: 215, easing: 'cubic-bezier(.2,.78,.22,1)' });
    return () => animation.cancel();
  }, [selector, selection]);

  return group;
}
