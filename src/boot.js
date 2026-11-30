// 3D 啟動:建立教室(唯一的 renderer / scene / 燈光),再接上教具整合層與老師同步。
import * as THREE from 'three';
import { loadScene } from './scenes/registry.js';
import { loadClassroomConfig, initialAid } from './app/classroomConfig.js';
import { pageFor } from './app/boardPages.js';
import { setupVRButton } from './vrButton.js';
import { createApp } from './app/app.js';
import { createSync } from './net/sync.js';
import { resumeAudio } from './audio/sfx.js';
import { normalizeView } from './net/protocol.js';

export async function boot({ name = '', code = '', seat = null, clientId, quality, debug = false, aid, view, configPath, cam, enterXR = false, perfLog = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.03, 200);
  // 教室設定 → 場景模板 → 教具整合層
  const { config, source, errors, assetBase, worksBase, works } = await loadClassroomConfig({ path: configPath });
  if (errors.length) console.warn('[config] 教室設定無效,改用預設教室', errors);
  const sceneMod = await loadScene(config.scene);
  const classroom = await sceneMod.createScene({ renderer, scene, camera, options: { quality, debug } });

  let sync = null;
  const app = createApp({ renderer, scene, camera, classroom, config, assetBase, worksBase, works, onProgress: () => sync?.sendProgress(app.state.currentId, app.state.stage ?? 0, app.badges()) });
  if (code) {
    sync = createSync({
      code, seat, name, clientId,
      onState: s => app.applyServerState(s),
      onConnChange: online => { offline.style.display = online ? 'none' : 'block'; },
    });
  }
  const offline = document.createElement('div');
  Object.assign(offline.style, { position: 'fixed', left: '50%', top: '10px', transform: 'translateX(-50%)', font: '14px system-ui,sans-serif', color: '#5A4C38', background: 'rgba(254,253,245,0.85)', padding: '4px 12px', borderRadius: '999px', zIndex: 5, display: 'none' });
  offline.textContent = '單機模式';
  document.body.appendChild(offline);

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
  window.__app = { app, classroom, renderer, scene, camera, THREE, config, configSource: source };
  return { app, classroom, renderer };
}
