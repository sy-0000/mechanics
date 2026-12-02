# 規格 v3:多老師 VR 教室(場景模板 + 教室設定 + 作品櫃 + 測驗)

本檔是第三版的需求來源。第一版規格(卡通風、單一底座)保存在 `archive/v1/AGENT.md`;第二版(寫實教室 + 七個教具)的實作決策在 `docs/decisions.md`。

---

## 0. 已定案事項

| 項目 | 決定 |
| --- | --- |
| 空間 | 每位學生各自一個空間(本機渲染),看不到其他學生,不做人物 |
| 場景 | 最多 5 個場景模板;目前只有「工作坊」一個,之後加入另外兩個 |
| 規模(最糟情況) | 20 位老師 × 每位 20 位學生 = 400 位學生;作品上限 1,200 件 |
| 老師登入 | 邀請碼註冊 + 密碼登入 |
| 學生身分 | 教室代碼 + 座號(加名字),不需帳號;裝置記住身分 |
| 中央桌 | 三種模式:看教具、看作品(最多 4 件)、測驗(選擇題) |
| 作品 | 學生在網頁上傳 GLB,老師核准後才公開;**屬於上傳時的教室,同一位老師的教室可以互相展示,其他老師看不到**;另有全站共用的「預設作品」(管理員提供,每間教室都能用);保留一年,每學期由管理員篩選 |
| 作品顯示 | 平常在作品櫃顯示簡化版(裝飾);拿到中央桌才顯示精細版 |
| 黑板 | 左塊固定為「主題」;中間、右側由老師自由放文字或圖片 |
| 拿掉 | 進階數學(藍圖模式)、黑板即時數值、國中版 / 高中版分區 |
| 輸入 | 手把射線為主;手勢保留作備用(捏合 = 按下,同樣用射線) |
| 選單 | 左手 Y 鍵;手勢時左手掌心朝上碰小圓鈕 |
| 測驗 | 記座號、可匯出、不計時 |
| 平台 | 繼續用 Cloudflare:Worker + Durable Object + D1 + R2 |

---

## 1. 名詞

| 名詞 | 意思 | 存在哪裡 |
| --- | --- | --- |
| **場景模板 scene** | 一個 3D 空間:房間、中央桌、黑板、作品櫃、站位。由開發者寫程式 | `src/scenes/<id>/`(程式碼) |
| **教室 classroom** | 某位老師的一份設定:用哪個場景、哪些教具、黑板頁、測驗、櫃子上的作品。有固定的**教室代碼** | D1 |
| **上課狀態 live state** | 教室正在上課時的即時狀態(模式、中央桌、黑板頁、測驗進度) | 每間教室一個 Durable Object |
| **作品 work** | 學生上傳的 3D 模型,屬於上傳時的教室;「預設作品」全站共用 | D1(資料)+ R2(檔案) |
| **教具 aid** | 會動的教學模型。內建七個(`src/aids/`);老師自訂教具為第二階段 | 程式碼 / 之後 R2 |

同一個場景可以同時被多間教室使用。兩位老師同時上課 = 兩間教室 = 兩個 Durable Object,互不干擾。

---

## 2. 角色與權限

| 角色 | 怎麼進來 | 能做什麼 |
| --- | --- | --- |
| 管理員(專案擁有者) | 密碼(Worker secret `ADMIN_PASSWORD`) | 產生邀請碼、停用老師、作品保留審查、管理預設作品、看全站用量 |
| 老師 | 邀請碼註冊一次,之後帳號 + 密碼 | 建立 / 編輯自己的教室(每位最多 10 間)、核准作品、上課控場、看測驗結果 |
| 學生 | 教室代碼 + 座號 | 進教室、上傳作品(每人最多 3 件)、作答 |

- 邀請碼一次性,8 碼,管理員在 `/admin` 產生,可設到期日。
- 作品核准:只有「上傳時所用教室」的老師能核准、退回或下架;核准後**同一位老師的所有教室**都能放進作品櫃 / 展示組(別班作品的名牌加上班級名稱),其他老師看不到。退回、下架或刪除時,自動從這位老師所有教室的設定中拿掉。
- 預設作品:由管理員在 `/admin` 上傳,或把已核准的作品設為預設(作者名字不顯示,只顯示作品名稱);所有教室都能選用。
- 老師只能編輯自己的教室;其他老師的教室看不到。

