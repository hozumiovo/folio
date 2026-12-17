import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownToLine, ChevronDown, Pause, Play, SlidersHorizontal, SquarePen } from 'lucide-react';
import { useLanguage } from './language';

const closeDelay = 180;

export function QuickActions() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstLink = useRef<HTMLAnchorElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clickOpened = useRef(false);

  function close() {
    clearTimeout(timer.current);
    clickOpened.current = false;
    setOpen(false);
  }

  useEffect(() => {
    function outside(event: globalThis.PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) close();
    }
    if (open) document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return <div ref={menu} className="quick-menu"
    onPointerEnter={event => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(timer.current);
      setOpen(true);
    }}
    onPointerLeave={event => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (document.activeElement?.closest('.quick-menu-panel')?.id !== menuId) close();
      }, closeDelay);
    }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
    onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        close();
        trigger.current?.focus();
        event.stopPropagation();
      }
    }}>
    <button className="quick-menu-trigger" type="button" ref={trigger} aria-expanded={open} aria-controls={menuId}
      onClick={() => {
        clearTimeout(timer.current);
        if (clickOpened.current) close();
        else {
          clickOpened.current = true;
          setOpen(true);
        }
      }}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        clearTimeout(timer.current);
        setOpen(true);
        requestAnimationFrame(() => firstLink.current?.focus());
      }}>
      {t('快捷操作')} <ChevronDown size={17} aria-hidden="true" />
    </button>
    <div className="quick-menu-popover" data-open={open}>
      <div id={menuId} className="quick-menu-panel" inert={!open}>
        <Link ref={firstLink} to="/reading" onClick={close}><ArrowDownToLine size={17} aria-hidden="true" />{t('导入 PDF')}</Link>
        <Link to="/writing?new=1" onClick={close}><SquarePen size={17} aria-hidden="true" />{t('新建草稿')}</Link>
        <Link to="/settings?tab=subscriptions" onClick={close}><SlidersHorizontal size={17} aria-hidden="true" />{t('设置订阅')}</Link>
      </div>
    </div>
  </div>;
}

export function HeroPanel({ label, children }: { label: string; children: ReactNode }) {
  return <section className="home-hero" aria-label={label}>
    {children}
    <HeroArtwork />
  </section>;
}

function HeroArtwork() {
  const { t } = useLanguage();
  const [paused, setPaused] = useState(false);
  const action = t(paused ? '继续动画' : '暂停动画');

  return <>
    <div className="hero-art" data-paused={paused} aria-hidden="true">
      <span className="planet-orbit planet-orbit-outer" />
      <span className="planet-orbit" />
      <div className="planet-globe">
        {/* NASA Apollo 17 Blue Marble, AS17-148-22727. */}
        <img src="/earth-blue-marble.webp" width={640} height={640} alt="" />
      </div>
      <span className="planet-orbit planet-orbit-front" />
      <span className="planet-moon" />
    </div>
    <button className="icon-button planet-motion-toggle" type="button" title={action} aria-label={action}
      onClick={() => setPaused(value => !value)}>
      {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
    </button>
  </>;
}
