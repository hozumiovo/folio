import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { annotation, readingPosition, type Paper, type Annotation } from '../shared/papers';
import type { Store } from './records';

export function papersApi(db: DatabaseSync, store: Store) {
  const api = new Hono();
  const get = (id: string) => store.get<Paper>('paper', id);
  api.get('/', c => c.json(store.list<Paper>('paper')));
  api.get('/:id', c => {
    const paper = get(c.req.param('id'));
    return paper ? c.json({ paper, annotations: store.list<Annotation>(`annotation:${paper.id}`) }) : c.json({ error: '没有找到这篇论文' }, 404);
  });
  api.post('/import', async c => {
    const data = await c.req.formData().catch(() => null);
    const file = data?.get('pdf');
    const pages = Number(data?.get('pages'));
    const incomingId = data?.get('id');
    if (!(file instanceof File) || !Number.isSafeInteger(pages) || pages < 1 || file.size > 100 * 1024 ** 2) {
      return c.json({ error: '请选择可读取且不超过 100 MB 的 PDF' }, 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!Buffer.from(bytes.subarray(0, 1024)).includes('%PDF-')) return c.json({ error: '无法读取 PDF' }, 400);
    const previous = typeof incomingId === 'string' ? get(incomingId) : undefined;
    if (incomingId && !previous) return c.json({ error: '没有找到待阅读条目' }, 404);
    if (previous?.pages) return c.json({ error: '此条目已经有 PDF' }, 409);
    const title = String(data?.get('title') ?? '').trim().slice(0, 500) || file.name.replace(/\.pdf$/i, '');
    const paper: Paper = {
      ...previous, id: previous?.id ?? randomUUID(), title: previous?.title ?? title, pages,
      hasText: data?.get('hasText') === 'true', pending: previous?.pending ?? false, position: { mode: 'rough', page: 1 },
    };
    try {
      store.transaction(() => {
        db.prepare('INSERT INTO paper_files VALUES (?, ?, ?)').run(paper.id, bytes, pages);
        store.put('paper', paper.id, paper);
      });
    } catch (error) {
      if (get(paper.id)?.pages) return c.json({ error: '此条目已经有 PDF' }, 409);
      throw error;
    }
    return c.json(paper, 201);
  });
  api.get('/:id/pdf', c => {
    const row = db.prepare('SELECT content FROM paper_files WHERE paper_id = ?').get(c.req.param('id'));
    return row ? new Response(Uint8Array.from(row.content as Uint8Array), {
      headers: { 'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff' },
    }) : c.json({ error: '找不到 PDF' }, 404);
  });
  api.put('/:id/position', async c => {
    const parsed = readingPosition.safeParse(await c.req.json().catch(() => null));
    const paper = get(c.req.param('id'));
    if (!paper) return c.json({ error: '没有找到这篇论文' }, 404);
    if (!parsed.success || parsed.data.page > paper.pages) return c.json({ error: '阅读位置超出范围' }, 400);
    const position = parsed.data;
    store.transaction(() => {
      store.put('paper', paper.id, { ...paper, position });
      store.put('workspace', 'resume', { kind: 'reader', targetId: paper.id, title: paper.title, ...position, updatedAt: new Date().toISOString() });
    });
    return c.json(position);
  });
  api.put('/:id/pending', async c => {
    const body = await c.req.json().catch(() => null);
    const paper = get(c.req.param('id'));
    if (!paper) return c.json({ error: '没有找到这篇论文' }, 404);
    if (typeof body?.pending !== 'boolean') return c.json({ error: '阅读标记无效' }, 400);
    store.put('paper', paper.id, { ...paper, pending: body.pending });
    return c.json({ pending: body.pending });
  });
  api.put('/:id/annotations', async c => {
    const parsed = annotation.safeParse(await c.req.json().catch(() => null));
    const paper = get(c.req.param('id'));
    if (!paper) return c.json({ error: '没有找到这篇论文' }, 404);
    if (!parsed.success || parsed.data.page > paper.pages) return c.json({ error: '批注位置无效' }, 400);
    store.put(`annotation:${paper.id}`, parsed.data.id, parsed.data);
    return c.json(parsed.data);
  });
  api.delete('/:id/annotations/:annotationId', c => {
    store.delete(`annotation:${c.req.param('id')}`, c.req.param('annotationId'));
    return c.json({ ok: true });
  });
  return api;
}
