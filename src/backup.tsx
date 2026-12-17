import { useEffect, useState } from 'react';
import type { Draft } from '../shared/drafts';
import { request } from './api';
import { useLanguage } from './language';

interface Preview { version: number; createdAt: string; checksum: string; papers: number; pdfs: number; drafts: number; reviews: number; subscriptions: number }

export function BackupSettings() {
  const { t, language, isEnglish, translate } = useLanguage();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftId, setDraftId] = useState('');
  const [selection, setSelection] = useState<{ file: File; preview: Preview }>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  function load() { void request<Draft[]>('/drafts').then(items => { setDrafts(items); setDraftId(items[0]?.id ?? ''); }).catch(error => setError(error.message)); }
  useEffect(load, []);

  async function preview(file: File) {
    setError(''); setMessage(''); setSelection(undefined); setBusy(true);
    try {
      const form = new FormData();
      form.set('backup', file);
      const result = await request<Preview>('/restore/preview', { method: 'POST', body: form });
      setSelection({ file, preview: result });
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function restore() {
    if (!selection) return;
    setError(''); setBusy(true);
    try {
      const form = new FormData();
      form.set('backup', selection.file);
      await request('/restore/commit', { method: 'POST', body: form, headers: { 'X-Backup-Checksum': selection.preview.checksum } });
      setSelection(undefined);
      setMessage('工作区已恢复。可打开文献库和草稿继续使用。');
      load();
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <section className="surface stack">
      <h2>{t('本地数据')}</h2>
      <p>{t('备份包含文献、PDF、批注、阅读位置、稿件、论文框架、审阅记录与方案、订阅和 AI 服务地址及模型。访问密钥单独保存在本机。')}</p>
      <div><a className="button primary" href="/api/backup">{t('备份全部数据')}</a></div>
      <label className="file-action"><input className="sr-only" aria-label={t('从备份恢复')} disabled={busy} type="file" accept=".zip,application/zip" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void preview(file);
      }} /><span className="button">{t('从备份恢复')}</span></label>
      {selection && <fieldset className="stack"><legend>{t('确认恢复工作区')}</legend>
        <p>{selection.file.name} · {new Date(selection.preview.createdAt).toLocaleString(language)}</p>
        <p>{isEnglish ? [
          `Papers: ${selection.preview.papers}`, `PDFs: ${selection.preview.pdfs}`, `Drafts: ${selection.preview.drafts}`,
          `Reviews: ${selection.preview.reviews}`, `Subscriptions: ${selection.preview.subscriptions}`,
        ].join(' · ') : <>{selection.preview.papers} 篇文献、{selection.preview.pdfs} 份 PDF、{selection.preview.drafts} 份稿件、{selection.preview.reviews} 份审阅、{selection.preview.subscriptions} 项订阅</>}</p>
        <p>{t('确认后，当前工作区的数据将替换为此备份中的数据。请先保存其他窗口中的编辑。')}</p>
        <div className="actions"><button className="primary" disabled={busy} onClick={() => void restore()}>{t('确认恢复')}</button>
          <button disabled={busy} onClick={() => setSelection(undefined)}>{t('取消')}</button></div>
      </fieldset>}
      {message && <p role="status">{translate(message)}</p>}{error && <p role="alert">{translate(error)}</p>}
    </section>
    <section className="surface stack"><h2>{t('导出稿件')}</h2>
      {drafts.length ? <div className="actions">
        <label>{t('选择稿件')} <select value={draftId} onChange={event => setDraftId(event.target.value)}>{drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.title}</option>)}</select></label>
        <a className="button" href={`/api/drafts/${draftId}/export`}>{t('导出 Markdown')}</a>
      </div> : <p className="muted">{t('没有可导出的稿件。')}</p>}
    </section>
  </>;
}
