// 教室 + 教具的整合核心:選單、教具載入 / 卸載、黑板三區(內容來自教室設定的 boardPages)、任務、老師同步、vr-baked 陰影。
import * as THREE from 'three';
import { getKit, contactShadow, FONT } from '../aids/kit.js';
import { createInteractionManager } from '../interact.js';
import { createInput } from './input.js';
import { createHaptics } from '../audio/haptics.js';
import { sfx, motorStop, applyAudioState } from '../audio/sfx.js';
import DEFAULT_CLASSROOM from '../scenes/workshop/default-classroom.json';
import { leftContent, zoneContent, pageFor, assetUrl } from './boardPages.js';
import { MISSIONS, createMissionTracker } from '../teach/missions.js';
import { normalizeView } from '../net/protocol.js';
import { createWorkLoader } from '../works/loader.js';
import { createWorksTable } from '../works/table.js';
import { createWorksCabinet } from '../works/cabinet.js';
import { addToTable, toggleOnTable } from '../works/arrange.js';
import { createQuizTable, LETTERS } from '../quiz/board3d.js';

export const AIDS = {
  wiper: { name: '雨刷', icon: '刷', load: () => import('../aids/wiper.js') },
  crusher: { name: '壓罐器', icon: '壓', load: () => import('../aids/crusher.js') },
  clock: { name: '時鐘', icon: '鐘', load: () => import('../aids/clock.js') },
  bike: { name: '腳踏車', icon: '車', load: () => import('../aids/bike.js') },
  driver: { name: '電動起子', icon: '起', load: () => import('../aids/driver.js') },
};

/** 自訂教具 id(老師上傳,docs/自訂教具規格.md)。 */
export const isCustomAid = id => /^cus_[A-Za-z0-9]{1,32}$/.test(id);

