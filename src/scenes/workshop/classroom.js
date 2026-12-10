import * as THREE from 'three';
import { BOARD, FANS, WORKBENCH, VIEWPOINTS, STOOLS, CABINET } from './layout.js';
import { createRoom } from './room.js';
import { createLights } from './lights.js';
import { createDust } from './dust.js';
import { createFog } from './fog.js';
import { createWindows } from './windows.js';
import { createOutdoor } from './outdoor.js';
import { createBlackboard } from './blackboard.js';
import { createTeacherDesk } from './teacherDesk.js';
import { createWallClock } from './wallClock.js';
import { createWorkbench } from './workbench.js';
import { createBenchClutter } from './benchClutter.js';
import { createOtherBenches } from './otherBenches.js';
import { createStools } from './stool.js';
import { createBenchVise } from './benchVise.js';
import { createToggleClamp, createCans } from './toggleClampProp.js';
import { createPegboard } from './pegboard.js';
import { createApronRack } from './apronRack.js';
import { createDrillPress } from './drillPress.js';
import { createBandSaw } from './bandSaw.js';
import { createLumberRack } from './lumberRack.js';
import { createTrashBin } from './trashBin.js';
import { createDisplayCabinet } from './displayCabinet.js';
import { createCeiling } from './ceiling.js';
import { createStorageCabinet } from './storageCabinet.js';
import { createWallCabinet } from './wallCabinet.js';
import { createBulletinBoard } from './bulletinBoard.js';
import { createBlackboardDetails } from './blackboardDetails.js';
import { createWallFixtures } from './wallFixtures.js';
import { createAirConditioner } from './airConditioner.js';
import { createFireExtinguisher } from './fireExtinguisher.js';
import { createWallSigns } from './wallSigns.js';
import { createFourBarModel } from './models/fourBarModel.js';
import { createGearTrainModel } from './models/gearTrainModel.js';
import { createBroomCabinet } from './broomCabinet.js';
import { createRecycleBins } from './recycleBins.js';
import { createWindowPlants } from './windowPlants.js';
import { createDeskBelongings } from './deskBelongings.js';
import { createCeilingFan } from './ceilingFan.js';
import { createViews } from './views.js';
import { createPostFX } from './postfx.js';
import { createEnvironment } from './environment.js';
import { createMenu } from './menu.js';
import { createDebugStats } from './debugStats.js';
import { batchStatic } from './util/staticBatcher.js';
import { group } from './util/geo.js';

/**
 * 建立生科教室場景。
 * @param {{renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, options?: object}} p
 * options: quality ('high'|'vr'|'vr-baked'), fans, dust, debug, leftZone (content), onSelectTeachingAid(id),
 *          exposure(預設 0.95)、hdriUrl(本地 .hdr,可選)、autoFallback(VR 掉幀時自動切到烘焙模式,預設 true)
 */