---

## 3. 系統架構

```
瀏覽器 (Quest / 電腦 / 手機)
   │
   ▼
Cloudflare Worker  ─┬─ 靜態網頁 (dist/)
                    ├─ /api/*   REST(D1、R2)
                    └─ /ws      → Durable Object「ClassroomLive」(每間教室一個)
D1  : 老師、教室、作品、測驗作答……
R2  : 作品 GLB、縮圖、黑板圖片
```

### 3.1 網址

| 路徑 | 用途 | 使用者 |
| --- | --- | --- |
| `/` | 學生入口:輸入教室代碼、選座號、進入 VR | 學生 |
| `/upload` | 上傳作品 | 學生(電腦或手機) |
| `/teacher` | 老師頁:登入、教室設定、上課控場、核准、測驗結果 | 老師 |
| `/admin` | 管理頁 | 管理員 |
| `/api/*` | REST API(第 12 節) | |
| `/ws?code=XXXXXX&role=student\|teacher` | 即時同步 | |

### 3.2 免費額度對照(最糟情況)

| 服務 | 用量估計 | 免費額度 |
| --- | --- | --- |
| R2 儲存 | 1,200 件 × ≤ 5.4 MB ≈ ≤ 6.5 GB(平均約 3 GB) | 10 GB |
| R2 下載 | 不收流量費 | — |
| D1 | < 50 MB | 5 GB |
| Worker 請求 | 遠低於每日 10 萬 | 10 萬 / 日 |
| Durable Object | 同時最多約 20 間教室 | 足夠 |

真正的瓶頸是**學校 Wi-Fi**,規格因此限制作品大小並預先下載(第 8.5 節)。

---

## 4. 場景模板

每個場景是 `src/scenes/<id>/` 底下的一個模組,對外只暴露 manifest 與錨點,教室設定只透過這些錨點放東西。

```js
// src/scenes/workshop/index.js
export const manifest = {
  id: 'workshop',
  name: '生活科技工作坊',
  viewpoints: ['seat', 'board', 'gallery'],          // 站位
  board: { zones: ['left', 'center', 'right'] },      // 黑板三區
  table: { maxWorks: 4 },                             // 中央桌
  cabinet: { maxWorks: 12 },                          // 作品櫃
  features: ['aids', 'works', 'quiz'],                // 這個場景支援的互動
};
export async function createScene({ renderer, scene, camera }) {
  // 回傳 { anchors: { table, board, cabinet }, views, menu, board, update(dt), dispose() }
}
```

- 現在的 `src/scene/classroom/` 搬成 `src/scenes/workshop/`,行為不變。
- 不同場景可以有不同的 `features`;學生頁與老師頁依 `features` 顯示可用功能。
- 場景清單寫在 `src/scenes/registry.js`(最多 5 個)。

### 4.1 工作坊的站位

| 站位 | 位置 | 用途 |
| --- | --- | --- |
| `seat` 座位 | 現在的 bench(0, 0, 0) | 中央桌前,主要站位 |
| `board` 黑板前 | 現在的 board(0, 0, −1.76) | 看黑板 |
| `gallery` 作品櫃前 | 後牆作品櫃前約 1.2 m,面向 +Z | 自由時間看櫃子 |

切換站位沿用 `views.goTo()`(淡出淡入傳送,不移動鏡頭)。

---

## 5. 教室設定 `classroom.json`

老師在 `/teacher` 用表單編輯,存進 D1 的 `classrooms.config`(JSON)。也可以匯出 / 匯入這個檔案。

```json
{
  "schema": 3,
  "scene": "workshop",
  "title": "四連桿與雨刷",
  "aids": ["wiper", "engine", "gears"],
  "boardPages": [
    {
      "id": "p1",
      "left":   { "title": "今天的主題:四連桿", "points": ["什麼是機構", "曲柄搖桿", "葛氏定理"] },
      "center": { "type": "text",  "lines": ["最短 + 最長 ≤ 另外兩根", "→ 有一根可以轉整圈"] },
      "right":  { "type": "image", "asset": "brd_9f2c1a" }
    }
  ],
  "cabinet": ["wrk_12", "wrk_40", "wrk_7"],
  "showcase": [["wrk_12", "wrk_40"], ["wrk_7"]],
  "quiz": [
    { "id": "q1", "q": "雨刷是哪一種四連桿?", "choices": ["雙曲柄", "曲柄搖桿", "雙搖桿", "變點"], "answer": 1 }
  ],
  "roster": [{ "seat": 1, "name": "王小明" }, { "seat": 2, "name": "" }]
}
```

