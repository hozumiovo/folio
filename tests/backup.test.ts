import { Hono } from 'hono';
import { expect, test } from 'vitest';
import { backupApi } from '../server/backup';
import { openWorkspace } from '../server/db';
import { records } from '../server/records';
import { createTestDirectory } from './browser/server';
import { draftsApi } from '../server/drafts';
import { presetsApi } from '../server/presets';

test('named templates survive a backup and stale edits cannot overwrite a newer save', async () => {
  const directory = createTestDirectory();
  const db = openWorkspace(directory.directory);
  try {
    const api = new Hono();
    const store = records(db);
    api.route('/presets', presetsApi(store));
    api.route('/', backupApi(db, store));
    const create = (kind: string, name: string, items: string[]) => api.request(`/presets/${kind}`, {
      method: 'POST', body: JSON.stringify({ name, items }),
    });
    const outline = await (await create('outline', '实验报告', ['摘要', '实验'])).json();
    const review = await (await create('review', '术语核对', ['注明每个缩写'])).json();
    const update = (name: string) => api.request('/presets/outline/' + outline.id, {
      method: 'PUT', body: JSON.stringify({ revision: outline.revision, name, items: outline.items }),
    });
    expect((await update('实验论文')).status).toBe(200);
    expect((await update('过期编辑')).status).toBe(409);
    expect((await create('review', review.name, ['其它要求'])).status).toBe(409);
    const bytes = new Uint8Array(await (await api.request('/backup')).arrayBuffer());
    const restoreForm = () => {
      const form = new FormData();
      form.set('backup', new Blob([bytes]), 'backup.zip');
      return form;
    };
    const preview = await api.request('/restore/preview', { method: 'POST', body: restoreForm() });
    expect(preview.status).toBe(200);
    const { checksum } = await preview.json();
    store.delete('outline-preset', outline.id);
    store.delete('review-preset', review.id);
    expect((await api.request('/restore/commit', {
      method: 'POST', body: restoreForm(), headers: { 'X-Backup-Checksum': checksum },
    })).status).toBe(200);
    expect(await (await api.request('/presets/outline')).json()).toEqual([{ ...outline, name: '实验论文', revision: 1 }]);
    expect(await (await api.request('/presets/review')).json()).toEqual([review]);
  } finally { db.close(); directory.clean(); }
});

test('a database failure during archive commit rolls back the whole previous workspace', async () => {
  const a = createTestDirectory();
  const b = createTestDirectory();
  const source = openWorkspace(a.directory);
  const destination = openWorkspace(b.directory);
  try {
    function workspace(database: typeof source) {
      const api = new Hono();
      const store = records(database);
      api.route('/drafts', draftsApi(store));
      api.route('/', backupApi(database, store));
      return api;
    }
    const from = workspace(source);
    const to = workspace(destination);
    for (const [api, title] of [[from, 'Archive draft'], [to, 'Current local draft']] as const) {
      expect((await api.request('/drafts', { method: 'POST', body: JSON.stringify({ title, source: 'written' }) })).status).toBe(201);
    }
    const archive = await (await from.request('/backup')).arrayBuffer();
    const upload = () => {
      const form = new FormData();
      form.set('backup', new Blob([archive]), 'backup.zip');
      return form;
    };
    const preview = await to.request('/restore/preview', { method: 'POST', body: upload() });
    expect(preview.status).toBe(200);
    const { checksum } = await preview.json();
    destination.exec("CREATE TRIGGER simulate_failed_write BEFORE INSERT ON records BEGIN SELECT RAISE(ABORT, 'test disk failure'); END;");
    expect((await to.request('/restore/commit', {
      method: 'POST', body: upload(), headers: { 'X-Backup-Checksum': checksum },
    })).status).toBe(500);
    expect(await (await to.request('/drafts')).json()).toMatchObject([{ title: 'Current local draft' }]);
  } finally { source.close(); destination.close(); a.clean(); b.clean(); }
});