export function createApp({ renderer, scene, camera, classroom, onProgress, onAnswer, config: config0 = DEFAULT_CLASSROOM, assetBase: assetBase0 = '/files/boards/', worksBase = '/files/works/', works = new Map(), fetchWorks = async () => [], aidsBase = '/files/aids/', customAids = new Map() }) {
  // 教室設定可以在上課中更新(老師存檔 → configVersion + 1 → setConfig);works 是同一個 Map,內容就地更新
  let config = config0, assetBase = assetBase0;
  const kit = getKit();
  const interact = createInteractionManager();
  const haptics = createHaptics(renderer);
  const anchor = classroom.anchors.teachingAid;

  const G = { mode: 'free', paused: false, workIds: [], current: null, currentId: null, prevId: null, busy: false, stage: null, viewSeq: 0 };
  const missions = createMissionTracker({ onComplete: (aid, m, key) => onMission(aid, m, key) });

  // 教具互動在暫停時停用
  const input = createInput({ renderer, camera, classroom, interact, haptics, enabled: () => !G.paused });

  // ---------------- 作品:中央桌(精細版)與作品櫃(簡化版) ----------------
  const loader = createWorkLoader({ worksBase });
  const table = createWorksTable({ anchor, loader, catalog: works });
  const cabinet = createWorksCabinet({
    anchor: classroom.anchors.cabinet, loader, catalog: works,
    setDecor: on => classroom.setDecorWorks?.(on),
    // 在作品櫃前用射線點櫃子上的作品 → 出現在中央桌(最多 4 件,超過時取代最早的)
    onPick: id => { if (G.mode === 'free' && !G.quiz && classroom.views.current === 'gallery') { showWorks(addToTable(G.workIds, id)); sfx.button(); } else sfx.limit(); },
  });
  // 進教室時:先載入櫃子的簡化版,接著在背景下載展示組的精細版(規格 8.5)
  const loadCabinet = () => cabinet.show(config.cabinet ?? []).then(() => { ctx.refreshInteract(); return loader.preload((config.showcase ?? []).flat().filter(id => works.has(id)).map(id => [id, 'full'])); });
  const ready = loadCabinet();

  // ---------------- 共用 ctx(傳給每個教具) ----------------
  const ctx = {
    kit, sfx, classroom, renderer,
    isPaused: () => G.paused,
    feel: (kind, scale) => haptics.pulse(input.activeHand(), kind, scale),
    feelBoth: (kind, scale) => haptics.pulse('both', kind, scale),
    refreshInteract: () => interact.refresh([anchor, ...eggTargets(), cabinet.root]),
    missionDone: key => missions.isDone(key),
    get from() { return G.prevId; },
  };

  // ---------------- 選單 ----------------
  // 選單 = 教室設定的教具清單(順序照設定)
  // 內建教具或自訂教具(customAids:id → { title },由伺服器 / catalog 提供)
  const aidDef = id => AIDS[id] ?? (isCustomAid(id) && customAids.has(id) ? {
    name: customAids.get(id).title, icon: '自',
    load: async () => {
      const { createCustomAid, customAidUrl } = await import('../aids/custom.js');
      return { createAid: c => createCustomAid(c, { modelUrl: customAidUrl(aidsBase, id, 'model.glb'), rigUrl: customAidUrl(aidsBase, id, 'rig.json') }) };
    },
  } : null);
  let aidList = config.aids.filter(id => aidDef(id));
  // 作品櫃子選單:縮圖清單,點一下上桌 / 拿下來(最多 4 件)
  const cabinetIds = () => (config.cabinet ?? []).filter(id => works.has(id));
  const rootMenu = () => [
    ...aidList.map(id => ({ id, name: aidDef(id).name, icon: aidDef(id).icon })),
    ...(cabinetIds().length ? [{ id: '__works', name: '作品櫃', icon: '櫃', keepOpen: true }] : []),
  ];
  const worksMenu = () => [
    { id: '__back', name: '‹ 返回', icon: '‹', keepOpen: true, hideFixed: true },
    ...cabinetIds().map(id => ({ id: `work:${id}`, name: works.get(id).title, icon: loader.url(id, 'thumb'), keepOpen: true, checked: G.workIds.includes(id) })),
    { id: '__clearTable', name: '清空桌面', icon: '空', keepOpen: true },
  ];
  let menuPage = 'root';
  const setMenu = page => { menuPage = page; classroom.menu.setItems(page === 'works' ? worksMenu() : rootMenu()); };
  classroom.menu.onSelect(id => {
    if (id === '__works') return setMenu('works');
    if (id === '__back') return setMenu('root');
    if (G.mode !== 'free' || G.quiz) { sfx.limit(); return; }  // 跟隨 / 暫停 / 測驗中由老師決定桌上放什麼
    if (id === '__clearTable') { showWorks([]); return; }
    if (id.startsWith('work:')) { showWorks(toggleOnTable(G.workIds, id.slice(5))); return; }
    select(id);
  });
  setMenu('root');

  // ---------------- 彩蛋入口:教室桌邊的肘節夾鉗與鐵罐 ----------------
  // 教室設定沒有壓罐機時,夾鉗與鐵罐不當入口
  const allEggs = [classroom.anchors.toggleEgg, ...classroom.anchors.cans].filter(Boolean);
  const eggTargets = () => (aidList.includes('crusher') ? allEggs : []);
  for (const t of allEggs) {
    t.traverse(o => { if (o.isMesh) o.userData.touchable = { onTouch: () => { if (G.mode === 'free' && !G.quiz && aidList.includes('crusher') && G.currentId !== 'crusher') select('crusher'); } }; });
  }

  // ---------------- 「請看老師」木牌(暫停模式時從桌前升起) ----------------
  const pauseSign = makePauseSign();
  classroom.anchors.teachingAid.parent.add(pauseSign);
  pauseSign.position.set(0, 0.85 - 0.12, -0.6 + 0.47);

  // ---------------- 任務卡(每個教具桌面左前角) ----------------
  let card = null;
  function buildCard(id) {
    const list = MISSIONS[id] ?? [];
    const cell = kit.label(256, 40 + list.length * 46, { rough: 0.85 });
    const draw = () => cell.draw((g, w, h) => {
      g.fillStyle = '#F6F1E4'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(80,70,60,0.25)'; g.lineWidth = 2; g.strokeRect(3, 3, w - 6, h - 6);
      g.fillStyle = '#3B3631'; g.font = `26px ${FONT}`; g.textBaseline = 'middle'; g.fillText(`任務・${aidDef(id).name}`, 14, 22);
      list.forEach((m, i) => {
        const y = 62 + i * 46, done = missions.isDone(`${id}:${m.id}`);
        g.strokeStyle = '#3B3631'; g.lineWidth = 2.5; g.strokeRect(14, y - 13, 26, 26);
        if (done) { // 黃銅徽章章印
          g.fillStyle = '#B9A27A'; g.beginPath(); g.arc(27, y, 16, 0, 7); g.fill();
          g.fillStyle = '#5A4C38'; g.font = `20px ${FONT}`; g.textAlign = 'center'; g.fillText(m.badge.icon, 27, y + 1); g.textAlign = 'left';
        }
        g.fillStyle = done ? '#6E675E' : '#3B3631'; g.font = `24px ${FONT}`; g.fillText(m.name, 52, y);
      });
    });
    draw();
    const W = 0.15, H = W * cell.h / cell.w;
    const b = kit.body('missionCard');
    b.add(new THREE.PlaneGeometry(W, H), { rect: cell.rect, color: '#ffffff' });
    b.add(new THREE.BoxGeometry(W + 0.008, H + 0.008, 0.003), { color: '#B9A98C', sw: 'wood', pos: [0, 0, -0.0018] });
    const mesh = b.build({ cast: false });
    mesh.rotation.x = -Math.PI / 2 + 0.25; mesh.position.set(-0.315, 0.012, 0.31); mesh.rotation.z = 0.12;
    return { mesh, draw };
  }

  // ---------------- 教具載入 / 卸載 ----------------
  const shadow = contactShadow(0.7, 0.55);
  anchor.add(shadow);
  async function select(id, { stage } = {}) {
    if (!aidList.includes(id) || G.busy) return;
    if (G.workIds.length) { input.cancelAll(); table.clear(); G.workIds = []; if (menuPage === 'works') setMenu('works'); }
    if (G.currentId === id && G.current) {
      // 學生從選單再選一次同一個教具:回到預設步驟(例如之前被老師帶到齒輪「問題」步驟,A / B 齒輪是藏起來的)
      const want = stage ?? G.current.defaultStage ?? 0;
      if (want !== G.stage) setStage(want);
      return;
    }
    G.busy = true;
    try {
      const prev = G.currentId;
      unload();
      G.prevId = prev;
      const mod = await aidDef(id).load();
      const aid = await mod.createAid(ctx);
      aid.root.name = `aid:${id}`;
      anchor.add(aid.root);
      card = buildCard(id); aid.root.add(card.mesh);
      G.current = aid; G.currentId = id;
      missions.resetMemory(id);
      setStage(stage ?? aid.defaultStage ?? 0);
      // 老師沒有指定黑板頁時:有同 id 的頁就翻到那一頁,沒有就保留目前這頁
      if (!G.teacherPage && pageFor(config, id)) showPage(id);
      // 彩蛋:教室桌邊的三個空鐵罐「搬」到壓罐機上
      classroom.anchors.cans?.forEach(c => (c.visible = id !== 'crusher'));
      ctx.refreshInteract();
      onProgress?.();
    } finally { G.busy = false; }
  }
  function unload() {
    const aid = G.current; if (!aid) return;
    input.cancelAll();
    aid.dispose?.(); motorStop();
    anchor.remove(aid.root);
    const disposed = new Set();
    aid.root.traverse(o => {
      o.geometry?.dispose();
      for (const m of [o.material].flat().filter(Boolean)) {
        if (m === kit.material || disposed.has(m)) continue;
        disposed.add(m);
        for (const k of ['map', 'alphaMap', 'emissiveMap']) if (m[k] && !m.userData.sharedMap) m[k].dispose();
        m.dispose();
      }
    });
    kit.resetLabels();
    G.current = null; G.currentId = null; card = null;
    restoreShadowCasting();
  }
  function setStage(i) { G.stage = i; G.current?.setStage?.(i); }

  /** 中央桌改放作品(0–4 件,精細版)。會先卸載教具;空陣列 = 空桌。 */
  async function showWorks(list) {
    const want = list.filter(id => works.has(id)).slice(0, 4);
    if (G.current) { unload(); classroom.anchors.cans?.forEach(c => (c.visible = true)); }
    input.cancelAll();
    G.workIds = want;
    if (menuPage === 'works') setMenu('works');
    const shown = await table.show(want);
    if (G.workIds === want) G.workIds = shown;
    ctx.refreshInteract();
    onProgress?.();
    return shown;
  }

  // ---------------- 黑板頁 ----------------
  /** 翻到某一頁:三區各自擦掉再寫(左塊主題、中右區文字或圖片、null 留白)。回傳是否有這頁。 */
  function showPage(pageId) {
    const page = pageFor(config, pageId);
    if (!page) return false;
    if (G.pageId === pageId) return true;
    G.pageId = pageId;
    const b = classroom.board;
    b.setZone('left', leftContent(page.left));
    for (const z of ['center', 'right']) {
      const part = page[z];
      if (part?.type === 'image') {
        b.clearZones([z]);                                    // 先擦掉,圖片載好再貼上
        loadImage(part.asset).then(image => { if (G.pageId === pageId) b.setZone(z, { image }); })
          .catch(() => { if (G.pageId === pageId) b.setZone(z, { lines: [{ text: '(圖片無法載入)', chalk: 'white' }] }); });
      } else {
        const c = zoneContent(part); if (c) b.setZone(z, c); else b.clearZones([z]);
      }
    }
    return true;
  }
  const images = new Map();   // 黑板圖片快取(asset → Promise<ImageBitmap>)
  function loadImage(asset) {
    if (!images.has(asset)) {
      const url = assetUrl(assetBase, asset);
      const p = url ? fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); }).then(bl => createImageBitmap(bl))
        : Promise.reject(new Error('bad asset'));
      p.catch(() => images.delete(asset));                    // 失敗不快取,下次翻頁再試
      images.set(asset, p);
    }
    return images.get(asset);
  }

  // ---------------- 任務完成 ----------------
  const stamps = [];
  function onMission(aid, m, key) {
    sfx.stamp(); ctx.feelBoth('stamp');
    if (aid === G.currentId && card) {
      card.draw();
      // 蓋章動畫:黃銅小圓章從上方落到任務卡
      const b = kit.body('stamp'); b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 24), { color: '#B9A27A', sw: 'steel' });
      const coin = b.build({ cast: false }); card.mesh.parent.add(coin);
      coin.position.copy(card.mesh.position).add(new THREE.Vector3(-0.055, 0.12, 0.0));
      stamps.push({ coin, t: 0, y0: coin.position.y, y1: card.mesh.position.y + 0.01 });
    }
    onProgress?.();
  }

  // ---------------- vr-baked:凍結陰影 + 運動中的接觸陰影 ----------------
  let csActive = false, stillT = 0, saved = null;
  function restoreShadowCasting() {
    if (saved) { saved.forEach((v, o) => (o.castShadow = v)); saved = null; }
    if (csActive) { csActive = false; classroom.refreshShadows(); }
    shadow.visible = false; shadow.material.opacity = 0;
  }
  function updateShadows(dt) {
    if (classroom.quality !== 'vr-baked' || (!G.current && !G.workIds.length)) { if (csActive || saved) restoreShadowCasting(); return; }
    const moving = !!G.current?.moving?.() || table.moving;
    if (moving) {
      stillT = 0;
      if (!csActive) {
        csActive = true; saved = new Map();
        (G.current?.root ?? table.root).traverse(o => { if (o.isMesh) { saved.set(o, o.castShadow); o.castShadow = false; } });
        classroom.refreshShadows();                 // 凍結的陰影圖先拿掉教具的舊影子,改用接觸陰影
      }
    } else if (csActive && (stillT += dt) > 0.5) {
      restoreShadowCasting();                       // 停止超過 0.5 秒:教具陰影烘回陰影圖(只呼叫一次)
    }
    shadow.visible = csActive || shadow.material.opacity > 0.01;
    shadow.material.opacity = THREE.MathUtils.damp(shadow.material.opacity, csActive ? 0.75 : 0, 10, dt);
  }

  // ---------------- 老師同步(伺服器狀態) ----------------
  // ---------------- 測驗(規格 9):中央桌換成題目牌 + 選項牌,黑板中區題目、右區已作答人數 ----------------
  let quizTable = null, quizProgress = null;
  function quizBoard() {
    const q = G.quiz; if (!q?.question) return;
    classroom.board.setZone('center', { title: q.question.q, lines: q.question.choices.map((c, i) => ({ text: `${LETTERS[i]}  ${c}`, chalk: q.reveal && q.correct === i ? 'yellow' : 'white' })) });
    quizRight();
  }
  function quizRight() {
    const q = G.quiz; if (!q) return;
    const p = quizProgress?.questionId === q.questionId ? quizProgress : null;
    const lines = [{ text: '已作答', chalk: 'white' }, { text: p ? `${p.answered} / ${p.total}` : '…', chalk: 'white' }];
    if (q.reveal) lines.unshift({ text: `答案:${LETTERS[q.correct]}`, chalk: 'yellow' });
    classroom.board.setZone('right', { lines });
  }
  function enterQuiz(q) {
    const first = !G.quiz, newQuestion = !G.quiz || G.quiz.questionId !== q.questionId || G.quiz.reveal !== q.reveal;
    if (first) {
      if (G.current) { unload(); classroom.anchors.cans?.forEach(c => (c.visible = true)); }
      if (G.workIds.length) { input.cancelAll(); table.clear(); G.workIds = []; }
      quizTable = createQuizTable({ onAnswer: (qid, choice) => { sfx.button(); onAnswer?.(qid, choice); } });
      anchor.add(quizTable.root);
    }
    G.quiz = q;
    quizTable.set(q);
    if (newQuestion) quizBoard();
    classroom.menu.setLocked?.(true);
    ctx.refreshInteract();
  }
  function exitQuiz() {
    if (!G.quiz) return;
    input.cancelAll();
    anchor.remove(quizTable.root); quizTable.dispose(); quizTable = null;
    G.quiz = null; quizProgress = null;
    const cur = G.pageId; G.pageId = null;                 // 黑板回到原本的頁
    showPage([G.teacherPage, cur, config.boardPages[0].id].find(id => id && pageFor(config, id)));
    classroom.menu.setLocked?.(G.mode !== 'free');
    ctx.refreshInteract();
  }

  function applyServerState(s) {
    if (s.t === 'recenter') { classroom.views.goTo(classroom.views.current); return; }
    if (s.t === 'quizProgress') { quizProgress = s; if (G.quiz) quizRight(); return; }
    if (s.t === 'myAnswer') { quizTable?.mark(s.questionId, s.choice); return; }
    if (s.t && s.t !== 'state') return;
    G.mode = s.mode ?? 'free';
    G.paused = G.mode === 'pause';
    classroom.menu.setLocked?.(G.mode !== 'free' || !!G.quiz);   // 跟隨 / 暫停 / 測驗中:選單的教具變灰
    pauseSign.userData.raise(G.paused);
    if (G.paused) { input.cancelAll(); }
    applyAudioState(s.volume ?? 0.8, !!s.muted);
    // 黑板頁:老師切頁時全員同步(自由模式也一樣,學生不能自己翻頁);老師指定後,換教具不再自動翻頁
    if (s.boardPage !== undefined) {
      G.teacherPage = s.boardPage && pageFor(config, s.boardPage) ? s.boardPage : null;
      if (G.teacherPage) showPage(G.teacherPage);
    }
    // 測驗:不論模式,老師開始測驗就全班進入(規格 6.1:只有老師能切換)
    if (s.table?.kind === 'quiz' && s.quiz?.question) enterQuiz(s.quiz);
    else if (G.quiz) exitQuiz();
    if (G.mode !== 'free' && s.table && s.table.kind !== 'quiz') {
      // 規格 13.1 的中央桌狀態(P5 起由伺服器送)
      const t = s.table;
      if (t.kind !== 'works') G.wantWorks = null;
      if (t.kind === 'works') {
        const l = (t.works ?? []).slice(0, 4), key = l.join(), missing = l.filter(id => !works.has(id));
        G.wantWorks = key;
        if (!missing.length) { if (key !== G.workIds.join()) showWorks(l); }
        // 老師從作品庫直接放上桌(不在作品櫃 / 展示組):先補抓名牌資料
        else fetchWorks(missing).then(list => { for (const w of list) works.set(w.id, w); if (G.wantWorks === key) showWorks(l); });
      }
      else if (t.kind === 'aid' && t.aid && t.aid !== G.currentId) select(t.aid, { stage: t.stage });
      else if (t.kind === 'empty' && (G.current || G.workIds.length)) { if (G.current) { unload(); classroom.board.clearZones(['center', 'right']); G.pageId = null; } showWorks([]); }
      if (t.kind === 'aid' && t.aid === G.currentId && t.stage !== undefined && t.stage !== G.stage) setStage(t.stage);
    }
    if (s.viewSeq !== undefined && s.viewSeq !== G.viewSeq) {
      const view = normalizeView(s.viewpoint ?? s.view);
      const first = G.viewSeq === 0 && view === 'seat';
      G.viewSeq = s.viewSeq;
      if (!first && view) classroom.views.goTo(view);
    }
  }

  // ---------------- 上課中更新教室設定(規格 13.1 configVersion) ----------------
  /** 套用新的教室設定:選單、黑板、作品櫃、作品資料。不重新載入頁面(VR 不會被踢出)。 */
  function setConfig({ config: next, works: nextWorks, assetBase: nextAssets, customAids: nextCustom }) {
    config = next;
    if (nextCustom) { customAids.clear(); for (const [k, v] of nextCustom) customAids.set(k, v); }
    if (nextAssets) assetBase = nextAssets;
    if (nextWorks) { works.clear(); for (const [k, v] of nextWorks) works.set(k, v); }
    aidList = config.aids.filter(id => aidDef(id));
    // 目前的教具不在新清單 → 卸載;桌上作品只留還有資料的
    if (G.currentId && !aidList.includes(G.currentId)) { unload(); G.pageId = null; classroom.board.clearZones(['center', 'right']); }
    if (G.workIds.some(id => !works.has(id))) showWorks(G.workIds.filter(id => works.has(id)));
    setMenu(menuPage);
    // 黑板:老師指定的頁 → 目前的頁 → 目前教具的同名頁 → 第一頁(都重畫一次,內容可能改了)
    if (G.teacherPage && !pageFor(config, G.teacherPage)) G.teacherPage = null;
    const cur = G.pageId;
    G.pageId = null;
    showPage([G.teacherPage, cur, G.currentId, config.boardPages[0].id].find(id => id && pageFor(config, id)));
    ctx.refreshInteract();
    return loadCabinet();
  }

  // ---------------- 每幀 ----------------
  function update(dt, now) {
    input.update(now);
    pauseSign.userData.update(dt);
    if (!G.paused) table.update(dt);
    quizTable?.update(dt);
    if (G.current) {
      if (!G.paused) G.current.update(dt);
      missions.feed(G.currentId, G.current.snapshot?.(), dt);
    }
    for (let i = stamps.length - 1; i >= 0; i--) {
      const s = stamps[i]; s.t += dt * 2.5;
      const k = Math.min(1, s.t);
      s.coin.position.y = s.y0 + (s.y1 - s.y0) * (k * k);
      if (s.t > 1.6) { s.coin.parent?.remove(s.coin); s.coin.geometry.dispose(); stamps.splice(i, 1); }
    }
    updateShadows(dt);
  }

  return {
    select, unload: () => { unload(); G.pageId = null; classroom.board.clearZones(['center', 'right']); }, setStage, showPage, showWorks, setConfig, get quizTable() { return quizTable; }, get config() { return config; }, get aids() { return aidList; }, table, cabinet, loader, ready, update, applyServerState, interact, input, kit, missions,
    get state() { return G; },
    get current() { return G.current; },
    badges: () => missions.list(),
  };
}

