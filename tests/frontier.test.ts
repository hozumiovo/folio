import { expect, test } from 'vitest';
import { openWorkspace } from '../server/db';
import { frontierApi, parseArxiv, parseCrossref } from '../server/frontier';
import { records } from '../server/records';
import type { FrontierResult } from '../shared/frontier';
import { createTestDirectory } from './browser/server';
import { arxivResponse, crossrefResponse } from './fixtures/providers';

test('parses public identifiers, visible metadata and normalized DOI', () => {
  expect(parseArxiv(arxivResponse)[0]).toMatchObject({
    id: 'arxiv:2504.01234', date: '2025-04-02', authors: ['A. Chen'], doi: '10.1234/example',
    url: 'https://arxiv.org/abs/2504.01234', abstract: 'We compare residual sampling and uniform points.',
  });
  expect(parseCrossref(crossrefResponse)[0]).toMatchObject({
    id: 'doi:10.1234/example', date: '2025-04-02', authors: ['A. Chen'],
    abstract: 'We compare residual sampling and uniform points.',
  });
});

test('daily coalescing, source failures and saving literature retain usable local data', async () => {
  const temp = createTestDirectory();
  const db = openWorkspace(temp.directory);
  let now = new Date(2025, 3, 3, 12);
  const requests: URL[] = [];
  const down = new Set<string>();
  const api = frontierApi(records(db), {
    now: () => now, interval: 0,
    fetcher: async value => {
      const url = new URL(String(value));
      requests.push(url);
      if (down.has(url.hostname)) return new Response(null, { status: 503 });
      return url.hostname.includes('arxiv') ? new Response(arxivResponse) : Response.json(crossrefResponse);
    },
  });
  const post = (path: string, value: unknown, method = 'POST') => api.request(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
  const refresh = async (force = false): Promise<FrontierResult> => (await post('/frontier/refresh', { force })).json();
  try {
    const empty = await refresh();
    expect(empty.items).toEqual([]);
    expect(requests).toHaveLength(0);
    const topic = await (await post('/subscriptions', { kind: '关键词', query: 'residual sampling' })).json();
    const [a, b] = await Promise.all([refresh(), refresh()]);
    expect(a).toEqual(b);
    expect(a.items).toHaveLength(1);
    expect(a.items[0].topics).toEqual([topic.id]);
    expect(a.attempted).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests.find(url => url.hostname === 'export.arxiv.org')?.searchParams.get('search_query')).toBe('all:"residual sampling"');
    expect(requests.find(url => url.hostname === 'api.crossref.org')?.searchParams.get('query.bibliographic')).toBe('residual sampling');
    expect((await refresh()).updatedAt).toBe(a.updatedAt);
    expect(requests).toHaveLength(2);
    now = new Date(2025, 3, 4, 12);
    down.add('export.arxiv.org');
    const partial = await refresh();
    expect(partial.failures).toEqual(['arXiv']);
    expect(partial.updatedAt).toBe(now.toISOString());
    expect(partial.items).toEqual(a.items);
    down.add('api.crossref.org');
    now = new Date(2025, 3, 4, 14);
    const offline = await refresh(true);
    expect(offline.failures).toEqual(['arXiv', 'Crossref']);
    expect(offline.updatedAt).toBe(partial.updatedAt);
    expect(offline.items).toEqual(a.items);
    const path = '/frontier/' + encodeURIComponent(a.items[0].id) + '/save';
    const [first, second] = await Promise.all([post(path, {}), post(path, {})]);
    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect((await first.json()).id).toBe((await second.json()).id);
    expect((await refresh()).saved).toEqual([a.items[0].id]);
    await post('/subscriptions/' + topic.id, { kind: '方向', query: 'new topic' }, 'PUT');
    expect((await refresh()).items).toEqual([]);
  } finally { db.close(); temp.clean(); }
});

test('research directions map to source queries and journal subscriptions use the selected ISSN', async () => {
  const temp = createTestDirectory();
  const db = openWorkspace(temp.directory);
  const calls: URL[] = [];
  const api = frontierApi(records(db), {
    now: () => new Date(2025, 3, 3, 12), interval: 0,
    fetcher: async value => {
      const url = new URL(String(value));
      calls.push(url);
      if (url.hostname === 'export.arxiv.org') return new Response(arxivResponse);
      return Response.json({ message: { items: crossrefResponse.message.items.map(item => ({ ...item, 'container-title': ['Icarus'] })) } });
    },
  });
  const add = (kind: string, query: string) => api.request('/subscriptions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, query }),
  });
  try {
    expect((await add('期刊', '0019-1034')).status).toBe(400);
    const journal = await (await add('期刊', '00191035')).json();
    expect(journal.query).toBe('0019-1035');
    const topic = await (await add('方向', '天文与行星科学')).json();
    const response: FrontierResult = await (await api.request('/frontier/refresh', { method: 'POST' })).json();
    expect(calls.filter(url => url.hostname === 'export.arxiv.org').map(url => url.searchParams.get('search_query'))).toEqual(['cat:astro-ph.EP']);
    expect(calls.some(url => url.pathname === '/journals/0019-1035/works')).toBe(true);
    expect(calls.some(url => url.searchParams.get('query.bibliographic') === 'planetary science')).toBe(true);
    expect(response.items).toHaveLength(1);
    expect(response.items[0].topics).toEqual(expect.arrayContaining([journal.id, topic.id]));
    expect(response.items[0].journal).toBe('Icarus');
  } finally { db.close(); temp.clean(); }
});