### 5.1 欄位規則

| 欄位 | 規則 |
| --- | --- |
| `scene` | 必須在 registry 中 |
| `aids` | 內建教具 id(`wiper engine gears bike clock driver crusher`),最多 10 個;順序 = 選單順序 |
| `boardPages` | 1–20 頁;每頁 `left` 必填 |
| `left` | `title` ≤ 20 字;`points` 0–5 條,每條 ≤ 24 字 |
| `center` / `right` | `{type:'text', lines:[…]}`(≤ 8 行,每行 ≤ 40 字,支援上下標、分數標記)或 `{type:'image', asset}` 或 `null` |
| `cabinet` | 作品櫃上的作品(已核准),最多 12 件 |
| `showcase` | 預先排好的展示組,每組 1–4 件,最多 10 組;也作為預先下載清單 |
| `quiz` | 最多 30 題;每題 2–4 個選項,`answer` 是索引 |
| `roster` | 座號名單(選填),1–60 號 |

- 伺服器端用同一份驗證函式(`src/net/classroomSchema.js`,Worker 與前端共用)檢查。
- 「預設教室」= `src/scenes/workshop/default-classroom.json`:七個教具、每個教具一頁黑板(由現在 `boardContent.js` 的中區內容轉成,去掉即時數值),櫃子放程式產生的 9 件裝飾作品。老師建立新教室時複製這份。

---

## 6. 中央桌與互動

### 6.1 三種模式

| 模式 | 桌上顯示 | 誰能切換 |
| --- | --- | --- |
| `aid` 看教具 | 一個教具,可用射線按按鈕、拖曳曲柄 | 跟隨模式:老師;自由模式:學生從選單選 |
| `works` 看作品 | 1–4 件作品的精細版,前方各一塊名牌 | 跟隨模式:老師從櫃子 / 展示組選;自由模式:學生從櫃子選 |
| `quiz` 測驗 | 題目牌 + A/B/C/D 四塊選項牌 | 只有老師 |
| `empty` | 空桌 | 老師 |

### 6.2 作品在桌上的排列

- 掛載區 0.8 × 0.8 m;依件數自動排列:1 件置中;2 件左右;3 件三角;4 件 2 × 2。
- 每件依包圍盒等比縮放到格位內(1 件:0.55 m;2–4 件:0.32 m),底部貼齊桌面。
- 名牌:作品名稱(≤ 16 字)+ 作者(座號 + 名字,或只有座號),canvas 貼圖,放在作品前方。
- 學生可以用射線拖曳作品,讓它繞垂直軸旋轉(轉盤);放手後慢慢停下。

### 6.3 輸入

- **手把**:每支手把一條射線;扳機 = 點選 / 拖曳。近距離抓取保留。
- **手勢**:用 WebXR 的 `targetRaySpace` 射線,捏合 = 扳機;食指尖碰按鈕保留。
- **電腦**:滑鼠點選 / 拖曳(沿用現在的 `input.js`)。
- 射線碰到可互動物件時,物件輕微提亮(不閃爍)。

### 6.4 選單(左手 Y 鍵 / 掌心圓鈕 / 電腦按 Y)

| 項目 | 自由模式 | 跟隨 / 暫停模式 |
| --- | --- | --- |
| 教具(教室設定中的清單) | 可選 | 無效(提示音) |
| 作品櫃(縮圖清單,最多選 4 件上桌) | 可選 | 無效 |
| 站位:座位 / 黑板前 / 作品櫃前 | 可選 | 可選(老師切換站位時會被帶走) |

在 `gallery` 站位時,也可以直接用射線點櫃子上的作品,讓它出現在中央桌(最多 4 件,超過時取代最早的)。

---

## 7. 黑板

