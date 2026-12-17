import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BookOpen, Highlighter, ScanText, Upload } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Annotation, Paper, ReadingPosition } from '../shared/papers';
import { dimensions, type AiSettings, type Guide } from '../shared/ai';
import { request, save } from './api';
import { pageProgress } from '../shared/progress';
import { requestGuide } from './guide';
import { extractPages, openPdf } from './pdf';
import { ContinuousDocument, OriginalPage } from './document-view';
import { AiSetupLink } from './ai-tools';
import { useLanguage } from './language';

async function importPaper(file: File, id?: string) {
  const task = openPdf(new Uint8Array(await file.arrayBuffer()));
  try {
    const pdf = await task.promise;
    const [pages, metadata] = await Promise.all([extractPages(pdf), pdf.getMetadata().catch(() => undefined)]);
    const form = new FormData();
    form.set('pdf', file);
    form.set('pages', String(pdf.numPages));
    form.set('hasText', String(pages.some(page => page.text)));
    const info = metadata?.info as { Title?: string } | undefined;
    if (info?.Title) form.set('title', info.Title);
    if (id) form.set('id', id);
    return await request<Paper>('/papers/import', { method: 'POST', body: form });
  } finally { await task.destroy(); }
}

export function Reading() {
  const { id } = useParams();
  return id ? <Reader key={id} id={id} /> : <Library />;
}

function Library() {
  const { t, isEnglish, translate } = useLanguage();
  const [papers, setPapers] = useState<Paper[]>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'全部' | '已导入' | '待精读'>('全部');
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const selected = params.get('paper');
  const imported = papers?.filter(paper => paper.pages > 0) ?? [];
  const pending = papers?.filter(paper => paper.pending) ?? [];
  const library = filter === '已导入' ? imported : filter === '待精读' ? pending : papers;
  const visible = selected ? papers?.filter(paper => paper.id === selected) : library;
  function load() {
    setMessage('');
    void request<Paper[]>('/papers').then(setPapers).catch(() => setMessage('无法读取文献库'));
  }
  useEffect(load, []);
  async function upload(file: File, id?: string) {
    setMessage('');
    setBusy(true);
    try {
      const paper = await importPaper(file, id);
      navigate(`/reading/${paper.id}`);
    } catch { setMessage('无法读取 PDF，请检查文件后重试。'); }
    finally { setBusy(false); }
  }
  function picker(label: string, id?: string) {
    return <label className="file-action"><input className="sr-only" type="file" aria-label={label} accept="application/pdf,.pdf" disabled={busy} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void upload(file, id);
    }} /><span className="button primary"><Upload size={16} aria-hidden="true" />{label}</span></label>;
  }
  return <>
    <h1>{t('阅读')}</h1>
    {message && <div role="alert">{translate(message)} {!papers && <button onClick={load}>{t('重试')}</button>}</div>}
    {busy && <p role="status">{t('正在导入 PDF')}</p>}
    <div className="module-grid">
      <div className="stack module-stack">
        <section className="surface module-feature reading-feature">
          <span className="item-icon paper"><BookOpen size={22} aria-hidden="true" /></span>
          <div className="stack"><h2>{t('导入本地文献')}</h2></div>
          {picker(t('选择 PDF'))}
        </section>
        <section className="surface stack module-panel">
          <div className="between"><h2>{t('文献库')}</h2>{selected && <button onClick={() => setParams({})}>{t('返回全部文献')}</button>}</div>
          {!selected && <div className="segmented" role="group" aria-label={t('筛选文献')}>
            {(['全部', '已导入', '待精读'] as const).map((label, index) =>
              <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>
                {t(label)}{papers && <span className="filter-count">{[papers.length, imported.length, pending.length][index]}</span>}
              </button>)}
          </div>}
          {!papers && !message && <p role="status">{t('正在读取文献库')}</p>}
          {visible?.length === 0 && <div className="module-empty">
            <p>{t(selected ? '找不到这篇文献。' : filter === '待精读' ? '暂无标记为待精读的文献。' : '这里会显示已导入或收藏的文献。')}</p>
            {!selected && <Link to="/frontier">{t('从每日前沿找文献')}</Link>}
          </div>}
          {visible?.map(paper => <article className="list-row between" key={paper.id}>
            <div className="stack">
              <h3>{paper.title}</h3><p className="muted">{paper.pages ? pageProgress(paper.position.page, paper.pages, isEnglish) : t('待阅读')}{paper.pending && ` · ${t('待精读')}`}</p>
              {paper.abstract && <details><summary>{t('查看摘要')}</summary><p>{paper.abstract}</p></details>}
            </div>
            <div className="actions">
              {paper.pages ? <>
                <Link className="button" to={`/reading/${paper.id}?mode=rough`}>{t('粗读')}</Link>
                <Link className="button" to={`/reading/${paper.id}?mode=close`}>{t('精读')}</Link>
              </> : picker(t('补充 PDF'), paper.id)}
              {paper.url && <a href={paper.url} target="_blank" rel="noreferrer">{t('打开原文')}</a>}
            </div>
          </article>)}
        </section>
      </div>
      <aside className="surface stack module-panel" aria-label={t('阅读方式')}>
        <h2>{t('阅读方式')}</h2>
        <div className="workflow-row"><span className="item-icon paper"><ScanText size={18} aria-hidden="true" /></span>
          <h3>{t('粗读')}</h3></div>
        <div className="workflow-row"><span className="item-icon draft"><Highlighter size={18} aria-hidden="true" /></span>
          <h3>{t('精读')}</h3></div>
        {imported[0] && <Link className="button" to={`/reading/${imported[0].id}`}>{t('打开最近导入的 PDF')}</Link>}
      </aside>
    </div>
  </>;
}

