import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { draftInput, draftSource, draftTemplate, englishDraftTemplate, quotePosition, type Draft, type Proposal, type Review, type Suggestion } from '../shared/drafts';
import { presetRecordKind, type Preset } from '../shared/presets';
import type { Store } from './records';

export function persistDraftResume(store: Store, draft: Draft) {
  const active = draft.sections.find(section => section.id === draft.activeId)!;
  store.put('workspace', 'resume', { kind: 'draft', targetId: draft.id, title: draft.title, sectionId: active.id, sectionTitle: active.title, updatedAt: new Date().toISOString() });
}

export function newReview(store: Store, draft: Draft, proposals: Proposal[] = [], plan?: Preset) {
  const suggestions: Suggestion[] = proposals.map(item => {
    const section = draft.sections.find(entry => entry.id === item.sectionId);
    const start = section && item.quote ? quotePosition(section.text, item.quote) : undefined;
    return { ...item, id: randomUUID(), start, status: 'pending' };
  });
  const review: Review = { id: randomUUID(), draftId: draft.id, title: draft.title, revision: draft.revision, suggestions, activeId: suggestions[0]?.id, plan };
  store.put('review', review.id, review);
  return review;
}

export function draftsApi(store: Store) {
  const api = new Hono();
  const create = z.object({ title: z.string().trim().min(1).max(300), source: draftSource, text: z.string().max(300000).optional(), presetId: z.uuid().optional() });
  api.get('/', c => c.json(store.list<Draft>('draft')));
  api.post('/', async c => {
    const parsed = create.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || (parsed.data.source === 'pasted' && !parsed.data.text?.trim())) return c.json({ error: '请填写稿件标题和需要粘贴的正文' }, 400);
    const { title, source, text, presetId } = parsed.data;
    const preset = presetId && source === 'written' ? store.get<Preset>(presetRecordKind.outline, presetId) : undefined;
    if (presetId && !preset) return c.json({ error: '找不到所选论文框架，请重新选择。' }, 404);
    const english = c.req.header('X-Folio-Language') === 'en';
    const outline = source === 'pasted' ? [english ? 'Body' : '正文'] : preset?.items ?? (english ? englishDraftTemplate : draftTemplate);
    const sections = outline.map(name => ({ id: randomUUID(), title: name, text: text ?? '' }));
    const draft = { id: randomUUID(), title, source, sections, activeId: sections[0].id, revision: 0 };
    store.put('draft', draft.id, draft);
    return c.json(draft, 201);
  });
  api.get('/:id', c => {
    const draft = store.get<Draft>('draft', c.req.param('id'));
    return draft ? c.json(draft) : c.json({ error: '找不到草稿' }, 404);
  });
  api.put('/:id', async c => {
    const result = draftInput.safeParse(await c.req.json().catch(() => null));
    const draft = store.get<Draft>('draft', c.req.param('id'));
    if (!draft) return c.json({ error: '找不到草稿' }, 404);
    if (!result.success) return c.json({ error: '章节名称、内容或顺序无效' }, 400);
    if (draft.revision !== result.data.revision) return c.json({ error: '稿件已有更新。请核对最新内容后重试。' }, 409);
    const saved = { ...draft, ...result.data, revision: draft.revision + 1 };
    store.transaction(() => {
      store.put('draft', saved.id, saved);
      persistDraftResume(store, saved);
    });
    return c.json(saved);
  });
  api.put('/:id/position', async c => {
    const body = await c.req.json().catch(() => null);
    const draft = store.get<Draft>('draft', c.req.param('id'));
    if (!draft) return c.json({ error: '找不到草稿' }, 404);
    if (!draft.sections.some(item => item.id === body?.sectionId)) return c.json({ error: '找不到章节' }, 400);
    const next = { ...draft, activeId: body.sectionId };
    store.transaction(() => {
      store.put('draft', draft.id, next);
      persistDraftResume(store, next);
    });
    return c.json({ ok: true });
  });
  api.get('/:id/export', c => {
    const draft = store.get<Draft>('draft', c.req.param('id'));
    if (!draft) return c.json({ error: '找不到草稿' }, 404);
    const markdown = [`# ${draft.title.replace(/\s*\r?\n\s*/g, ' ')}`, ...draft.sections.map(item => `## ${item.title.replace(/\s*\r?\n\s*/g, ' ')}\n\n${item.text}`)].join('\n\n') + '\n';
    return c.text(markdown, 200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="draft.md"; filename*=UTF-8''${encodeURIComponent(draft.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') + '.md').replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16))}`,
    });
  });
  return api;
}

