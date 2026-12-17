import { Hono } from 'hono';
import type { Draft, Review } from '../shared/drafts';
import type { Paper } from '../shared/papers';
import type { WorkspaceItem, WorkspaceOverview } from '../shared/workspace';
import { pageProgress, pendingProgress, sectionProgress } from '../shared/progress';
import type { Store } from './records';

function paperItem(paper: Paper, english: boolean): WorkspaceItem {
  return {
    id: paper.id, kind: 'paper', title: paper.title,
    detail: paper.pages ? pageProgress(paper.position.page, paper.pages, english) : english ? 'To read · No PDF' : '待阅读 · 未附 PDF',
    path: paper.pages ? `/reading/${paper.id}` : `/reading?paper=${paper.id}`,
  };
}

function draftItem(draft: Draft, english: boolean): WorkspaceItem {
  return {
    id: draft.id, kind: 'draft', title: draft.title, path: `/writing/${draft.id}`,
    detail: sectionProgress(draft.sections.filter(section => section.text.trim()).length, draft.sections.length, english),
  };
}

function reviewItem(review: Review, english: boolean): WorkspaceItem {
  const pending = review.suggestions.filter(item => item.status === 'pending').length;
  return {
    id: review.id, kind: 'review', title: review.title, path: `/review/${review.id}`,
    detail: pending ? pendingProgress(pending, english) : review.suggestions.length
      ? (english ? 'All reviewed' : '建议已处理') : (english ? 'No suggestions yet' : '待生成建议'),
  };
}

export function workspaceApi(store: Store) {
  const api = new Hono();
  api.get('/overview', c => {
    const english = c.req.header('X-Folio-Language') === 'en';
    const papers = store.list<Paper>('paper');
    const drafts = store.list<Draft>('draft');
    const reviews = store.list<Review>('review');
    return c.json({
      papers: papers.length, drafts: drafts.length,
      pending: reviews.reduce((total, item) => total + item.suggestions.filter(suggestion => suggestion.status === 'pending').length, 0),
      recent: [
        ...papers.slice(0, 1).map(item => paperItem(item, english)),
        ...drafts.slice(0, 1).map(item => draftItem(item, english)),
        ...reviews.slice(0, 1).map(item => reviewItem(item, english)),
      ],
    } satisfies WorkspaceOverview);
  });
  api.get('/search', c => {
    const english = c.req.header('X-Folio-Language') === 'en';
    const query = c.req.query('q')?.trim().slice(0, 160).toLocaleLowerCase();
    if (!query) return c.json([]);
    const parts = query.split(/\s+/);
    const matches = (...fields: (string | undefined)[]) => {
      const text = fields.filter(Boolean).join(' ').toLocaleLowerCase();
      return parts.every(part => text.includes(part));
    };
    const papers = store.list<Paper>('paper').filter(paper => matches(paper.title, paper.abstract, paper.doi, paper.url));
    const drafts = store.list<Draft>('draft').filter(draft => matches(draft.title, ...draft.sections.map(section => section.title)));
    const reviews = store.list<Review>('review').filter(review => matches(review.title));
    const groups = [papers.slice(0, 5).map(item => paperItem(item, english)), drafts.slice(0, 5).map(item => draftItem(item, english)), reviews.slice(0, 5).map(item => reviewItem(item, english))];
    return c.json(groups.flat());
  });
  return api;
}
