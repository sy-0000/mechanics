// 時鐘(示意)輪系:中央驅動齒輪帶動三個 120° 分布的齒輪(秒、分、時),各自和中央齒輪外嚙合。純數學。
// 齒數是教學用的示意比例(不是真實時鐘的 60:1、12:1):小齒輪轉得快,大齒輪轉得慢。

import { centerDistance } from './gears.js';

export const CLOCK_M = 2.5;                         // 模數 mm
export const CLOCK_TEETH = Object.freeze({ center: 30, second: 10, minute: 30, hour: 60 });
/** 三個從動齒輪在中央齒輪周圍的方向(度,由 +X 逆時針量):秒在上、時在左下、分在右下,間隔 120°。 */
export const CLOCK_DIRS = Object.freeze({ second: 90, hour: 210, minute: 330 });

/** 從動輪轉速(外嚙合反向):ω_out = −ω_center × z_center / z_out */
export function satelliteSpeed(omegaCenter, zCenter, zOut) { return -omegaCenter * zCenter / zOut; }

/** 中央齒輪轉速 rpm → 四個齒輪的轉速 rpm(正 = 逆時針) */
export function clockSpeeds(rpmCenter, teeth = CLOCK_TEETH) {
  const out = { center: rpmCenter };
  for (const k of ['second', 'minute', 'hour']) out[k] = satelliteSpeed(rpmCenter, teeth.center, teeth[k]);
  return out;
}

/** 各從動輪軸心到中央軸的距離(mm) */
export function clockDistances(m = CLOCK_M, teeth = CLOCK_TEETH) {
  const out = {};
  for (const k of ['second', 'minute', 'hour']) out[k] = centerDistance(m, teeth.center, teeth[k]);
  return out;
}
