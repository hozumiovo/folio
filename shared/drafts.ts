import { z } from 'zod';
import type { Preset } from './presets';

export const draftSource = z.enum(['written', 'pasted']);
export const draftTemplate = ['摘要', '引言', '研究方法', '实验结果', '讨论与结论'] as const;
export const englishDraftTemplate = ['Abstract', 'Introduction', 'Methods', 'Results', 'Discussion and conclusions'] as const;
export const categories = ['结构格式', '语言表达', '论证逻辑', '其它细节'] as const;
const previousCategories = { 结构: '结构格式', 论证: '论证逻辑', 术语一致性: '其它细节' } as const;
const category = z.enum([...categories, '结构', '论证', '术语一致性']);

export function categoryLabel(value: z.infer<typeof category>) {
  return value === '结构' || value === '论证' || value === '术语一致性' ? previousCategories[value] : value;
}
export const section = z.object({ id: z.uuid(), title: z.string().trim().min(1).max(100), text: z.string().max(300000) });
export const draftInput = z.object({ title: z.string().trim().min(1).max(300), sections: z.array(section).min(1).max(100), activeId: z.uuid(), revision: z.int().nonnegative() }).superRefine((draft, c) => {
  const ids = new Set(draft.sections.map(item => item.id));
  if (ids.size !== draft.sections.length || !ids.has(draft.activeId)) c.addIssue({ code: 'custom', message: '章节标识无效' });
});
export type Draft = z.infer<typeof draftInput> & { id: string; source: z.infer<typeof draftSource> };
export const proposal = z.object({
  category, sectionId: z.uuid().optional(), quote: z.string().min(1).max(20000).optional(),
  explanation: z.string().trim().min(1).max(10000), replacement: z.string().max(20000).optional(),
});
export type Proposal = z.infer<typeof proposal>;
export type Suggestion = Proposal & { id: string; start?: number; status: 'pending' | 'accepted' | 'skipped' };
export interface Review { id: string; draftId: string; title: string; revision: number; suggestions: Suggestion[]; activeId?: string; plan?: Preset }

export function quotePosition(text: string, quote: string) {
  const index = text.indexOf(quote);
  return index !== -1 && text.indexOf(quote, index + 1) === -1 ? index : undefined;
}