function Reader({ id }: { id: string }) {
  const { t, isEnglish, translate } = useLanguage();
  const [params, setParams] = useSearchParams();
  const [record, setRecord] = useState<{ paper: Paper; annotations: Annotation[] }>();
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [error, setError] = useState('');
  const [positionError, setPositionError] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [zoom, setZoom] = useState(1);
  const [jump, setJump] = useState<{ page: number }>();
  const [busy, setBusy] = useState(false);
  const reader = useRef<HTMLDivElement>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [guideProgress, setGuideProgress] = useState('');
  const [guideStatus, setGuideStatus] = useState('');
  const [guideError, setGuideError] = useState('');
  const guideJob = useRef<AbortController | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean>();
  const [confirmGuide, setConfirmGuide] = useState(false);
  const [evidence, setEvidence] = useState<{ page: number; quote: string }>();
  const queue = useRef(Promise.resolve());
  const paper = record?.paper;
  const urlMode = params.get('mode');
  const mode = urlMode === 'rough' || urlMode === 'close' ? urlMode : paper?.position.mode ?? 'rough';
  const urlLayout = params.get('layout');
  const layout = urlLayout === 'paged' || urlLayout === 'scroll' ? urlLayout : paper?.position.layout ?? 'paged';
  const manualPage = Number(params.get('page'));
  const page = Number.isSafeInteger(manualPage) && manualPage > 0 && paper && manualPage <= paper.pages ? manualPage : paper?.position.page ?? 1;
  const dimension = params.get('dimension') ?? paper?.position.dimension;
  const activeDimension = dimensions.find(value => value === dimension) ?? dimensions[0];
  useEffect(() => {
    let active = true;
    const task = openPdf(`/api/papers/${id}/pdf`);
    void Promise.all([request<{ paper: Paper; annotations: Annotation[] }>(`/papers/${id}`), task.promise]).then(([next, nextPdf]) => {
      if (active) { setRecord(next); setPdf(nextPdf); }
    }).catch(() => { if (active) setError('无法打开这篇论文，请返回文献库重试。'); });
    return () => {
      active = false;
      guideJob.current?.abort();
      guideJob.current = null;
      void task.destroy();
    };
  }, [id]);
  useEffect(() => {
    void request<Guide | null>(`/ai/guide/${id}`).then(setGuide).catch(error => setGuideError(error.message));
    void request<AiSettings>('/ai/settings').then(data => setAiConfigured(data.configured)).catch(error => setGuideError(error.message));
  }, [id]);

  function persistPosition(position: ReadingPosition) {
    setPositionError('');
    queue.current = queue.current.catch(() => {}).then(async () => {
      await save(`/papers/${id}/position`, position);
      setPositionError('');
    }).catch(() => setPositionError('阅读位置保存失败。'));
  }
  const loaded = Boolean(paper);
  useEffect(() => {
    if (loaded) persistPosition({ page, mode, dimension, layout: urlLayout ? layout : paper?.position.layout });
  }, [id, loaded, mode, page, dimension, layout, urlLayout]);

  function move(nextPage: number, nextMode = mode, nextLayout = layout, scrollJump = true) {
    setNote('');
    setError('');
    setStatus('');
    const next = new URLSearchParams(params);
    next.set('page', String(nextPage));
    next.set('mode', nextMode);
    if (nextLayout !== 'paged' || next.has('layout') || paper?.position.layout) next.set('layout', nextLayout);
    if (scrollJump) {
      setJump({ page: nextPage });
      if (nextLayout === 'paged') reader.current?.querySelector('.original-viewport')?.scrollTo(0, 0);
    }
    setParams(next, { replace: true });
  }

  async function generateGuide() {
    if (!pdf || guideJob.current) return;
    if (aiConfigured === false) {
      setGuideError('请先配置在线 AI，再返回这里生成导读。');
      return;
    }
    const job = new AbortController();
    guideJob.current = job;
    const { signal } = job;
    setGuideProgress('正在检查在线 AI 配置…');
    setGuideStatus('');
    setConfirmGuide(false);
    setGuideError('');
    try {
      const settings = await request<AiSettings>('/ai/settings', { signal });
      signal.throwIfAborted();
      setAiConfigured(settings.configured);
      if (!settings.configured) throw new Error('请先配置在线 AI，再返回这里生成导读。');
      setGuideProgress('正在提取原文文字…');
      const pages = await extractPages(pdf, number => setGuideProgress(isEnglish ? `Extracting text from page ${number} of ${pdf.numPages}` : `正在提取原文第 ${number} 页 / ${pdf.numPages}`), signal);
      signal.throwIfAborted();
      setGuideProgress('已提交，正在连接在线 AI…');
      const result = await requestGuide(id, pages, signal, setGuideProgress, isEnglish);
      signal.throwIfAborted();
      setGuide(result);
      setGuideStatus('导读已生成');
    } catch (error) {
      if (guideJob.current === job) {
        if (signal.aborted) setGuideStatus('已取消生成');
        else setGuideError(error instanceof Error ? error.message : '生成导读失败，请重试。');
      }
    } finally {
      if (guideJob.current === job) {
        guideJob.current = null;
        setGuideProgress('');
      }
    }
  }

  async function addAnnotation(highlight: boolean) {
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const parent = range?.commonAncestorContainer;
    const sheet = (parent instanceof Element ? parent : parent?.parentElement)?.closest('.pdf-page');
    const annotationPage = Number(sheet?.closest<HTMLElement>('[data-page]')?.dataset.page ?? page);
    const quote = selection?.toString().trim();
    const rects: Annotation['rects'] = [];
    if (highlight && sheet && reader.current?.contains(sheet) && range && quote) {
      const bounds = sheet.getBoundingClientRect();
      for (const rect of range.getClientRects()) {
        const left = Math.max(bounds.left, rect.left);
        const top = Math.max(bounds.top, rect.top);
        const width = Math.min(bounds.right, rect.right) - left;
        const height = Math.min(bounds.bottom, rect.bottom) - top;
        if (width > 0 && height > 0) rects.push({ x: (left - bounds.left) / bounds.width, y: (top - bounds.top) / bounds.height, width: width / bounds.width, height: height / bounds.height });
      }
    }
    setStatus('');
    if (highlight ? rects.length === 0 : !note.trim()) {
      setError(highlight ? '请先在原文中选取文字。' : '请输入本页笔记。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const added = await save<Annotation>(`/papers/${id}/annotations`, {
        id: crypto.randomUUID(), page: highlight ? annotationPage : page, note: highlight ? '' : note.trim(), rects, quote: highlight ? quote : undefined,
      });
      setRecord(current => current && { ...current, annotations: [added, ...current.annotations] });
      if (!highlight) setNote('');
      else selection?.removeAllRanges();
      setStatus(highlight ? '高亮已保存' : '笔记已保存');
    } catch { setError('批注保存失败，请重试。'); }
    finally { setBusy(false); }
  }

  async function pending() {
    if (!paper) return;
    try {
      const result = await save<{ pending: boolean }>(`/papers/${id}/pending`, { pending: !paper.pending });
      setRecord(current => current && { ...current, paper: { ...current.paper, ...result } });
    } catch { setError('标记保存失败，请重试。'); }
  }

  if (!paper || !pdf) return <><h1>{t('阅读')}</h1>{error ? <p role="alert">{translate(error)}</p> : <p role="status">{t('正在读取论文')}</p>}<Link to="/reading">{t('返回文献库')}</Link></>;
  const annotations = record.annotations.filter(item => item.page === page);
  const documentPane = <section className="surface stack" aria-label={t('论文原文')}>
    <div className="between"><h2>{t('原文')}</h2><div className="actions">
      <select aria-label={t('阅读方式')} value={layout} onChange={event => move(page, mode, event.target.value === 'scroll' ? 'scroll' : 'paged')}>
        <option value="paged">{t('左右翻页')}</option><option value="scroll">{t('上下滚动')}</option>
      </select>
      {layout === 'paged' && <button className="page-arrow" aria-label={t('上一页')} title={t('上一页')} disabled={page === 1} onClick={() => move(page - 1)}>←</button>}
      <span>{pageProgress(page, pdf.numPages, isEnglish)}</span>
      {layout === 'paged' && <button className="page-arrow" aria-label={t('下一页')} title={t('下一页')} disabled={page >= pdf.numPages} onClick={() => move(page + 1)}>→</button>}
      <label>{isEnglish ? 'Go to page' : '跳到第'} <input className="page-number" key={page} type="number" min={1} max={pdf.numPages} defaultValue={page} onKeyDown={event => {
        if (event.key === 'Enter' && event.currentTarget.validity.valid && event.currentTarget.valueAsNumber > 0) move(event.currentTarget.valueAsNumber);
      }} />{!isEnglish && ' 页'}</label>
      <select aria-label={t('缩放')} value={zoom} onChange={event => setZoom(Number(event.target.value))}>
        <option value={.85}>85%</option><option value={1}>100%</option><option value={1.25}>125%</option><option value={1.5}>150%</option>
      </select>
    </div></div>
    {evidence?.page === page && <p className="manuscript" role="status">{isEnglish ? `Source passage · Page ${page}` : `第 ${page} 页原文引用`}<br /><mark>{evidence.quote}</mark></p>}
    <div ref={reader}>{layout === 'scroll'
      ? <ContinuousDocument pdf={pdf} page={page} zoom={zoom} annotations={record.annotations} jump={jump} onPage={next => move(next, mode, layout, false)} />
      : <div className="original-viewport"><OriginalPage pdf={pdf} page={page} zoom={zoom} annotations={record.annotations} /></div>}
    </div>
  </section>;
  const notes = <section aria-label={t('精读笔记')} className="surface stack">
    <h2>{t('精读笔记')}</h2>
    <button disabled={busy} onMouseDown={event => event.preventDefault()} onClick={() => void addAnnotation(true)}>{t('高亮选中文字')}</button>
    <label className="field">{t('本页笔记')}<textarea rows={4} value={note} onChange={event => setNote(event.target.value)} /></label>
    <div className="actions"><button className="primary" disabled={busy} onClick={() => void addAnnotation(false)}>{t('保存笔记')}</button><span role="status">{translate(status)}</span></div>
    {annotations.map(item => <div className="list-row between" key={item.id}>
      <p>{item.note || item.quote}</p><button className="danger" onClick={() => {
        void request(`/papers/${id}/annotations/${item.id}`, { method: 'DELETE' }).then(() => setRecord(current => current && {
          ...current, annotations: current.annotations.filter(entry => entry.id !== item.id),
        })).catch(() => setError('批注删除失败，请重试。'));
      }}>{t('删除批注')}</button>
    </div>)}
  </section>;
  return <>
    <div className="between"><h1>{t('阅读')}</h1><Link className="button" to="/reading">{t('返回文献库')}</Link></div>
    <div className="stack"><h2>{paper.title}</h2>
      <div className="between"><div className="segmented" role="group" aria-label={t('精读或粗读')}>
        <button aria-pressed={mode === 'rough'} onClick={() => move(page, 'rough')}>{t('粗读')}</button>
        <button aria-pressed={mode === 'close'} onClick={() => move(page, 'close')}>{t('精读')}</button>
      </div><button aria-pressed={paper.pending} onClick={() => void pending()}>{t(paper.pending ? '已标记待精读' : '标记为待精读')}</button></div>
    </div>
    {error && <p role="alert">{translate(error)}</p>}
    {positionError && <div role="alert">{translate(positionError)} <button onClick={() => persistPosition({ mode, page, dimension })}>{t('重试')}</button></div>}
    <div className={`reader-grid ${mode}`}>
      {mode === 'rough' ? <><section className="surface stack"><div className="between"><h2>{t('粗读导读')}</h2>
        {paper.hasText && !confirmGuide && <button disabled={!!guideProgress} onClick={() => { setGuideError(''); setGuideStatus(''); setConfirmGuide(true); }}>{t(guide ? '重新生成导读' : '生成导读')}</button>}
      </div>
        {!paper.hasText && <p>{t('该页没有可提取文字。此 PDF 可以继续精读。')}</p>}
        {confirmGuide && <div className="stack"><p>{isEnglish ? `Extractable text from all ${paper.pages} pages of this PDF will be sent to your AI provider.` : `将提交当前 PDF 共 ${paper.pages} 页中的可提取文字给已配置的在线 AI。`}</p>
          <div className="actions"><button className="primary" onClick={() => void generateGuide()}>{t('提交并生成')}</button><button onClick={() => setConfirmGuide(false)}>{t('取消')}</button></div>
        </div>}
        {guideProgress && <div className="between"><p role="status">{translate(guideProgress)}</p><button onClick={() => guideJob.current?.abort()}>{t('取消生成')}</button></div>}
        {guideStatus && <p role="status">{translate(guideStatus)}</p>}
        {guideError && <p role="alert">{translate(guideError)}</p>}
        {(confirmGuide || guideError) && aiConfigured !== true && <AiSetupLink />}
        {guide && <>
          <div className="segmented" role="group" aria-label={t('粗读维度')}>{dimensions.map(value => <button key={value} aria-pressed={value === activeDimension} onClick={() => {
            const next = new URLSearchParams(params);
            next.set('dimension', value);
            setParams(next, { replace: true });
          }}>{t(value)}</button>)}</div>
          {guide[activeDimension].map((item, index) => <div className="list-row stack" key={index}>
            <p>{item.detail}</p>
            {item.page && item.quote ? <div><button onClick={() => { setEvidence({ page: item.page!, quote: item.quote! }); move(item.page!); }}>{isEnglish ? `Check source · Page ${item.page}` : `核对原文 · 第 ${item.page} 页`}</button></div> : <p className="muted">{t('请自行核对原文')}</p>}
          </div>)}
        </>}
      </section>{documentPane}</> : <>{documentPane}{notes}</>}
    </div>
  </>;
}
