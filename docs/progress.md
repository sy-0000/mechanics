# 進度

## 第三版(規格 `docs/spec-v3.md`)

依規格第 18 節的順序。每個階段結束:`npm test` 通過、截圖、更新本檔、提交。

| 階段 | 內容 | 狀態 |
| --- | --- | --- |
| P0 清理 | 移除進階數學與即時數值;`boardContent.js` → `default-classroom.json`;`classroomSchema.js` | ✅ |
| P1 場景模板化 | `src/scenes/workshop/`、registry、app 讀教室設定 | ✅ |
| P2 黑板新版 | 左塊主題版式、中右文字 / 圖片、多頁 | ✅ |
| P3 射線與選單 | 手把 / 手勢射線、選單新項目、`gallery` 站位 | ✅ |
| P4 中央桌與作品顯示 | 1–4 件排列、名牌、轉盤、作品櫃 12 位、GLB 載入 | ✅ |
| P5 後端基礎 | D1 / R2、migration、管理員、邀請碼、老師帳號、教室 CRUD、`ClassroomLive` | ✅ |
| P6 學生入口 | 教室代碼 + 座號、接手、裝置記憶、設定版本更新 | ✅ |
| P7 作品上傳 | `/upload`、瀏覽器內簡化、核准、預先下載 | ✅ |
| P8 測驗 | 選項牌、作答、統計、公布、CSV | ✅ |
| P9 老師頁 | 背包式作品選擇、黑板預覽、控場整合 | ✅ |
| P10 管理頁 | 學期審查、用量統計 | ✅ |

**第三版 P0–P10 全部完成。** 下一步:等使用者驗收;部署前要做的事見「部署前」;規格標為第二階段的項目(老師 VR 控場等)還沒做。

### 使用回饋修正(第三版之後)

- [x] 上課控場「選作品放上中央桌」:除了作品櫃,也列出「其他已核准作品」(含預設作品),剛核准的作品不用先放進作品櫃就能上桌。學生端遇到不認得的作品 id 時用新的 `GET /api/join/:code/works?ids=…` 補抓名牌資料(只回這位老師已核准的作品與預設作品,最多 4 件)。
- [x] 驗證:`npm run test:integration` 51 項(新增 1 項:只回已核准、別的老師拿不到);`scripts/e2e-table-direct.mjs` 5 項全過(截圖 `live-direct-pick.png`、`live-direct-student.jpg`)。
- [x] 上傳測試檔 `test-uploads/`(`scripts/make-test-uploads.mjs`):GLB × 2、STL(公釐)、OBJ、超過面數的 GLB;經 `processWork` 實測 4 件通過、1 件被擋。
- [x] 修正:老師控場頁選教具時送 `stage: 0`,全班跟隨時雨刷被鎖死(結構步驟)、齒輪不能換(問題步驟);改成送各教具的預設步驟(雨刷 1、齒輪 3)。
- [x] `docs/教具操作指南.md`:七個教具的操作與任務完成方法。
- [x] 文件:`docs/使用說明.md`(入口、老師頁結構、教具清單、檔案類型、classroom.json)、`docs/AI提示詞.md`。

下一批修改清單:`docs/待辦.md`(老師頁、教具改版)。

### 部署前

- [ ] `wrangler d1 create` / `wrangler r2 bucket create`,把 id 填進 `wrangler.toml`;`wrangler d1 migrations apply DB --remote`。
- [ ] `wrangler secret put ADMIN_PASSWORD`。
- [ ] 在真的 Quest 3 / 學校 Wi-Fi 上測一次(這個環境只有軟體繪圖,效能數字是估計)。

### P10 管理頁

- [x] 學期(`src/admin/terms.js`):台灣學制,上學期 8/1–1/31、下學期 2/1–7/31,民國學年(`114-1`),以台灣時間計算;作品的實際到期日 = max(上傳 + 365 天, 保留到期)。
- [x] API(`worker/api/admin.js`,都要管理員 session):
  - `GET /api/admin/works`:依學期(上傳時間)、老師、教室、狀態、到期(30 天內 / 已到期)、類型(學生 / 預設)、名稱搜尋篩選;列出老師、教室、學期、到期狀態;附篩選選項與到期提醒數量。
  - `POST /api/admin/works/review {keep, delete}`:保留一年(從今天起算,不縮短)、刪除(R2 三個檔案 + D1 資料列,並從**所有**教室的櫃子 / 展示組拿掉、版本 + 1、通知上課中的教室)。
  - `POST /api/admin/works/:id/default`:已核准的作品設為預設 / 取消(取消時從其他老師的教室拿掉)。
  - `POST /api/admin/works`:管理員上傳預設作品(和學生上傳同一套伺服器檢查)。
  - `GET /api/admin/usage`:老師、教室、作品各狀態、測驗、近 30 天、R2 實際用量(列出 R2 物件加總)對 10 GB 免費額度、各老師用量、沒用到的檔案。
  - `POST /api/admin/cleanup`:刪除沒用在任何黑板頁的圖片(上傳超過一天)與 R2 裡沒有資料列的殘留檔案。
  - 管理員可以看還沒核准的作品檔案(審查時 3D 預覽)。
