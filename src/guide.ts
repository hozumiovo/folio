import { guideStreamType, type Guide, type GuideUpdate } from '../shared/ai';
import type { PageText } from '../shared/papers';
import { requestResponse } from './api';

export async function requestGuide(paperId: string, pages: PageText[], signal: AbortSignal, onProgress: (message: string) => void, isEnglish: boolean): Promise<Guide> {
  const response = await requestResponse('/ai/guide', {
    method: 'POST', headers: { Accept: guideStreamType, 'Content-Type': 'application/json' },
    body: JSON.stringify({ paperId, pages }), signal,
  });
  if (!response.headers.get('Content-Type')?.startsWith(guideStreamType)) return response.json();

  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) throw new Error('未收到导读结果，请重试。');
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error('导读连接提前中断，请重试。');
      const lines = (pending + value).split('\n');
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const update = JSON.parse(line) as GuideUpdate;
        switch (update.type) {
          case 'batch': onProgress(isEnglish ? `Processing batch ${update.current} of ${update.total}…` : `在线 AI 正在处理第 ${update.current} / ${update.total} 批`); break;
          case 'summary': onProgress(isEnglish ? `Summarizing ${update.total} batches…` : `已完成 ${update.total} 批，正在汇总导读`); break;
          case 'result': return update.guide;
          case 'error': throw new Error(update.message);
        }
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
