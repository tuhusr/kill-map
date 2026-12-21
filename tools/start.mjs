// Runs the whole site on this computer. The first time, it uses made-up matches.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { startSampleServer } from './sample-server.mjs';

const root = new URL('..', import.meta.url);
const settings = new URL('.dev.vars', root);
if (!existsSync(settings)) copyFileSync(new URL('.dev.vars.example', root), settings);
const wrangler = (words) => [`npx --yes wrangler@4.85.0 ${words}`, { cwd: root, shell: true, stdio: 'inherit' }];

const base = readFileSync(settings, 'utf8').match(/^\s*API_BASE\s*=\s*http:\/\/127\.0\.0\.1:(\d+)/m);
if (base) {
  await startSampleServer(Number(base[1]));
  console.log('Using made-up matches: look up any name, such as Player#NA1.');
}
const ready = spawnSync(...wrangler('d1 migrations apply kill-map-db --local'));
if (ready.status) process.exit(ready.status);
spawn(...wrangler(`dev --port ${Number(process.env.PORT) || 4330}`)).on('exit', (code) => process.exit(code ?? 0));
