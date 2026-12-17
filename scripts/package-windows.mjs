import { cpSync, createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join, resolve, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

if (process.platform !== 'win32' || !['x64', 'arm64'].includes(process.arch)) throw Error('Run packaging on Windows x64 or arm64');
if (!existsSync('dist/index.html') || !existsSync('dist-server/index.mjs')) throw Error('Run pnpm build first.');
const release = resolve('release');
mkdirSync(release, { recursive: true });
const staging = mkdtempSync(join(release, 'stage-'));
const version = process.version;
const nodeArchive = `node-${version}-win-${process.arch}.zip`;
const origin = `https://nodejs.org/dist/${version}`;
const appVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
const archive = join(release, `Folio-${appVersion}-windows-${process.arch}.zip`);
const webViewVersion = '1.0.4370.26';
const webViewPackage = `microsoft.web.webview2.${webViewVersion}.nupkg`;
const webViewChecksum = '1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4';

function tar(args, cwd) {
  const result = spawnSync('tar.exe', args, { cwd, stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw Error('tar.exe failed');
}
async function checksum(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
async function buildDesktop(payload) {
  const sdk = join(release, webViewPackage);
  if (!existsSync(sdk)) {
    const url = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${webViewVersion}/${webViewPackage}`;
    const download = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!download.ok || !download.body) throw Error('Cannot download the Microsoft WebView2 SDK');
    const temporary = join(staging, 'sdk-download');
    await pipeline(Readable.fromWeb(download.body), createWriteStream(temporary));
    if (await checksum(temporary) !== webViewChecksum) throw Error('WebView2 SDK checksum mismatch');
    renameSync(temporary, sdk);
  }
  if (await checksum(sdk) !== webViewChecksum) throw Error('WebView2 SDK checksum mismatch');
  const tools = join(staging, 'desktop-build');
  mkdirSync(tools);
  cpSync(sdk, join(tools, 'webview.nupkg'));
  tar(['-xf', 'webview.nupkg'], tools);
  const webViewAssemblies = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll'];
  for (const name of webViewAssemblies) cpSync(join(tools, 'lib', 'net462', name), join(payload, name));
  cpSync(join(tools, 'build', 'native', process.arch, 'WebView2Loader.dll'), join(payload, 'WebView2Loader.dll'));
  cpSync(join(tools, 'LICENSE.txt'), join(payload, 'WebView2-LICENSE.txt'));
  for (const name of ['Folio.cs', 'app.manifest', 'folio.ico']) cpSync(join('desktop', name), join(payload, name));
  writeFileSync(join(payload, 'AssemblyInfo.cs'), `using System.Reflection;
[assembly: AssemblyTitle("Folio")]
[assembly: AssemblyDescription("Folio research workspace")]
[assembly: AssemblyProduct("Folio")]
[assembly: AssemblyVersion("${appVersion}.0")]
[assembly: AssemblyFileVersion("${appVersion}.0")]
`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const result = spawnSync(compiler, [
    '/nologo', '/target:winexe', '/optimize+', `/platform:${process.arch === 'x64' ? 'x64' : 'anycpu'}`,
    '/codepage:65001', '/out:Folio.exe', '/win32icon:folio.ico', '/win32manifest:app.manifest',
    '/reference:System.dll,System.Core.dll,System.Drawing.dll,System.Windows.Forms.dll,' + webViewAssemblies.join(','),
    'Folio.cs', 'AssemblyInfo.cs',
  ], { cwd: payload, stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw new Error('Cannot compile Folio.exe', { cause: result.error });
  for (const name of ['Folio.cs', 'app.manifest', 'folio.ico', 'AssemblyInfo.cs']) rmSync(join(payload, name));
}

try {
  const payload = join(staging, 'Folio');
  const cache = join(release, nodeArchive);
  const localPackage = process.env.PAPER_NODE_ARCHIVE;
  const official = await fetch(origin + '/SHASUMS256.txt', { signal: AbortSignal.timeout(30000) });
  if (!official.ok) throw Error('Cannot retrieve Node checksum');
  const expected = (await official.text()).split(/\r?\n/).find(line => line.endsWith('  ' + nodeArchive))?.split(/\s+/)[0];
  if (!expected) throw Error('Cannot find checksum for ' + nodeArchive);
  if (!localPackage && !existsSync(cache)) {
    const response = await fetch(origin + '/' + nodeArchive, { signal: AbortSignal.timeout(240000) });
    if (!response.ok || !response.body) throw Error('Cannot download Node runtime');
    const download = join(staging, nodeArchive);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(download));
    if (await checksum(download) !== expected) throw Error('Corrupted Node runtime download');
    renameSync(download, cache);
  }
  const runtimeZip = localPackage || cache;
  if (await checksum(runtimeZip) !== expected) throw Error('Node runtime checksum mismatch');
  const verifiedZip = join(staging, 'runtime.zip');
  cpSync(runtimeZip, verifiedZip);
  tar(['-xf', 'runtime.zip'], staging);
  mkdirSync(join(payload, 'runtime'), { recursive: true });
  for (const filename of ['node.exe', 'LICENSE']) cpSync(join(staging, nodeArchive.slice(0, -4), filename), join(payload, 'runtime', filename));
  for (const name of ['dist', 'dist-server', 'README.md', 'README.zh-CN.md']) cpSync(name, join(payload, name), { recursive: true });
  await buildDesktop(payload);
  const notices = ['hono', '@hono/node-server', 'react', 'react-dom', 'react-router-dom', 'react-router', 'pdfjs-dist', 'zod', 'entities', 'fast-xml-parser', 'fflate', 'lucide-react'];
  const licenses = notices.flatMap(name => {
    const direct = join('node_modules', name, 'LICENSE');
    const vendor = join('node_modules', 'react-router-dom', 'node_modules', name, 'LICENSE.md');
    const file = [direct, direct + '.md', direct + '.txt', vendor].find(existsSync);
    return file ? [name + '\n' + readFileSync(file, 'utf8')] : [];
  });
  writeFileSync(join(payload, 'THIRD-PARTY-NOTICES.txt'), licenses.join('\n\n'));
  const output = join(staging, 'release.zip');
  tar(['-a', '-cf', 'release.zip', 'Folio'], staging);
  cpSync(output, archive);
  console.log(archive);
} finally {
  if (resolve(staging, '..') === release && /^stage-[a-z0-9]+$/i.test(relative(release, staging))) rmSync(staging, { recursive: true, force: true });
}