- [x] 管理頁三個分頁:**作品審查**(到期提醒橫幅 + 分頁上的數字、篩選、勾選後批次「保留一年 / 設為預設 / 取消預設 / 刪除」、縮圖點開 3D 預覽、上傳預設作品)、**用量統計**(數字卡、R2 用量條、沒用到的檔案 + 清理、各老師用量)、**邀請碼與老師**(原本的功能)。手機寬度可用。
- [x] 上傳表單的伺服器檢查抽成 `checkWorkForm`(學生與管理員共用)。
- [x] 驗證:`npm test` 134 項(新增學期 5 項);`npm run test:integration` 50 項(新增管理頁 8 項:權限、篩選、保留、刪除清掉檔案與兩間教室的設定、預設作品設定 / 取消 / 上傳、用量、清理後 R2 沒有殘留);**`scripts/e2e-admin.mjs` 23 項全過**(用 `wrangler d1 execute` 把作品日期往前調,模擬已到期 / 快到期 / 上學期;**刪除後兩間教室的設定拿掉作品、版本 + 1、檔案 404、R2 物件數與資料列一致**;清理後沒用到的圖片 0)。
- [x] 截圖:`p10-admin-review`、`p10-admin-deleted`、`p10-admin-defaults`、`p10-admin-usage`、`p10-admin-mobile`。

### P9 老師頁

- [x] 教室編輯器(`src/teacher/editor.js`),六個分頁:
  - 基本與教具:教室名稱;教具勾選 + 拖曳 / ↑↓ 排序。
  - 黑板:頁面清單(新增、複製、刪除、排序);左塊標題與 5 條重點;中右區「文字 / 圖片 / 空白」;文字行數與字數即時計數;**旁邊即時預覽**(和 3D 黑板同一套粉筆排版與字級);圖片在瀏覽器處理(縮到分區比例、粉筆灰濾鏡、WebP)後上傳;**字太多放不下的頁:預覽標紅、存檔被擋並指出第幾頁**。
  - 作品櫃(背包式):作品庫(自己所有教室已核准 + 預設作品,搜尋、依教室篩選)→ 拖曳或「點作品再點格子」放進櫃子 12 格(上層 → 下層)與展示組(每組 4 格、最多 10 組);格子之間拖曳交換、× 移除;點兩下看 3D。
  - 測驗:題目、2–4 個選項、正確答案、排序。
  - 名冊:逐列編輯;從 Excel / 試算表貼上兩欄(取代或合併;標題列、「1號」「01」都可以)。
  - 匯入 / 匯出 classroom.json。
  - 每次修改都用 `classroomSchema` 檢查,分頁上顯示錯誤數;存檔帶版本號(別的分頁改過會提示重新載入);有沒存的修改時離開會詢問。
- [x] 黑板圖片上傳 API `POST /api/classrooms/:id/board-assets`(擁有者、WebP、≤ 2 MB、每間教室最多 60 張)。
- [x] 上課控場整合:展示組按鈕附縮圖;「從作品櫃選(最多 4 件)」放上中央桌;名冊列出名冊上全部的人(還沒進來 / 上線 / 離線,名字以名冊為準);黑板頁全部可翻。
- [x] 「作品庫」頁(自己所有教室已核准的作品:3D 預覽、下架);P7 的暫時「作品櫃」勾選頁換成編輯器的作品櫃分頁。
- [x] 修正:新增的空展示組重畫後消失;老師頁名冊與測驗 CSV 的名字改成名冊優先(原本裝置送來的名字會蓋過名冊)。
- [x] 驗證:`npm test` 129 項(新增編輯器純函式 4 項);`npm run test:integration` 42 項(新增黑板圖片上傳);**`scripts/e2e-teacher.mjs` 實際走一遍「建立教室 → 上課 → 測驗 → 匯出」15 項全過**(註冊 → 建立 → 核准學生作品 → 編輯教具 / 黑板 + 圖片 / 溢出擋存檔 / 作品櫃與展示組 / 測驗 / 名冊 → 儲存 → 上課:學生選單、名冊、翻頁看到圖片、展示組與從櫃子選作品上桌 → 測驗 → 結果 → CSV);P5–P8 的瀏覽器腳本回歸都通過(多個 3D 頁面連續跑時偶爾逾時,單獨重跑通過)。
- [x] 截圖:`p9-editor-basic`、`p9-editor-board`、`p9-editor-cabinet`、`p9-editor-quiz`、`p9-editor-roster`、`p9-live`、`p9-student-board`。
- [ ] 規格的「老師 VR 控場」是第二階段,不在 P9。

### P0 清理

