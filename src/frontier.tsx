import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, Radio, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { journals, researchDirections, subscriptionKinds, subscriptionName, type FrontierItem, type FrontierResult, type Subscription } from '../shared/frontier';
import { request, save } from './api';
import { useLanguage } from './language';

export function useFrontier() {
  const [result, setResult] = useState<FrontierResult>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function refresh(force: boolean) {
    setBusy(true);
    setError('');
    void save<FrontierResult>('/frontier/refresh', { force }, 'POST').then(setResult)
      .catch(error => setError(error.message)).finally(() => setBusy(false));
  }
  useEffect(() => {
    let current = true;
    void request<FrontierResult>('/frontier').then(data => {
      if (!current) return;
      setResult(data);
      if (data.subscriptions.length && !data.attempted) refresh(false);
    }).catch(error => { if (current) setError(error.message); });
    return () => { current = false; };
  }, []);
  async function add(id: string) {
    try {
      setError('');
      await save('/frontier/' + encodeURIComponent(id) + '/save', {}, 'POST');
      setResult(old => old && ({ ...old, saved: [...new Set([...old.saved, id])] }));
    } catch (error) { setError((error as Error).message); }
  }
  return { result, refresh, add, error, busy };
}

function topicLabel(item: Subscription, translate: (label: string) => string) {
  if (item.kind === '方向' && researchDirections.some(direction => direction.label === item.query)) return translate(item.query);
  return subscriptionName(item);
}

function PaperRow({ item, subscriptions, saved, add }: {
  item: FrontierItem; subscriptions: Subscription[]; saved?: boolean; add?: () => void;
}) {
  const { t, isEnglish, translate } = useLanguage();
  const names = subscriptions.filter(sub => item.topics.includes(sub.id)).map(sub => topicLabel(sub, translate));
  return <article className="list-row stack">
    <h3 className="paper-title">{item.title}</h3>
    <p className="muted">{[...new Set([item.date, item.source, ...(item.journal ? [item.journal] : []), ...names])].join(' · ')}</p>
    {item.authors.length > 0 && <p className="muted">{item.authors.join(isEnglish ? ', ' : '、')}</p>}
    <details><summary>{t('查看摘要')}</summary><p>{item.abstract || t('发布源未提供摘要。')}</p></details>
    <div className="actions"><a href={item.url} target="_blank" rel="noreferrer">{t('打开原文')}</a>
      {add && <button onClick={add} disabled={saved}>{t(saved ? '已加入待阅读' : '加入待阅读')}</button>}
    </div>
  </article>;
}

function FeedStatus({ data, busy, error, retry }: { data?: FrontierResult; busy: boolean; error: string; retry: () => void }) {
  const { t, language, isEnglish } = useLanguage();
  return <>
    {busy && <p role="status">{t('正在获取文献')}</p>}
    {data?.updatedAt && <p className="muted">{t('最近成功更新')} {new Date(data.updatedAt).toLocaleString(language)}</p>}
    {(error || Boolean(data?.failures.length)) && <div role="alert" className="actions">
      <span>{error || (isEnglish ? `Could not refresh ${data!.failures.join(', ')}. Available results have been kept.` : `${data!.failures.join('、')} 更新失败，已保留可用结果。`)}</span>
      <button disabled={busy} onClick={retry}>{t('重试')}</button>
    </div>}
  </>;
}

export function Frontier({ preview = false }: { preview?: boolean }) {
  const { t, translate } = useLanguage();
  const { result, refresh, add, busy, error } = useFrontier();
  const [topic, setTopic] = useState('');
  const filtered = result?.items.filter(item => !topic || item.topics.includes(topic)) ?? [];
  const rows = preview ? filtered.slice(0, 3) : filtered;
  return <section className={preview ? 'stack surface home-frontier' : 'stack'} aria-label={t(preview ? '每日前沿预览' : '前沿论文列表')}>
    <div className="between">{preview
      ? <h2 className="frontier-heading"><span className="frontier-icon"><Radio size={18} aria-hidden="true" /></span>{t('每日前沿')}</h2>
      : <h1>{t('每日前沿')}</h1>}
      {preview ? <Link className="button frontier-all" to="/frontier">{t('查看全部 →')}</Link> : <div className="actions">
        <button className="primary" disabled={busy || !result?.subscriptions.length} onClick={() => refresh(true)}>
          <RefreshCw size={16} aria-hidden="true" />{t('刷新今日文献')}
        </button>
        <Link className="button" to="/settings?tab=subscriptions"><SlidersHorizontal size={16} aria-hidden="true" />{t('管理订阅')}</Link>
      </div>}
    </div>
    <FeedStatus data={result} busy={busy} error={translate(error)} retry={() => refresh(true)} />
    {!preview && !!result?.subscriptions.length && <label className="actions">{t('主题')}<select value={topic} onChange={event => setTopic(event.target.value)}>
      <option value="">{t('全部')}</option>{result.subscriptions.map(sub => <option value={sub.id} key={sub.id}>{topicLabel(sub, translate)}</option>)}
    </select></label>}
    {result && !result.subscriptions.length ? <div className={preview ? 'stack frontier-empty' : 'stack'}>
      {preview && <div className="frontier-empty-mark" aria-hidden="true"><Radio size={32} strokeWidth={1.45} /></div>}
      <p>{t('按方向、关键词或期刊获取新论文。')}</p>
      <div><Link className="button" to="/settings?tab=subscriptions"><SlidersHorizontal size={15} aria-hidden="true" />{t('设置订阅')}<ArrowRight size={15} aria-hidden="true" /></Link></div>
    </div>
      : result && !rows.length && !busy && <p className="muted">{t('暂无匹配文献。')}</p>}
    {rows.map(item => <PaperRow key={item.id} item={item} subscriptions={result!.subscriptions} saved={result!.saved.includes(item.id)} add={preview ? undefined : () => void add(item.id)} />)}
  </section>;
}

