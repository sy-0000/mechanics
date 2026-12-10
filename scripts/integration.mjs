// 整合測試:建置 → 在暫存資料夾套用 D1 migration → 啟動 wrangler dev → 跑 tests/*.integration.test.js → 關閉。
// 用法:npm run test:integration(每次都是全新的本機 D1 / R2 / Durable Object 資料)
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = process.env.PORT ?? '8788';
const ADMIN_PASSWORD = 'integration-admin-pw';
const state = mkdtempSync(join(tmpdir(), 'mechanics-it-'));
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
const run = cmd => execSync(cmd, { stdio: 'inherit', env });

let dev = null;
try {
  if (!process.env.SKIP_BUILD) run('npx vite build --logLevel warn');
  run(`npx wrangler d1 migrations apply DB --local --persist-to ${state}`);
  dev = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', state, '--var', `ADMIN_PASSWORD:${ADMIN_PASSWORD}`, '--var', 'ASSET_GRACE_MS:3000'], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  dev.stdout.on('data', d => (log += d)); dev.stderr.on('data', d => (log += d));
  const t0 = Date.now();
  while (!/Ready on/.test(log)) {
    if (Date.now() - t0 > 60000) throw new Error(`wrangler dev 沒有啟動:\n${log}`);
    await new Promise(r => setTimeout(r, 300));
  }
  const code = await new Promise(res => {
    const t = spawn('npx', ['vitest', 'run', 'tests/api.integration.test.js', 'tests/live.integration.test.js', 'tests/works.integration.test.js', 'tests/quiz.integration.test.js', 'tests/admin.integration.test.js', 'tests/customAids.integration.test.js', 'tests/customScenes.integration.test.js'], { stdio: 'inherit', env: { ...env, API_URL: `http://localhost:${PORT}`, ADMIN_PASSWORD } });
    t.on('exit', res);
  });
  process.exitCode = code;
} finally {
  if (dev) { try { process.kill(-dev.pid); } catch { /* 已結束 */ } }
  rmSync(state, { recursive: true, force: true });
}