- 三區寬度沿用現在的:左 1.0 m、中 1.8 m、右 1.2 m。
- **左塊(主題)**:標題 + 0–5 條重點,固定版式,用粉筆字。
- **中間、右側**:
  - 文字:用現有粉筆排版器(`chalkWriter.js`),支援 `x^{2}`、`F_{in}`、`\frac{a}{b}`、`\color{orange}{…}`;移除 `{key}` 即時數值。
  - 圖片:PNG / JPG / WebP,≤ 2 MB;上傳時在瀏覽器縮到符合該區比例(中區最寬 2048 px、右區 1536 px)轉成 WebP,再加一層淡淡的粉筆灰濾鏡讓它像貼在黑板上。
  - PDF:第二階段(在瀏覽器用 pdf.js 把指定頁轉成圖片)。
- 黑板有多頁(`boardPages`);老師切頁時全員同步。自由模式下學生也不能自己翻頁(避免各看各的)。
- 測驗時,中區自動顯示目前題目(大字),右區顯示「已作答 x / y」。

---

## 8. 作品

### 8.1 上傳流程(`/upload`,一般網頁)

1. 輸入教室代碼 → 選座號(有名單時顯示名字)。
2. 填作品名稱(≤ 16 字)、選檔案。
3. 瀏覽器內處理:解析 → 檢查限制 → 合併網格 → 產生簡化版與縮圖 → 用教室燈光預覽。
4. 送出 → 狀態「等待老師核准」。同一頁可以看到自己作品的狀態(核准 / 退回原因)。

### 8.2 接受的檔案與限制

| 項目 | 限制 |
| --- | --- |
| 格式 | GLB(主要);STL、OBJ 在瀏覽器轉成 GLB(STL 沒有顏色,套預設材質) |
| 原檔大小 | ≤ 5 MB |
| 三角面 | ≤ 50,000 |
| 貼圖 | ≤ 2048 px,自動縮小 |
| 材質 | 轉成 `MeshStandardMaterial`(PBR),套教室環境貼圖 |
| 禁止 | 外部 URI、動畫以外的擴充(不支援的擴充直接拒絕) |
| 每位學生 | 每間教室最多 3 件(含等待中) |

### 8.3 兩個版本(上傳時在瀏覽器產生)

| 版本 | 用途 | 規格 | 檔名(R2) |
| --- | --- | --- | --- |
| 精細版 full | 中央桌 | 原檔處理後,依材質合併網格(≤ 8 個 draw call) | `works/<id>/full.glb` |
| 簡化版 lod | 作品櫃、選單預覽 | meshoptimizer 簡化到 ≤ 3,000 面、貼圖 512 px,約 0.2 MB | `works/<id>/lod.glb` |
| 縮圖 | 老師頁、選單 | 512 × 512 WebP | `works/<id>/thumb.webp` |

伺服器端再檢查一次:檔案大小、GLB 標頭、JSON chunk 中的三角面數(由 accessor 計算)、有無外部 URI。

### 8.4 核准與公開

- 狀態:`pending` → `approved` / `rejected`(附原因)。
- 老師在 `/teacher` 的「待核准」清單看縮圖與 3D 預覽,一鍵核准或退回。
- 只有 `approved` 的作品能放進**同一位老師的教室**的 `cabinet` / `showcase`;預設作品(`is_default = 1`)每間教室都能放。
- 老師可以把已核准的作品下架(`hidden`),不刪檔。

### 8.5 作品櫃

- 工作坊的作品櫃:4 層 × 3 件 = 最多 12 件,依清單順序每層由左到右均勻排列,不做實體格子。
- 櫃子上的作品一律顯示**簡化版**;每件前方一塊小名牌。
- 教室設定沒有選作品時,櫃子顯示程式產生的 9 件裝飾作品(現在的樣子)。
- **預先下載**:學生進入教室時,背景下載 `cabinet` 的簡化版,接著下載 `showcase` 中作品的精細版;老師上課中把新作品拿上桌時才即時下載。

### 8.6 保留與刪除

- 每件作品記錄 `created_at`,`expires_at` = 上傳日 + 365 天。
- `/admin` 的「學期審查」:依學期、教室、老師篩選,勾選「保留一年」或「刪除」;刪除時同時刪 R2 檔案,並從教室設定中移除(預設作品從所有教室移除)。
- 刪除教室時,這間教室的作品(預設作品除外)一起刪除;預設作品保留,`classroom_id` 改成 NULL。
- 到期前 30 天在 `/admin` 提醒;到期未處理的作品不自動刪除,只標記。

---

