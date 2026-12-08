import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { openWorkspace } from '../server/db';
import { samplePdf } from './fixtures/pdf';
import { createTestDirectory, startTestServer } from './browser/server';

test('separate processes retain a record and every byte of a PDF', async () => {
  const temporary = createTestDirectory();
  try {
    const pdf = await samplePdf();
    const db = openWorkspace(temporary.directory);
    try {
      db.prepare('INSERT INTO records VALUES (?, ?, ?)').run('fixture', 'record', JSON.stringify({ title: '论文' }));
      db.prepare('INSERT INTO paper_files VALUES (?, ?, ?)').run('fixture-pdf', pdf, 4);
    } finally { db.close(); }
    const read = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { DatabaseSync } from 'node:sqlite';
      const db = new DatabaseSync(process.argv[1]);
      const record = db.prepare('SELECT value FROM records WHERE id = ?').get('record');
      const file = db.prepare('SELECT content, pages FROM paper_files WHERE paper_id = ?').get('fixture-pdf');
      console.log(JSON.stringify({ value: JSON.parse(record.value), pdf: Buffer.from(file.content).toString('base64'), pages: file.pages }));
      db.close();
    `, join(temporary.directory, 'workspace.sqlite')], { encoding: 'utf8' });
    expect(read.status, read.stderr).toBe(0);
    expect(JSON.parse(read.stdout)).toEqual({ value: { title: '论文' }, pdf: pdf.toString('base64'), pages: 4 });
  } finally { temporary.clean(); }
});

test('development API and restarted production service both report a healthy workspace', async () => {
  const temporary = createTestDirectory();
  try {
    for (const development of [true, false, false]) {
      const server = await startTestServer(temporary.directory, {}, development);
      try {
        const response = await fetch(`${server.baseURL}/api/health`);
        expect(response.ok).toBe(true);
        expect(await response.json()).toEqual({ status: 'ok', app: 'paper-workbench' });
        if (!development) {
          const page = await fetch(server.baseURL);
          expect(page.ok).toBe(true);
          expect(await page.text()).toContain('<title>Folio</title>');
        }
      } finally { await server.close(); }
    }
  } finally { temporary.clean(); }
});

test('validates resume locations and keeps the last valid one after a restart', async () => {
  const temporary = createTestDirectory();
  const path = '/api/workspace/resume';
  const value = { kind: 'reader', targetId: 'id', title: '样例', mode: 'rough', page: 4 };
  try {
    const first = await startTestServer(temporary.directory);
    try {
      expect(await (await fetch(first.baseURL + path)).json()).toBeNull();
      for (const [page, status] of [[4, 200], [0, 400]]) {
        const response = await fetch(first.baseURL + path, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...value, page }),
        });
        expect(response.status).toBe(status);
      }
    } finally { await first.close(); }
    const second = await startTestServer(temporary.directory);
    try { expect(await (await fetch(second.baseURL + path)).json()).toMatchObject(value); }
    finally { await second.close(); }
  } finally { temporary.clean(); }
});

test('local API accepts the browser workbench and rejects an unrelated origin', async () => {
  const temp = createTestDirectory();
  const server = await startTestServer(temp.directory);
  try {
    const correct = await fetch(server.baseURL + '/api/health', { headers: { Origin: server.baseURL } });
    expect(correct.status).toBe(200);
    const unrelated = await fetch(server.baseURL + '/api/health', { headers: { Origin: 'https://other.example' } });
    expect(unrelated.status).toBe(403);
  } finally { await server.close(); temp.clean(); }
});
