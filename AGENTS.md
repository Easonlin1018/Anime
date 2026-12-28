# Anime Tracker 開發規範

## 工作基準與分工

- 遺留分組與容量工作從 `integration/series-and-storage-quota` 和 Draft PR #11 接續。核對 `HANDOFF.md`、遠端 head、正式版本和隔離站回應的 SHA。保留 PR #9、#10 與已發布版本的歷史。
- 主控使用 Codex 原生子 Agent。按需分派架構、開發、獨立審查、測試、資料完整性、Safari、iOS 及發布職責。實作與審查由不同工作階段執行。各自使用從指定 SHA 建立的 Git worktree，先取得清楚的檔案所有權。主控整合並直接傳遞報告。
- 在 PR 保留需求、基準、候選 SHA、Agent 階段識別、測試失敗、修正與重測證據。接手 PR #11 時先讀 `qa/handoff-state.json`，確認本機工作樹、GitHub PR head 和 CI 產物的 SHA，再接手未完成項目。
- 失敗時保留可重跑命令和原因，由主控交回開發 Agent，重新執行相關案例、完整回歸及獨立審查。相同失敗可針對已辨識的原因修正兩次。若仍阻塞，記錄重現、影響與可行的下一步。涉及費用、敏感授權、Apple 帳號、不可逆操作或產品取捨時才向維護者請示。

## Sentinel 獨立稽核

- Sentinel 負責分組規則與資料完整性獨立稽核。每輪先讀 `qa/handoff-state.json` 的 `sentinel`、`HANDOFF.md` 和最後審查紀錄，再比對即時 Agent 清單與本機 Registry。固定角色為 [Sentinel](.codex/agents/sentinel.toml)，Registry 角色鍵為 `independent_review`。主控須以原生或已核對的工作階段 UUID 辨識既有 Reviewer。
- 既有 Agent 在執行時用 `send_message`，已完成或暫時不在同一父聊天下的清單時，優先用原 UUID 呼叫 `followup_task`。只有確認無法續接時才建立接替者，記錄舊、新 UUID 與原因。接替任務要附上本節、角色設定、目前完整 SHA、最後審查、重現、未解問題和驗收狀態。獨立性確實需要全新上下文時，先記錄原因並附相同交接。
- 凡修改作品身分或來源片名、系列分組或關聯證據、新增／匯入／還原／舊資料遷移、展示片名／別名／`groupTitle` 的產生或使用，以及相關稽核工具或分組測試，主控須把基準、候選完整 SHA、差異、重現與實作者身分交給 Sentinel。已審查 SHA 的結論有效且證據未變時可沿用。文件等無關差異只需核對影響範圍，保留實際產品 SHA。無待審工作時讓 Agent 待命。
- Sentinel 以唯讀方式自行讀程式、重現與測試，修復由另一工作階段實作。結論須附程式位置、最小輸入、實際結果、預期與理由。發現問題後由主控交回開發者，Sentinel 對修正後的候選 SHA 獨立重測。稽核要覆蓋一致替換作品與關聯 ID、熟悉 ID 改變來源證據、全新合成作品、展示片名／`groupTitle`／別名的用途、`source`／`anilistTitles` 缺失、手動判定、來源衝突、重複 ID、刪除標記，以及獨立原始關聯稽核與資料完整性。區分現行正式路徑、歷史版本與測試 fixture。
- 每輪將 Reviewer UUID、目前候選、已審查及已部署的完整 SHA、已完成與待完成驗收、未解問題、重現與重測寫入 `qa/handoff-state.json`，本機工作階段事件寫入 Registry。宣告修復完成、邀請最終實機驗收或正式發布前，執行 `node .codex/agent-registry.mjs check-review <候選完整 SHA>`。這項檢查核對稽核結論，各平台驗收及部署仍依各自紀錄判定。續接與命令詳見 [Agent 工作紀錄](.codex/agent-lifecycle.md)。

## 網站美術與使用者驗收

- Palette 負責網站的視覺系統、互動狀態及響應式版面。修改頁首、導航、卡片、表單、圖像及顏色時，主控應交付差異給 Palette。角色設定為 [.codex/agents/palette.toml](.codex/agents/palette.toml)，Registry 鍵為 `visual_design`。
- Scout 以唯讀檢查基準與候選，從第一次使用和既有收藏的角度，以合成資料實際操作並報告完成情形、步數和卡點。涉及入口、導航、表單、資訊層級或操作流程時安排重測。角色設定為 [.codex/agents/scout.toml](.codex/agents/scout.toml)，Registry 鍵為 `user_experience`。
- 先核對 `qa/handoff-state.json` 的 `visualDesign`、`userExperience`，與即時 Agent 清單、Registry 的真實工作階段 UUID，優先續接。確定無法恢復原工作階段後，交接角色設定、候選 SHA、已驗證的操作、截圖和未解問題再更換。將兩者的最新候選、實際 UUID、結果與證據寫入交接檔。

- 依 [Scout 與 Palette 使用者走查](qa/UX-REVIEW.md) 執行。主控先交付相同版本、使用者目標和測試條件。Scout 按可見入口完成任務、量操作成本並走錯誤復原。Palette 先獨立從第一眼走到結果，檢查能否看懂、找到、放心操作和退回，再提視覺方案。不得只看測試總數、元素存在、全頁截圖或無溢位就簽通過。
- 各自交第一份觀察後再交換關鍵反例。主控核實差異並分派修復，實作者不得替自己簽核。記錄實際產品 SHA、兩個工作階段、操作證據、未測範圍及重測結果。新情境或反例可重開同 SHA 的相關結論，保留原通過範圍。相同證據不重跑無關測試。