/** 「請看老師」木牌:暫停模式時從桌前緣升起(場景內物件,不是彈窗,不閃爍)。 */
function makePauseSign() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  const draw = () => {
    g.fillStyle = '#C9B08E'; g.fillRect(0, 0, 512, 160);
    g.fillStyle = 'rgba(90,70,50,0.12)'; for (let y = 0; y < 160; y += 7) g.fillRect(0, y, 512, 2);
    g.fillStyle = '#3B3631'; g.font = `84px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('請看老師', 256, 84);
  };
  draw(); document.fonts?.ready?.then(() => { draw(); tex.needsUpdate = true; });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.094, 0.012), [
    ...Array(4).fill(new THREE.MeshStandardMaterial({ color: '#B39A78', roughness: 0.8 })),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: '#B39A78', roughness: 0.8 })]);
  m.name = 'pauseSign'; m.visible = false; m.castShadow = true;
  let up = 0, target = 0;
  const base = () => m.userData.baseY ?? (m.userData.baseY = m.position.y);
  m.userData.raise = on => { target = on ? 1 : 0; base(); };
  m.userData.update = dt => {
    up = THREE.MathUtils.damp(up, target, 4, dt);
    m.visible = up > 0.01;
    m.position.y = base() + up * 0.2;
  };
  return m;
}
