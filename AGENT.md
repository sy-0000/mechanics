# AGENT.md — 機構教室 VR(第三版)

給開發代理與協作者的工作守則。**需求來源是 `docs/spec-v3.md`**;本檔只寫工作方式、硬性限制與專案慣例。

- 第一版規格(卡通風、單一底座):`archive/v1/AGENT.md`,不再適用。
- 第二版(寫實教室 + 七個教具)的實作決策:`docs/decisions.md`、`docs/scene-decisions.md`。

---

## 0. 工作方式

1. 依 `docs/spec-v3.md` 第 18 節「開發順序」一個階段一個階段做。
2. 進度寫在 `docs/progress.md`:每完成一項就打勾,寫下「下一步」。對話中斷後,使用者只會說「繼續 docs/progress.md 的下一項」。
3. 規格沒寫到或互相衝突時自己決定,把決定和理由記在 `docs/decisions.md`;影響使用者體驗的大決定先問使用者。
4. 衝突時的優先順序:
   1. VR 安全與舒適(不暈、不閃、程式不移動鏡頭)
   2. 學生隱私與內容安全(作品需老師核准、不收不必要的個資)
   3. 課堂可用性(20 人同時使用、斷網可單機、學校 Wi-Fi 頻寬)
   4. 教學正確性(機構與數學正確)
   5. 視覺品質(寫實 PBR)
   6. 其他
5. 每一步都要驗證(測試、截圖或數值)才打勾;不能驗證的標「待實機確認」。
6. 任何金鑰、密碼、邀請碼都不寫進程式碼或 Git(用 `wrangler secret` 或 `.dev.vars`)。

---

## 1. 技術棧與硬性限制

- Three.js `0.170.0`、Vite `5.4.11`,npm 鎖定精確版本。執行時不從 CDN 載入任何資源。
- WebXR:`immersive-vr`、`local-floor`;手把射線為主,手勢(`hand-tracking`)作備用,捏合 = 扳機。
- 進入 VR 後無法用網頁輸入框,所有文字輸入放在 2D 頁面(起始頁、`/upload`、`/teacher`)。
- WebXR 中不使用後處理。
- 部署:單一 Cloudflare Worker,提供靜態網頁(`dist`)、`/api/*`(D1 + R2)與 `/ws`(Durable Object,SQLite 型,Hibernation API)。
- 中文字:DOM 頁用打包的 Noto Sans TC 子集;場景內用粉筆字型(`src/assets/fonts/`)。
- 使用者上傳的檔案只當資料讀,**絕不執行**;GLB 必須通過大小、面數、外部 URI 檢查(規格第 8 節)。
- 瀏覽器儲存(localStorage)讀寫一律包 try/catch,失敗時頁面仍要能用。

npm scripts(維持):`dev`、`test`、`build`、`preview:worker`、`loadtest`、`palette`、`deploy`。

---

## 2. 目錄慣例

```
/index.html  /teacher.html  /upload.html  /admin.html   入口,只放 <script>,不放邏輯
/src/main.js                 學生端啟動
/src/scenes/<id>/            場景模板(manifest + createScene);registry.js 最多 5 個
/src/aids/                   內建教具(介面:build / update / values / snapshot / dispose)
/src/kinematics/             純數學,不依賴 three,都要有單元測試
/src/app/                    整合核心:教室設定載入、中央桌模式、輸入、選單
/src/works/                  作品載入、排列、名牌、上傳前處理(簡化、縮圖)
/src/quiz/                   測驗(選項牌、作答)
/src/net/                    protocol.js、classroomSchema.js(Worker 與前端共用)、sync.js
/src/teacher/  /src/upload/  /src/admin/   DOM 頁面
/src/materials/              PBR 材質工廠(std、pbrSet、木、金屬、玻璃……)
/worker/                     index.js(路由)、api/*.js、live.js(Durable Object)、migrations/
/tests/                      vitest
/scripts/                    shots.mjs、measure.mjs、board-check.mjs、loadtest.js
/docs/                       spec-v3.md、progress.md、decisions.md、screenshots/
```

場景程式在 `src/scenes/workshop/`(P1 起;原本的 `createClassroom` 在 `classroom.js`,`index.js` 只暴露 `manifest` 與 `createScene`)。

---

## 3. 視覺風格(寫實 PBR)

- 所有物件用 `MeshStandardMaterial`(透過 `src/materials/standard.js` 的 `std()` 與 `pbrSet()`),套教室環境貼圖;不使用 toon 材質或描邊。
- 教具:一個教具一張圖集材質,一起動的零件合併成一個 Mesh,重複小件用 `InstancedMesh`(見 `docs/decisions.md`)。
- 教具語意色固定:動力件銅橘 `#C08054`、連桿黃 `#DBBE62`、機架深棕 `#5A3A28`、輸出件綠 `#75A17B`;教室其他物件不得使用這四色(`npm run palette` 檢查)。
- 使用者上傳的作品保留原本顏色與貼圖,只統一材質類型與環境光。
- 畫面沒有 HUD 彈窗;資訊放在場景內(黑板、名牌、選項牌、選單面板)。射線指到的物件輕微提亮,不閃爍。

---

## 4. 效能

預算以規格第 15 節為準(Quest 3、`vr` 畫質、72 fps)。每個階段結束跑一次:

```bash
BASE=http://localhost:5173/ node scripts/measure.mjs vr vr-baked high
```

不達標時依序降:陰影解析度 → 作品櫃改縮圖卡片 → framebuffer 縮放。不刪教室模型細節。

---

## 5. 測試與檢查

- `npm test`:運動學、協定、教室設定 schema、API(Durable Object 整合測試需 `wrangler dev`)。
- 截圖:`node scripts/shots.mjs`(Playwright,輸出 `docs/screenshots/`)。給人看的截圖用 `deviceScaleFactor: 2`。
- 黑板字高:`node scripts/board-check.mjs`(最小字高 ≥ 4 cm)。
- 壓力測試:`npm run loadtest -- --url <網址> --code <教室代碼>`(20 人)。