## 程式與資料

- Web 是靜態站。`sw.js` 選擇 `releases/` 下的不可變 shell，核心資料與分組在該版本的 `v11-core.js`，畫面和操作在 `index.html`、`v11-ui.js`、`cross-media.js`。同步及查詢是可選的網路功能。
- Web 的現行作品及設定仍在 localStorage。IndexedDB 保存還原點、歸檔及交易日誌，並由 Web Locks、Service Worker 和復原流程協調多分頁寫入。修改寫入後須測試容量、異常中斷、復原及舊版重啟。原生 App 要共用核心、JSON 備份及資料語意，使用平台儲存介面與原生資料庫，透過使用者選擇的備份遷移。Safari 與原生 sandbox 各自持有資料。
- 以 `poster-fix-4` 確認過的分組做比較。系列投影保留獨立作品、原分類、AniList ID、手動決定及跨分類連結。使用通用可信關係與去識別化反例。產品邏輯禁止依特定名稱或 ID 加例外。
- 保留進度、評分、筆記、歷史、還原點及 tombstone。使用合成或經授權去識別化資料。私人備份及憑證留在持有人授權的裝置，排除於 Git、公開 CI 和站台產物。與外部服務整合的 PR 測試使用本機替代資料。

## 公開更新紀錄

- 每一版網站上線前，在 [更新紀錄](updates/releases.json) 最前面補上台灣日期、版本、一般使用者看得懂的標題，以及新增功能、操作改善和修復的具體問題。每一類都要填寫，沒有變動用空陣列。重要入口可加 `tip`。對照上一個已發布版本到候選的產品差異逐項檢查，包括同次上線的多個 PR。未上線的版本不另列，日常活動資料、測試及交接文件更新不算產品發布。
- 保留舊紀錄及其連結。相同版本若另外開通功能，以唯一的 `edition` 補記日期及內容。公開文字不放內部交接、未確認結果、私人資料或憑證。實際發布日期若改變，發布前更新當版日期並重新驗收產品。
- 執行 `node scripts/update-shell-hashes.cjs` 會將 [共用版面](tools/release-notes) 與紀錄產生為當版離線閱讀器及獨立的 `updates/index.html`，勿直接編輯產物。執行 `npm run check:shell`、`npm test` 和瀏覽器驗收。確認兩個入口、關閉返回、更新搜尋、只看修復、分享指定版和離線閱讀。部署後核對正式站版本、當版連結和一條舊連結。

## 驗收與發布

- 以 `npm ci`、`npm test`、`npm run check:shell`、`npm run test:web` 驗證候選。容量最低涵蓋 400 部、4,000 筆歷史及 3 個還原點。檢查匯入匯出、遷移逐欄比對、重複匯入、舊版、壞檔、寫入失敗與重開。系列須有未知作品案例、分組比對及實際畫面。
- Web 驗收包含 Chromium、Firefox、觸控 viewport 的 Playwright WebKit，以及 Safari 在真正 iOS Simulator 的自動操作。原生 App 驗收使用 Xcode Simulator 的安裝、啟動、UI、原生資料庫、離線、背景、升級及恢復。共用核心、資料模型與遷移改動須跑兩套。捕獲環境、命令、截圖、錯誤及 SHA。另記錄主畫面 App 與實體 iPhone 的獨立驗收狀態。
- 新產品版本放新 release 路徑，保留已部署的 URL。用 `node scripts/update-shell-hashes.cjs` 更新 SRI 與 Service Worker 資源雜湊。隔離站產物無正式同步設定。發布前確認同 SHA 的 CI、隔離部署、高風險缺陷、資料備份及回滾。回滾測試應覆蓋快取資源和新版寫過的資料。
- v8 回滾至 v7 前，用 v8 完成未結交易並確認 `anime_tracker_startup_pending_v1` 已清除，另下載 JSON 備份。v7 的交易復原驗證器早於 v8 設定欄位。保留 IndexedDB 還原點與既有網站資料，再切回經雜湊驗證的 v7 shell。
- 正式網站 PR 在同一產品候選的 Sentinel 獨立稽核、Scout 使用者驗收，以及 iPhone 模擬器 Safari 和主畫面驗收都通過前，維持 Draft。Scout 須操作候選並留下結論與證據。Safari 報告須證明實際運行的產品 SHA，主畫面須通過安裝、獨立開啟與離線重開。其餘適用自動驗收也須通過。
- 把上述驗收的候選 SHA、工作階段與證據寫入 `qa/handoff-state.json`。合併前執行 `node .codex/agent-registry.mjs check-release <候選完整 SHA>`，並核對兩位 Agent 的原生工作階段或已驗證的 Registry 紀錄、原始模擬器報告、GitHub PR head 和實際合併後的產品資源。只有測試工具或文件變更時，可沿用已確認一致的產品 SHA 與報告。產品變更後，需有新候選的結論才能通過。從前一版得到的 Scout 結論不算候選已驗收。
- 維護者已指定通過後直接合併的正式網站 PR，在門檻全數通過後直接合併、確認 GitHub Pages 部署及正式站版本。裝置簽署和 App Store 發布仍須各自的授權。GitHub Pages 現由 `main` 根目錄部署。既有活動資料流程會更新 `main`，合併預檢時重新 fetch、核對 `events.json`。
- 一次 Codex 任務可調度 AI 修復及重測。GitHub Actions 負責可重現的測試及產物。後續常駐 AI 觸發須先確認可用執行環境與費用，定期健康檢查可以先由公開 CI 的排程執行確定性檢查。