export function Subscriptions() {
  const { t, translate } = useLanguage();
  const [items, setItems] = useState<Subscription[]>();
  const [kind, setKind] = useState<Subscription['kind']>('关键词');
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState(false);
  const [active, setActive] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function load() { void request<Subscription[]>('/subscriptions').then(setItems).catch(error => setError(error.message)); }
  useEffect(load, []);
  function clear() { setActive(undefined); setQuery(''); setKind('关键词'); setCustom(false); }
  async function submit() {
    setBusy(true); setError('');
    try {
      await save('/subscriptions' + (active ? '/' + active : ''), { kind, query }, active ? 'PUT' : 'POST');
      clear();
      load();
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    setBusy(true); setError('');
    try { await request('/subscriptions/' + id, { method: 'DELETE' }); if (id === active) clear(); load(); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="surface stack">
    <h2>{t('关注主题')}</h2>
    <form className="stack" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label className="field">{t('订阅类型')}<select value={kind} onChange={event => { setKind(event.target.value as Subscription['kind']); setQuery(''); setCustom(false); }}>
        {subscriptionKinds.map(type => <option key={type} value={type}>{t(type)}</option>)}
      </select></label>
      {kind === '方向' && <label className="field">{t('研究方向')}<select required value={custom ? 'custom' : query} onChange={event => {
        setCustom(event.target.value === 'custom'); setQuery(event.target.value === 'custom' ? '' : event.target.value);
      }}>
        <option value="">{t('请选择研究方向')}</option>
        {[...new Set(researchDirections.map(item => item.group))].map(group => <optgroup key={group} label={translate(group)}>
          {researchDirections.filter(item => item.group === group).map(item => <option key={item.label} value={item.label}>{translate(item.label)}</option>)}
        </optgroup>)}
        <option value="custom">{t('自定义研究方向')}</option>
      </select></label>}
      {kind === '期刊' && <label className="field">{t('期刊')}<select required value={custom ? 'custom' : query} onChange={event => {
        setCustom(event.target.value === 'custom'); setQuery(event.target.value === 'custom' ? '' : event.target.value);
      }}>
        <option value="">{t('请选择期刊')}</option>
        {journals.map(journal => <option key={journal.issn} value={journal.issn}>{journal.title}</option>)}
        <option value="custom">{t('按 ISSN 添加其他期刊')}</option>
      </select></label>}
      {(custom || kind === '领域' || kind === '关键词') && <label className="field">{t(kind === '期刊' ? '期刊 ISSN' : '订阅内容')}<input required maxLength={kind === '期刊' ? 9 : 160}
        placeholder={t(kind === '期刊' ? '例如 0019-1035' : '例如 physics-informed neural networks 或 cs.LG')} value={query} onChange={event => setQuery(event.target.value)} /></label>}
      <div className="actions"><button className="primary" disabled={busy}>{!active && <Plus size={16} aria-hidden="true" />}{t(active ? '保存订阅' : '添加订阅')}</button>
        {active && <button type="button" onClick={clear}>{t('取消编辑')}</button>}
      </div>
    </form>
    {error && <p role="alert">{translate(error)}</p>}
    {items?.map(item => <article className="list-row between" key={item.id}>
      <div><h3>{topicLabel(item, translate)}</h3><p className="muted">{item.kind === '期刊' ? `${t('期刊')} · ISSN ${item.query}` : t(item.kind)}</p></div>
      <div className="actions"><button disabled={busy} onClick={() => {
        setActive(item.id); setKind(item.kind); setQuery(item.query);
        setCustom(item.kind === '期刊' ? !journals.some(journal => journal.issn === item.query)
          : item.kind === '方向' && !researchDirections.some(direction => direction.label === item.query));
      }}>{t('编辑')}</button>
        <button className="danger" disabled={busy} onClick={() => void remove(item.id)}>{t('取消订阅')}</button></div>
    </article>)}
  </section>;
}