## 9. 測驗

1. 老師在教室設定中準備題目(第 5 節)。
2. 上課時老師按「開始測驗 → 第 n 題」:中央桌切到 `quiz`,黑板中區顯示題目。
3. 學生用射線點 A/B/C/D 選項牌;選中的牌子壓下並變色;在老師關閉作答前可以改。
4. 老師頁即時看到「已作答 x / y」與各選項人數。
5. 老師按「公布答案」:正確選項亮起,學生的牌子顯示對或錯。
6. 老師按「下一題」或「結束測驗」。
7. 結果存 D1 `quiz_answers`;老師頁可以匯出 CSV(座號、名字、每題答案、對錯、總分)。

- 不計時、不計速度分。
- 學生身分 = 教室代碼 + 座號;同一座號第二台裝置進來時,詢問「要接手嗎?」,接手後舊裝置斷線。

---

## 10. 學生身分

- 起始頁:輸入教室代碼 → 顯示座號按鈕(有名單時附名字)→ 點自己的座號 →(沒名單時)輸入名字 → 進入 VR。
- 裝置記住 `{code, seat, clientId}`(localStorage,讀寫包 try/catch);下次打開直接帶入,只需按「進入」。
- 沒有教室代碼:單機模式,使用預設教室設定,不能作答、不能上傳。

---

## 11. 資料表(D1)

```sql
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
  questions TEXT NOT NULL            -- 當下題目快照(老師之後改題目不影響紀錄)
);
CREATE TABLE quiz_answers (
  run_id TEXT NOT NULL REFERENCES quiz_runs(id),
  seat INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  choice INTEGER NOT NULL,
  answered_at INTEGER NOT NULL,
  PRIMARY KEY (run_id, seat, question_id)
);
```

- 學生不進 D1 的帳號表;名冊在 `classrooms.config.roster`,上課中的連線名冊在 Durable Object。
- R2 路徑:`works/<workId>/{full.glb, lod.glb, thumb.webp}`、`boards/<classroomId>/<assetId>.webp`。

---

## 12. REST API

所有回應為 JSON;老師 API 需要 HttpOnly + Secure + SameSite=Strict 的 session cookie。

| 方法 路徑 | 誰 | 用途 |
| --- | --- | --- |
| `POST /api/admin/login` | 管理員 | 登入 |
| `POST /api/admin/invites` | 管理員 | 產生邀請碼 |
| `GET /api/admin/works?term=…` | 管理員 | 學期審查清單 |
| `POST /api/admin/works/review` | 管理員 | 批次保留 / 刪除 |
| `POST /api/teachers/register` | 任何人 + 邀請碼 | 註冊 |
| `POST /api/auth/login`、`/logout` | 老師 | 登入 / 登出 |
| `GET/POST /api/classrooms` | 老師 | 列出 / 建立(上限 10) |
| `GET/PUT/DELETE /api/classrooms/:id` | 老師(擁有者) | 讀取 / 儲存設定 / 刪除 |
| `POST /api/classrooms/:id/code` | 老師 | 重新產生教室代碼 |
| `POST /api/classrooms/:id/board-assets` | 老師 | 上傳黑板圖片 |
| `GET /api/join/:code` | 學生 | 取得教室設定(公開欄位:場景、教具、黑板、櫃子、展示組、名冊座號與名字;不含答案) |
| `POST /api/works` | 學生(教室代碼 + 座號) | 上傳作品(multipart:full、lod、thumb、metadata) |
| `GET /api/works/mine?code=…&seat=…` | 學生 | 看自己作品狀態 |
| `GET /api/works?status=approved&q=…` | 老師 | 作品庫:自己所有教室的作品 + 預設作品(搜尋、篩選) |
| `POST /api/works/:id/approve`、`/reject`、`/hide` | 老師(上傳教室的擁有者) | 核准 / 退回 / 下架 |
| `GET /api/quiz/:runId/export` | 老師 | 匯出 CSV |
| `GET /files/works/:id/:file`、`/files/boards/…` | 任何人 | R2 檔案(只開放 approved 作品與黑板圖片;長快取) |

限流:登入每 IP 每分鐘 10 次;上傳每教室代碼每分鐘 10 次。

---

## 13. 即時同步(Durable Object `ClassroomLive`)

