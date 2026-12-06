# Anime Tracker 開發交接

交接日期為 2026-12-06。從 GitHub 的整合開發分支接手，先完成 iPhone 驗收，再由維護者決定發布範圍。

## 任務與版本

原始目標是恢復舊收藏在 `poster-fix-4` 時期正確的自動系列分組，並整合本機儲存容量修復。真實舊備份曾出現 10 組、30 部作品的前後作鏈被拆開，以及等待開播卡片只剩跳轉連結。整合版要保留每部作品的獨立紀錄、原始分類、手動分組決定及刪除標記。

| 用途 | 分支或版本 | Commit |
| --- | --- | --- |
| 接手分支 | `integration/series-and-storage-quota` | [GitHub 分支與最新 HEAD](https://github.com/Easonlin1018/Anime/tree/integration/series-and-storage-quota) |
| 已部署至隔離站的程式基準 | `series-storage-integration-7` | `6a102a42fb0a4194acba6a6fec389c6490dd86fc` |
| 工作所依據的 `main` 共同祖先 | `main` | `f911f415359dbf953bcf1ac1c212957bfa494cc9` |
| 交接時讀到的遠端 `main` | `origin/main` | `2ed1e9e4e0420b9614068d9bb56017fa017bd005` |
| 系列分組 [Draft PR #9](https://github.com/Easonlin1018/Anime/pull/9) | `fix/legacy-series-recovery` | `ab9722649361d2a2468faf3eb191ec096aa39ac0` |
| IndexedDB 容量修復 [Draft PR #10](https://github.com/Easonlin1018/Anime/pull/10) | `fix/local-storage-quota` | `7c6fe3d300a4f79a3baee3e1091771ae2d5baf01` |

整合分支保留全部整合提交。從 GitHub 取得此檔後，以 `git rev-parse HEAD` 確認手上的交接版本。整合開發與兩個原始 Draft PR 分別審查。交接時，遠端 `main` 從共同祖先起只更新 `events.json`。以 `git merge-tree` 驗證可合成工作樹，結果保留遠端 `events.json` 和 `.github`。GitHub Pages 的來源是 `main` 根目錄。

## 已完成

- `releases/series-storage-integration-7/v11-core.js` 移除固定系列目錄和作品附件對照。依一致、唯一的 AniList ID，核對舊資料保存的提供者片名、格式、日期與雙向前後作證據。可信關聯可跨季別、形式、別名及分類連通。對篇章或替代版本採用經核實的關聯，避免透過它們連接兩條無關系列。獨立的公開 AniList 資料可補充證據。
- 系列分組是顯示用途。原始 AniList 身分、作品 ID、分類、進度、筆記、評分、收藏與歷史不由分組程序重寫。保留手動分開或連結、來源衝突、重複 ID 及已刪除紀錄的保護。舊分類相容規則仍需有可核對的證據。
- `releases/series-storage-integration-7/index.html` 以同一系列身分跨分類連結。各分類顯示自己的成員，等待開播的完整卡片一開始就可見。「正在看」保留獨立顯示規則。
- 保留 IndexedDB 還原點歸檔、容量不足復原、Undo、本機匯入保護及 Web Locks 寫入協調。歸檔失敗時保留原始副本。安全寫入條件不足時保留唯讀行為。
- `tools/integration-preview/raw-continuation-audit.js` 直接讀原始備份關聯，列出身分被拒的候選與原因。`tools/integration-preview/category-audit-dom.cjs` 和 `category-audit.js` 逐筆核對實際 DOM、分類、展開前後的卡片及操作按鈕。正常群組收合列為資訊。判定等待開播是否漏卡時使用未展開的畫面。
- `sw.js` 在新版 HTML、JS、CSS 資源完整且雜湊相符後才啟用。舊路徑與已發布的 `releases/` 保留舊版相容資源。新版安裝失敗時保留可用的離線版本。

## 隔離驗收站

- [HTTPS 驗收入口](https://anime-series-storage-qa.belovedquail1.chatgpt.site/)、[整合 App](https://anime-series-storage-qa.belovedquail1.chatgpt.site/Anime/)及[全收藏稽核](https://anime-series-storage-qa.belovedquail1.chatgpt.site/category-audit/)。
- 交接時首頁回應 HTTP 200。`X-Anime-Preview-Release` 為 `series-storage-integration-7`，`X-Anime-Preview-Commit` 為 `6a102a42fb0a4194acba6a6fec389c6490dd86fc`。`sw.js` 使用 `anime-tracker-v11-series-storage-integration-7`。上一輪發布已核對 10 項入口及資源的 SHA-256 與本機建置相符。
- 測試站使用獨立 origin，App 與稽核頁限制對外連線，停用正式 Supabase 設定。使用合成資料重跑公開測試。需要真實資料時，由持有人在隔離 App 逐次選取本機副本。備份、詳細私人報告、設定與憑證保存在原持有人端。
- `tools/integration-preview/serve.cjs` 在 loopback 啟動相同驗收工具。`tools/integration-preview/build-site.cjs` 以獨立站原始碼目錄為輸出，打包前檢查 App、Service Worker 和稽核資源版本。正式 GitHub Pages 與隔離站是兩套發布流程。

## 已執行的測試

| 驗證 | 結果 |
| --- | --- |
| `node --test tests/*.test.js` | 2026-12-06 在 Node 24.22.3 重跑，607／607 通過 |
| `node scripts/update-shell-hashes.cjs --check` 與 `git diff --check` | 交接檢查通過 |
| `tests/browser/service-worker-upgrade.cjs` | Edge 158.0.4370.45，16／16 通過，含舊版直接升級、斷線、錯版資源、快取配額、核心檔遺失後修復 |
| `tests/browser/quota-storage-recovery.cjs` | Edge 通過原生容量壓力、IndexedDB 歸檔失敗與重試、合併及超額匯入、筆記與進度、Undo、離線重開 |
| `tests/browser/poster-storage.cjs` | Edge 4／4，涵蓋舊分頁寫入保護、雙分頁編輯、缺少 Web Locks、封面恢復 |
| 四個分類／系列瀏覽器案例與實際站的全收藏合成稽核 | Edge 通過搜尋、篩選、跨分類、六筆等待開播重現、實際 DOM、重新整理及離線開啟 |
| `tests/browser/work-collection-audit.cjs` | Edge 用真實備份唯讀對照 v5、v6、v7，全部通過 |

真實資料唯讀結果為有效作品 144／144、等待開播 11／11 可立即操作、刪除標記 22 筆完整保留。Work 的 10 組、30 部全部恢復，未發現誤併、缺卡、重複或分類錯置。v6 的 127 個同組作品配對在 v7 全數保留，另有 5 個新增配對可經公開 AniList 資料獨立核實。v7 只用備份內的證據即可得到相同結果。原始備份和瀏覽器資料雜湊前後一致。

基本重跑方式如下。瀏覽器測試需要 Playwright 與 Edge，使用 `POSTER_PLAYWRIGHT` 指向已安裝的 Playwright 模組。`poster-storage.cjs` 若要使用本機 Edge，可用 `POSTER_EDGE_EXECUTABLE` 指定執行檔。

```sh
gh repo clone Easonlin1018/Anime
cd Anime
git switch --track origin/integration/series-and-storage-quota
git rev-parse HEAD
node --test tests/*.test.js
node scripts/update-shell-hashes.cjs --check
node tools/integration-preview/serve.cjs 43277
```

在另一個終端機執行 `node tests/browser/series-category-audit.cjs http://127.0.0.1:43277/`。若持有人同意重跑真實備份，`work-collection-audit.cjs` 依序讀取備份、Work 證據、公開 AniList 證據、v5 loopback URL、v7 loopback URL、Git 工作樹外的私人輸出目錄及 v6 loopback URL。v5 參照 `70d5307f61e7ca6c54c7658ae3618a076b6e04ea`，v6 參照 `3ce78d42cd2bdbfb5b1f26ec04f159d5289e0745`。

## 尚未完成與已知限制

- 整合版 v7 尚未完成真實 iPhone Safari 分頁與主畫面 App 的完整驗收。Windows 本機缺少可用的 Playwright WebKit。Edge 的行動版模擬與先前各 PR 的個別 iPhone 驗收分別記錄。
- 尚未在 Safari 實機確認同時多分頁寫入、已安裝的正式舊版直接升級、真實 Supabase 整合及正式發布回復。跨分頁安全仍依賴瀏覽器協調與已接管的 Service Worker。
- 仍有一條原始備份內只有單向證據的關聯。該作品的系列歸屬已由其他可靠關聯證實。高信任來源如留下格式正確但過期的關聯，仍需用最新公開證據排查。
- `tools/private-series-preview/` 保留了較早的私人驗收原型與相關測試。正式帳號永久刪除仍待設計跨裝置同步、還原點與防止紀錄復活的政策，應維持在發布範圍之外。

## 接手順序與驗收標準

1. 從 GitHub 整合 Draft PR 取得最新分支，核對程式基準、`HANDOFF.md`、兩個原始 Draft PR 及遠端 `main`。分派 Agent 時使用各自工作樹，避免同一分支出現並行寫入。
2. 請持有人在 iPhone 的隔離站下載離線資源，核對 App 和 Service Worker 版號。使用現有隔離副本，或由持有人自行載入本機備份。核對系列、等待開播、跨分類、搜尋、進度與筆記。接著驗證 Safari、主畫面 App、飛航模式，以及有合成資料的多分頁寫入與容量復原。
3. 全收藏稽核以真實 DOM 為驗收依據。已確認的前後作不得拆組或誤併。每部有效作品要有一張完整、可操作的卡片，等待開播必須直接可見。分類錯置、缺卡、重複和受保護資料變動都應為 0。證據不足的項目保留理由及原始資料。
4. 維護者批准正式發布前，明確記錄備份、基準 SHA、升級及回復演練結果。重新 fetch 並核對 `events.json`，以實際載入的版本與雜湊查驗部署。發布審查期間維持 Draft，僅更新隔離環境。正式 Safari 資料與 Supabase 使用者資料由持有人操作。
