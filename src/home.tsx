import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownToLine, ArrowRight, ArrowUpRight, BookOpen, FilePenLine, SquarePen } from 'lucide-react';
import type { ResumeLocation } from '../shared/resume';
import { request } from './api';
import { Frontier } from './frontier';
import { HeroPanel, QuickActions } from './home-controls';
import { resetTilt, tiltShortcut, useHomeReveal } from './home-motion';
import { HomeQuestion, WorkspaceOverviewPanel, WorkspaceSearch } from './workspace-tools';
import { useLanguage } from './language';

const shortcuts = [
  { to: '/reading', title: '打开文献库', detail: '粗读导读、精读与笔记', tone: 'paper', Icon: BookOpen },
  { to: '/writing', title: '打开草稿', detail: '按章节撰写与整理', tone: 'draft', Icon: SquarePen },
  { to: '/review', title: '审阅修改建议', detail: '核对原文、逐条处理', tone: 'review', Icon: FilePenLine },
] as const;

export function Home() {
  const { t, language, translate } = useLanguage();
  const dashboard = useHomeReveal();
  const [resume, setResume] = useState<ResumeLocation | null>();
  const [error, setError] = useState('');
  function load() {
    setError('');
    void request<ResumeLocation | null>('/workspace/resume').then(setResume)
      .catch(() => setError('无法读取上次位置。'));
  }
  useEffect(load, []);
  const date = new Intl.DateTimeFormat(language, {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
  }).format(new Date()).replace(/(\d+)年(\d+)月(\d+)日/, '$1 年 $2 月 $3 日 ');
  return <>
    <header className="home-header">
      <div className="page-heading home-heading"><h1>{t('首页')}</h1><p>{date}</p></div>
      <div className="home-toolbar"><WorkspaceSearch /><QuickActions /></div>
    </header>
    <div className="home-dashboard" ref={dashboard}>
      <div className="home-work">
        <div className="scroll-reveal" data-reveal="hero">
          {error && <div role="alert">{translate(error)} <button onClick={load}>{t('重试')}</button></div>}
          {!error && resume === undefined && <section className="home-hero" role="status">{t('正在读取上次位置')}</section>}
          {resume ? <ResumeCard resume={resume} /> : resume === null && <HeroPanel label={t('研究寄语')}>
            <div className="hero-content">
              <figure className="hero-quote" lang="en">
                <blockquote>“Research is<br /> formalized curiosity.”</blockquote>
                <figcaption>Zora Neale Hurston</figcaption>
              </figure>
              <div className="actions">
                <Link className="button hero-action" to="/reading"><ArrowDownToLine size={17} aria-hidden="true" />{t('导入 PDF')}</Link>
                <Link className="button hero-secondary" to="/writing?new=1">{t('新建草稿')}</Link>
              </div>
            </div>
          </HeroPanel>}
        </div>
        <section aria-label={t('快捷入口')}>
          <div className="quick-links">
            {shortcuts.map(({ to, title, detail, tone, Icon }, index) => (
              <div className="scroll-reveal shortcut-slot" data-reveal={tone} data-reveal-index={index} key={to}
                onPointerMove={tiltShortcut} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
                <Link className="shortcut-card" data-card-tone={tone} to={to}
                  aria-labelledby={`shortcut-${tone}-title`} aria-describedby={`shortcut-${tone}-detail`}>
                  <span className="shortcut-heading">
                    <span className="shortcut-title"><Icon size={20} strokeWidth={1.7} aria-hidden="true" /><strong id={`shortcut-${tone}-title`}>{t(title)}</strong></span>
                    <ArrowUpRight className="shortcut-arrow" size={17} strokeWidth={1.65} aria-hidden="true" />
                  </span>
                  <span className="shortcut-detail" id={`shortcut-${tone}-detail`}>{t(detail)}</span>
                </Link>
              </div>
            ))}
          </div>
        </section>
        <HomeQuestion />
      </div>
      <div className="home-rail">
        <WorkspaceOverviewPanel />
        <div className="scroll-reveal" data-reveal="frontier"><Frontier preview /></div>
      </div>
    </div>
  </>;
}

function ResumeCard({ resume }: { resume: ResumeLocation }) {
  const { t, isEnglish, translate } = useLanguage();
  const id = encodeURIComponent(resume.targetId);
  const target = resume.kind === 'reader' ? {
    text: t('继续阅读'), path: `/reading/${id}?mode=${resume.mode}&page=${resume.page}${resume.dimension ? `&dimension=${encodeURIComponent(resume.dimension)}` : ''}${resume.layout ? `&layout=${resume.layout}` : ''}`,
    detail: [t('阅读'), t(resume.mode === 'rough' ? '粗读' : '精读'), resume.dimension && translate(resume.dimension),
      isEnglish ? `Page ${resume.page}` : `第 ${resume.page} 页`].filter(Boolean).join(' · '),
  } : resume.kind === 'draft' ? {
    text: t('继续撰写'), path: `/writing/${id}?section=${encodeURIComponent(resume.sectionId)}`, detail: resume.sectionTitle,
  } : {
    text: t('继续修改'), path: `/review/${id}${resume.suggestionId ? `?suggestion=${encodeURIComponent(resume.suggestionId)}` : ''}`, detail: '',
  };
  return <HeroPanel label={t('继续上次')}>
    <div className="hero-content">
      <p className="hero-label">{t('继续上次')}</p>
      <h2 className="hero-title" title={resume.title}>{resume.title}</h2>
      {target.detail && <p>{target.detail}</p>}
      <div><Link to={target.path} className="button hero-action">{target.text}<ArrowRight size={17} aria-hidden="true" /></Link></div>
    </div>
  </HeroPanel>;
}
