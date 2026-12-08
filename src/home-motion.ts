import { useLayoutEffect, useRef, type PointerEvent } from 'react';

const revealed = new Set<string>();

export function useHomeReveal() {
  const dashboard = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = dashboard.current;
    if (!container || !('IntersectionObserver' in window)) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;

    function reveal(element: HTMLElement, animate: boolean) {
      revealed.add(element.dataset.reveal!);
      element.dataset.revealState = animate ? 'shown' : 'visible';
      observer.unobserve(element);
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= .15) {
          reveal(entry.target as HTMLElement, !motion.matches);
        }
      }
    }, { threshold: .15 });

    const targets = Array.from(container.querySelectorAll<HTMLElement>('[data-reveal]'));
    for (const element of targets) {
      if (revealed.has(element.dataset.reveal!)) continue;
      element.dataset.revealState = 'pending';
      observer.observe(element);
    }

    function onFocus(event: FocusEvent) {
      if (!(event.target instanceof Element)) return;
      const element = event.target.closest<HTMLElement>('[data-reveal-state="pending"], [data-reveal-state="shown"]');
      if (element) reveal(element, false);
    }
    function onMotionChange() {
      if (!motion.matches) return;
      for (const element of targets) reveal(element, false);
    }
    container.addEventListener('focusin', onFocus);
    motion.addEventListener('change', onMotionChange);
    return () => {
      observer.disconnect();
      container.removeEventListener('focusin', onFocus);
      motion.removeEventListener('change', onMotionChange);
    };
  }, []);

  return dashboard;
}

export function tiltShortcut(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType !== 'mouse' || !matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
  const slot = event.currentTarget;
  const { left, top, width, height } = slot.getBoundingClientRect();
  const x = 2 * (event.clientX - left) / width - 1;
  const y = 2 * (event.clientY - top) / height - 1;
  const angle = Math.min(10, Math.hypot(x, y) * 10);
  slot.style.setProperty('--tilt', angle < .01 ? 'x 0deg' : `${-y} ${x} 0 ${angle}deg`);
  slot.dataset.tilting = 'true';
}

export function resetTilt(event: PointerEvent<HTMLDivElement>) {
  event.currentTarget.removeAttribute('data-tilting');
  event.currentTarget.style.removeProperty('--tilt');
}
