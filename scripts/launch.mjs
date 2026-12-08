import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';

const port = Number(process.env.PAPER_PORT ?? 4317);
const url = `http://127.0.0.1:${port}`;
async function ready() {
  try {
    const response = await fetch(url + '/api/health', { signal: AbortSignal.timeout(1200) });
    return response.ok && (await response.json()).app === 'paper-workbench';
  } catch { return false; }
}
function openBrowser() {
  if (process.env.PAPER_NO_BROWSER === '1') return;
  spawnSync('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true });
}
if (await ready()) {
  openBrowser();
} else {
  const child = spawn(process.execPath, ['dist-server/index.mjs'], { stdio: 'inherit', windowsHide: true });
  const exited = once(child, 'exit');
  const stop = () => { if (child.exitCode === null) child.kill(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.once('exit', stop);
  let started = false;
  for (let index = 0; index < 50 && child.exitCode === null; index++) {
    if (await ready()) { started = true; break; }
    await setTimeout(150);
  }
  if (started) openBrowser();
  else stop();
  const [code] = await exited;
  process.exitCode = started ? code ?? 0 : 1;
}
