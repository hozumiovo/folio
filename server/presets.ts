import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { presetInput, presetKind, presetRecordKind, type Preset } from '../shared/presets';
import type { Store } from './records';

export function presetsApi(store: Store) {
  const api = new Hono();
  api.get('/:kind', c => {
    const kind = presetKind.safeParse(c.req.param('kind'));
    if (!kind.success) return c.json({ error: '找不到这类模板。' }, 404);
    return c.json(store.list<Preset>(presetRecordKind[kind.data]));
  });
  api.on(['POST', 'PUT'], ['/:kind', '/:kind/:id'], async c => {
    const kind = presetKind.safeParse(c.req.param('kind'));
    if (!kind.success) return c.json({ error: '找不到这类模板。' }, 404);
    const recordKind = presetRecordKind[kind.data];
    const id = c.req.param('id');
    const updating = c.req.method === 'PUT';
    if (updating !== Boolean(id)) return c.json({ error: '无效的模板保存操作。' }, 400);
    const parsed = presetInput(kind.data).extend({ revision: z.int().nonnegative().optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: '请检查名称和每一项的长度及数量。' }, 400);
    const { name, items, revision } = parsed.data;
    const nameKey = name.toLocaleLowerCase();
    const result = store.transaction(() => {
      const previous = id ? store.get<Preset>(recordKind, id) : undefined;
      if (id && !previous) return c.json({ error: '找不到这份模板。' }, 404);
      if (previous && previous.revision !== revision) return c.json({ error: '这份模板已有更新，请重新打开后再编辑。' }, 409);
      if (store.list<Preset>(recordKind).some(item => item.id !== id && item.name.toLocaleLowerCase() === nameKey)) {
        return c.json({ error: '这个名称已在使用，请换一个名称。' }, 409);
      }
      const preset: Preset = { id: id ?? randomUUID(), name, items, revision: previous ? previous.revision + 1 : 0 };
      store.put(recordKind, preset.id, preset);
      return c.json(preset, previous ? 200 : 201);
    });
    return result;
  });
  return api;
}
