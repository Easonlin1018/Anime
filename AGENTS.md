# Anime Tracker 開發規範

## 工作基準與分工

- 遺留分組與容量工作從 `integration/series-and-storage-quota` 和 Draft PR #11 接續。核對 `HANDOFF.md`、遠端 head、正式版本和隔離站回應的 SHA。保留 PR #9、#10 與已發布版本的歷史。
- 主控使用 Codex 原生子 Agent。按需分派架構、開發、獨立審查、測試、資料完整性、Safari、iOS 及發布職責。實作與審查由不同工作階段執行。各自使用從指定 SHA 建立的 Git worktree，先取得清楚的檔案所有權。主控整合並直接傳遞報告。
- 在 PR 保留需求、基準、候選 SHA、Agent 階段識別、測試失敗、修正與重測證據。接手 PR #11 時先讀 `qa/handoff-state.json`，確認本機工作樹、GitHub PR head 和 CI 產物的 SHA，再接手未完成項目。
- 失敗時保留可重跑命令和原因，由主控交回開發 Agent，重新執行相關案例、完整回歸及獨立審查。相同失敗可針對已辨識的原因修正兩次。若仍阻塞，記錄重現、影響與可行的下一步。涉及費用、敏感授權、Apple 帳號、不可逆操作或產品取捨時才向維護者請示。

## 程式與資料

- Web 是靜態站。`sw.js` 選擇 `releases/` 下的不可變 shell，核心資料與分組在該版本的 `v11-core.js`，畫面和操作在 `index.html`、`v11-ui.js`、`cross-media.js`。同步及查詢是可選的網路功能。
- Web 的現行作品及設定仍在 localStorage。IndexedDB 保存還原點、歸檔及交易日誌，並由 Web Locks、Service Worker 和復原流程協調多分頁寫入。修改寫入後須測試容量、異常中斷、復原及舊版重啟。原生 App 要共用核心、JSON 備份及資料語意，使用平台儲存介面與原生資料庫，透過使用者選擇的備份遷移。Safari 與原生 sandbox 各自持有資料。
- 以 `poster-fix-4` 確認過的分組做比較。系列投影保留獨立作品、原分類、AniList ID、手動決定及跨分類連結。使用通用可信關係與去識別化反例。產品邏輯禁止依特定名稱或 ID 加例外。
- 保留進度、評分、筆記、歷史、還原點及 tombstone。使用合成或經授權去識別化資料。私人備份及憑證留在持有人授權的裝置，排除於 Git、公開 CI 和站台產物。與外部服務整合的 PR 測試使用本機替代資料。

## 驗收與發布

- 以 `npm ci`、`npm test`、`npm run check:shell`、`npm run test:web` 驗證候選。容量最低涵蓋 400 部、4,000 筆歷史及 3 個還原點。檢查匯入匯出、遷移逐欄比對、重複匯入、舊版、壞檔、寫入失敗與重開。系列須有未知作品案例、分組比對及實際畫面。
- Web 驗收包含 Chromium、Firefox、觸控 viewport 的 Playwright WebKit，以及 Safari 在真正 iOS Simulator 的自動操作。原生 App 驗收使用 Xcode Simulator 的安裝、啟動、UI、原生資料庫、離線、背景、升級及恢復。共用核心、資料模型與遷移改動須跑兩套。捕獲環境、命令、截圖、錯誤及 SHA。另記錄主畫面 App 與實體 iPhone 的獨立驗收狀態。
- 新產品版本放新 release 路徑，保留已部署的 URL。用 `node scripts/update-shell-hashes.cjs` 更新 SRI 與 Service Worker 資源雜湊。隔離站產物無正式同步設定。發布前確認同 SHA 的 CI、隔離部署、高風險缺陷、資料備份及回滾。回滾測試應覆蓋快取資源和新版寫過的資料。
- v8 回滾至 v7 前，用 v8 完成未結交易並確認 `anime_tracker_startup_pending_v1` 已清除，另下載 JSON 備份。v7 的交易復原驗證器早於 v8 設定欄位。保留 IndexedDB 還原點與既有網站資料，再切回經雜湊驗證的 v7 shell。
- PR 維持 Draft，先完成同 SHA 的適用自動驗收和獨立審查。之後才通知維護者體驗。簽署、正式 branch 合併、正式部署和 App Store 發布由維護者明確批准。GitHub Pages 現由 `main` 根目錄部署。既有活動資料流程會更新 `main`，合併預檢時重新 fetch、核對 `events.json`。
- 一次 Codex 任務可調度 AI 修復及重測。GitHub Actions 負責可重現的測試及產物。後續常駐 AI 觸發須先確認可用執行環境與費用，定期健康檢查可以先由公開 CI 的排程執行確定性檢查。
