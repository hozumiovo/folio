import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { unzipSync, zipSync } from 'fflate';
import { Hono } from 'hono';
import { z } from 'zod';
import { annotation, readingPosition } from '../shared/papers';
import { draftInput, draftSource, proposal } from '../shared/drafts';
import { guideBody } from '../shared/ai';
import { resumeLocation } from '../shared/resume';
import { normalizeIssn, subscriptionKinds } from '../shared/frontier';
import { presetRecordKind, savedPreset } from '../shared/presets';
import type { Store } from './records';

const record = z.object({ kind: z.string(), id: z.string().min(1), value: z.unknown() });
const metadata = z.object({ id: z.uuid(), pages: z.int().positive(), sha256: z.string().regex(/^[a-f0-9]{64}$/) });
const manifestSchema = z.object({ version: z.literal(1), createdAt: z.iso.datetime() });
const dataSchema = z.object({ records: z.array(record), files: z.array(metadata) });
type Snapshot = z.infer<typeof dataSchema>;
const pdfPath = (id: string) => `pdf/${id}.pdf`;
const hash = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const maxBytes = 768 * 1024 ** 2;
const json = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8');
const paperSchema = z.object({ id: z.uuid(), title: z.string().min(1), pages: z.int().nonnegative(), hasText: z.boolean(), pending: z.boolean(), position: readingPosition });
const draftSchema = draftInput.safeExtend({ id: z.uuid(), source: draftSource });
const reviewSchema = z.object({
  id: z.uuid(), draftId: z.uuid(), title: z.string(), revision: z.int().nonnegative(),
  activeId: z.uuid().optional(), plan: savedPreset('review').optional(), suggestions: z.array(proposal.extend({
    id: z.uuid(), start: z.int().nonnegative().optional(), status: z.enum(['pending', 'accepted', 'skipped']),
  })),
});
const subscriptionSchema = z.object({ id: z.uuid(), kind: z.enum(subscriptionKinds), query: z.string().min(1) })
  .refine(item => item.kind !== '期刊' || normalizeIssn(item.query) === item.query);
const storedFrontier = z.object({ revision: z.string(), day: z.string().optional(), updatedAt: z.iso.datetime().optional(), error: z.boolean().optional(),
  items: z.array(z.object({ id: z.string(), title: z.string(), date: z.string(), authors: z.array(z.string()), topics: z.array(z.string()), source: z.enum(['arXiv', 'Crossref']), url: z.url() })),
});

