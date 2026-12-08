import { z } from 'zod';

export const presetKind = z.enum(['outline', 'review']);
export type PresetKind = z.infer<typeof presetKind>;

export function presetInput(kind: PresetKind) {
  return z.object({
    name: z.string().trim().min(1).max(80),
    items: z.array(z.string().trim().min(1).max(kind === 'outline' ? 100 : 500))
      .min(1).max(kind === 'outline' ? 100 : 20),
  });
}

export function savedPreset(kind: PresetKind) {
  return presetInput(kind).extend({ id: z.uuid(), revision: z.int().nonnegative() });
}

export type PresetInput = z.infer<ReturnType<typeof presetInput>>;
export type Preset = z.infer<ReturnType<typeof savedPreset>>;

export const presetRecordKind = { outline: 'outline-preset', review: 'review-preset' } as const;
