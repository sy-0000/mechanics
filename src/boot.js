// 3D 啟動:建立教室(唯一的 renderer / scene / 燈光),再接上教具整合層與老師同步。
import * as THREE from 'three';
import { loadScene, isCustomScene } from './scenes/registry.js';
import { customSceneUrl } from './scenes/customScene.js';
import { loadClassroomConfig, joinClassroom, fetchJoinWorks, initialAid } from './app/classroomConfig.js';
import { pageFor } from './app/boardPages.js';
import { setupVRButton } from './vrButton.js';
import { createApp } from './app/app.js';
import { createSync } from './net/sync.js';
import { resumeAudio } from './audio/sfx.js';
import { normalizeView } from './net/protocol.js';

export async function boot({ name = '', code = '', seat = null, takeover = false, joined = null, clientId, quality, debug = false, aid, view, configPath, cam, enterXR = false, perfLog = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.03, 200);
  // 提示小標籤(單機模式、斷線、座號被接手…);不是彈窗,不擋畫面
  const notice = document.createElement('div');
  Object.assign(notice.style, { position: 'fixed', left: '50%', top: '10px', transform: 'translateX(-50%)', font: '14px system-ui,sans-serif', color: '#5A4C38', background: 'rgba(254,253,245,0.9)', padding: '4px 12px', borderRadius: '999px', zIndex: 5, display: 'none' });
  document.body.appendChild(notice);
  const setNotice = text => { notice.textContent = text ?? ''; notice.style.display = text ? 'block' : 'none'; };

  // 教室設定:教室代碼 → /api/join(起始頁已經抓過就直接用);沒有代碼 → 預設教室(單機模式)
  if (code && !joined) {
    const r = await joinClassroom(code);
    if (r.ok) joined = r.joined; else { console.warn('[join]', r.message); setNotice(`${r.message}(單機模式)`); code = ''; }
  }
  const { config, source, errors, assetBase, worksBase, works, aidsBase, customAids, scenesBase } = joined ?? await loadClassroomConfig({ path: configPath });
  if (errors.length) console.warn('[config] 教室設定無效,改用預設教室', errors);
  let configVersion = joined?.classroom.configVersion ?? 0;
  const sceneMod = await loadScene(config.scene);
  let sceneId = config.scene;
  const customRoomUrl = isCustomScene(sceneId) ? customSceneUrl(scenesBase, sceneId) : null;
  const classroom = await sceneMod.createScene({ renderer, scene, camera, options: { quality, debug, customRoomUrl, onRoomError: () => setNotice('自訂場景載入失敗,先用簡單的房間上課') } });

  let sync = null;
  const app = createApp({ renderer, scene, camera, classroom, config, assetBase, worksBase, works, aidsBase, customAids, fetchWorks: ids => (code ? fetchJoinWorks(code, ids) : Promise.resolve([])), onAnswer: (qid, choice) => sync?.sendAnswer(qid, choice), onProgress: () => sync?.sendProgress(app.state.currentId, app.state.stage ?? 0, app.badges()) });
  if (code) {
    let refreshing = null, lastState = null;
    // 老師存檔 → configVersion 變大 → 重新抓設定、就地套用(不重新載入,VR 不會被踢出),再套一次目前的上課狀態
    const refresh = async v => {
      const r = await joinClassroom(code);
      if (r.ok) {
        configVersion = Math.max(v, r.joined.classroom.configVersion);
        const next = r.joined.config.scene;
        if (next !== sceneId) {
          // 換場景:自訂 → 自訂就地換房間;工作坊 ↔ 自訂要重新整理(提示,不強制跳出 VR)
          if (isCustomScene(next) && classroom.customRoom) {
            try { classroom.setRoom(await sceneMod.loadCustomRoom(customSceneUrl(r.joined.scenesBase, next))); sceneId = next; } catch (e) { console.warn('[scene] 換房間失敗', e); }
          } else setNotice('老師換了場景,重新整理頁面後生效');
        }
        await app.setConfig(r.joined);
      }
      refreshing = null;
      if (lastState) app.applyServerState(lastState);
    };
    sync = createSync({
      code, seat, name, clientId, takeover,
      onState: s => {
        if (s.t === 'state') lastState = s;
        if (s.t === 'state' && s.configVersion > configVersion) { refreshing ??= refresh(s.configVersion); return; }
        if (!refreshing) app.applyServerState(s);
      },
      onConnChange: online => setNotice(online ? '' : '連線中斷,重新連線中…(可以繼續操作)'),
      onSeatTaken: async n => {
        // 很少見:起始頁看是空的,進來時剛好被別人用了。VR 裡沒有網頁對話框,先離開 VR 再問
        try { await renderer.xr.getSession()?.end(); } catch { /* 沒在 VR */ }
        if (confirm(`座號 ${n} 正在另一台裝置使用。要在這台接手嗎?(那台會離開教室)`)) sync.takeOver();
        else { sync.close(); setNotice(`座號 ${n} 已在別的裝置使用,這台是單機模式`); }
      },
      onTakenOver: () => setNotice('你的座號已在另一台裝置進入教室,這台已離開(單機模式)'),
      onKicked: () => setNotice('老師已將這台裝置移出教室(單機模式)'),
      onEnded: () => setNotice('這間教室已被刪除(單機模式)'),
    });
  }

  // 主迴圈:教室 update → 教具 update → render(WebXR 相容)
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05), now = performance.now() / 1000;
    classroom.update();
    app.update(dt, now);
    classroom.render();
  });
  addEventListener('resize', classroom.onResize); classroom.onResize();
  renderer.domElement.addEventListener('pointerdown', resumeAudio);
  setupVRButton(renderer, document.getElementById('vr'));

  const first = initialAid(config, aid);
  if (!first || !pageFor(config, first)) app.showPage(config.boardPages[0].id);
  if (first) await app.select(first);
  const v0 = normalizeView(view);
  if (v0 && v0 !== 'seat') setTimeout(() => classroom.views.goTo(v0), 300);
  if (cam) { const v = cam.split(',').map(Number); setTimeout(() => classroom.debugSetCamera(v.slice(0, 3), v.slice(3, 6)), 200); }
  if (enterXR) {
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking'] });
      await renderer.xr.setSession(session);
    } catch (e) { console.warn('VR 進入失敗,改用滑鼠預覽', e); }
  }
  if (perfLog) {
    setInterval(() => {
      const s = classroom.stats?.samples.slice(-10); if (!s?.length) return;
      const avg = k => s.reduce((a, b) => a + b[k], 0) / s.length;
      console.log(`[perf] xr=${renderer.xr.isPresenting} quality=${classroom.quality} aid=${app.state.currentId} fps=${avg('fps').toFixed(1)} calls=${avg('calls').toFixed(0)} tris=${avg('tris').toFixed(0)}`);
    }, 5000);
  }
  // 除錯 / 自動化測試掛鉤
  window.__app = { app, classroom, renderer, scene, camera, THREE, get config() { return app.config; }, configSource: source, get sync() { return sync; } };
  return { app, classroom, renderer };
}