- [x] 移除藍圖著色(`kit.js` 的 `onBeforeCompile` / `uBP` / `setBlueprint`,以及只給藍圖用的頂點屬性 `keep`)。
- [x] 移除雨刷尺寸標註線、時鐘背隙旋鈕(只在進階數學出現)、各教具的 `setAdvanced`。
- [x] 移除教室選單「進階數學」項目、`?advanced=1`、協定 `CMD_KEYS` / `defaultState()` 的 `advanced`、老師頁「進階數學」按鈕。
- [x] 移除黑板即時數值:粉筆排版器不再解析 `{key}`,拿掉 `setValues` / `updateValues` 與每 0.25 秒推送;教具的 `values()` 保留。
- [x] `boardContent.js` → `src/scenes/workshop/default-classroom.json`(七頁,頁 id = 教具 id;右區 null),已刪除 `boardContent.js`。app 依教具載入對應頁:左塊換成這頁主題,中區寫說明。
- [x] `src/net/classroomSchema.js`(第 5.1 節規則)+ `tests/classroomSchema.test.js`(19 項)。
- [x] 驗證:`npm test` 75 項通過(Durable Object 整合測試 9 項需要 `wrangler dev`,照舊略過);`npm run build` 成功;`scripts/board-check.mjs` 七頁左塊與中區全部合格(最小字高 5.0 cm);瀏覽器實測七個教具載入、`values()` / `snapshot()` 正常、時鐘任務可完成;截圖 `docs/screenshots/v3/p0-*.jpg`(DPR 2,JPEG 85%:PNG 每張 3.3 MB 太大)。

### P1 場景模板化

- [x] `src/scene/classroom/` → `src/scenes/workshop/`(原 `index.js` 改名 `classroom.js`);新的 `index.js` 暴露 `manifest`、`createScene()`(加上 `anchors.table / board / cabinet`)。
- [x] `src/scenes/workshop/manifest.js`(純資料)、`src/scenes/registry.js`(最多 5 個,動態載入)。
- [x] `src/app/classroomConfig.js`:預設教室或開發用 `?config=/路徑.json`,驗證不過退回預設;`boot.js` 依設定的 `scene` 載入場景。
- [x] app 讀教室設定:選單 = `aids`(照順序)、只能載入清單中的教具、黑板翻頁 `showPage()`(教具有同 id 的頁就翻過去,否則保留)。
- [x] 範例設定 `public/samples/classroom-sample.json`(3 個教具、自訂頁、右區文字)。
- [x] 驗證:`npm test` 83 項通過(新增 `tests/scenes.test.js` 8 項:registry 與 schema 場景清單一致、設定載入 / 退回 / 路徑限制、初始教具);`npm run build`、`npm run palette`、`board-check.mjs` 通過。
- [x] 截圖比對:預設設定下 draw calls / 三角面與 P0 完全相同(工作桌 680 / 1,393,093;黑板 394 / 883,574),畫面 RMSE 0.5%(雨刷)、1.1%(齒輪黑板),差異來自微塵與動畫時間。範例設定:選單只剩齒輪、時鐘、雨刷,黑板顯示範例頁(`p1-sample-menu.jpg`、`p1-sample-board.jpg`)。

### P2 黑板新版

- [x] 左塊主題固定版式(`ChalkZone` 的 `{ topic }`):標題可換行、每行底線;重點用粉筆圓點,續行對齊文字。
- [x] 中右區圖片(`{ image }`):等比置中、寫入時淡入、擦掉時板擦掃過;app 依 `assetBase` 載入 `brd_xxx.webp`(快取;失敗顯示「(圖片無法載入)」)。
- [x] 上傳前處理 `src/app/boardImage.js`:檔案檢查(PNG / JPG / WebP ≤ 2 MB)、縮到分區比例(中區最寬 2048、右區 1536)、粉筆灰濾鏡、轉 WebP(P9 老師頁使用)。範例圖片由 `scripts/make-sample-boards.mjs` 經同一套處理產生。
- [x] 多頁:`showPage()`;協定加 `boardPage`(老師翻頁全員同步,自由模式也同步;Worker 擋掉不合法 id)。老師頁的翻頁按鈕在 P9(要先有教室設定)。
- [x] 上下標、分數的字不小於 4 cm(原本右區分數裡的下標只有 3.1 cm)。
- [x] 驗證:`npm test` 91 項通過(新增 `tests/board.test.js` 8 項;DO 整合測試多一項翻頁,需 `wrangler dev`);`board-check.mjs` 預設教室七頁、範例教室四頁、上限測試(`public/samples/classroom-limits.json`)全部合格;瀏覽器實測翻頁規則(教具同名頁、老師指定後鎖定、不存在的頁解除鎖定)。
- [x] 截圖:`p2-text-text`、`p2-image-text`、`p2-text-image`、`p2-left-only`(範例教室),`p2-default-wiper`(預設教室的新左塊)。

### P3 射線與選單

