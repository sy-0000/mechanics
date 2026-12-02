// 學生端連線(規格 v3 第 13 節):用教室代碼連線;自動重連(1s、2s、4s…最多 15s)、單機模式、心跳、進度回報。
import { decode, student, HEARTBEAT_MS, defaultState, MAX_SERVER_MESSAGE_BYTES } from './protocol.js';

/**
 * @param {object} p {code, seat, name, clientId, takeover, onState(state), onConnChange(online), onKicked(), onSeatTaken(seat), onTakenOver()}
 */
export function createSync({ code, seat = null, name = '', clientId, takeover = false, onState, onConnChange, onKicked, onSeatTaken, onTakenOver, onEnded }) {
  const state = {
    online: false,
    ws: null,
    retry: 0,
    closed: false,
    lastServer: defaultState(),
    pending: null,
  };
  let heartbeat = null;

  function url() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${location.host}/ws?code=${encodeURIComponent(code)}&role=student`;
  }

  function connect() {
    if (state.closed || !code) return;
    let ws;
    try {
      ws = new WebSocket(url());
    } catch {
      scheduleRetry();
      return;
    }
    state.ws = ws;
    ws.onopen = () => {
      state.retry = 0;
      state.online = true;
      onConnChange?.(true);
      ws.send(student.hello(clientId, seat, name, takeover));
      takeover = false;   // 只有第一次(使用者在起始頁確認過)才接手;之後的自動重連不搶別人的座號
      if (state.pending) { ws.send(state.pending); state.pending = null; } // 補送進度
      clearInterval(heartbeat);
      heartbeat = setInterval(() => {
        if (ws.readyState === 1) ws.send(student.ping());
      }, HEARTBEAT_MS);
    };
    ws.onmessage = (ev) => {
      const { ok, msg } = decode(ev.data, MAX_SERVER_MESSAGE_BYTES);
      if (!ok) return;
      if (msg.t === 'state') {
        state.lastServer = msg;
        onState?.(msg);
      } else if (msg.t === 'recenter') {
        onState?.(msg); // 轉交(app 以 t 分流)
      } else if (msg.t === 'quizProgress' || msg.t === 'myAnswer') {
        onState?.(msg);
      } else if (msg.t === 'seatTaken') {
        onSeatTaken?.(msg.seat);
      } else if (msg.t === 'takenOver') {
        state.closed = true; onTakenOver?.();   // 座號被另一台裝置接手:不再自動重連
      } else if (msg.t === 'kicked') {
        state.closed = true; onKicked?.();   // 被老師移出:不再自動重連
      }
    };
    ws.onclose = (ev) => {
      const wasClosed = state.closed;
      if (ev.code === 4004 || ev.code === 4003 || ev.code === 4005) state.closed = true;   // 教室已刪除 / 被移出 / 被接手
      state.online = false;
      if (state.closed) { if (!wasClosed && ev.code === 4004) onEnded?.(ev.code); }   // 結束了:不顯示「重新連線中」(已由 onKicked / onTakenOver 說明)
      else onConnChange?.(false);
      clearInterval(heartbeat);
      scheduleRetry();
    };
    ws.onerror = () => { try { ws.close(); } catch { /* noop */ } };
  }

  function scheduleRetry() {
    if (state.closed) return;
    const delay = Math.min(15000, 1000 * 2 ** state.retry);
    state.retry++;
    setTimeout(connect, delay);
  }

  /** 進度回報(事件時呼叫);離線就留到重連後補送 */
  function sendProgress(aid, stage, badges) {
    const msg = student.progress(aid, stage, badges);
    if (state.ws?.readyState === 1) state.ws.send(msg);
    else state.pending = msg;
  }

  function close() {
    state.closed = true;
    clearInterval(heartbeat);
    state.ws?.close();
  }

  connect();
  /** 測驗作答(離線時送不出去,選項牌不會被伺服器確認)。 */
  function sendAnswer(questionId, choice) { if (state.ws?.readyState === 1) state.ws.send(student.answer(questionId, choice)); }

  /** 使用者確認「要接手」:用 takeover 重送 hello。 */
  function takeOver() { if (state.ws?.readyState === 1) state.ws.send(student.hello(clientId, seat, name, true)); }

  return {
    sendProgress, takeOver, sendAnswer,
    close,
    get online() { return state.online; },
    get serverState() { return state.lastServer; },
  };
}
