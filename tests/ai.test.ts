import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, test } from 'vitest';
import { aiResponse, invalidAiResponse } from './fixtures/providers';
import { samplePdf } from './fixtures/pdf';
import { guideStreamType } from '../shared/ai';
import type { Draft, Review } from '../shared/drafts';
import { createTestDirectory, startTestServer } from './browser/server';

test('AI validates evidence, constrains submitted scope, preserves cached results and handles timeouts', async () => {
  const directory = createTestDirectory();
  const calls: Array<{ input: unknown; auth?: string }> = [];
  const instructions: string[] = [];
  let result: unknown = aiResponse('OK');
  let stalled: 'headers' | 'body' | undefined;
  const provider = createServer(async (req, res) => {
    const buffers = [];
    for await (const part of req) buffers.push(part);
    const request = JSON.parse(Buffer.concat(buffers).toString('utf8'));
    instructions.push(request.messages[0].content);
    calls.push({ auth: req.headers.authorization, input: JSON.parse(request.messages[1].content) });
    if (stalled === 'headers') return;
    res.setHeader('Content-Type', 'application/json');
    if (stalled === 'body') { res.flushHeaders(); return; }
    res.end(JSON.stringify(result));
  }).listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const address = provider.address();
  if (!address || typeof address === 'string') throw Error('Missing provider');
  const server = await startTestServer(directory.directory, { PAPER_AI_TIMEOUT_MS: '700' });
  const base = server.baseURL + '/api';
  const send = (path: string, data: unknown, method = 'POST') => fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  try {
    const configured = await send('/ai/settings', { endpoint: `http://127.0.0.1:${address.port}/chat`, model: 'test', key: 'test-fixture-key' }, 'PUT');
    expect(await configured.json()).toMatchObject({ configured: true, hasKey: true });
    expect(await (await fetch(base + '/ai/settings')).text()).not.toContain('test-fixture-key');
    expect((await send('/ai/connection', {})).ok).toBe(true);
    result = aiResponse('Authorized reply');
    expect(await (await send('/ai/translate', { text: '仅此选段', direction: '中文 → 英文', fullDraft: 'PRIVATE' })).json()).toEqual({ answer: 'Authorized reply' });
    expect(calls.at(-1)).toEqual({ auth: 'Bearer test-fixture-key', input: { text: '仅此选段', direction: '中文 → 英文' } });
    expect((await send('/ai/ask', { text: '仅此选段', question: '术语是否明确？', fullDraft: 'PRIVATE' })).ok).toBe(true);
    expect(calls.at(-1)?.input).toEqual({ text: '仅此选段', question: '术语是否明确？' });
    const form = new FormData();
    form.set('pdf', new Blob([Uint8Array.from(await samplePdf())], { type: 'application/pdf' }), 'test.pdf');
    form.set('pages', '4'); form.set('hasText', 'true');
    const paper = await (await fetch(base + '/papers/import', { method: 'POST', body: form })).json();
    result = aiResponse(JSON.stringify({
      论文大框架: [{ detail: '正确引用', page: 2, quote: 'Page 2 evidence' }],
      逻辑链: [{ detail: '错误引用', page: 1, quote: 'Page 2 evidence' }],
      方法论: [{ detail: '无页码' }],
      核心结论: [{ detail: '越界引用', page: 7, quote: 'Page 2 evidence' }],
    }));
    const pages = [{ page: 1, text: 'Page 1 evidence' }, { page: 2, text: 'Page 2 evidence' }];
    const guide = await (await send('/ai/guide', { paperId: paper.id, pages })).json();
    expect(guide.论文大框架).toEqual([{ detail: '正确引用', page: 2, quote: 'Page 2 evidence' }]);
    expect(guide.逻辑链).toEqual([{ detail: '错误引用' }]);
    expect(guide.核心结论).toEqual([{ detail: '越界引用' }]);
    expect(instructions.at(-1)).toContain('detail 用中文');
    const englishRequest = (path: string, value: unknown) => fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Folio-Language': 'en' }, body: JSON.stringify(value),
    });
    expect((await englishRequest('/ai/guide', { paperId: paper.id, pages })).ok).toBe(true);
    expect(instructions.at(-1)).toContain('detail 用英文');
    expect(calls.at(-1)?.input).toEqual(pages);
    result = invalidAiResponse;
    expect((await send('/ai/guide', { paperId: paper.id, pages })).status).toBe(502);
    expect(await (await fetch(base + '/ai/guide/' + paper.id)).json()).toEqual(guide);
    const draft: Draft = await (await send('/drafts', { title: 'Test', source: 'written' })).json();
    draft.sections[0].text = '选段';
    draft.sections[1].text = '不提交';
    const saved: Draft = await (await send('/drafts/' + draft.id, draft, 'PUT')).json();
    const review: Review = await (await send('/reviews', { draftId: saved.id })).json();
    result = aiResponse(JSON.stringify({ suggestions: [
      { category: '语言表达', sectionId: saved.sections[0].id, quote: '选段', replacement: '新句', explanation: '示例' },
      { category: '结构', sectionId: saved.sections[1].id, quote: '不提交', replacement: '新句', explanation: '无效定位' },
    ] }));
    const reviewed: Review = await (await send('/ai/review', { reviewId: review.id, sectionIds: [saved.sections[0].id], revision: saved.revision })).json();
    expect(reviewed.suggestions[0].start).toBe(0);
    expect(reviewed.suggestions[1].replacement).toBeUndefined();
    expect(calls.at(-1)?.input).toEqual([saved.sections[0]]);
    expect(instructions.at(-1)).toContain('用中文解释问题');
    expect((await englishRequest('/ai/review', { reviewId: review.id, sectionIds: [saved.sections[0].id], revision: saved.revision })).ok).toBe(true);
    expect(instructions.at(-1)).toContain('用英文解释问题');
    expect(calls.at(-1)?.input).toEqual([saved.sections[0]]);
    const plan = await (await send('/presets/review', { name: '措辞审阅', items: ['核对术语定义'] })).json();
    const planned: Review = await (await send('/reviews', { draftId: saved.id, presetId: plan.id })).json();
    const generated: Review = await (await send('/ai/review', { reviewId: planned.id, sectionIds: [saved.sections[0].id], revision: saved.revision })).json();
    expect(generated.plan).toEqual(plan);
    expect(calls.at(-1)?.input).toEqual({ sections: [saved.sections[0]], customCriteria: ['核对术语定义'] });
    stalled = 'headers';
    expect((await send('/ai/ask', { question: 'timeout' })).status).toBe(504);
    stalled = 'body';
    const timedOutGuide = await fetch(base + '/ai/guide', {
      method: 'POST', headers: { Accept: guideStreamType, 'Content-Type': 'application/json' },
      body: JSON.stringify({ paperId: paper.id, pages }),
    });
    expect(timedOutGuide.headers.get('Content-Type')).toContain(guideStreamType);
    expect((await timedOutGuide.text()).trim().split('\n').map(line => JSON.parse(line))).toEqual([
      { type: 'batch', current: 1, total: 1 },
      { type: 'error', message: '处理第 1 / 1 批时在线 AI 请求超时，请重试。' },
    ]);
    expect(await (await fetch(base + '/ai/guide/' + paper.id)).json()).toEqual(guide);
    expect(await (await fetch(base + '/drafts/' + draft.id)).json()).toEqual(saved);
  } finally {
    await server.close();
    provider.closeAllConnections();
    await new Promise<void>(resolve => provider.close(() => resolve()));
    directory.clean();
  }
});
