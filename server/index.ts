import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { openWorkspace, workspaceDirectory } from './db';
import { records } from './records';
import { resumeLocation, type ResumeLocation } from '../shared/resume';
import { papersApi } from './papers';
import { draftsApi, reviewsApi } from './drafts';
import { aiApi } from './ai';
import { frontierApi } from './frontier';
import { backupApi } from './backup';
import { workspaceApi } from './workspace';
import { presetsApi } from './presets';

const directory = workspaceDirectory();
const database = (() => {
  try { return openWorkspace(directory); }
  catch (error) { throw new Error(`无法打开工作区。数据目录 ${directory}`, { cause: error }); }
})();
const port = Number(process.env.PAPER_PORT ?? 4317);
const bundle = resolve('dist/index.html');
const app = new Hono();
const store = records(database);

app.use('/api/*', async (context, next) => {
  const address = getConnInfo(context).remote.address;
  const host = context.req.header('Host');
  const origin = context.req.header('Origin');
  const site = context.req.header('Sec-Fetch-Site');
  const allowed = host && /^(?:127\.0\.0\.1|localhost):\d+$/.test(host);
  const devOrigin = process.env.PAPER_ALLOW_VITE === '1' ? `http://127.0.0.1:${process.env.PAPER_WEB_PORT ?? 5173}` : '';
  if (address !== '127.0.0.1' || !allowed || site === 'cross-site' ||
      (origin && origin !== `http://${host}` && origin !== devOrigin)) {
    return context.json({ error: '请从论文工作台本机入口访问' }, 403);
  }
  context.header('Cache-Control', 'no-store');
  await next();
});

app.get('/api/health', context => {
  database.prepare('SELECT 1').get();
  return context.json({ status: 'ok', app: 'paper-workbench' });
});
app.get('/api/workspace/resume', context => context.json(store.get<ResumeLocation>('workspace', 'resume') ?? null));
app.put('/api/workspace/resume', async context => {
  const parsed = resumeLocation.safeParse(await context.req.json().catch(() => null));
  if (!parsed.success) return context.json({ error: '继续位置无效' }, 400);
  store.put('workspace', 'resume', { ...parsed.data, updatedAt: new Date().toISOString() });
  return context.json(parsed.data);
});

app.route('/api/papers', papersApi(database, store));
app.route('/api/drafts', draftsApi(store));
app.route('/api/reviews', reviewsApi(store));
app.route('/api/workspace', workspaceApi(store));
app.route('/api/presets', presetsApi(store));
app.route('/api/ai', aiApi(store, directory, Number(process.env.PAPER_AI_TIMEOUT_MS ?? 45000)));
app.route('/api', frontierApi(store));
app.route('/api', backupApi(database, store));
app.all('/api/*', context => context.json({ error: '找不到该操作' }, 404));
if (existsSync(bundle)) {
  app.use('*', serveStatic({ root: './dist' }));
  app.get('*', context => context.html(readFileSync(bundle, 'utf8')));
}

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, address => {
  console.log(`论文工作台 http://127.0.0.1:${address.port}`);
});
server.on('error', error => {
  console.error(`无法启动论文工作台。端口 ${port}，数据目录 ${directory}。`, error.message);
  database.close();
  process.exitCode = 1;
});
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => database.close());
  if ('closeAllConnections' in server) server.closeAllConnections();
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, shutdown);
if (process.env.PAPER_DESKTOP === '1') process.stdin.resume().once('end', shutdown);
