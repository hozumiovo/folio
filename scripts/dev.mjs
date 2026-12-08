import concurrently from 'concurrently';

const { result } = concurrently([
  { name: 'api', command: 'node --watch --import tsx server/index.ts', env: { PAPER_ALLOW_VITE: '1' } },
  { name: 'web', command: 'vite --host 127.0.0.1 --strictPort' },
], { killOthersOn: ['failure', 'success'] });

await result.catch(() => { process.exitCode = 1; });