export function createClassroom({ renderer, scene, camera, options = {} }) {
  const opts = { quality: 'high', fans: true, dust: true, debug: false, exposure: 0.95, autoFallback: true, ...options };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.exposure;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFoveation?.(1);
  if (!camera.parent) scene.add(camera);

  const root = group(scene, 'classroom');
  const fog = createFog(scene);
  const lights = createLights(scene, opts.quality);
  const env = createEnvironment(renderer, scene, { hdriUrl: opts.hdriUrl });

  // ---- 建模 ----
  // 自訂場景(options.customRoom = 已載入的房間):只建中央桌、黑板、作品櫃與桌上道具,其餘外殼換成老師的房間
  let custom = opts.customRoom ?? null;
  const details = group(root, 'details');
  let fans = [];
  const board = createBlackboard(root);
  createWorkbench(root);
  const [bx, by, bz] = WORKBENCH.center;
  const toggleClamp = createToggleClamp(root, [0.72, by, -0.93]);
  const cans = createCans(root, [[0.66, by, -0.66], [0.585, by, -0.745], [0.7, by, -0.77]]);
  const displayCabinet = createDisplayCabinet(root), decorWorks = displayCabinet.userData.decor;
  if (custom) root.add(custom);
  else {
    createRoom(root); createWindows(root); createOutdoor(root); createCeiling(root);
    createTeacherDesk(root); createWallClock(root);
    createBenchClutter(root); createOtherBenches(root); createStools(root, STOOLS);
    createBenchVise(root, [bx - WORKBENCH.top.w / 2, by, bz]);
    createPegboard(root); createApronRack(root); createDrillPress(root); createBandSaw(root);
    createLumberRack(root); createTrashBin(root);
    createStorageCabinet(root); createWallCabinet(root);
    // ---- 第三版細節 ----
    // 大型物件(vr 也保留):佈告欄(含紙張)、冷氣、滅火器、機構模型 → 併入既有合併批次。
    // 小物(只在 high 顯示、不投影):details 群組,另外合併成自己的批次,切換 vr 時整組隱藏。
    createBulletinBoard(root, details);
    createAirConditioner(root);
    createFireExtinguisher(root);
    createFourBarModel(root, { pos: [-1.95, 0.85, -1.9], rot: [0, 0.75, 0] });
    createGearTrainModel(root, { pos: [-2.05, 0.85, 0.56], rot: [0, 1.79, 0] });
    createBlackboardDetails(details);
    createWallFixtures(details);
    createWallSigns(details);
    // 第二批:掃具櫃與兩個回收桶是大型物件(vr 保留);課本、筆記本、鉛筆盒、水壺、盆栽、掃把畚箕是小物
    createBroomCabinet(root, details);
    createRecycleBins(root);
    createWindowPlants(details);
    createDeskBelongings(details);
    details.traverse(o => { o.userData.small = true; });
    fans = FANS.map(p => createCeilingFan(root, p));
  }

  // ---- 掛載點 ----
  const teachingAid = new THREE.Object3D(); teachingAid.name = 'anchor:teachingAid';
  teachingAid.position.set(...WORKBENCH.mount.center);
  teachingAid.rotation.y = 0; // 本地 +Z 朝向學生(原點方向)
  teachingAid.userData = { size: WORKBENCH.mount.size, dynamic: true };
  root.add(teachingAid);
  const viewpoint = name => {
    const o = new THREE.Object3D(); o.name = `anchor:${name}Viewpoint`;
    o.position.set(...VIEWPOINTS[name].position); o.rotation.y = VIEWPOINTS[name].yaw; o.userData.dynamic = true;
    root.add(o); return o;
  };
  // 作品櫃掛載點(P4 在這裡排作品;本地 +Z 朝向教室內、原點在櫃底中央)
  const cabinet = new THREE.Object3D(); cabinet.name = 'anchor:cabinet';
  cabinet.position.set((CABINET.x0 + CABINET.x1) / 2, 0, CABINET.z - CABINET.depth / 2 - 0.005); cabinet.rotation.y = Math.PI;
  // shelves = 層板上緣高度(底板 0.1、三層層板厚 1.8 cm);top = 櫃內頂(頂板下緣)
  cabinet.userData = { dynamic: true, width: CABINET.x1 - CABINET.x0, depth: CABINET.depth, shelves: [0.1, ...CABINET.shelves.map(y => y + 0.009)], top: CABINET.h - 0.04 };
  root.add(cabinet);
  const anchors = {
    teachingAid, cabinet, toggleEgg: toggleClamp, cans,
    boardSurface: { object: board.surface, width: board.size.w, height: board.size.h },
    seatViewpoint: viewpoint('seat'), boardViewpoint: viewpoint('board'), galleryViewpoint: viewpoint('gallery'),
  };

  // ---- 陰影:只有主光投影。室內物件全部投影/受影(窗外與透明物件除外),窗框與牆會在地上留下窗格 ----
  root.traverse(o => {
    if (!o.isMesh || o.userData.customRoom) return;
    const outdoor = o.userData.outdoor, transparent = o.material?.transparent;
    o.castShadow = !outdoor && !transparent && !o.userData.small;   // 小物件不投影
    o.receiveShadow = !outdoor && !transparent;
  });

  // ---- 合併:先把動畫/掛載群組各自內部合併,再合併整間教室的靜態幾何 ----
  [toggleClamp, ...cans, ...fans.map(f => f.rotor), decorWorks].forEach(gr => batchStatic(gr, { includeDynamic: true }));
  const detailInfo = batchStatic(details, { includeDynamic: true });
  const batchInfo = batchStatic(root);
  scene.traverse(o => {
    if (o.isMesh && o.material?.vertexColors && !o.geometry.attributes.color) {
      o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count * 3).fill(1), 3));
    }
  });

  const dust = opts.dust ? createDust(scene) : null;
  const dof = createPostFX(renderer, scene, camera);
  const views = createViews({ renderer, camera, domElement: renderer.domElement, fog, dof });
  const menu = createMenu({ renderer, scene, camera, domElement: renderer.domElement });
  const stats = opts.debug ? createDebugStats(renderer) : null;
  menu.onSelect(sel => {
    if (sel.type === 'view') views.goTo(sel.view);
    else opts.onSelectTeachingAid?.(sel.id);
  });

  // ---- 黑板 API ----
  const zones = board.zones;
  const now = () => performance.now() / 1000;
  const boardApi = {
    zones: Object.keys(zones),
    setZone(name, content) { if (!zones[name]) throw new Error(`unknown zone ${name}`); return zones[name].set(content, now()); },
    clearZones(list = ['center', 'right']) { return Promise.all(list.map(n => zones[n]?.clear(now()))); },
    /** 排版量測(整合用):各分區最小字高(公尺)、是否溢出。 */
    metrics() { return Object.fromEntries(Object.entries(zones).map(([k, z]) => [k, z.metrics ?? null])); },
    /** 目前各分區的內容(整合測試用)。 */
    content(name) { return zones[name]?.anim?.next ?? zones[name]?.content ?? null; },
  };
  if (opts.leftZone) boardApi.setZone('left', opts.leftZone);

  // ---- 每幀更新 ----
  let quality = opts.quality, fansOn = opts.fans;
  /**
   * high:電腦,全部後製(GTAO + Bloom;景深 2026-12-10 拿掉)、2048 陰影。
   * vr:Quest 3,無後製、1024 即時陰影、三盞補光。
   * vr-baked:掉幀時的備案。陰影圖只算一次後凍結,等同把主光陰影烘焙成光照貼圖(每幀零陰影成本),
   *           關閉補光燈改用環境光,降低解析度。教具若需要更新陰影,呼叫 refreshShadows()。
   */
  function setQuality(q) {
    quality = q;
    details.visible = q === 'high';   // 小細節只在 high 模式顯示
    lights.setQuality(q);
    dof.setAllowed(q === 'high');
    const xr = q !== 'high';
    renderer.setPixelRatio(xr ? 1 : Math.min(window.devicePixelRatio, 2));
    dust?.setCount(q === 'high' ? 260 : q === 'vr' ? 140 : 0);
    if (dust) dust.mesh.visible = q !== 'vr-baked'; // 烘焙模式關閉微塵(省 1 個 draw call)
    renderer.shadowMap.autoUpdate = q !== 'vr-baked';
    renderer.shadowMap.needsUpdate = true;
    env.setIntensity(q === 'vr-baked' ? 0.7 : 0.55);
    if (renderer.xr.setFramebufferScaleFactor && !renderer.xr.isPresenting) renderer.xr.setFramebufferScaleFactor(q === 'high' ? 1.2 : q === 'vr' ? 1.0 : 0.85);
    renderer.xr.setFoveation?.(q === 'vr-baked' ? 1 : 0.6);
  }
  setQuality(quality);
  renderer.xr.addEventListener('sessionstart', () => { if (quality === 'high') setQuality('vr'); });
  renderer.xr.addEventListener('sessionend', () => setQuality(opts.quality));

  // VR 自動降級:連續 3 秒平均低於 66 fps 就切到 vr-baked
  const fpsWin = []; let lastFrame = 0;
  function watchFps(t) {
    if (!opts.autoFallback || !renderer.xr.isPresenting || quality !== 'vr') { fpsWin.length = 0; lastFrame = t; return; }
    const dt = t - lastFrame; lastFrame = t;
    if (dt <= 0 || dt > 0.5) return;
    fpsWin.push(dt); if (fpsWin.length > 216) fpsWin.shift();
    if (fpsWin.length === 216) {
      const fps = fpsWin.length / fpsWin.reduce((a, b) => a + b, 0);
      if (fps < 66) { console.warn(`[classroom] VR ${fps.toFixed(1)} fps < 66,切換到 vr-baked`); setQuality('vr-baked'); }
    }
  }

  const clock = new THREE.Clock();
  function update() {
    const t = now(), dt = Math.min(clock.getDelta(), 0.1);
    watchFps(t);
    views.update(t); fog.update(t); dof.update(t); menu.update(t); lights.update(t); dust?.update(t);
    if (fansOn) fans.forEach(f => (f.rotor.rotation.y += dt * 1.6));
    for (const z of Object.values(zones)) z.update(t);
  }
  renderer.info.autoReset = false;
  function render() {
    renderer.info.reset();
    if (dof.active) dof.render();
    else renderer.render(scene, camera);
    stats?.tick();
  }
  function onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setSize(w, h); dof.setSize(w, h);
  }

  return {
    anchors, board: boardApi, views: { goTo: views.goTo, onChange: views.onChange, get current() { return views.current; }, get moving() { return views.moving; }, controls: views.controls }, menu: {
      setItems: menu.setItems, setLocked: menu.setLocked, get locked() { return menu.locked; }, open: menu.open, close: menu.close, toggle: menu.toggle, get isOpen() { return menu.isOpen; }, panel: menu.panel,
      onSelect(cb) { return menu.onSelect(sel => { if (sel.type === 'teachingAid') cb(sel.id, sel.item); }); },
    },
    setQuality, get quality() { return quality; },
    /** vr-baked 模式下陰影圖是凍結的;教具移動後可呼叫一次更新。 */
    refreshShadows() { renderer.shadowMap.needsUpdate = true; },
    setExposure(v) { renderer.toneMappingExposure = v; },
    setFans(on) { fansOn = on; },
    /** 是不是自訂場景(房間外殼是老師的 GLB)。 */
    get customRoom() { return !!custom; },
    /** 自訂場景之間換房間(上課中老師換場景)。工作坊 ↔ 自訂要重新整理頁面,回傳 false。 */
    setRoom(next) {
      if (!custom || !next) return false;
      root.remove(custom);
      custom.traverse(o => { o.geometry?.dispose(); for (const m of [o.material ?? []].flat()) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose?.(); } });
      custom = next; root.add(next); renderer.shadowMap.needsUpdate = true;
      return true;
    },
    /** 作品櫃的 9 件裝飾作品(教室設定沒有選作品時顯示)。 */
    setDecorWorks(on) { decorWorks.visible = !!on; },
    update, render, onResize,
    /** 便利:啟動動畫迴圈(WebXR 相容)。 */
    start() { renderer.setAnimationLoop(() => { update(); render(); }); window.addEventListener('resize', onResize); onResize(); },
    stats, batchInfo, detailInfo,
    /** 除錯:把電腦鏡頭放到任意位置(解除視角限制)。 */
    debugSetCamera(eye, target) { views.free(eye, target); },
    dispose() {
      renderer.setAnimationLoop(null); window.removeEventListener('resize', onResize);
      views.dispose(); menu.dispose(); dof.dispose(); env.dispose(); dust?.dispose(); lights.dispose(); stats?.dispose();
      scene.remove(root); scene.remove(lights.root);
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      for (const z of Object.values(zones)) z.texture.dispose();
      scene.fog = null;
    },
  };
}
