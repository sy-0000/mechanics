// 射線可達性檢查(規格 v3 P3 驗收「射線能操作所有教具」):
// 從 VR 座位的頭部與右手位置,對每個教具的每個可互動零件取樣幾個點發射射線(與 VR 射線同一套判定 input.pick),
// 至少一條命中該零件才算可達(wiper+wide = 寬玻璃出現後再測一次);再對每個可拖曳零件做一次射線拖曳,確認教具狀態有變化。
// 用法:BASE=http://localhost:5173/ node scripts/ray-check.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = process.env.BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(`${BASE}?skip=1&aid=none&quality=vr-baked`, { waitUntil: 'commit', timeout: 180000 });
await page.waitForFunction(() => window.__app?.classroom, null, { timeout: 180000 });
let bad = 0;
for (const id of (process.env.AIDS ?? 'wiper,wiper+wide,engine,gears,bike,clock,driver,crusher').split(',')) {
  const r = await page.evaluate(async id => {
    const { app, THREE } = window.__app;
    const [aid, extra] = id.split('+');
    if (app.state.currentId === aid) app.unload();
    await app.select(aid);
    if (extra === 'wide') app.current.debug.revealWide();   // 完成「手動刷乾淨」後才出現的寬玻璃
    const scene = window.__app.scene;
    const tick = n => { for (let i = 0; i < n; i++) app.update(1 / 60, performance.now() / 1000); scene.updateMatrixWorld(true); };
    tick(5);
    const it = app.interact, input = app.input;
    const origins = [new THREE.Vector3(0, 1.45, 0.05), new THREE.Vector3(0.18, 1.05, -0.15), new THREE.Vector3(-0.18, 1.05, -0.15)];
    const objs = [...new Set([...it.touchables, ...it.grabbables])].filter(o => { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true; });
    const anchor = window.__app.classroom.anchors.teachingAid;
    const inAid = o => { for (let p = o; p; p = p.parent) if (p === anchor) return true; return false; };
    const res = { total: 0, reach: 0, miss: [], drag: 0, dragTotal: 0, noDrag: [] };
    const state = () => JSON.stringify([app.current.snapshot?.(), app.current.values?.()]);
    const shown = o => { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true; };
    const hits = new Map();
    // 第一輪:只測可達(不改任何狀態)
    for (const o of objs.filter(inAid)) {
      res.total++;
      const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1]];
      const samples = [c, ...[0.25, 0.42].flatMap(k => dirs.map(([x, y, z]) => c.clone().add(new THREE.Vector3(x * s.x, y * s.y, z * s.z).multiplyScalar(k))))];
      let hit = null;
      outer: for (const or of origins) for (const p of samples) {
        const h = input.pick(or, p.clone().sub(or).normalize());
        if (h && h.obj === o) { hit = { h, or }; break outer; }
      }
      const name = o.name || o.parent?.name || o.type;
      if (!hit) { res.miss.push(name); continue; }
      res.reach++; hits.set(o, hit);
    }
    // 第二輪:對每個可拖曳零件做射線拖曳(前面的拖曳可能改變後面零件的狀態,所以重新命中一次)
    for (const [o, hit0] of hits) {
      if (!shown(o)) continue;
      const name = o.name || o.parent?.name || o.type;
      const h1 = input.pick(hit0.or, hit0.h.point.clone().sub(hit0.or).normalize());
      const hit = h1 && h1.obj === o ? { h: h1, or: hit0.or } : hit0;
      // 射線拖曳:從命中點開始,把射線往側邊轉一點(約 3–5 cm),走與 VR 相同的 startGrab / rayToPlanePoint / moveGrab
      if (o.userData.grabbable) {
        res.dragTotal++;
        const before = state(), m0 = o.matrixWorld.clone();
        const sess = it.startGrab(o, hit.h.point, 'test'); sess.carryDist = hit.h.distance;
        const dir0 = hit.h.point.clone().sub(hit.or).normalize(), tmp = new THREE.Vector3();
        let changed = false;
        for (const [ax, ay] of [[0.06, 0], [0, 0.06], [-0.06, 0], [0, -0.06]]) {
          for (let k = 1; k <= 6; k++) {
            const d = dir0.clone().add(new THREE.Vector3(ax * k / 6, ay * k / 6, 0)).normalize();
            it.rayToPlanePoint(sess, hit.or, d, tmp); it.moveGrab(sess, tmp);
            tick(3);
          }
          o.updateMatrixWorld(true);
          if (state() !== before || !o.matrixWorld.equals(m0)) { changed = true; break; }
        }
        it.endGrab(sess, tmp); tick(30);
        if (changed) res.drag++; else res.noDrag.push(name);
      }
    }
    return res;
  }, id);
  const ok = r.reach === r.total && r.drag === r.dragTotal;
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : 'BAD'} ${id.padEnd(8)} 射線可達 ${r.reach}/${r.total}、拖曳有反應 ${r.drag}/${r.dragTotal}${r.miss.length ? '、碰不到:' + r.miss.join(',') : ''}${r.noDrag.length ? '、拖不動:' + r.noDrag.join(',') : ''}`);
}
console.log(errs.length ? `pageerror: ${errs.join(' | ')}` : '');
await browser.close();
console.log(bad ? `${bad} 個教具不合格` : '全部合格');
process.exit(bad ? 1 : 0);