- 每間教室一個 DO(`idFromName(classroomId)`)。學生用教室代碼連線,Worker 查 D1 換成 classroomId。
- 老師連線用 session cookie 驗證(取代現在全站共用的 `TEACHER_PIN`),且必須是這間教室的擁有者。
- 沿用:WebSocket Hibernation、4 KB 訊息上限、限流、心跳、斷線重連、24 小時無活動清除即時資料。

### 13.1 狀態(取代現在的 `defaultState()`)

```js
{
  mode: 'free' | 'follow' | 'pause',
  viewpoint: 'seat' | 'board' | 'gallery', viewSeq: 0,
  table: { kind: 'empty' | 'aid' | 'works' | 'quiz', aid: 'wiper', works: ['wrk_12'], stage: 0 },
  boardPage: 'p1',
  quiz: { runId: null, questionId: null, open: false, reveal: false },
  configVersion: 1,           // 老師存檔後 +1,學生端重新抓 /api/join/:code
  volume: 0.8, muted: false,
  seq: 0
}
```

- 移除:`advanced`、`level`(改成 `table.aid`)、`view`(改成 `viewpoint`)。
- 學生訊息:`hello {clientId, seat, name}`、`progress`(沿用)、`answer {questionId, choice}`、`ping`。
- 老師訊息:`cmd`(改上述欄位)、`quizStart/Next/Reveal/End`、`recenter`、`kick {seat}`。
- 伺服器 → 老師:`roster`(座號、名字、上線、目前站位)、`quizStats {questionId, counts[], answered, total}`。
- 作答先寫進 DO 的 SQLite,結束測驗時批次寫入 D1 `quiz_answers`。

---

## 14. 老師頁 `/teacher`(電腦優先)

- **我的教室**:卡片列表(標題、場景、教室代碼、最後修改);建立 / 複製 / 刪除。
- **編輯教室**:分頁籤:
  - 教具:勾選 + 拖曳排序。
  - 黑板:頁面清單;每頁左塊表單、中右區「文字 / 圖片 / 空白」切換;旁邊即時預覽(canvas 畫的黑板縮圖)。
  - 作品櫃:上方作品庫縮圖網格(自己所有教室已核准的作品 + 預設作品;搜尋、篩選教室 / 學期),下方「櫃子 12 格」與「展示組(每組 4 格)」,像遊戲背包一樣拖進格子。
  - 測驗:題目清單編輯器。
  - 名冊:座號 + 名字,可貼上 Excel 兩欄。
  - 匯出 / 匯入 `classroom.json`。
- **上課控場**:模式(自由 / 跟隨 / 暫停)、站位、中央桌(教具 / 從櫃子或展示組選作品 / 測驗 / 空)、黑板翻頁、名冊與上線狀態、音量、全員重新定位。
- **待核准作品**:縮圖 + 3D 預覽 + 核准 / 退回。
- **測驗結果**:每次測驗的統計與 CSV 匯出。
- 老師 VR 模式:第二階段(同一套控場選單畫成場景內面板)。

---

## 15. 效能預算(Quest 3,`vr` 畫質,72 fps)

| 項目 | 預算 |
| --- | --- |
| 教室本身 | 現況約 177 draw calls / 41 萬面,不再增加 |
| 中央桌作品 | 4 件合計 ≤ 20 萬面、≤ 32 draw calls |
| 作品櫃 | 12 件簡化版合計 ≤ 3.6 萬面、≤ 24 draw calls |
| 教具 | 沿用現在預算(≤ 40 draw calls、≤ 5 萬面) |
| 總計 | ≤ 260 draw calls、≤ 75 萬面 |
| 貼圖記憶體 | 作品精細版每件 ≤ 2048²,簡化版 512² |

不達標時依序降:陰影解析度 → 作品櫃改縮圖卡片 → framebuffer 縮放。

---

## 16. 安全與隱私

- 密碼:PBKDF2-SHA256(WebCrypto)、每人 salt;session token 只存雜湊。
- 金鑰(`ADMIN_PASSWORD` 等)只放 Worker secret,不進 Git。
- 學生只留座號與名字(可空白);不收 email。
- 作品必須老師核准才會被其他人看到(學生是未成年人)。
- R2 檔案經 Worker 輸出,只輸出 `approved` 作品與黑板圖片;`pending` 作品只有上傳者(代碼 + 座號)與該教室老師能預覽。
- 上傳內容不執行任何程式;GLB 只當資料讀。

