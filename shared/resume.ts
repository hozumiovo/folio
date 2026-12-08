import { z } from 'zod';

export const readingMode = z.enum(['rough', 'close']);
export const readingLayout = z.enum(['paged', 'scroll']);
export const resumeLocation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reader'), targetId: z.string().min(1), title: z.string().min(1), mode: readingMode, page: z.int().positive(), dimension: z.string().optional(), layout: readingLayout.optional() }),
  z.object({ kind: z.literal('draft'), targetId: z.string().min(1), title: z.string().min(1), sectionId: z.string().min(1), sectionTitle: z.string().min(1) }),
  z.object({ kind: z.literal('review'), targetId: z.string().min(1), title: z.string().min(1), suggestionId: z.string().optional() }),
]);
export type ResumeLocation = z.infer<typeof resumeLocation>;
