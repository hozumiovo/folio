import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { decodeHTML } from 'entities';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeIssn, researchDirections, subscriptionKinds, type FrontierItem, type FrontierResult, type Subscription } from '../shared/frontier';
import type { Paper } from '../shared/papers';
import type { Store } from './records';

const sources = ['arXiv', 'Crossref'] as const;
type Source = typeof sources[number];
type Item = Omit<FrontierItem, 'topics'>;
interface Refresh { day?: string; revision: string; updatedAt?: string; error?: boolean; items: FrontierItem[] }
const input = z.object({ kind: z.enum(subscriptionKinds), query: z.string().trim().min(1).max(160) }).transform((data, context) => {
  if (data.kind !== '期刊') return data;
  const issn = normalizeIssn(data.query);
  if (issn) return { ...data, query: issn };
  context.addIssue({ code: 'custom', path: ['query'], message: '请输入有效的期刊 ISSN，例如 0019-1035。' });
  return z.NEVER;
});
const xml = new XMLParser({ parseTagValue: false, processEntities: false, isArray: tag => tag === 'entry' || tag === 'author' });
const cleaned = (value: unknown) => typeof value === 'string' ? decodeHTML(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() : '';
const doiKey = (value: unknown) => {
  const doi = cleaned(value).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
  return /^10\.\d+\/[^\s]+$/.test(doi) ? doi : undefined;
};
const safeUrl = (value: unknown) => {
  try {
    const url = new URL(String(value));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
};
const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

export function parseArxiv(content: string): Item[] {
  if (XMLValidator.validate(content) !== true) throw new Error('Invalid Atom feed');
  const feed = xml.parse(content).feed;
  if (!feed || typeof feed !== 'object') throw new Error('Missing Atom feed');
  return (feed.entry ?? []).flatMap((entry: Record<string, unknown>) => {
    const identifier = /^https?:\/\/arxiv\.org\/abs\/(.+?)(?:v\d+)?$/.exec(cleaned(entry.id))?.[1];
    const title = cleaned(entry.title);
    const date = cleaned(entry.published).slice(0, 10);
    if (!identifier || identifier === 'error') throw new Error('arXiv returned an invalid entry');
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    const authors = Array.isArray(entry.author) ? entry.author.map(author => cleaned(author.name)).filter(Boolean) : [];
    return [{ id: `arxiv:${identifier}`, title, date, authors, abstract: cleaned(entry.summary) || undefined,
      source: 'arXiv', url: `https://arxiv.org/abs/${identifier}`, doi: doiKey(entry['arxiv:doi']) }];
  });
}

export function parseCrossref(content: unknown): Item[] {
  const parsed = z.object({ message: z.object({ items: z.array(z.record(z.string(), z.unknown())) }) }).parse(content);
  return parsed.message.items.flatMap(entry => {
    const doi = doiKey(entry.DOI);
    const title = Array.isArray(entry.title) ? cleaned(entry.title[0]) : '';
    const published = entry.published ?? entry['published-online'] ?? entry['published-print'];
    const parts = (published as { 'date-parts'?: unknown[][] } | undefined)?.['date-parts']?.[0];
    const date = parts?.map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-') ?? '';
    if (!doi || !title || !/^\d{4}(?:-\d{2}){0,2}$/.test(date)) return [];
    const authors = Array.isArray(entry.author) ? entry.author.map(author => cleaned(author?.name) || [cleaned(author?.given), cleaned(author?.family)].filter(Boolean).join(' ')).filter(Boolean) : [];
    const journal = Array.isArray(entry['container-title']) ? cleaned(entry['container-title'][0]) || undefined : undefined;
    return [{ id: `doi:${doi}`, title, date, authors, doi, journal, source: 'Crossref',
      abstract: cleaned(entry.abstract) || undefined, url: safeUrl(entry.URL) || `https://doi.org/${encodeURI(doi)}` }];
  });
}

function merge(items: FrontierItem[]) {
  const matches = new Map<string, FrontierItem>();
  const knownDois = new Map(items.filter(item => item.doi).map(item => [item.id, item.doi!]));
  for (const item of items) {
    const doi = item.doi ?? knownDois.get(item.id);
    const id = doi ? `doi:${doi}` : item.id;
    const old = matches.get(id);
    matches.set(id, old ? { ...old, id, doi, journal: old.journal || item.journal, abstract: old.abstract || item.abstract, topics: [...new Set([...old.topics, ...item.topics])] } : { ...item, id, doi });
  }
  return [...matches.values()].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

export function frontierApi(store: Store, options: {
  now?: () => Date; fetcher?: typeof fetch; interval?: number; arxiv?: string; crossref?: string;
} = {}) {
  const api = new Hono();
  const now = options.now ?? (() => new Date());
  const fetcher = options.fetcher ?? fetch;
  const previous = (source: Source) => store.get<Refresh>('frontier', source);
  const subscriptions = () => store.list<Subscription>('subscription');
  const signature = (list: Subscription[]) => JSON.stringify(list);
  let refreshing: Promise<void> | undefined;
  let lastArxiv = 0;

  const snapshot = (): FrontierResult => {
    const active = subscriptions();
    const revision = signature(active);
    const ids = new Set(active.map(item => item.id));
    const stored = sources.map(previous);
    const items = merge(stored.flatMap(record => record?.items ?? []).map(item => ({
      ...item, topics: item.topics.filter(id => ids.has(id)),
    })).filter(item => item.topics.length));
    const library = store.list<Paper>('paper');
    return {
      items, subscriptions: active,
      saved: items.filter(item => library.some(paper => paper.sourceId === item.id || (item.doi && paper.doi === item.doi))).map(item => item.id),
      updatedAt: stored.flatMap(record => record?.updatedAt ?? []).sort().at(-1),
      failures: sources.filter((_, index) => stored[index]?.error && stored[index]?.revision === revision),
      attempted: active.length > 0 && stored.every(record => record?.day === dateKey(now()) && record.revision === revision),
    };
  };

  async function fetchTopic(source: Source, topic: Subscription, recent: string): Promise<Item[]> {
    const url = new URL(source === 'arXiv'
      ? options.arxiv ?? 'https://export.arxiv.org/api/query'
      : options.crossref ?? 'https://api.crossref.org/works');
    const preset = topic.kind === '方向' ? researchDirections.find(item => item.label === topic.query) : undefined;
    const term = preset?.search ?? topic.query;
    if (source === 'arXiv') {
      const arxivCategory = preset?.category ?? (topic.kind === '领域' && /^[a-z-]+\.[A-Za-z-]+$/.test(topic.query) ? topic.query : undefined);
      const query = term.replace(/["\\]/g, ' ').trim();
      if (arxivCategory) url.searchParams.set('search_query', `cat:${arxivCategory}`);
      else url.searchParams.set('search_query', `all:"${query}"`);
      url.searchParams.set('sortBy', 'submittedDate');
      url.searchParams.set('sortOrder', 'descending');
      url.searchParams.set('max_results', '15');
      await delay(Math.max(0, lastArxiv + (options.interval ?? 3100) - Date.now()));
      lastArxiv = Date.now();
    } else {
      if (topic.kind === '期刊') {
        url.pathname = url.pathname.replace(/\/works\/?$/, `/journals/${topic.query}/works`);
      } else url.searchParams.set('query.bibliographic', term);
      url.searchParams.set('filter', `from-pub-date:${recent},type:journal-article`);
      url.searchParams.set('sort', 'published');
      url.searchParams.set('order', 'desc');
      url.searchParams.set('rows', '15');
    }
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'PaperWorkbench/1.0 (desktop literature reader)' },
    });
    if (!response.ok) throw new Error(`Source status ${response.status}`);
    return source === 'arXiv' ? parseArxiv(await response.text()) : parseCrossref(await response.json());
  }
  async function update(source: Source, list: Subscription[], current: Date) {
    const revision = signature(list);
    const day = dateKey(current);
    const oldest = new Date(current);
    oldest.setDate(oldest.getDate() - 30);
    const recent = dateKey(oldest);
    const old = previous(source);
    const items: FrontierItem[] = [];
    let failed = false;
    let succeeded = false;
    for (const topic of list) {
      if (source === 'arXiv' && topic.kind === '期刊') continue;
      try {
        const result = await fetchTopic(source, topic, recent);
        items.push(...result.filter(item => item.date.length === 10 && item.date >= recent && item.date <= day)
          .map(item => ({ ...item, topics: [topic.id] })));
        succeeded = true;
      } catch {
        failed = true;
        items.push(...(old?.items ?? []).filter(item => item.topics.includes(topic.id)).map(item => ({ ...item, topics: [topic.id] })));
      }
    }
    if (revision === signature(subscriptions())) store.put('frontier', source, {
      revision, day, items: merge(items), error: failed, updatedAt: succeeded ? now().toISOString() : old?.updatedAt,
    });
  }
  api.get('/subscriptions', c => c.json(subscriptions()));
  api.post('/subscriptions', async c => {
    const data = input.safeParse(await c.req.json().catch(() => null));
    if (!data.success) return c.json({ error: data.error.issues[0]?.path[0] === 'query' && data.error.issues[0]?.code === 'custom' ? data.error.issues[0].message : '请输入要订阅的方向、关键词或期刊' }, 400);
    const old = subscriptions().find(item => item.kind === data.data.kind && item.query.toLowerCase() === data.data.query.toLowerCase());
    if (old) return c.json(old);
    const added = { id: randomUUID(), ...data.data };
    store.put('subscription', added.id, added);
    return c.json(added, 201);
  });
  api.put('/subscriptions/:id', async c => {
    const data = input.safeParse(await c.req.json().catch(() => null));
    const id = c.req.param('id');
    if (!store.get('subscription', id)) return c.json({ error: '订阅不存在' }, 404);
    if (!data.success) return c.json({ error: data.error.issues[0]?.code === 'custom' ? data.error.issues[0].message : '订阅条件无效' }, 400);
    const updated = { id, ...data.data };
    store.transaction(() => {
      store.put('subscription', id, updated);
      for (const source of sources) {
        const old = previous(source);
        if (old) store.put('frontier', source, { ...old, items: old.items.map(item => ({ ...item, topics: item.topics.filter(topic => topic !== id) })).filter(item => item.topics.length) });
      }
    });
    return c.json(updated);
  });
  api.delete('/subscriptions/:id', c => {
    store.delete('subscription', c.req.param('id'));
    return c.json({ ok: true });
  });
  api.get('/frontier', c => c.json(snapshot()));
  api.post('/frontier/refresh', async c => {
    const body = await c.req.json().catch(() => ({}));
    const current = now();
    const active = subscriptions();
    if (active.length && (body?.force === true || !snapshot().attempted)) {
      if (!refreshing) refreshing = Promise.all(sources.map(source => update(source, active, current))).then(() => {}).finally(() => { refreshing = undefined; });
      await refreshing;
    }
    return c.json(snapshot());
  });
  api.post('/frontier/:id/save', c => {
    const item = snapshot().items.find(item => item.id === c.req.param('id'));
    if (!item) return c.json({ error: '找不到该文献，请刷新列表' }, 404);
    return store.transaction(() => {
      const existing = store.list<Paper>('paper').find(paper => paper.sourceId === item.id || (item.doi && paper.doi === item.doi));
      if (existing) return c.json(existing);
      const paper: Paper = { id: randomUUID(), title: item.title, abstract: item.abstract, url: item.url, sourceId: item.id, doi: item.doi,
        pages: 0, hasText: false, pending: false, position: { mode: 'rough', page: 1 } };
      store.put('paper', paper.id, paper);
      return c.json(paper, 201);
    });
  });
  return api;
}