- [x] 站位改成 `seat`(原 bench)/ `board` / `gallery`(作品櫃前 1.2 m,面向 +Z);電腦版三個視角、VR 淡出淡入傳送沿用。
- [x] 協定 `view` 改用新站位名(`normalizeView`:舊名 bench → seat,不認得的值不動作);Worker 擋掉不認得的站位;老師頁三個站位按鈕。
- [x] 選單:教具清單 + 三個站位;跟隨 / 暫停模式時教具變灰(仍會播提示音)。
- [x] 射線(`src/app/input.js`):手把與手勢都有,一直顯示;指到可互動物件或選單時伸到命中點並顯示落點圈,否則短而淡。手勢用 targetRaySpace,捏合 = 扳機(原本手勢只能近距離)。
- [x] 指到的物件輕微提亮(`src/app/highlight.js`,換成加了 7% 自發光的材質複本;不動共用圖集)。
- [x] 修正:雨刷的寬玻璃在完成「手動刷乾淨」前就看得到(`visible` 被設成 `undefined`,three 只有 `false` 才不畫)。
- [x] 驗證:`npm test` 93 項通過;`scripts/ray-check.mjs`:七個教具(含寬玻璃出現後)所有可互動零件都能從座位用射線指到(38/38),所有可拖曳零件射線拖曳都有反應(28/28);瀏覽器實測滑鼠指到齒輪會提亮、移開恢復、換教具後共用圖集正常。
- [x] 截圖:`p3-seat`、`p3-board`、`p3-gallery`、`p3-menu-free`、`p3-menu-follow`。
- [ ] 待實機確認:VR 射線外觀(長度、落點圈、透明度)、手勢捏合射線的手感、提亮在頭盔裡是否看得出來又不刺眼。

### P4 中央桌與作品顯示

- [x] `src/works/arrange.js`(純數學,有單元測試):中央桌 1–4 件格位、等比縮放、上桌 / 取代最早的、作品櫃 4 層 × 3 件、名牌文字。
- [x] `src/works/loader.js`:GLTFLoader 載入,GLB 只當資料讀、擋掉外部 URI;材質統一成 MeshStandardMaterial、套教室環境貼圖;快取與預先下載。
- [x] `src/works/table.js`:中央桌精細版,底部貼齊桌面,前方名牌(一組一張圖集),轉盤拖曳、放手後慢慢停下。
- [x] `src/works/cabinet.js`:作品櫃簡化版 12 位;沒有選作品時顯示 9 件裝飾作品(裝飾作品改成獨立一組,可整組隱藏)。
- [x] 選單「作品櫃」子選單(縮圖清單、打勾、最多 4 件上桌、清空桌面);在作品櫃前用射線點櫃子作品 → 上桌(超過 4 件取代最早的)。
- [x] 預先下載:進教室先載櫃子簡化版,再背景下載展示組精細版。
- [x] 範例作品 15 件(`scripts/make-sample-works.mjs` 產生,`public/samples/works/`),含 4 件接近 5 萬面的壓力測試。
- [x] 修正選單兩個舊問題(項目數改變才會出現):縮圖載入後面板跑出畫面、GPU 貼圖沿用舊尺寸被拉長。
- [x] 驗證:`npm test` 106 項通過;`scripts/works-check.mjs`(vr 畫質)全部合格,見下表;瀏覽器實測選單子選單上桌 / 拿下 / 清空、作品櫃前點 4 件上桌、座位點不到櫃子作品。
- [x] 截圖:`p4-table-1` 到 `p4-table-4`、`p4-cabinet`、`p4-menu-works`。

| 項目(`vr` 畫質) | 量到 | 預算 |
| --- | --- | --- |
| 教室(座位視角,含陰影 pass) | 180 draw calls / 38.2 萬面 | 177 / 41 萬(不增加) |
| 中央桌 4 件(作品本身) | 5 draw calls / 19.0 萬面 | ≤ 32 / ≤ 20 萬 |
| 中央桌 4 件(畫面增加,含陰影 pass) | +9 / +35.4 萬面 | — |
| 作品櫃 12 件簡化版 | 12 Mesh / 4,678 面;比裝飾作品 +8 draw calls、−4.9 萬面 | ≤ 24 / ≤ 3.6 萬 |
| 最壞情況合計(教室 + 桌 4 件 + 櫃 12 件) | 197 draw calls / 73.5 萬面 | ≤ 260 / ≤ 75 萬 |

### P5 後端基礎

- [x] D1 migration `worker/migrations/0001_init.sql`(規格 11 的資料表 + `admin_sessions`、`rate_limits`);`wrangler.toml` 綁定 D1(`DB`)、R2(`FILES`)、Durable Object `ClassroomLive`(舊的 `Room` 刪除)。
- [x] 協定 v2(`src/net/protocol.js`):規格 13.1 的狀態(`viewpoint`、`table`、`boardPage`、`quiz`、`configVersion`),伺服器端用純函式 `applyCmd` 驗證老師指令。
- [x] REST API:管理員登入、邀請碼(一次性、可設到期)、老師清單與停用;老師註冊 / 登入 / 登出(PBKDF2-SHA256 100k 次、session token 只存雜湊、HttpOnly + Secure + SameSite=Strict);教室列表 / 建立(上限 10)/ 讀取 / 儲存(驗證 + 版本衝突 409 + 作品必須已核准)/ 刪除 / 換代碼。登入失敗每 IP 每分鐘 10 次限流;非同源與非 JSON 的寫入請求拒絕。
- [x] `ClassroomLive`:每間教室一個(`idFromName(classroomId)`);學生用教室代碼連線,老師用 session cookie 且必須是擁有者;存檔後設定版本推給學生;踢出座號、全員重新定位、教室刪除時關閉所有連線;沿用 Hibernation、4 KB 上限、限流、24 小時清除。
- [x] 前端:學生連線改用教室代碼(起始頁暫時是「教室代碼 + 座號 + 名字」,P6 改成選座號);app 套用新狀態格式。老師頁先做「登入 / 註冊、我的教室、上課控場」;新增管理頁(登入、邀請碼、老師清單)。`TEACHER_PIN` 移除。
- [x] 驗證:`npm test` 111 項通過;`npm run test:integration`(全新本機 D1 / R2 / DO)24 項通過,含「兩間教室同時上課互不干擾」;`scripts/e2e-live.mjs` 瀏覽器端對端:管理員產生邀請碼 → 老師註冊 → 建立教室 → 上課控場 → 學生用代碼進來 → 跟隨 / 中央桌 / 站位 / 翻頁 / 暫停都同步到學生的 3D 畫面。
- [x] 截圖:`p5-admin`、`p5-teacher-home`、`p5-teacher-live`、`p5-student-board`。
- [x] ~~`scripts/loadtest.js` 還是舊協定~~ → P6 已改寫並跑過 20 / 60 人。
- [ ] 正式部署需要使用者建立 D1 / R2 並把 `database_id` 填進 `wrangler.toml`(見 README)。

