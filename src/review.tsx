import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, FilePenLine } from 'lucide-react';
import { categories, categoryLabel, quotePosition, type Draft, type Review as ReviewRecord } from '../shared/drafts';
import { request, save } from './api';
import { AiSetupLink } from './ai-tools';
import { PresetPanel, usePresets } from './presets';

const criteria = {
  结构格式: '检查章节组织、标题层级及格式是否统一。',
  语言表达: '检查句子是否清楚，措辞是否准确。',
  论证逻辑: '核对论点、证据和结论能否对应。',
  其它细节: '核对术语、缩写、图表及引用的一致性。',
};
const defaultCriteria = categories.map(category => `${category}：${criteria[category]}`);

export function Review() {
  const { id } = useParams();
  return id ? <ReviewEditor key={id} id={id} /> : <ReviewList />;
}

function ReviewList() {
  const [data, setData] = useState<{ drafts: Draft[]; reviews: ReviewRecord[] }>();
  const [source, setSource] = useState<'draft' | 'paste'>('draft');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const plans = usePresets('review');
  const navigate = useNavigate();
  useEffect(() => {
    void Promise.all([request<Draft[]>('/drafts'), request<ReviewRecord[]>('/reviews')])
      .then(([drafts, reviews]) => setData({ drafts, reviews })).catch(error => setError(error.message));
  }, []);
  async function open(draftId?: string) {
    setBusy(true);
    setError('');
    try {
      if (!draftId) {
        const draft = await save<Draft>('/drafts', { title, text, source: 'pasted' }, 'POST');
        draftId = draft.id;
      }
      const review = await save<ReviewRecord>('/reviews', { draftId, presetId: plans.selected?.id }, 'POST');
      navigate(`/review/${review.id}`);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <h1>修改</h1>
    {error && <p role="alert">{error}</p>}
    <div className="module-grid">
      <div className="stack module-stack">
        <section className="surface module-feature review-feature">
          <span className="item-icon review"><FilePenLine size={22} aria-hidden="true" /></span>
          <div className="stack"><h2>开始审阅</h2></div>
          <div className="segmented" role="group" aria-label="稿件来源">
            <button aria-pressed={source === 'draft'} disabled={busy} onClick={() => setSource('draft')}>已有草稿</button>
            <button aria-pressed={source === 'paste'} disabled={busy} onClick={() => setSource('paste')}>粘贴正文</button>
          </div>
        </section>
        {source === 'paste' ? <form className="surface stack module-panel" onSubmit={event => { event.preventDefault(); void open(); }}>
          <label className="field">稿件标题<input required maxLength={300} value={title} onChange={event => setTitle(event.target.value)} /></label>
          <label className="field">待修改正文<textarea required maxLength={300000} rows={10} value={text} onChange={event => setText(event.target.value)} /></label>
          <div><button className="primary" disabled={busy}>打开稿件审阅</button></div>
        </form> : <section className="surface stack module-panel"><h2>选择稿件</h2>
          {!data && !error && <p role="status">正在读取稿件</p>}
          {data?.drafts.length === 0 && <div className="module-empty"><p>工作区还没有稿件，可直接粘贴已有正文。</p><Link to="/writing?new=1">前往撰写新稿件</Link></div>}
          {data?.drafts.map(draft => <div className="between list-row" key={draft.id}><h3>{draft.title}</h3>
            <button disabled={busy} onClick={() => void open(draft.id)}>打开审阅</button>
          </div>)}
        </section>}
        <section className="surface stack module-panel"><h2>最近审阅</h2>
          {data?.reviews.length === 0 && <p className="muted">开始审阅后，可以在这里继续处理建议。</p>}
          {data?.reviews.map(review => <div className="between list-row" key={review.id}>
            <div><h3>{review.title}</h3><p className="muted">{review.plan?.name && `${review.plan.name} · `}{review.suggestions.length
              ? `${review.suggestions.filter(item => item.status === 'pending').length} 条待处理`
              : '待生成建议'}</p></div>
            <Link to={`/review/${review.id}`}>继续审阅</Link>
          </div>)}
        </section>
      </div>
      <PresetPanel kind="review" title="审阅维度" presets={plans} defaults={defaultCriteria}
        icon={<span className="item-icon review"><ClipboardCheck size={19} aria-hidden="true" /></span>}>
        <ul className="criteria-list">{plans.selected ? plans.selected.items.map((item, index) => <li key={index}>{item}</li>) : categories.map(category => <li key={category}>
          <h3>{category}</h3><p className="muted">{criteria[category]}</p>
        </li>)}</ul>
      </PresetPanel>
    </div>
  </>;
}

function ReviewEditor({ id }: { id: string }) {
  const navigate = useNavigate();
  const [record, setRecord] = useState<{ review: ReviewRecord; draft: Draft }>();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('全部');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<string[] | null>(null);
  const [generationError, setGenerationError] = useState('');
  const review = record?.review;
  const draft = record?.draft;
  const suggestions = review?.suggestions.filter(item => filter === '全部' || categoryLabel(item.category) === filter) ?? [];
  const suggestion = suggestions.find(item => item.id === (params.get('suggestion') ?? review?.activeId)) ?? suggestions[0];
  const section = draft?.sections.find(item => item.id === suggestion?.sectionId)
    ?? draft?.sections.find(item => item.id === draft.activeId);
  const position = section && suggestion?.quote ? quotePosition(section.text, suggestion.quote) : undefined;
  const located = position !== undefined && position === suggestion?.start && suggestion.status === 'pending';
  const draftPath = draft ? `/writing/${draft.id}${section ? `?section=${section.id}` : ''}` : '/writing';
  const reviewReady = Boolean(review);

  useEffect(() => {
    let mounted = true;
    void request<{ review: ReviewRecord; draft: Draft }>(`/reviews/${id}`).then(result => {
      if (mounted) setRecord(result);
    }).catch(error => { if (mounted) setError(error.message); });
    return () => { mounted = false; };
  }, [id]);
  useEffect(() => {
    if (!reviewReady) return;
    void save(`/reviews/${id}/position`, { suggestionId: suggestion?.id }).catch(error => setError(error.message));
  }, [id, reviewReady, suggestion?.id]);

  async function process(status: 'accepted' | 'skipped') {
    if (!suggestion) return;
    setBusy(true);
    setError('');
    try {
      setRecord(await save(`/reviews/${id}/suggestions/${suggestion.id}`, { status }));
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function generate() {
    if (!scope || !draft) return;
    setBusy(true); setGenerationError('');
    try {
      const next = await save<ReviewRecord>('/ai/review', { reviewId: id, sectionIds: scope, revision: draft.revision }, 'POST');
      navigate(`/review/${next.id}`, { replace: true });
    } catch (error) { setGenerationError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="between"><div className="stack"><h1>修改</h1>{draft && <p>{draft.title}</p>}</div><div className="actions">
      <Link to="/review">返回审阅列表</Link>{draft && <Link className="button" to={draftPath}>回到撰写</Link>}
    </div></div>
    {error && <p role="alert">{error}</p>}
    {!record && !error && <p role="status">正在打开审阅记录</p>}
    {record && <div className="reader-grid">
      <section className="surface stack" aria-label="修改原文"><div className="between"><h2>原文</h2><span className="muted">{section?.title}</span></div>
        <p className="manuscript">{located && section && suggestion?.quote ? <>
          {section.text.slice(0, position)}<mark>{suggestion.quote}</mark>{section.text.slice(position + suggestion.quote.length)}
        </> : section?.text || '本节暂无正文。'}</p>
        <Link to={draftPath}>自行编辑</Link>
      </section>
      <section className="surface stack" aria-label="修改建议"><div className="between"><h2>修改建议</h2><span className="muted">{review!.suggestions.filter(item => item.status !== 'pending').length} / {review!.suggestions.length} 条已处理</span></div>
        {review?.plan && <details><summary>审阅方案 · {review.plan.name}</summary>
          <ul className="criteria-list">{review.plan.items.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </details>}
        {scope === null ? <div><button disabled={busy} onClick={() => { setGenerationError(''); setScope(draft!.sections.filter(item => item.text.trim()).map(item => item.id)); }}>生成修改建议</button></div>
          : <fieldset className="stack"><legend>将提交给在线 AI 的章节</legend>
            {review?.plan && <p className="muted">当前方案中的审阅要求会随所选正文一起提交。</p>}
            {draft!.sections.filter(item => item.text.trim()).map(item => <label key={item.id}>
              <input type="checkbox" disabled={busy} checked={scope.includes(item.id)} onChange={event => setScope(event.target.checked ? [...scope, item.id] : scope.filter(id => id !== item.id))} /> {item.title}
            </label>)}
            {!draft!.sections.some(item => item.text.trim()) && <p>稿件还没有正文，请先到撰写区填写。</p>}
            <div className="actions"><button className="primary" disabled={busy || !scope.length} onClick={() => void generate()}>确认提交并生成</button><button disabled={busy} onClick={() => { setScope(null); setGenerationError(''); }}>取消</button></div>
            {busy && <p role="status">正在生成修改建议</p>}
            {generationError && <div className="stack"><p role="alert">{generationError}</p><AiSetupLink /></div>}
          </fieldset>}
        <div className="segmented" role="group" aria-label="建议维度">{['全部', ...categories].map(value =>
          <button aria-pressed={filter === value} key={value} onClick={() => { setFilter(value); setError(''); }}>{value}</button>)}</div>
        {suggestions.length > 1 && <div className="actions" aria-label="建议列表">{suggestions.map((item, index) =>
          <button key={item.id} aria-pressed={suggestion?.id === item.id} onClick={() => setParams({ suggestion: item.id }, { replace: true })}>{index + 1}. {categoryLabel(item.category)}{item.status !== 'pending' && ' ✓'}</button>)}</div>}
        {suggestion ? <>
          <h3>{categoryLabel(suggestion.category)}</h3><p>{suggestion.explanation}</p>
          {suggestion.quote && <p className="manuscript">原句<br />{suggestion.quote}</p>}
          {suggestion.replacement !== undefined && <p className="manuscript">建议<br />{suggestion.replacement}</p>}
          {!located && suggestion.status === 'pending' && <p className="muted">请核对原文后自行修改。</p>}
          {suggestion.status !== 'pending' && <p role="status">{suggestion.status === 'accepted' ? '已采纳并更新稿件' : '已跳过'}</p>}
          <div className="actions">
            <button className="primary" disabled={busy || suggestion.replacement === undefined || suggestion.start === undefined || suggestion.status !== 'pending'} onClick={() => void process('accepted')}>采纳修改</button>
            <button disabled={busy || suggestion.status !== 'pending'} onClick={() => void process('skipped')}>跳过</button>
          </div>
        </> : <p className="muted">{review!.suggestions.length ? '此维度暂无建议。' : '还没有修改建议。可先自行编辑稿件。'}</p>}
      </section>
    </div>}
  </>;
}