function validateRecords(data: Snapshot) {
  const has = (kind: string, id: string) => data.records.some(row => row.kind === kind && row.id === id);
  const seen = new Set<string>();
  const files = new Map(data.files.map(file => [file.id, file.pages]));
  if (files.size !== data.files.length) throw Error('Duplicate files');
  for (const { kind, id, value } of data.records) {
    const key = JSON.stringify([kind, id]);
    if (seen.has(key)) throw Error('Duplicate record');
    seen.add(key);
    if (kind === 'paper') {
      const paper = paperSchema.parse(value);
      if (paper.id !== id || paper.pages !== (files.get(id) ?? 0) || paper.position.page > Math.max(1, paper.pages)) throw Error('Invalid paper reference');
    } else if (kind.startsWith('annotation:')) {
      const item = annotation.parse(value);
      if (item.id !== id || item.page > (files.get(kind.slice(11)) ?? 0)) throw Error('Invalid annotation reference');
    } else if (kind === 'guide') {
      guideBody.parse(value);
      if (!files.has(id)) throw Error('Missing guide document');
    } else if (kind === 'draft') {
      if (draftSchema.parse(value).id !== id) throw Error('Invalid draft ID');
    } else if (kind === presetRecordKind.outline || kind === presetRecordKind.review) {
      const preset = savedPreset(kind === presetRecordKind.outline ? 'outline' : 'review').parse(value);
      if (preset.id !== id) throw Error('Invalid preset ID');
    } else if (kind === 'review') {
      const review = reviewSchema.parse(value);
      if (review.id !== id || !has('draft', review.draftId)) throw Error('Invalid review reference');
    } else if (kind === 'subscription') {
      if (subscriptionSchema.parse(value).id !== id) throw Error('Invalid subscription ID');
    } else if (kind === 'frontier' && ['arXiv', 'Crossref'].includes(id)) {
      const state = storedFrontier.parse(value);
      if (state.items.some(item => !['https:', 'http:'].includes(new URL(item.url).protocol))) throw Error('Invalid publication URL');
    } else if (kind === 'settings' && id === 'ai') {
      const settings = z.strictObject({ endpoint: z.url(), model: z.string().trim().min(1).max(200) }).parse(value);
      const url = new URL(settings.endpoint);
      if (url.username || url.password || url.search || url.hash || !(url.protocol === 'https:' ||
          (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) throw Error('Invalid AI endpoint');
    } else if (kind === 'workspace' && id === 'resume') {
      const resume = resumeLocation.parse(value);
      const target = resume.kind === 'reader' ? 'paper' : resume.kind;
      if (!has(target, resume.targetId)) throw Error('Invalid resume target');
    } else throw Error('Unsupported record');
    if (kind === 'paper' && typeof (value as { url?: unknown }).url !== 'undefined') {
      const url = new URL(z.url().parse((value as { url?: unknown }).url));
      if (!['https:', 'http:'].includes(url.protocol)) throw Error('Invalid publication URL');
    }
  }
  for (const id of files.keys()) if (!has('paper', id)) throw Error('Orphan file');
}

export function readBackup(bytes: Uint8Array) {
  let size = 0;
  const names = new Set<string>();
  const files = unzipSync(bytes, { filter: entry => {
    const allowed = entry.name === 'manifest.json' || entry.name === 'workspace.json' || /^pdf\/[0-9a-f-]{36}\.pdf$/.test(entry.name);
    size += entry.originalSize;
    if (!allowed || size > maxBytes || names.has(entry.name) || names.size >= 5000) throw Error('Invalid ZIP entry');
    names.add(entry.name);
    return true;
  } });
  const decode = (value: Uint8Array) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(value));
  const manifest = manifestSchema.parse(decode(files['manifest.json']));
  const data = dataSchema.parse(decode(files['workspace.json']));
  if (names.size !== data.files.length + 2) throw Error('Invalid PDF list');
  validateRecords(data);
  for (const item of data.files) {
    const content = files[pdfPath(item.id)];
    if (!content || !Buffer.from(content.subarray(0, 1024)).includes('%PDF-') || hash(content) !== item.sha256) throw Error('Missing or damaged PDF');
  }
  return { manifest, data, files };
}

export function backupApi(db: DatabaseSync, store: Store) {
  const api = new Hono();
  api.get('/backup', c => {
    const content = store.transaction(() => {
      const items = db.prepare('SELECT kind, id, value FROM records ORDER BY rowid').all().map(row => ({
        kind: String(row.kind), id: String(row.id), value: JSON.parse(String(row.value)),
      }));
      const archive: Record<string, Uint8Array> = {};
      const files = db.prepare('SELECT paper_id, pages, content FROM paper_files').all().map(row => {
        const id = String(row.paper_id);
        const content = row.content as Uint8Array;
        archive[pdfPath(id)] = content;
        return { id, pages: Number(row.pages), sha256: hash(content) };
      });
      const kept = items.filter(row => row.kind !== 'workspace' || row.id !== 'resume' || items.some(target => {
        const loc = resumeLocation.safeParse(row.value);
        return loc.success && target.kind === (loc.data.kind === 'reader' ? 'paper' : loc.data.kind) && target.id === loc.data.targetId;
      }));
      archive['workspace.json'] = json({ records: kept, files });
      archive['manifest.json'] = json({ version: 1, createdAt: new Date().toISOString() });
      if (Object.values(archive).reduce((sum, entry) => sum + entry.byteLength, 0) > maxBytes) throw Error('Backup larger than supported package');
      return zipSync(archive, { level: 1 });
    });
    return c.body(new Uint8Array(content), 200, {
      'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="paper-workbench-${new Date().toISOString().slice(0, 10)}.zip"`,
    });
  });
  async function input(req: Request) {
    const form = await req.formData();
    const file = form.get('backup');
    if (!(file instanceof File) || file.size > maxBytes) throw Error('Invalid file');
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { ...readBackup(bytes), checksum: hash(bytes) };
  }
  api.post('/restore/preview', async c => {
    try {
      const { manifest, data, checksum } = await input(c.req.raw);
      const count = (kind: string) => data.records.filter(row => row.kind === kind).length;
      return c.json({ ...manifest, checksum, papers: count('paper'), pdfs: data.files.length, drafts: count('draft'), reviews: count('review'), subscriptions: count('subscription') });
    } catch { return c.json({ error: '无法读取备份。请检查 ZIP 是否完整、版本是否兼容。' }, 400); }
  });
  api.post('/restore/commit', async c => {
    const selected = await input(c.req.raw).catch(() => undefined);
    if (!selected || selected.checksum !== c.req.header('X-Backup-Checksum')) return c.json({ error: '备份文件已变化。请重新选择和预览。' }, 400);
    try {
      store.transaction(() => {
        db.exec('DELETE FROM paper_files; DELETE FROM records;');
        for (const row of selected.data.records) store.put(row.kind, row.id, row.value);
        const insert = db.prepare('INSERT INTO paper_files VALUES (?, ?, ?)');
        for (const file of selected.data.files) insert.run(file.id, selected.files[pdfPath(file.id)], file.pages);
      });
      return c.json({ ok: true });
    } catch { return c.json({ error: '恢复失败，当前工作区已保留。' }, 500); }
  });
  return api;
}