---

## 17. 保留與移除的既有功能

| 功能 | 處理 |
| --- | --- |
| 七個教具與運動學 | 保留 |
| 任務偵測與蓋章(missions / badges) | 保留,不變 |
| 進階數學(藍圖著色、尺寸線、右區進階內容、選單開關) | 移除 |
| 黑板即時數值 `{key}`、`values()` 每秒更新 | 移除(教具的 `values()` 保留給任務偵測) |
| `boardContent.js` | 轉成預設教室設定的黑板頁後刪除 |
| 全站 `TEACHER_PIN` | 由老師帳號取代 |
| 學生起始頁「名字 + 任意房間碼」 | 改成「教室代碼 + 座號」 |
| 展示櫃的 9 件程式作品 | 保留,作為沒選作品時的裝飾 |

---

## 18. 開發順序

每一階段結束都要:`npm test` 通過、截圖、更新 `docs/progress.md`、提交。

| 階段 | 內容 | 驗收 |
| --- | --- | --- |
| **P0 清理** | 移除進階數學與即時數值;`boardContent.js` 轉成 `default-classroom.json` | 七個教具正常;黑板顯示預設內容;測試通過 |
| **P1 場景模板化** | `src/scene/classroom/` → `src/scenes/workshop/`;registry;app 改讀教室設定(教具清單、黑板頁) | 用預設設定跑起來畫面與現在一致(截圖比對);改 JSON 會改變選單與黑板 |
| **P2 黑板新版** | 左塊主題版式;中右文字 / 圖片;多頁 | 三種組合截圖;字高檢查沿用 `board-check.mjs` |
| **P3 射線與選單** | 手把射線、手勢射線、選單新項目、`gallery` 站位 | 三個站位截圖;射線能操作所有教具 |
| **P4 中央桌與作品顯示** | 桌上 1–4 件排列、名牌、轉盤;作品櫃 12 位排列;GLB 載入(本機測試檔) | 效能量測符合第 15 節;截圖 |
| **P5 後端基礎** | D1 / R2 綁定、資料表 migration、管理員、邀請碼、老師註冊登入、教室 CRUD、`ClassroomLive` | API 整合測試(`wrangler dev`);兩間教室同時上課互不干擾 |
| **P6 學生入口** | 教室代碼 + 座號、接手、裝置記憶、設定版本更新 | 20 人壓力測試(`loadtest.js` 更新) |
| **P7 作品上傳** | `/upload`、瀏覽器內處理與簡化、核准流程、預先下載 | 上傳 → 核准 → 上櫃 → 上桌全流程;超限檔案被拒 |
| **P8 測驗** | 選項牌、作答、統計、公布、CSV | 20 人模擬作答;CSV 欄位正確 |
| **P9 老師頁** | 背包式作品選擇、黑板預覽、控場整合 | 實際走一遍「建立教室 → 上課 → 測驗 → 匯出」 |
| **P10 管理頁** | 學期審查、用量統計 | 刪除後 R2 與教室設定都清乾淨 |
| 第二階段 | 老師 VR 控場、老師自訂教具(GLB + 關節 JSON)、PDF 黑板、第二 / 第三場景 | 另訂規格 |

---

## 19. 第二階段預告:老師自訂教具(暫定)

不讓老師寫程式;用宣告式 JSON 描述 GLB 中哪些節點會動,運算交給我們的運動學:

```json
{
  "model": "aid_xxx.glb",
  "parts": [
    { "node": "Base",  "fixed": true },
    { "node": "Crank", "joint": { "type": "revolute", "axis": [0,0,1], "pivot": [0,0,0] } },
    { "node": "GearB", "follows": { "node": "Crank", "ratio": -0.5 } }
  ],
  "controls": [ { "type": "button", "label": "開始", "drive": { "node": "Crank", "speed": 1.0 } } ]
}
```

提供給老師的 AI 提示詞只產生這份 JSON,伺服器用 schema 驗證。

---

## 20. 尚未決定

- 老師每人最多幾間教室(暫定 10)。
- 作品櫃滿 12 件後,是否把書架 / 木料架那段牆也改成展示櫃(擴充到 24 件)。
- 第二、第三場景的 `features` 與互動。
