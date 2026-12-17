import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { BookOpen, FilePenLine, House, Radio, Settings2, SquarePen } from 'lucide-react';
import { Home } from './home';
import { Writing } from './writing';
import { Review } from './review';
import { Settings } from './settings';
import { Frontier } from './frontier';
import { initializeTheme } from './theme';
import { LanguageProvider, useLanguage } from './language';
import './style.css';
import './home.css';
import './workbench.css';
import './theme.css';

const Reading = lazy(() => import('./reading').then(module => ({ default: module.Reading })));

const menu = [
  ['/', '首页', House],
  ['/reading', '阅读', BookOpen],
  ['/writing', '撰写', SquarePen],
  ['/review', '修改', FilePenLine],
  ['/frontier', '每日前沿', Radio],
  ['/settings', '数据与设置', Settings2],
] as const;

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return <><h1>{title}</h1><section className="surface stack">{children}</section></>;
}

function WorkspaceNavigation() {
  const { t } = useLanguage();
  const [compact, setCompact] = useState(() => window.scrollY > 16);
  useEffect(() => {
    const onScroll = () => setCompact(window.scrollY > 16);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return <header className="workspace-header">
    <div className="workspace-bar" data-compact={compact}>
      <Link className="brand" to="/" aria-label="Folio"><img className="brand-mark" src="/folio.svg" alt="" /><span>Folio</span></Link>
      <nav aria-label={t('主导航')}>{menu.map(([path, title, Icon]) => (
        <NavLink key={path} to={path} end={path === '/'} aria-label={t(title)} title={t(title)}>
          <Icon size={17} strokeWidth={1.8} aria-hidden="true" /><span>{t(title)}</span>
        </NavLink>
      ))}</nav>
    </div>
  </header>;
}

function App() {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  return <div className={pathname === '/' ? 'app-shell home-view' : 'app-shell'}>
    <WorkspaceNavigation />
    <main className="main-workspace"><Suspense fallback={<p role="status">{t('正在加载')}</p>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/reading/:id?" element={<Reading />} />
        <Route path="/writing/:id?" element={<Writing />} />
        <Route path="/review/:id?" element={<Review />} />
        <Route path="/frontier" element={<Frontier />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Page title={t('页面未找到')}><Link to="/">{t('返回首页')}</Link></Page>} />
      </Routes>
    </Suspense></main>
  </div>;
}

initializeTheme();
const desktopWindow = window as Window & { folioDesktop?: boolean; chrome?: { webview?: { postMessage: (message: string) => void } } };
const desktop = desktopWindow.chrome?.webview;
if (desktop && desktopWindow.folioDesktop) {
  window.addEventListener('folio:close', () => {
    const detail: { save?: Promise<boolean> } = {};
    window.dispatchEvent(new CustomEvent('folio:save', { detail }));
    void (detail.save ?? Promise.resolve(true)).then(saved => {
      desktop.postMessage(saved ? 'close-ready' : 'close-blocked');
    }, () => desktop.postMessage('close-blocked'));
  });
  desktop.postMessage('desktop-ready');
}
createRoot(document.getElementById('root')!).render(<LanguageProvider><BrowserRouter><App /></BrowserRouter></LanguageProvider>);