export function reviewsApi(store: Store) {
  const api = new Hono();
  api.get('/', c => c.json(store.list<Review>('review')));
  api.post('/', async c => {
    const body = await c.req.json().catch(() => null);
    const draft = typeof body?.draftId === 'string' && store.get<Draft>('draft', body.draftId);
    if (!draft) return c.json({ error: '找不到稿件' }, 404);
    const parsed = z.uuid().optional().safeParse(body.presetId);
    if (!parsed.success) return c.json({ error: '无效的审阅方案。' }, 400);
    const plan = parsed.data ? store.get<Preset>(presetRecordKind.review, parsed.data) : undefined;
    if (parsed.data && !plan) return c.json({ error: '找不到所选审阅方案，请重新选择。' }, 404);
    const existing = store.list<Review>('review').find(review => review.draftId === draft.id &&
      review.plan?.id === plan?.id && review.plan?.revision === plan?.revision);
    return c.json(existing ?? newReview(store, draft, [], plan));
  });
  api.get('/:id', c => {
    const review = store.get<Review>('review', c.req.param('id'));
    const draft = review && store.get<Draft>('draft', review.draftId);
    return review && draft ? c.json({ review, draft }) : c.json({ error: '找不到审阅记录' }, 404);
  });
  api.put('/:id/position', async c => {
    const body = await c.req.json().catch(() => null);
    const review = store.get<Review>('review', c.req.param('id'));
    if (!review) return c.json({ error: '找不到审阅记录' }, 404);
    if (body?.suggestionId != null && !review.suggestions.some(entry => entry.id === body.suggestionId)) return c.json({ error: '找不到该建议' }, 400);
    const activeId = body?.suggestionId ?? review.activeId;
    store.transaction(() => {
      store.put('review', review.id, { ...review, activeId });
      store.put('workspace', 'resume', { kind: 'review', targetId: review.id, title: review.title, suggestionId: activeId, updatedAt: new Date().toISOString() });
    });
    return c.json({ ok: true });
  });
  api.put('/:id/suggestions/:suggestionId', async c => {
    const body = await c.req.json().catch(() => null);
    const review = store.get<Review>('review', c.req.param('id'));
    const draft = review && store.get<Draft>('draft', review.draftId);
    const suggestion = review?.suggestions.find(item => item.id === c.req.param('suggestionId'));
    if (!review || !draft || !suggestion) return c.json({ error: '找不到该修改建议' }, 404);
    if (body?.status !== 'accepted' && body?.status !== 'skipped') return c.json({ error: '无效的处理状态' }, 400);
    if (suggestion.status === body.status) return c.json({ review, draft });
    if (suggestion.status !== 'pending') return c.json({ error: '此建议已处理' }, 409);
    let nextDraft = draft;
    if (body.status === 'accepted') {
      const section = draft.sections.find(item => item.id === suggestion.sectionId);
      const { start, quote, replacement } = suggestion;
      if (!section || start === undefined || !quote || replacement === undefined || quotePosition(section.text, quote) !== start) {
        return c.json({ error: '原句已变化或无法唯一定位，请核对后自行修改。' }, 409);
      }
      nextDraft = { ...draft, revision: draft.revision + 1, sections: draft.sections.map(item => item.id === section.id
        ? { ...item, text: item.text.slice(0, start) + replacement + item.text.slice(start + quote.length) } : item) };
    }
    const nextReview: Review = { ...review, suggestions: review.suggestions.map(item => item.id === suggestion.id ? { ...item, status: body.status } : item) };
    store.transaction(() => {
      if (nextDraft !== draft) store.put('draft', draft.id, nextDraft);
      store.put('review', review.id, nextReview);
    });
    return c.json({ review: nextReview, draft: nextDraft });
  });
  return api;
}
