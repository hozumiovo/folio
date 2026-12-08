import { z } from 'zod';

export const dimensions = ['论文大框架', '逻辑链', '方法论', '核心结论'] as const;
export const guideItem = z.object({ detail: z.string().trim().min(1), page: z.int().positive().nullable().optional(), quote: z.string().nullable().optional() });
export const guideBody = z.object({
  论文大框架: z.array(guideItem).min(1), 逻辑链: z.array(guideItem).min(1),
  方法论: z.array(guideItem).min(1), 核心结论: z.array(guideItem).min(1),
});
export type Guide = Record<typeof dimensions[number], { detail: string; page?: number; quote?: string }[]>;
export const guideStreamType = 'application/x-ndjson';
export type GuideUpdate =
  | { type: 'batch'; current: number; total: number }
  | { type: 'summary'; total: number }
  | { type: 'result'; guide: Guide }
  | { type: 'error'; message: string };
export interface AiSettings { endpoint: string; model: string; configured: boolean; hasKey: boolean }