### 作品歸屬變更(P6 前,使用者決定)

- [x] 作品屬於上傳時的教室(只有那間教室能用、只有那間教室的老師能核准);另有全站「預設作品」。改寫規格 0、1、2、8.4、8.6、11、12、14 節;`works.classroom_id` 可為 NULL、新增 `is_default`;教室儲存時檢查作品屬於這間教室或是預設作品;刪除教室時一起刪這間教室的作品(預設作品保留)。

### P6 學生入口

- [x] `GET /api/join/:code`:公開欄位(場景、標題、教具、黑板、櫃子、展示組、名冊),不含測驗;作品資料(預設作品不給作者)、檔案位置、目前在線的座號;找不到代碼每 IP 每分鐘 20 次限流。
- [x] 起始頁(規格 10):教室代碼 → 點座號(有名冊只列名冊、附名字;沒有名冊 1–40,可展開到 60)→ 沒名冊時輸入名字(可空白)→ 進入。別台裝置在用的座號標「使用中」,點了問要不要接手。沒有代碼可以單機練習。
- [x] 裝置記住 `{code, seat, name}`(localStorage,讀寫包 try/catch);下次打開顯示「歡迎回來 n 號」,只要按進入;代碼失效時自動忘記。
- [x] 接手:同一座號第二台裝置 → 伺服器回 `seatTaken` → 確認後 `takeover` → 舊裝置收到 `takenOver` 斷線(4005)、不再自動重連;同一台裝置重連直接換掉舊連線(4006)。名冊以座號為身分,不會重複。
- [x] 設定版本更新:老師存檔 → 學生端收到較大的 `configVersion` → 重新抓 `/api/join` → 就地套用(教具清單、選單、黑板、作品櫃),不重新載入頁面(VR 不會被踢出)。
- [x] 修正:60 人名冊含徽章會超過 4 KB,伺服器丟錯、老師連不上。4 KB 只限用戶端送出的訊息,伺服器送出的訊息上限 64 KB。
- [x] 驗證:`npm test` 112 項;`npm run test:integration` 28 項(新增 join、座號必填、接手、同裝置重連);`scripts/e2e-student.mjs` 瀏覽器端對端 11 項;`scripts/e2e-live.mjs` 回歸 6 項。
- [x] 壓力測試(本機 wrangler dev,`npm run loadtest -- --url … --admin …`):

| 學生數 | 加入 | join p90 | 連線到收到狀態 p90 | 名冊 | 老師指令廣播 p90 / 最大 | 存檔推播 p90 |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 20/20 | 153 ms | 105 ms | 20 人在線、都有徽章 | 15.1 / 15.4 ms(100/100) | 15.7 ms |
| 60 | 60/60 | 406 ms | 242 ms | 60 人在線、都有徽章 | 12.0 / 34.7 ms(300/300) | 36.9 ms |

- [x] 截圖:`p6-code`、`p6-seats-roster`、`p6-seats-busy`、`p6-name`、`p6-seats-noroster`、`p6-welcome`、`p6-taken-over`。
- [ ] 正式環境(Cloudflare + 學校 Wi-Fi)的壓力測試:**待部署後用 `--code … --teacher 帳號:密碼` 再跑一次**。

### P7 作品上傳

