import { useEffect, useId, useState, type ReactNode } from 'react';
import { presetInput, type Preset, type PresetKind } from '../shared/presets';
import { request, save } from './api';
import { useLanguage } from './language';

const labels = {
  outline: { default: '标准框架', name: '框架名称', items: '章节名称（每行一节）', save: '保存框架' },
  review: { default: '标准审阅', name: '方案名称', items: '审阅要求（每行一项）', save: '保存方案' },
} as const;

export function usePresets(kind: PresetKind) {
  const path = `/presets/${kind}`;
  const [items, setItems] = useState<Preset[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  function load(signal?: AbortSignal) {
    setLoading(true);
    setLoadError('');
    void request<Preset[]>(path, { signal }).then(setItems).catch(error => {
      if (!signal?.aborted) setLoadError(error.message);
    }).finally(() => {
      if (!signal?.aborted) setLoading(false);
    });
  }
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [path]);
  const selected = items.find(preset => preset.id === selectedId);
  async function persist(name: string, lines: string, previous?: Preset) {
    const parsed = presetInput(kind).safeParse({ name, items: lines.split(/\r?\n/).map(line => line.trim()).filter(Boolean) });
    if (!parsed.success) throw new Error('请填写名称和至少一项，并检查每行的长度及总项数。');
    const result = await save<Preset>(previous ? `${path}/${previous.id}` : path,
      { ...parsed.data, revision: previous?.revision }, previous ? 'PUT' : 'POST');
    setItems(current => previous ? current.map(preset => preset.id === result.id ? result : preset) : [result, ...current]);
    setSelectedId(result.id);
  }
  return { items, selected, setSelectedId, loading, loadError, load, persist };
}

type Presets = ReturnType<typeof usePresets>;

export function PresetPanel({ kind, title, icon, presets, defaults, children }: {
  kind: PresetKind; title: string; icon: ReactNode; presets: Presets; defaults: readonly string[]; children: ReactNode;
}) {
  const { t, isEnglish, translate } = useLanguage();
  const heading = useId();
  const [editor, setEditor] = useState<{ name: string; lines: string; previous?: Preset }>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const { selected, setSelectedId, persist } = presets;
  const text = labels[kind];
  function edit(previous?: Preset) {
    setError('');
    setStatus('');
    setEditor({ previous, name: previous?.name ?? '', lines: (selected?.items ?? defaults).join('\n') });
  }
  async function submit() {
    if (!editor || busy) return;
    setBusy(true);
    setError('');
    try {
      await persist(editor.name, editor.lines, editor.previous);
      setEditor(undefined);
      setStatus('已保存');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }
  return <aside className="surface stack module-panel" aria-labelledby={heading}>
    <div className="panel-heading">{icon}<h2 id={heading}>{title}</h2></div>
    <label className="field"><span className="sr-only">{isEnglish ? (kind === 'outline' ? 'Choose an outline' : 'Choose review criteria') : `选择${title}`}</span>
      <select value={selected?.id ?? ''} disabled={!!editor || presets.loading} onChange={event => {
        setStatus('');
        setSelectedId(event.target.value);
      }}>
        <option value="">{t(text.default)}</option>
        {presets.items.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
      </select>
    </label>
    {presets.loadError && <div className="actions" role="alert">{translate(presets.loadError)}<button onClick={() => presets.load()}>{t('重试')}</button></div>}
    {editor ? <form className="stack preset-editor" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label className="field">{t(text.name)}
        <input required autoFocus maxLength={80} disabled={busy} value={editor.name}
          onChange={event => setEditor({ ...editor, name: event.target.value })} />
      </label>
      <label className="field">{t(text.items)}
        <textarea required rows={6} disabled={busy} value={editor.lines} onChange={event => setEditor({ ...editor, lines: event.target.value })} />
      </label>
      {error && <p role="alert">{translate(error)}</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>{t(text.save)}</button>
        <button type="button" disabled={busy} onClick={() => setEditor(undefined)}>{t('取消')}</button>
      </div>
    </form> : <>
      {children}
      <div className="actions">
        <button type="button" disabled={presets.loading} onClick={() => edit()}>{t('自定义')}</button>
        {selected && <button type="button" onClick={() => edit(selected)}>{t('编辑')}</button>}
        {status && <span role="status" className="muted">{translate(status)}</span>}
      </div>
    </>}
  </aside>;
}
