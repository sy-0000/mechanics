// 所有任務判定門檻集中在這裡,方便之後調整(整合提示詞第 3 節「共通規則」)。
// 長度單位:公分;角度:度;時間:秒。

export const THRESHOLDS = Object.freeze({
  wiper: {
    // 四根桿的旋鈕範圍(每格 1 cm)
    ranges: { d: [8, 20], a: [3, 12], b: [8, 24], c: [5, 20] },
    // 預設尺寸搜尋條件:曲柄搖桿、擺動角 80°–90°、最小傳動角 ≥ 35°
    swingMin: 80, swingMax: 90, muMin: 35,
    fallback: { d: 18, a: 7, b: 17, c: 10 },
    clean: 1,                   // 「整面玻璃擦乾淨」:所有水滴都擦掉

  },
  crusher: {
    crushBeta: 6,               // 連桿角 β ≤ 6° 才壓得扁
    lever: 2.5,                 // 握把槓桿比(握把長 ÷ 連桿長)
    gameSeconds: 30,            // 計時挑戰秒數
    gameGoal: 6,                // 「壓罐高手」:30 秒內壓扁 6 個
    beta0: 38, betaLock: -3,    // 握把全開 / 越過中心後的止擋角
  },
  bike: {
    front: [34, 50], rear: [14, 21, 28],
    climbMaxRatio: 1.3,         // 爬坡模式:齒數比 ≤ 1.3 踏板才轉得動
    circumference: 2.1,         // 輪子周長(m,教材數字)
    pedalRevs: 1,               // 踏滿一圈才算
    autoRpm: 60,                // 「自動踩」按鈕:踏板轉速(每秒一圈)
  },
  clock: {
    motorRpm: 12,               // 中央驅動齒輪(馬達)轉速
    hourTurns: 1,               // 「鐘錶匠」:時針齒輪轉滿一圈
  },
  driver: {
    motorRpm: 1200, stages: [[10, 50], [12, 48]],
    screwLens: [0.02, 0.03, 0.04],  // 三種螺絲長度(m),隨機出現
    screwSpeed: 0.026,          // 鎖入 / 退出速度(m/s,畫面示意)
    gameSeconds: 30, gameGoal: 6,   // 「減速機」徽章:30 秒鎖好 6 顆
  },
});