- [x] 規則變更(使用者決定):**同一位老師的教室可以互相展示作品**;別班作品名牌加班級名稱;退回 / 下架 / 刪除時自動從這位老師所有教室的櫃子拿掉並推送新版本。
- [x] `/upload`(電腦或手機):教室代碼 → 座號(名冊)→ 作品名稱 + 檔案 → 瀏覽器內處理 → 教室燈光預覽(可拖曳旋轉)→ 送出;同一頁看自己作品的狀態與退回原因;每人每間教室最多 3 件(等待中 + 已核准)。
- [x] 瀏覽器內處理(`src/works/process.js`):GLB / STL / OBJ;檢查 5 MB、5 萬面、外部 URI、白名單以外的擴充;單位換算(公釐 / 公分 → 公尺);STL 轉成 Y 朝上、重算法向量;依材質合併(≤ 8 個 draw call,超過時小的併成頂點色);貼圖 ≤ 2048 px;簡化版用 meshoptimizer(≤ 3,000 面,顏色與貼圖烘成頂點色、單一材質);512 × 512 WebP 縮圖。
- [x] 伺服器端再檢查(`src/works/glb.js`,與瀏覽器共用):GLB 標頭與長度、JSON chunk、三角面(由 accessor 計算)、外部 URI、擴充白名單、簡化版限制、縮圖 WebP 檔頭、座號在名冊上(名字以名冊為準)、每代碼每分鐘 10 次上傳限流。
- [x] 檔案權限(`/files/works/…`):已核准 → 公開、長快取;其他狀態只有上傳教室的老師或上傳者(代碼 + 座號)看得到,不快取。黑板圖片的輸出(`/files/boards/…`)也加上了(上傳在 P9)。
- [x] 老師頁:「待核准作品」(縮圖、3D 預覽、核准、退回附原因);每間教室的「作品櫃」(勾選要上櫃的作品、下架)。
- [x] 預先下載沿用 P4(櫃子簡化版 → 展示組精細版;上課中拿上桌的作品即時下載)。
- [x] 驗證:`npm test` 123 項(新增 GLB 檢查 8 項、檔案類型與單位、名牌);`npm run test:integration` 35 項(新增作品 7 項:上傳 / 權限 / 核准 / 跨班展示 / 別的老師不能用 / 下架與退回清理 / 3 件上限 / 伺服器端各種拒絕 / 限流 / 刪除教室);`scripts/e2e-works.mjs` 瀏覽器全流程 14 項:**上傳(GLB、STL 公釐、OBJ)→ 超限檔案被拒 → 老師預覽核准 → 上櫃 → 學生的作品櫃與中央桌**。
- [x] 截圖:`p7-upload-preview`、`p7-upload-mine`、`p7-teacher-pending`、`p7-teacher-preview`、`p7-teacher-cabinet`、`p7-student-cabinet`、`p7-student-table`。
- [ ] 待實機確認:手機上傳(相機膠卷以外的檔案選擇)、Quest 瀏覽器開 `/upload` 的處理速度。

### P8 測驗

- [x] `ClassroomLive`:`quizStart`(建立 D1 `quiz_runs`,題目快照)/ `quizNext`(下一題或第 n 題)/ `quizReveal`(停止作答 + 公布)/ `quizEnd`;學生 `answer`(作答開放中、題目相符才有效,可以改);作答先寫 DO 的 SQLite,公布答案與結束時寫進 D1 `quiz_answers`;結束時記結束時間與座號 → 名字。
- [x] 訊息:給老師 `quizStats`(各選項人數、已作答 x / y),給學生 `quizProgress`(已作答 x / y)與 `myAnswer`(重連時恢復自己的答案);狀態 `quiz` 多帶目前題目(不含答案)與公布後的正確答案。
- [x] 學生 3D:中央桌換成題目牌 + 2–4 塊選項牌(射線 / 滑鼠點選);選中的牌子壓下變色;公布後正確的牌子穩定亮起、自己的牌子打 ✓ / ✗;黑板中區顯示題目與選項(答案變黃),右區「已作答 x / y」(公布後加「答案:B」);結束後黑板回到原本的頁。測驗中選單變灰。
- [x] 老師頁:上課控場加「測驗」面板(開始 / 從第 n 題 / 公布答案 / 下一題 / 題號 / 結束,各選項人數長條);每間教室「測驗結果」(每次的平均分數、每題答對率、匯出 CSV)。
- [x] CSV(`GET /api/quiz/:runId/export`):座號、名字、每題答案(A–D)與對錯(○ / × / 未答)、總分;UTF-8 BOM(Excel 開中文不亂碼);防 CSV 公式注入;只有擁有者能匯出。
- [x] 驗證:`npm test` 125 項(新增計分與 CSV 2 項);`npm run test:integration` 41 項(新增測驗 6 項:**20 人模擬作答**、改答案、無效作答、公布後不能再答、重連恢復答案、CSV 欄位與每人分數、別的老師不能匯出、沒有題目時的錯誤);`scripts/e2e-quiz.mjs` 瀏覽器端對端 10 項(3D 學生點選項牌 + 19 位模擬學生)。
- [x] 截圖:`p8-student-quiz`、`p8-student-board`、`p8-student-reveal`、`p8-teacher-quiz`、`p8-teacher-results`。
- [ ] 待實機確認:VR 裡選項牌的字(約 2 cm)在座位上是否夠清楚、手勢捏合點選項牌的手感。

---

## 第二版

依整合提示詞第 0 節的順序。每個檢查點都有提交(commit)。

