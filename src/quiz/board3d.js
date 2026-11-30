// 測驗的中央桌(規格 v3 第 6.1、9 節):後方一張題目牌 + 前方 2–4 塊選項牌(A/B/C/D)。
// 學生用射線(或滑鼠)點選項牌作答:選中的牌子壓下並變色;作答關閉前可以改。
// 公布答案:正確的牌子穩定亮起(不閃爍);自己選的牌子畫上 ✓ 或 ✗。
import * as THREE from 'three';
import { loadChalkFont } from '../scenes/workshop/chalkWriter.js';

const FONT = `"ChalkTC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
export const LETTERS = ['A', 'B', 'C', 'D'];
// 測驗 UI 用色(教室物件,避開教具四個語意色)
const C = { card: '#F4EEDF', ink: '#3B3631', plate: '#EFE6D2', selected: '#BFD6EA', side: '#9C8467', glow: '#F2CF7A', right: '#3F7FB0', wrong: '#B5483E' };

/** 中文逐字換行;回傳行陣列(最多 maxLines 行,超過的最後一行加「…」)。 */
export function wrapText(g, text, maxW, maxLines) {
  const lines = []; let cur = '';
  for (const ch of String(text)) {
    if (g.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…'; }
  return lines;
}

function canvasTex(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { c, g: c.getContext('2d'), t };
}

/**
 * 建立測驗桌。onAnswer(choice) 由 app 接到同步。回傳 { root, set(quiz), mark(choice), update(dt), dispose() }。
 * quiz = 伺服器的 state.quiz:{ questionId, index, count, open, reveal, question:{ q, choices }, correct }。
 */
export function createQuizTable({ onAnswer }) {
  const root = new THREE.Group(); root.name = 'quizTable';
  // ---- 題目牌:木框立牌 ----
  const qc = canvasTex(1024, 360);
  const card = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.253), new THREE.MeshStandardMaterial({ map: qc.t, roughness: 0.85 }));
  card.position.set(0, 0.17, -0.27); card.rotation.x = -0.18; root.add(card);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.28, 0.018), new THREE.MeshStandardMaterial({ color: C.side, roughness: 0.8 }));
  frame.position.copy(card.position).add(new THREE.Vector3(0, 0, -0.011)); frame.rotation.x = card.rotation.x; frame.castShadow = true; root.add(frame);
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.12), frame.material); leg.position.set(0, 0.025, -0.25); root.add(leg);

  let quiz = null, plates = [], mine = null;
  function drawCard() {
    const { g, c, t } = qc, q = quiz?.question;
    g.fillStyle = C.card; g.fillRect(0, 0, c.width, c.height);
    if (!q) { t.needsUpdate = true; return; }
    g.fillStyle = '#7A6E60'; g.font = `40px ${FONT}`; g.textBaseline = 'top';
    g.fillText(`第 ${quiz.index + 1} / ${quiz.count} 題${quiz.reveal ? '  ・ 公布答案' : quiz.open ? '' : '  ・ 停止作答'}`, 40, 28);
    g.fillStyle = C.ink;
    let size = 72; g.font = `${size}px ${FONT}`;
    let lines = wrapText(g, q.q, c.width - 80, 3);
    while (lines.length > 2 && size > 52) { size -= 6; g.font = `${size}px ${FONT}`; lines = wrapText(g, q.q, c.width - 80, 3); }
    lines.forEach((l, i) => g.fillText(l, 40, 100 + i * size * 1.2));
    t.needsUpdate = true;
  }

  function buildPlates() {
    for (const p of plates) { root.remove(p.group); p.dispose(); }
    plates = [];
    const n = quiz.question.choices.length, span = 0.78, w = Math.min(0.18, span / n - 0.02);
    quiz.question.choices.forEach((text, i) => {
      const tex = canvasTex(512, 384);
      const top = new THREE.MeshStandardMaterial({ map: tex.t, roughness: 0.75, emissive: new THREE.Color(C.glow), emissiveIntensity: 0 });
      const side = new THREE.MeshStandardMaterial({ color: C.side, roughness: 0.8 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, 0.024, w * 0.75), [side, side, top, side, side, side]);
      box.castShadow = true; box.receiveShadow = true; box.name = `quizOption:${LETTERS[i]}`;
      const group = new THREE.Group();
      group.position.set(-span / 2 + (span / n) * (i + 0.5), 0.012, 0.16); group.rotation.x = 0.0;
      group.add(box); root.add(group);
      box.userData.touchable = { onTouch: () => choose(i), noPoke: false };
      const p = { i, group, box, top, tex, text, y: 0, dispose: () => { box.geometry.dispose(); top.dispose(); side.dispose(); tex.t.dispose(); } };
      plates.push(p);
    });
    drawPlates();
  }
  function drawPlates() {
    for (const p of plates) {
      const { g, c, t } = p.tex, sel = mine === p.i, correct = quiz.reveal && quiz.correct === p.i;
      g.fillStyle = sel ? C.selected : C.plate; g.fillRect(0, 0, c.width, c.height);
      g.strokeStyle = 'rgba(90,76,56,0.4)'; g.lineWidth = 8; g.strokeRect(8, 8, c.width - 16, c.height - 16);
      g.fillStyle = C.ink; g.textBaseline = 'middle'; g.textAlign = 'center';
      g.font = `bold 150px ${FONT}`; g.fillText(LETTERS[p.i], c.width / 2, 120);
      g.font = `56px ${FONT}`;
      wrapText(g, p.text, c.width - 60, 2).forEach((l, k, arr) => g.fillText(l, c.width / 2, 268 + (k - (arr.length - 1) / 2) * 64));
      if (quiz.reveal && sel) {     // 自己的牌子:✓ 或 ✗(右上角)
        g.lineWidth = 22; g.lineCap = 'round'; g.strokeStyle = correct ? C.right : C.wrong; g.beginPath();
        const x = c.width - 92, y = 80;
        if (correct) { g.moveTo(x - 46, y); g.lineTo(x - 12, y + 36); g.lineTo(x + 46, y - 36); } else { g.moveTo(x - 38, y - 38); g.lineTo(x + 38, y + 38); g.moveTo(x + 38, y - 38); g.lineTo(x - 38, y + 38); }
        g.stroke();
      }
      g.textAlign = 'left';
      t.needsUpdate = true;
      p.top.emissiveIntensity = correct ? 0.45 : 0;          // 正確答案穩定亮起
    }
  }
  function choose(i) {
    if (!quiz?.open) return;
    mine = i; drawPlates();
    onAnswer?.(quiz.questionId, i);
  }

  const draw = () => { drawCard(); if (quiz) drawPlates(); };
  loadChalkFont().then(draw).catch(() => {});
  return {
    root,
    /** 套用伺服器的測驗狀態;換題時重建選項牌、清掉自己的答案。 */
    set(q) {
      const newQ = !quiz || q.questionId !== quiz.questionId || q.runId !== quiz.runId;
      quiz = q;
      if (newQ) { mine = null; buildPlates(); }
      draw();
    },
    /** 伺服器確認(或重連後恢復)自己的答案。 */
    mark(questionId, choice) { if (quiz && questionId === quiz.questionId) { mine = choice; drawPlates(); } },
    get mine() { return mine; },
    update(dt) {   // 選中的牌子壓下 8 mm
      for (const p of plates) { const want = mine === p.i ? -0.008 : 0; p.y = THREE.MathUtils.damp(p.y, want, 14, dt); p.box.position.y = p.y; }
    },
    dispose() { for (const p of plates) p.dispose(); card.geometry.dispose(); card.material.dispose(); qc.t.dispose(); frame.geometry.dispose(); frame.material.dispose(); leg.geometry.dispose(); },
  };
}
