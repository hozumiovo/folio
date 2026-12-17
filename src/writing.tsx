import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ListTree, Plus, SquarePen } from 'lucide-react';
import { sectionProgress } from '../shared/progress';
import { draftTemplate, englishDraftTemplate, type Draft, type Review } from '../shared/drafts';
import { request, save } from './api';
import { WritingTools } from './ai-tools';
import { PresetPanel, usePresets } from './presets';
import { useLanguage } from './language';

export function Writing() {
  const { id } = useParams();
  return id ? <Editor id={id} key={id} /> : <DraftList />;
}

function DraftList() {
  const { t, isEnglish, translate } = useLanguage();
  const [drafts, setDrafts] = useState<Draft[]>();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(params.has('new'));
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const outlines = usePresets('outline');
  const standardOutline = isEnglish ? englishDraftTemplate : draftTemplate;
  const navigate = useNavigate();
  useEffect(() => {
    void request<Draft[]>('/drafts').then(setDrafts).catch(error => setError(error.message));
  }, []);
  useEffect(() => { if (params.has('new')) setCreating(true); }, [params]);
  async function create() {
    setError('');
    setBusy(true);
    try {
      const draft = await save<Draft>('/drafts', { title, source: 'written', presetId: outlines.selected?.id }, 'POST');
      navigate(`/writing/${draft.id}`);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <h1>{t('撰写')}</h1>
    {error && <p role="alert">{translate(error)}</p>}
    <div className="module-grid">
      <div className="stack module-stack">
        <section className="surface module-feature writing-feature">
          <span className="item-icon draft"><SquarePen size={22} aria-hidden="true" /></span>
          <div className="stack"><h2>{t('开始撰写')}</h2></div>
          <button className="primary" aria-expanded={creating} aria-controls="create-draft" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />{t('新建草稿')}</button>
        </section>
        <form id="create-draft" hidden={!creating} className="surface stack module-panel" onSubmit={event => { event.preventDefault(); void create(); }}>
          <label className="field">{t('稿件标题')}<input required maxLength={300} value={title} onChange={event => setTitle(event.target.value)} /></label>
          <p className="muted">{t('论文框架')} · {outlines.selected?.name ?? t('标准框架')}</p>
          <div className="actions"><button className="primary" disabled={busy}>{t('创建草稿')}</button><button type="button" disabled={busy} onClick={() => {
            setCreating(false);
            if (params.has('new')) setParams({}, { replace: true });
          }}>{t('取消')}</button></div>
        </form>
        <section className="surface stack module-panel"><h2>{t('草稿')}</h2>
          {!drafts && !error && <p role="status">{t('正在读取草稿')}</p>}
          {drafts?.length === 0 && <div className="module-empty"><p>{t('创建第一份草稿后，这里会显示章节填写进度。')}</p></div>}
          {drafts?.map(draft => <article className="between list-row" key={draft.id}>
            <div><h3>{draft.title}</h3><p className="muted">{sectionProgress(draft.sections.filter(section => section.text.trim()).length, draft.sections.length, isEnglish)}</p></div>
            <Link className="button" to={`/writing/${draft.id}`}>{isEnglish ? 'Open draft' : '打开草稿'}</Link>
          </article>)}
        </section>
      </div>
      <PresetPanel kind="outline" title={t('论文框架')} presets={outlines} defaults={standardOutline}
        icon={<span className="item-icon draft"><ListTree size={19} aria-hidden="true" /></span>}>
        <ol className="outline-preview">{(outlines.selected?.items ?? standardOutline).map((section, index) => <li key={index}>{section}</li>)}</ol>
      </PresetPanel>
    </div>
  </>;
}

function Editor({ id }: { id: string }) {
  const { t, translate } = useLanguage();
  const [draft, setDraft] = useState<Draft>();
  const [status, setStatus] = useState('正在打开草稿');
  const [error, setError] = useState('');
  const [editingOutline, setEditingOutline] = useState(false);
  const [selection, setSelection] = useState({ id: '', text: '' });
  const editor = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const latest = useRef<Draft | undefined>(undefined);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlight = useRef<Promise<boolean> | undefined>(undefined);
  const active = draft?.sections.find(item => item.id === draft.activeId);

  useEffect(() => {
    let mounted = true;
    void request<Draft>(`/drafts/${id}`).then(async result => {
      if (!mounted) return;
      const sectionId = params.get('section');
      if (sectionId && result.sections.some(item => item.id === sectionId)) result.activeId = sectionId;
      latest.current = result;
      setDraft(result);
      await save(`/drafts/${id}/position`, { sectionId: result.activeId });
      if (mounted && !dirty.current) setStatus('已保存');
    }).catch(error => { if (mounted) setError(error.message); });
    return () => { mounted = false; };
  }, [id, params]);

  async function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    if (inFlight.current) {
      if (!await inFlight.current) return false;
    }
    const snapshot = latest.current;
    if (!snapshot || !dirty.current) return true;
    dirty.current = false;
    setStatus('保存中');
    const task = save<Draft>(`/drafts/${id}`, snapshot).then(saved => {
      if (latest.current === snapshot) latest.current = saved;
      else if (latest.current) latest.current = { ...latest.current, revision: saved.revision };
      setDraft(latest.current);
      setStatus(dirty.current ? '待保存' : '已保存');
      setError('');
      return true;
    }).catch(error => {
      dirty.current = true;
      setStatus('保存失败');
      setError(error.message);
      return false;
    });
    inFlight.current = task;
    const ok = await task;
    inFlight.current = undefined;
    if (ok && dirty.current) return flush();
    return ok;
  }

  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (!dirty.current && !inFlight.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', leave);
    function saveOnClose(event: Event) {
      (event as CustomEvent<{ save?: Promise<boolean> }>).detail.save = flush();
    }
    window.addEventListener('folio:save', saveOnClose);
    function follow(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!link || link.origin !== window.location.origin || link.hasAttribute('download') || link.target || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!dirty.current && !inFlight.current) return;
      event.preventDefault();
      void flush().then(ok => {
        if (!ok) return;
        if (link.pathname.startsWith('/api/')) window.location.assign(link.href);
        else navigate(link.pathname + link.search + link.hash);
      });
    }
    document.addEventListener('click', follow, true);
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('folio:save', saveOnClose);
      document.removeEventListener('click', follow, true);
    };
  }, [navigate, id]);

  function edit(update: (current: Draft) => Draft) {
    if (!latest.current) return;
    latest.current = update(latest.current);
    setDraft(latest.current);
    dirty.current = true;
    setStatus('待保存');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 400);
  }
  function changeActive(update: Partial<NonNullable<typeof active>>) {
    edit(current => ({ ...current, sections: current.sections.map(section => section.id === current.activeId ? { ...section, ...update } : section) }));
  }
  function move(by: number) {
    edit(current => {
      const sections = [...current.sections];
      const index = sections.findIndex(section => section.id === current.activeId);
      const to = index + by;
      [sections[index], sections[to]] = [sections[to], sections[index]];
      return { ...current, sections };
    });
  }
  async function send() {
    setBusy(true);
    try {
      if (!await flush()) return;
      const review = await save<Review>('/reviews', { draftId: id }, 'POST');
      navigate(`/review/${review.id}`);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  if (!draft || !active) return <><h1>{t('撰写')}</h1>{error ? <p role="alert">{translate(error)}</p> : <p role="status">{translate(status)}</p>}<Link to="/writing">{t('返回草稿')}</Link></>;
  const index = draft.sections.indexOf(active);
  return <>
    <div className="between"><div className="stack"><h1>{t('撰写')}</h1><p>{draft.title}</p></div><div className="actions">
      <a className="button" href={`/api/drafts/${id}/export`} onClick={event => {
        event.preventDefault();
        void flush().then(ok => { if (ok) window.location.assign(`/api/drafts/${id}/export`); });
      }}>{t('导出 Markdown')}</a>
      <button className="primary" disabled={busy} onClick={() => void send()}>{t('送去修改 →')}</button>
    </div></div>
    {error && <div role="alert">{translate(error)} <button onClick={() => void flush()}>{t('重试保存')}</button></div>}
    <div className="writing-grid">
      <nav className="stack outline" aria-label={t('章节框架')}>
        <h2>{t('章节框架')}</h2>
        {draft.sections.map(section => <button aria-pressed={section.id === active.id} key={section.id} onClick={() => edit(current => ({ ...current, activeId: section.id }))}>{section.title || t('未命名章节')}</button>)}
        <button aria-pressed={editingOutline} onClick={() => setEditingOutline(value => !value)}>{t(editingOutline ? '完成调整' : '调整框架')}</button>
      </nav>
      <section className="surface stack" aria-label={t('正文编辑器')}>
        <div className="between"><h2>{active.title || t('未命名章节')}</h2><span role="status" className="muted">{translate(status)}</span></div>
        {editingOutline && <>
          <label className="field">{t('标题')}<input maxLength={100} value={active.title} onChange={event => changeActive({ title: event.target.value })} /></label>
          <div className="actions">
            <button disabled={index === 0} onClick={() => move(-1)}>{t('上移')}</button>
            <button disabled={index === draft.sections.length - 1} onClick={() => move(1)}>{t('下移')}</button>
            <button onClick={() => edit(current => {
              const added = { id: crypto.randomUUID(), title: t('新章节'), text: '' };
              return { ...current, activeId: added.id, sections: [...current.sections, added] };
            })}>{t('添加章节')}</button>
          </div>
        </>}
        <label className="field">{t('正文')}<textarea ref={editor} rows={16} maxLength={300000} value={active.text} onChange={event => changeActive({ text: event.target.value })} /></label>
        <div><button onMouseDown={event => event.preventDefault()} onClick={() => {
          const field = editor.current;
          if (field) setSelection({ id: active.id, text: field.value.slice(field.selectionStart, field.selectionEnd).trim() });
        }}>{t('引用选中文字')}</button></div>
      </section>
      <WritingTools key={active.id} selected={selection.id === active.id ? selection.text : ''} />
    </div>
  </>;
}