| 步驟 | 狀態 |
| --- | --- |
| 1. 備份與盤點 | ✅ `archive/v1/`(第一版完整備份)、`docs/audit.md` |
| 2. 教具一「雨刷」整合:選單、黑板三區、看黑板、進階數學、任務偵測 | ✅ |
| 3. 截圖、三種畫質的 draw calls 與三角面 | ✅ 見下表(`scripts/measure.mjs`,原始數字在 `docs/perf.json`) |
| 4. 教具二、彩蛋、教具三到六 | ✅ 引擎、壓罐機、齒輪、腳踏車、時鐘、電動起子 |
| 5. 老師控場與同步 | ✅ 協定改成黑板指令;老師頁更新;Worker 同步沿用 |
| 6. 驗收清單 | 見下方 |

## 使用回饋改版(2026-12-09,見 `docs/待辦.md`)

| 項目 | 狀態與驗證 |
| --- | --- |
| 刪除引擎、齒輪;新順序 示範一~五 | ✅ 舊教室設定載入 / 匯入時自動濾掉(`migrateClassroom`),整合測試涵蓋 |
| 老師頁測驗結果「刪除」 | ✅ 只能刪自己、已結束的測驗(整合測試) |
| 雨刷:單一開關、上下左右滑桿、放大、擦乾淨給徽章 | ✅ 單元測試:每滴水都有可到達的軸心位置;瀏覽器:掃過滑桿範圍 → 100%、任務完成 |
| 壓罐器:一次一罐、收集盤、計數、30 秒 12 個 | ✅ 瀏覽器逐幀模擬:13 罐、每次只有 1 個待壓罐、任務完成 |
| 時鐘:中央驅動 + 120° 秒 / 分 / 時、指針、轉速 | ✅ 單元測試(轉速比、120°、齒輪不相碰);瀏覽器:中心 12 → 36 / 12 / 6 rpm,10 秒時針一圈 |
| 腳踏車:速度顯示 | ✅ 踏板 60 rpm、34/21 → 12.2 km/h |
| 電動起子:長按鎖入 / 退出、起子跟螺絲、長度隨機、鎖到底才換、30 秒 12 顆 | ✅ 瀏覽器:沒鎖好按下一顆被擋、退出回到 0、遊戲計 14 顆 |
| 計時按鈕在學生教具;老師頁只顯示徽章 | ✅ 成績不經同步協定(只送徽章) |

## 自訂教具(2026-12-09)

| 項目 | 狀態與驗證 |
| --- | --- |
| 規格 `docs/自訂教具規格.md`:GLB + rig.json(rotary / slide / rod、linear、sliderCrank、馬達、顯示牌) | ✅ |
| 驗證與求解 `src/aids/customRig.js`(瀏覽器與 Worker 共用) | ✅ 單元測試:格式錯誤、循環、巢狀節點、曲柄滑塊連桿長度不變、反推抓取 |
| 執行 `src/aids/custom.js`(關節群組、抓取、馬達、顯示牌、錯誤牌) | ✅ 範例 `public/samples/aids/cus_sample1` 在 3D 教室可轉、可開馬達 |
| Worker:`custom_aids` 表(migration 0002)、上傳 / 列表 / 刪除、`/files/aids/`、教室只能用自己的、join 附名稱、容量計算 | ✅ 整合測試 `tests/customAids.integration.test.js` |
| 老師頁:自訂教具頁(檢查、列出節點名稱、預覽、上傳、刪除)、編輯器勾選、控場頁顯示名稱 | ✅ `scripts/e2e-custom-aids.mjs` 全部 OK |
| 同步協定接受 `cus_` id(老師放上中央桌、學生進度) | ✅ |
| 四連桿 `fourBar`(曲柄 → 搖桿 + 連桿,裝不起來時卡住) | ✅ 單元測試:整圈連桿長度與角度一致、非葛氏會回報卡住、錯誤訊息;範例 `cus_sample2` 在 3D 教室擺動約 50° |

## 效能(這個環境量得到的數字)

數字是合併教室第二批細節(掃具櫃、回收桶、盆栽、桌上小物、圓凳角度)之後重新量的。

量法:Playwright + SwiftShader(沒有 GPU),1280 × 800,電腦工作桌視角,固定鏡頭。教室加教具的合計與「只有教室」相減得到教具本身的 draw calls(含陰影 pass)。三角面是教具自己可見的 Mesh(InstancedMesh 乘上數量)。

| 教具 | `vr` draw calls(教具) | `vr` 合計 | `vr-baked` draw calls(教具) | `vr-baked` 合計 | 教具三角面 |
| --- | --- | --- | --- | --- | --- |
| 只有教室 | — | 177 | — | 96 | — |
| 雨刷 | 28 | 205 | 17 | 113 | 13.6k |
| 引擎 | 19 | 196 | 11 | 107 | 10.5k |
| 壓罐機(彩蛋) | −1* | 176 | 0* | 96 | 9.5k |
| 齒輪 | 29 | 206 | 20 | 116 | 19.8k |
| 腳踏車 | 18 | 195 | 10 | 106 | 25.8k |
| 時鐘 | 25 | 202 | 16 | 112 | 47.0k |
| 電動起子 | 20 | 197 | 13 | 109 | 12.7k |
| **預算** | ≤ 40 | ≤ 240 | — | ≤ 150 | ≤ 50k |

