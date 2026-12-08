import { z } from 'zod';
import { readingLayout, readingMode } from './resume';

export const readingPosition = z.object({
  mode: readingMode, page: z.int().positive(), dimension: z.string().optional(), layout: readingLayout.optional(),
});
const rectangle = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().positive().max(1), height: z.number().positive().max(1) });
export const annotation = z.object({
  id: z.uuid(), page: z.int().positive(), note: z.string().max(10000),
  rects: z.array(rectangle).max(500), quote: z.string().max(10000).optional(),
});
export const pageText = z.object({ page: z.int().positive(), text: z.string() });
export type ReadingPosition = z.infer<typeof readingPosition>;
export type Annotation = z.infer<typeof annotation>;
export type PageText = z.infer<typeof pageText>;
export interface Paper {
  id: string;
  title: string;
  pages: number;
  hasText: boolean;
  pending: boolean;
  position: ReadingPosition;
  abstract?: string;
  url?: string;
  sourceId?: string;
  doi?: string;
}
