import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Check, FilePenLine, Search, Send, Sparkles, SquarePen, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { WorkspaceItem, WorkspaceOverview } from '../shared/workspace';
import { request, save } from './api';
import { AiSetupLink } from './ai-tools';
import { useLanguage } from './language';

const types = {
  paper: { label: '文献', english: 'Paper', Icon: BookOpen },
  draft: { label: '草稿', english: 'Draft', Icon: SquarePen },
  review: { label: '审阅', english: 'Review', Icon: FilePenLine },
} as const;

function WorkspaceRows({ items }: { items: WorkspaceItem[] }) {
  const { isEnglish } = useLanguage();
  return <ul className="workspace-rows">
    {items.map(({ kind, id, title, detail, path }) => {
      const { label, english, Icon } = types[kind];
      return <li key={`${kind}:${id}`}>
        <Link to={path}>
          <span className={`item-icon ${kind}`}><Icon size={17} aria-hidden="true" /></span>
          <span className="workspace-row-text"><strong>{title}</strong><small>{isEnglish ? english : label} · {detail}</small></span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </li>;
    })}
  </ul>;
}

export function WorkspaceSearch() {
  const { t, isEnglish } = useLanguage();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WorkspaceItem[]>([]);
  const [submitted, setSubmitted] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const searchRequest = useRef<AbortController | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => searchRequest.current?.abort(), []);

  function close() {
    searchRequest.current?.abort();
    setStatus('idle');
  }
  async function search() {
    const term = query.trim();
    if (!term) return input.current?.focus();
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setSubmitted(term);
    setStatus('loading');
    try {
      const items = await request<WorkspaceItem[]>(`/workspace/search?q=${encodeURIComponent(term)}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setResults(items);
      setStatus('done');
    } catch {
      if (!controller.signal.aborted) setStatus('error');
    }
  }

  return <div className="workspace-search" onKeyDown={event => {
    if (event.key !== 'Escape' || status === 'idle') return;
    close();
    input.current?.focus();
  }}>
    <form role="search" aria-label={t('工作区搜索')} onSubmit={event => { event.preventDefault(); void search(); }}>
      <Search size={19} aria-hidden="true" />
      <input ref={input} type="search" aria-label={t('搜索工作区')} placeholder={t('搜索文献、草稿或审阅')} value={query} maxLength={160} onChange={event => {
        setQuery(event.target.value);
        close();
      }} />
      <button className="primary" type="submit">{t('搜索')}</button>
    </form>
    {status !== 'idle' && <section className="surface stack search-results" aria-label={t('搜索结果')}>
      <div className="between"><h2>{t('搜索结果')}</h2><button type="button" className="icon-button" aria-label={t('关闭搜索结果')} onClick={() => { close(); input.current?.focus(); }}><X size={16} /></button></div>
      {status === 'loading' && <p role="status">{t('正在搜索…')}</p>}
      {status === 'error' && <p role="alert">{t('搜索失败，请重试。')}</p>}
      {status === 'done' && (results.length ? <WorkspaceRows items={results} /> : <p role="status">{isEnglish ? `No local results for “${submitted}”.` : `没有找到「${submitted}」相关的本地记录。`}</p>)}
    </section>}
  </div>;
}

export function WorkspaceOverviewPanel() {
  const { t } = useLanguage();
  const [overview, setOverview] = useState<WorkspaceOverview>();
  const [failed, setFailed] = useState(false);
  function load() {
    setFailed(false);
    void request<WorkspaceOverview>('/workspace/overview').then(setOverview).catch(() => setFailed(true));
  }
  useEffect(load, []);
  return <section className="surface stack overview-panel" aria-label={t('工作区概览')}>
    <h2>{t('工作区概览')}</h2>
    <div className="overview-stats">
      <Link to="/reading" data-card-tone="paper"><span>{t('文献')}</span><strong>{overview?.papers ?? '—'}</strong></Link>
      <Link to="/writing" data-card-tone="draft"><span>{t('草稿')}</span><strong>{overview?.drafts ?? '—'}</strong></Link>
      <Link to="/review" data-card-tone="review"><span>{t('待审建议')}</span><strong>{overview?.pending ?? '—'}</strong></Link>
    </div>
    {failed && <div className="between" role="alert"><p>{t('无法读取工作区。')}</p><button onClick={load}>{t('重试')}</button></div>}
    {overview && overview.recent.length > 0 && <WorkspaceRows items={overview.recent} />}
  </section>;
}

export function HomeQuestion() {
  const { t, translate } = useLanguage();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const submitted = question.trim();

  async function send() {
    dialog.current?.close();
    setSending(true);
    setAnswer('');
    setError('');
    try {
      const reply = await save<{ answer: string }>('/ai/ask', { question: submitted }, 'POST');
      setAnswer(reply.answer);
      setQuestion('');
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSending(false);
    }
  }

  return <section className="surface stack question-panel" aria-label={t('AI 提问')}>
    <div className="panel-heading"><span className="item-icon ai"><Sparkles size={19} aria-hidden="true" /></span><h2>{t('AI 提问')}</h2></div>
    <form className="stack" onSubmit={event => {
      event.preventDefault();
      if (submitted && !sending) dialog.current?.showModal();
    }}>
      <label className="field"><span className="sr-only">{t('输入问题')}</span>
        <textarea rows={2} maxLength={4000} placeholder={t('例如，怎样检查结论是否有足够证据？')} value={question} readOnly={sending} onChange={event => setQuestion(event.target.value)} />
      </label>
      <div className="actions question-actions">
        <button ref={trigger} className="primary" type="submit" disabled={!submitted || sending}><Send size={16} aria-hidden="true" />{t(sending ? '发送中' : '发送问题')}</button>
      </div>
    </form>
    {answer && <div className="manuscript" role="status">{answer}</div>}
    {error && <div className="stack"><p role="alert">{translate(error)}</p><AiSetupLink /></div>}
    <dialog ref={dialog} className="question-dialog" aria-labelledby="confirm-question-title" onClose={() => {
      if (!trigger.current?.disabled) trigger.current?.focus();
    }}>
      <div className="stack">
        <h2 id="confirm-question-title">{t('确认发送问题')}</h2>
        <p>{t('下方文字将发送给在线 AI。')}</p>
        <p className="manuscript">{submitted}</p>
        <div className="actions">
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>{t('返回编辑')}</button>
          <button className="primary" type="button" onClick={() => void send()}><Check size={16} aria-hidden="true" />{t('确认发送')}</button>
        </div>
      </div>
    </dialog>
  </section>;
}