\* 載入壓罐機時,教室桌邊的三個空鐵罐會隱藏(搬到壓罐機上),所以合計沒有增加。

- 第一次量測腳踏車 94.8k、時鐘 72.6k 三角面超出預算 → 齒輪輪廓減少齒腹取樣點(大齒輪 2 點、小齒輪 3 點)、鍊節改成直角方塊、輪胎環段數 64 → 40,降到 28.4k / 47.4k。draw call 數不受影響。
- 只有教室一盞會投影的燈(窗光);教具沒有加任何燈。
- `vr-baked`:教具運動時關掉教具投影並刷新一次陰影、顯示接觸陰影;停止 0.5 秒後恢復投影、再刷新一次。
- **FPS**:這個環境沒有 GPU,SwiftShader 軟體繪製約 1 fps,FPS 沒有參考價值。電腦版 60 fps **待有 GPU 的電腦確認**;Quest 3 穩定 72 fps **待實機確認**。

## 驗收清單

**這個環境驗證過的**
- [x] `docs/audit.md` 完成,第一版有完整備份(`archive/v1/`)。
- [x] 只有一個 renderer、一套燈光;舊環境、卷軸、浮空面板、toon、描邊都沒有搬過來。
- [x] 教具不透明零件全部是 `MeshStandardMaterial`(共用 PBR 圖集);透明零件也是 `MeshStandardMaterial`。四色在教室光照下的截圖見 `docs/screenshots/aid-*.png`。
- [x] 六個教具和彩蛋都能從選單切換(選單第 1–7 項),掛在 `anchors.teachingAid`,在 0.8 m × 0.8 m 內、高度 < 0.5 m;桌面小物件(捲尺、三角板、美工刀、零件盤)都在掛載區外,沒有衝突。彩蛋也可以碰教室的肘節夾鉗或鐵罐進入。
- [x] 黑板三區:左區開始時寫一次;切換教具只擦中右;右區只在進階數學開啟時寫;即時數值每 0.25 秒檢查、數值沒變不送,教室每秒最多重畫一次。
- [x] 黑板最小字高 ≥ 4 cm、沒有溢出(`scripts/board-check.mjs` 逐教具檢查);「看黑板」站位距板面 2.0 m。
- [x] 任務依 `thresholds.js` 偵測(`tests/integration.test.js`;雨刷另在瀏覽器實測:預設尺寸刷一般玻璃覆蓋 100% 完成「手動刷乾淨」,調成 8 / 4 / 8 / 5 刷寬玻璃覆蓋 91%)。完成時送 `progress`(含徽章)給老師頁。
- [x] 雨刷五種分類(含變點機構)與預設尺寸條件:單元測試。
- [x] 引擎四個點火區間、壓罐門檻、齒輪換裝中心距:依第 3 節實作,門檻有單元測試。
- [x] 運動學通過 AGENT.md 13.1 的教科書例題測試(`npm test`)。
- [x] 教室物件沒有使用四個語意色(`node scripts/check-palette.mjs` 通過)。
- [x] 三種畫質都能顯示教具(量測時三種都載入過)。
- [x] `vr-baked` 接觸陰影(瀏覽器實測雨刷馬達):運動中教具不投影、接觸陰影顯示(不透明度 0.66)、`refreshShadows()` 呼叫 1 次;停止後恢復 12 個投影 Mesh、接觸陰影隱藏、總共只呼叫 2 次。
- [x] 其他教具的任務在瀏覽器實測(直接操作教具內部狀態):引擎點火 0°–30° 角速度 +2.2、太早 −1.6,死點 / 行程 / 連轉 10 圈都偵測到;壓罐機壓扁 3 罐;齒輪裝成 40 帶 10 + 風扇;腳踏車爬坡 34 / 28;時鐘 15:45 + 12:48 總比 12 ✔;電動起子鎖完螺絲。
- [x] 老師控場同步:本機 `wrangler dev` 跑 Durable Object 整合測試 8 項全過(含新的「全員看黑板」`viewSeq` 測試、PIN 錯誤拒絕、清除資料);`npm run loadtest` 20 位學生 20/20 連線、20/20 收到廣播、名冊 20 人、廣播延遲 p90 9 ms。
- [x] draw calls 與三角面都在預算內(上表)。
- [ ] 電腦版 60 fps:**待有 GPU 的電腦確認**(此環境為軟體繪製)。

**待實機確認**
- [ ] Quest 3 VR 穩定 72 fps,沒有自動降級到 `vr-baked`。
- [ ] VR 淡出淡入傳送後,黑板字清楚可讀。
- [ ] 控制器抓握、旋鈕、按鈕與震動的手感;左手把 Y 鍵的索引。
- [ ] 手部追蹤時的替代回饋(畫面:機構抖動、汽缸邊框亮起、壓罐震動;聲音:每個震動事件都有對應音效)。
- [ ] 音效的音量與聽感。

## 待使用者補資料
- ~~`docs/textbook-definitions.md`~~:第三版黑板左塊改成每頁主題,不再讀這個檔案(見 `decisions.md` P0)。
- `assets/audio/` 沒有音檔 → 全部用合成音效。
