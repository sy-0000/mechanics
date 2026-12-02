-- 第三版資料表(規格 v3 第 11 節),外加管理員 session 與限流兩張輔助表。
-- works.classroom_id 可為 NULL、加 is_default:作品屬於教室,另有全站預設作品(使用者 P6 前的決定;尚未部署,直接改初始 migration)。
CREATE TABLE teachers (
  id TEXT PRIMARY KEY,               -- tch_xxxxxx
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,             -- PBKDF2-SHA256, 100k 次, 每人獨立 salt
  pw_salt TEXT NOT NULL,
  disabled INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE invites (
  code TEXT PRIMARY KEY,             -- 8 碼
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  used_by TEXT REFERENCES teachers(id),
  used_at INTEGER
);
CREATE TABLE auth_sessions (
  token_hash TEXT PRIMARY KEY,       -- 只存雜湊
  teacher_id TEXT NOT NULL REFERENCES teachers(id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_sessions_teacher ON auth_sessions(teacher_id);
CREATE TABLE classrooms (
  id TEXT PRIMARY KEY,               -- cls_xxxxxx
  teacher_id TEXT NOT NULL REFERENCES teachers(id),
  code TEXT UNIQUE NOT NULL,         -- 6 碼教室代碼(不含 0 O 1 I L)
  scene TEXT NOT NULL,
  title TEXT NOT NULL,
  config TEXT NOT NULL,              -- classroom.json
  config_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX classrooms_teacher ON classrooms(teacher_id);
CREATE TABLE works (
  id TEXT PRIMARY KEY,               -- wrk_xxxxxx
  classroom_id TEXT REFERENCES classrooms(id),  -- 上傳時的教室(決定誰核准、哪間教室能用);NULL = 管理員上傳的預設作品
  is_default INTEGER NOT NULL DEFAULT 0,         -- 1 = 預設作品(所有教室都能用,不顯示作者)
  seat INTEGER NOT NULL,
  author_name TEXT,
  title TEXT NOT NULL,
  status TEXT NOT NULL,              -- pending | approved | rejected | hidden
  reject_reason TEXT,
  tris INTEGER NOT NULL,
  bytes_full INTEGER NOT NULL,
  bytes_lod INTEGER NOT NULL,
  bbox TEXT NOT NULL,                -- [x,y,z] 公尺
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  expires_at INTEGER NOT NULL,
  keep_until INTEGER                 -- 學期審查後延長
);
CREATE INDEX works_status ON works(status);
CREATE INDEX works_classroom ON works(classroom_id);
CREATE INDEX works_default ON works(is_default);
CREATE TABLE board_assets (
  id TEXT PRIMARY KEY,               -- brd_xxxxxx
  classroom_id TEXT NOT NULL REFERENCES classrooms(id),
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE quiz_runs (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL REFERENCES classrooms(id),
  started_at INTEGER NOT NULL,
  questions TEXT NOT NULL,           -- 當下題目快照(老師之後改題目不影響紀錄)
  ended_at INTEGER,                  -- 結束測驗的時間(P8 加;NULL = 還在進行或中斷)
  names TEXT                         -- 座號 → 名字的快照(P8 加;沒有名冊時學生自己填的名字也留得住)
);
CREATE INDEX quiz_runs_classroom ON quiz_runs(classroom_id);
CREATE TABLE quiz_answers (
  run_id TEXT NOT NULL REFERENCES quiz_runs(id),
  seat INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  choice INTEGER NOT NULL,
  answered_at INTEGER NOT NULL,
  PRIMARY KEY (run_id, seat, question_id)
);

-- 輔助:管理員 session(管理員不是老師,不能放進 auth_sessions 的外鍵)
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
-- 輔助:固定視窗限流(登入失敗每 IP 每分鐘 10 次、上傳每教室代碼每分鐘 10 次)
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,              -- 例:login:<ip>、upload:<code>
  window_start INTEGER NOT NULL,     -- 毫秒,整分鐘
  count INTEGER NOT NULL
);
