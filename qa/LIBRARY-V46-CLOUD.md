# 我的書房專屬網址與跨裝置同步

## v46 我的書房與跨裝置同步已上線

[PR #49](https://github.com/Easonlin1018/Anime/pull/49) 已合併。[我的書房](https://easonlin1018.github.io/Anime/library/) 與[主站](https://easonlin1018.github.io/Anime/) 共用登入、安裝和本機收藏。[GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/51941008026) 於 2026-12-26T11:27:35Z 部署 v46。

- 審查產品 [535594e624a6b85deb5349c51ba75e30bec5e662](https://github.com/Easonlin1018/Anime/commit/535594e624a6b85deb5349c51ba75e30bec5e662)，PR 最終提交 [2b8c24f563db92d2db7aba508ba78a19be63569c](https://github.com/Easonlin1018/Anime/commit/2b8c24f563db92d2db7aba508ba78a19be63569c)，合併與部署 [860951963383dbdc16f1e6d3130885d09e5f08f8](https://github.com/Easonlin1018/Anime/commit/860951963383dbdc16f1e6d3130885d09e5f08f8)。發行目錄 `1273df10d32b3f32945b7d2595963d932047a056`。合併保留主分支 [658257e9d384ae9aef99028773ea863235cf82c3](https://github.com/Easonlin1018/Anime/commit/658257e9d384ae9aef99028773ea863235cf82c3) 的活動檔。最終提交較審查產品只多測試和文件。
- [Node 與套件](https://github.com/Easonlin1018/Anime/actions/runs/51930172909/artifacts/17905167758) 848/848，隔離預覽 298 條路徑。[四組瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/51930172909/artifacts/17906470669) 672/672，未跳過或重試。升級 54/54。
- iPhone 17 模擬器、iOS 26.2 的 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/51933797499/artifacts/17909058009) 13/13 及[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51930129475/artifacts/17905704763) 都通過。原生點按安裝、獨立開啟、停止測試服務後離線重開、進書房與回主站，原進度仍在。模擬器用隔離的登入回覆。
- 正式站 26 份資源、4 個額外入口與 4 份舊版檔案逐一符合部署提交。以未登入的獨立瀏覽器驗證舊版 v45 離線重開後連線直達書房、新安裝從主站進入，以及 WebKit 和 Firefox 直接開網址。四次皆核對 17 份快取、藏書、支出、書籤、登入入口與離線備份頁，能返回主站。
- 正式書房資料表的結構與權限已核對，發布後重驗三項匿名存取均遭拒。登入後在兩邊分別從「我的書房 → 設定書房同步 → 開啟書房同步」確認一次即可。舊收藏不必匯入。真人帳號與兩台實機的端對端同步、原 iPhone Safari 和主畫面仍待驗收。PR #45 保持獨立。

- [正式 PR 網頁驗收](https://github.com/Easonlin1018/Anime/actions/runs/51930172909) 包含四組瀏覽器各六項書房同步測試，共 24/24，均已計入 672 項。同步案例採兩個隔離的瀏覽器、正式 SDK、本機 PostgreSQL 與測試身分。轉為可審查時的完整驗收取代較早觸發的同提交網頁排程。
- [Safari 首輪](https://github.com/Easonlin1018/Anime/actions/runs/51930129464/artifacts/17905985710) 已顯示漫畫結果，但 WebDriver 等候回覆時逾時，未完成後續步驟。[第二輪](https://github.com/Easonlin1018/Anime/actions/runs/51930129464/artifacts/17905852328) 及[第三輪](https://github.com/Easonlin1018/Anime/actions/runs/51930129464/artifacts/17907055000) 在 macOS 15 的 Safari 建立工作階段前即逾時，尚未進入站台。第三輪截圖仍為 iOS 主畫面，未啟動 Safari。
- [主畫面首輪](https://github.com/Easonlin1018/Anime/actions/runs/51930129475/attempts/1) 兩組都因 macOS 容量不足未分配到主機。先前 [審查產品的 v7 對照補跑](https://github.com/Easonlin1018/Anime/actions/runs/51927272337/attempts/2) 同樣未分配到主機。該產品的 v46 主畫面已於第一輪通過。最終提交的[主畫面補驗](https://github.com/Easonlin1018/Anime/actions/runs/51930129475/attempts/2) 同時通過 v46 與[歷史 v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/51930129475/artifacts/17906463091)，後者核對的是原 v7 的安裝、獨立模式和離線重開，不列入 v46 功能。
- [改用 macOS 26 的 Safari 候選工作](https://github.com/Easonlin1018/Anime/actions/runs/51933797499/job/160568619794) 等候 15 分鐘後仍未取得可用 Mac，沒有執行測試。[Intel Mac 的紀錄](https://github.com/Easonlin1018/Anime/actions/runs/51935801689/artifacts/17907941121) 在等待模擬器開機時超過執行機器的 240 秒限制。尚未建立 Safari 工作階段，也沒有執行網站互動。[Intel 排程的 v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/51935801689/job/160574938493) 及[原 PR 第四次 Safari 候選工作](https://github.com/Easonlin1018/Anime/actions/runs/51930129464/job/160577668616) 均因 GitHub 沒有分配主機而取消。
- 沿用原 iOS 驗收工作階段 `01a24a60-e1bb-71b0-a872-4cd4be398902` 複核失敗工件。產品與最終提交的差異只在五份說明與索引檔案，以及一份獨立的瀏覽器測試。Safari 執行程式、測試資料、隔離預覽、工作流程皆一致。
- [同一套 Safari 工作流程改用 macOS 26 補測](https://github.com/Easonlin1018/Anime/actions/runs/51933797499/attempts/2)。原 PR 合併頁的 Safari 工作因沒有獲配 Mac 顯示取消，另行執行的工作已經成功。主機上的 Xcode 26.3、iPhone 17、iOS 26.2 不變。最終提交的 v46 通過 13/13，含漫畫搜尋、400 部作品、4,000 筆歷史及 3 個還原點、17 份快取檔案、5 次原生點按及取消首次同步。歷史 v7 獨立對照也通過。

## 合併前候選與驗收範圍

[PR #49](https://github.com/Easonlin1018/Anime/pull/49) 已獲維護者授權發布。從 `40d4c71a6242f26ffa9a663933a85c5a649fd429` 接續。前輪 [v46 交接](LIBRARY-V46-REVIEW.md) 的本機書房和驗證碼測試只屬於當時的產品。正式站、候選和已審查版本請見 [交接索引](handoff-state.json)。[如何啟用及復原](../SYNC_SETUP.md)。

## 候選與實際報告

產品 [`535594e624a6b85deb5349c51ba75e30bec5e662`](https://github.com/Easonlin1018/Anime/commit/535594e624a6b85deb5349c51ba75e30bec5e662)，發行目錄 `1273df10d32b3f32945b7d2595963d932047a056`。網頁驗收取自 [`535594e624a6b85deb5349c51ba75e30bec5e662`](https://github.com/Easonlin1018/Anime/commit/535594e624a6b85deb5349c51ba75e30bec5e662)，Safari 取自 [`535594e624a6b85deb5349c51ba75e30bec5e662`](https://github.com/Easonlin1018/Anime/commit/535594e624a6b85deb5349c51ba75e30bec5e662)，主畫面取自 [`535594e624a6b85deb5349c51ba75e30bec5e662`](https://github.com/Easonlin1018/Anime/commit/535594e624a6b85deb5349c51ba75e30bec5e662)。最新工具 [`7d16f00bff8dbbf3c48795d6675d004e2b5d125c`](https://github.com/Easonlin1018/Anime/commit/7d16f00bff8dbbf3c48795d6675d004e2b5d125c)。本輪網頁、Safari 及主畫面使用同一產品提交，最新工具只在書房同步測試增加重開與併發案例。已比對 21 份資源、資料庫及同步設定，內容一致。

- [Node 與隔離套件](https://github.com/Easonlin1018/Anime/actions/runs/51927272461/artifacts/17903308293) 848/848。21 份產品檔案比對一致，含 17 份離線資源及書房入口。隔離預覽 298 條路徑，不含正式同步連線設定。
- [瀏覽器及升級](https://github.com/Easonlin1018/Anime/actions/runs/51927272461/artifacts/17904477542) 664/664，Chromium、Chromium 觸控、Firefox 及手機 WebKit 各 166 項。跳過 0，重試後才通過 0。Edge 升級 54/54、設定備份 10/10、海報 5 項、容量不足與復原通過。本機 WebKit 升級另驗 53/53。
- [iPhone 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51927272291/artifacts/17904008460) 13/13。iPhone 17，iOS 26.2。從主站冷啟動，核對 17 份檔案。書房直達、未設定同步、離線重開及回主站均通過。主收藏用隔離帳號驗證原生點按與取消。
- [iPhone 模擬器主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51927272337/artifacts/17904423548)。iPhone 17，iOS 26.2。安裝後從圖示啟動一次，確認獨立顯示與書房同步入口。停止來源服務後再次點圖示離線開啟。核對書房網址、原生點按備份及回主站、原進度仍在。

本機 Windows 在 `535594e624a6b85deb5349c51ba75e30bec5e662` 另驗 848/848 項 Node，書房入口、同步、首次使用及整合驗收共 120/120 項，四種瀏覽器設定各 30 項，沒有重試、失敗或略過。書房的 36 項在這 120 項內，數字不相加。另於本機 WebKit 完成 53/53 項服務程式升級與回退。此處與模擬器均使用隔離資料。

[同一個產品的書房同步加測](https://github.com/Easonlin1018/Anime/commit/7d16f00bff8dbbf3c48795d6675d004e2b5d125c) 由四組瀏覽器各跑六個案例，包括跨引擎關閉後重開，以及故意讓兩筆寫入都以第一版為基準再同時提交。共 24/24，沒有重試、略過或失敗。測試使用獨立本機資料和隔離身分。這些數字與整站測試重疊，分開記錄。

### 歷史測試及工具修正

本機 Windows 全套另於 `6e857d16027e06fb6ada8d3eb9e141baac09d090` 重跑，Chromium、觸控 Chromium、Firefox 及手機 WebKit 各 165 項，共 660/660，無重試、失敗或略過。兩個失敗案例均經原步驟重測。Sentinel 在三種瀏覽器設定獨立操作錯檔換檔、還原復原及重開後的同步比對，6/6 通過。該次的產品檔案和兩份書房 SQL 與 `77d1567e6e28199dc7ea33d1d4cf4d5974c0aef9` 一致。

主畫面測試由原 iOS 驗收工作階段 `01a24a60-e1bb-71b0-a872-4cd4be398902` 修正，來源 `18970f60db6b2abdc2b1933ba0ebd87249db2c1e`。整合工具 `d4cf762e646dcbf0ba04bf9030213e08f736835d` 偵測到 QuickPath 教學時，須等整個視窗消失才能繼續。Sentinel 比對原生安裝步驟，獨立核對 21 份產品檔案與資料庫均一致。

合併前的正式站為 v45。維護者已授權發布，正式書房資料表及存取權限已驗證。合併與 Pages 上線結果以 PR #49 的發布紀錄為準。未以真人信箱驗收遠端書房，也未驗收原 iPhone 的 Safari 與主畫面 App。PR #45 保持獨立。

## 本次範圍

- 從主站按「我的書房」或直接造訪 `/Anime/library/`。獨立標題、備份、外觀、資料管理和五個分頁。可回到主站。冷開啟由 [書房入口](../library/index.html) 交回主站啟動，畫面就緒會保留書房網址。沿用同一個安裝、帳號及本機儲存空間。首次載入仍需要網路。
- 主收藏、書房各自有同步入口和各自的備份。只在使用者確認後傳送 `anime-tracker-books/1` 的藏書、購買日期與金額、缺冊目標、閱讀書籤及刪除標記。同一筆費用只存一次，月支出從藏書計算。查詢和登入憑證不會進入書房資料包。
- [同步規則](../releases/series-storage-integration-46/library-sync.js) 依穩定 ID 與上一次核對版本合併兩端變更，保護同名不同冊、下修、刪除與編輯衝突。衝突留給使用者決定。網路回覆遺失時核對前次操作。書房紀錄和帳號的同步狀態分鍵、同交易儲存，備份不攜帶帳號綁定。
- [網頁用戶端](../releases/series-storage-integration-46/library-cloud.js) 與 [資料庫函式](../supabase-library-sync.sql) 分別核對內容、帳號和版本。斷線、切換帳號、另一分頁更新、損壞或本機儲存空間不足均須保留可恢復的內容。未開通書房服務時可用本機和手動備份。

## 修正與獨立重測

| 輸入或操作 | 原結果 | 修正後的檢查 |
| --- | --- | --- |
| 登入 A 並完成書房同步後，以較早的 v46 寫入同一資料庫，修改價錢並刪除另一本書 | 舊寫入可移除內嵌的同步紀錄 | 另存核對基準，舊資料可轉換。Chromium 與 WebKit 的 IndexedDB 仍能辨認 A、在送出前阻止 B、保留價錢與刪除。第二筆寫入失敗會一起回滾。 |
| 直接提交不存在的日期、無效頁碼、空白 ID、錯誤 ISBN 或缺少舊紀錄的資料 | 部分錯誤可在前端以外送入資料庫 | SQL 拒絕，既有資料與版本不動。正常閏日、正整數頁碼和合法連結可通過。 |
| 還原含空字元或不成對 UTF-16 代理字元的筆記 | JSONB 無法保存，使用者找不到該修哪一筆 | 上傳前指出書名與欄位，原文可編輯及備份。未送出寫入，也不遺失同步狀態。修正後每次編輯只傳一次，第二個瀏覽器完整收到中日文、組合字元與表情符號。 |
| 從支出直接記帳，書籤儲存後接著備份 | 支出頁缺少入口，窄螢幕的通知可能遮住控制項 | 直接按「記一筆支出」，補齊日期後看到金額和月份。書籤確認訊息不擋操作，備份與返回都能按。 |
| v45 已裝好後直接造訪書房網址 | 舊離線程式可能把人帶回主站首頁 | 先等新版就緒。在其他頁仍可編輯時會提示儲存並關閉。關閉後按一次重試可進書房，保留主收藏。 |
| 保留完成標記，損壞已下載的書房腳本 | 回線也可能卡在入口，或送出錯誤資源 | 逐檔核對內容，離線時拒絕壞資源，回線後下載完整版本並驗證。只讀稽核不會自行改寫。 |
| 升級後首次看到「作品」立即按下 | 按鈕已顯示但仍無法使用 | 先顯示載入提示，可操作時才出現分頁與備份，刻意延遲資料讀取時四個瀏覽器設定均通過。 |
| 短螢幕從書房前往資料管理 | 舊自動測試仍按主站已隱藏的按鈕 | 確認主站導覽已隱藏，點書房頁首的「資料管理」並檢查可見範圍、命中和「前往書房備份」。四種瀏覽器設定均通過。 |

Sentinel `01a24b97-153e-7322-acae-f1d798c92423`、Scout `01a25af0-d43a-74a3-8d40-c074640489ff`、Palette `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 都沿用原工作階段。獨立查核使用隔離的測試帳號識別和測試資料。各輪只對新的差異和反例補驗。

1. 首輪 `5f09fe08b925468e5c58cb3d6b8788c8c08e9a4f` 發現資料及介面問題。修正於 `d39adddbf2a320ceac9fd1d0edd154a301457850`。Sentinel 執行定向 Node／SQL 122 項、瀏覽器 14 項，另重演前代寫入與交易失敗。Scout 在觸控 WebKit 用 320×500 和 390×844，從空收藏及既有漫畫各走一次。Palette 分別檢查第一屏、遺漏日期、復原、書籤、返回與離線重開，包括 320px 放大 125%。
2. `fc340d35d9c82334a226600a617514df3c47b6c3` 修正無法存入 JSONB 的文字。Sentinel 對 Chromium Touch 及手機 WebKit 做備份還原、表單更正和另端下載。Scout 走三組小螢幕流程。Palette 檢查兩種寬度，390px 可直接重試和返回，320px 放大時可捲動到按鈕，長書名不遮擋。
3. `77d1567e6e28199dc7ea33d1d4cf4d5974c0aef9` 僅改動驗收工具。Scout 核對產品和畫面與前次一致，直接按「資料管理」由自動測試覆蓋。Sentinel 驗證這一輪未降低離線或版本要求，並發現選填證據查詢若一直等待會阻擋驗收。修正於 `73f160a545caa03bfdc9246e16b0d1c44fd8bdce`。將選填區放在按鈕下方，查詢不再阻擋準備離線。Sentinel 在兩引擎讓查詢持續等待，核對可按、版本正確、離線重開及按鈕不移位。本機交叉測試 8/8。

4. `2b2df5818aa3433a65f505220029c5327172ea97` 的正常入口升級通過。Sentinel 另以 Firefox 自動接管損壞版本重現離線首頁送出壞檔。Edge 和 WebKit 故障案例會在回線後卡住。Scout 在三組舊安裝首次點擊都發現操作未就緒。
5. `535594e624a6b85deb5349c51ba75e30bec5e662` 的獨立複驗保留原工作階段。Sentinel 在 Firefox 驗證首頁、書房及損壞腳本離線時皆回 503，恢復連線後從原入口重試，核對 17 份資源並再離線。Edge 和 WebKit 在下載中途另開舊版表單，兩次都保留舊頁控制器、檔案和草稿。既有編輯頁兩次也通過。首次分頁 3/3，離線程式 29/29。Scout 的三種升級與一次新安裝，在手機 WebKit 中第一次看到「作品」即可切換，四組離線重開也可進入書籤、支出及返回。Palette 實測 320×500 放大 125% 和 200% 以及 390×844，載入提示未遮擋可用的操作，200% 時部分分頁需捲動。

6. 測試提交 `7d16f00bff8dbbf3c48795d6675d004e2b5d125c` 把下列兩個重現案例納入 [書房同步測試](../tests/browser/library-cloud.spec.cjs)。與 `535594e624a6b85deb5349c51ba75e30bec5e662` 只有測試檔的差異。四個設定各六項共 24/24，包含原有 16 項及新增 8 項，沒有併入原提交的整站測試總數。重開的設定檔不會由測試程式重新填入主收藏，讀不到原資料即失敗。Sentinel 在獨立工作樹複驗兩個新案例，四個設定共 8/8，核對產品與資料庫檔案相同。初次使用深層目錄時，Windows 的瀏覽器在準備快取時停止。採用新建的短暫存目錄後，四組都完成完整關閉與重開。

## 後端與兩個瀏覽器驗收

兩種驗收分開記錄。

- 隔離 Supabase 測試專案，2026-12-26 07:08 UTC。實際套用此版交易式 SQL，接著在 SQL Editor 執行 [回滾驗證](supabase-library-smoke.sql)。兩個隨機的臨時使用者識別，無信箱、密碼或實際登入。驗證首次儲存、重送、舊版本、缺少紀錄、無效日期與頁碼、跨帳號、禁止直接更新。讀取結果為 `passed`，匿名讀取與執行權皆受限，RLS 開啟。回滾後書房表無測試列，主收藏表仍在，個人讀取及寫入函式權限再次確認。沒有修改正式專案。
- 兩個隔離瀏覽器設定檔使用發行版 Supabase JS 用戶端與本機 PostgreSQL（PGlite），HTTP 傳輸與登入識別由測試提供。A 將購書金額從 317.75 改為 290.50，B 離線把書籤改為 83，重連並重開後兩邊一致、版本為 3、主收藏不變。另驗證相同欄位衝突、取消、刪除、丟失回覆、暫停及帳號切換。[同步流程](../tests/browser/library-cloud.spec.cjs) 和 [專屬網址](../tests/browser/library-route.spec.cjs) 在產品提交合計每個設定 9 項，四組共 36/36。這些數字不代表實體雙機或真實信箱登入。
- 以 Git 中 LF 檔案計算的 SHA-256，資料庫安裝檔 `fb768c62ba8abc4ad0484c9ac575d874af020f0900d88ab5004527fc3ba44ed9`，回滾驗證檔 `6330367e136f9bd6624e86ef3678bafbb35631fce046e0168d428bfb95b15946`。

### 正式書房資料庫

2026-12-26 09:40 UTC，核對正式站設定所指的專案、登入結構、主收藏權限與既有函式。書房資料表及同名函式原本不存在。經維護者授權，在該專案套用已測試的 [書房安裝檔](../supabase-library-sync.sql)，交易成功。

- 資料表已啟用逐列保護，單一查詢規則只讓登入者讀自己的資料。匿名者不能讀寫，登入者不能直接改表。寫入僅開放受限制的函式，固定空白搜尋路徑，核對帳號、資料和版本。
- 八項結構與權限檢查通過。初次雜湊比對發現編輯器將 253 個換行轉為 CRLF。只還原為 LF 後，資料庫函式主體與檔案的 SHA-256 相同，為 `6843048f61ff68f9187bb540761be1992a217b89510346037606482e088b79c6`。主收藏資料表識別與既有寫入函式的比對結果在安裝前後一致。
- 使用正式網站的公開設定，分別對主收藏和書房做零列讀取，並向書房寫入函式送出無身分、無資料的請求。三項均遭拒絕，回應為 HTTP 401、資料庫代碼 `42501`。未讀取任何收藏資料，未在正式環境建立測試帳號或寫入測試紀錄。真人登入、實機跨裝置同步另驗。

### 跨引擎完整關閉與重開

在本機以 `535594e624a6b85deb5349c51ba75e30bec5e662` 重做兩次補充測試。沿用測試資料庫、登入替身和 SDK，改成各自有獨立磁碟設定檔的 Chromium 159 與 WebKit 27.2。兩輪交換停用網路的一端。每輪先以相同帳號開啟兩端的書房同步，核對初始版為 1。

1. 其中一端離線，把書籤從第 49 頁下修到第 33 頁並加入表情符號。關閉整個瀏覽器及設定檔。
2. 保持另一端在線，將金額由 317.75 改為 290.50。核對資料庫版本為 2。
3. 重新啟動剛關閉的瀏覽器，使用同一個磁碟設定檔連網造訪 `/Anime/library/`，不重選書籍或匯入。另一端重開書房並等到資料就緒。
4. 兩輪均保留第 33 頁、筆記、實付 290.50、兩筆原 ID 及主收藏。藏書、書籤各一筆。共三次寫入，最終版本為 3。早期在較長的暫存路徑曾出現離線資源未完成，另一次在書房尚未就緒時讀取，兩者都未列為通過。重測改用獨立的短路徑且核對介面就緒。

### 跨年記帳與同時修改

主控另以 `535594e624a6b85deb5349c51ba75e30bec5e662` 在觸控 Chromium 和手機 WebKit 各驗一次。沿用書房瀏覽器測試的隔離設定與本機 PostgreSQL。這兩次補充實驗獨立計算，沒有加進網站回歸的測試總數。

- 同帳號兩個瀏覽器同步同一本書和一筆書籤。原支出為 2026 年 12 月 1 日的 317.75 元。兩端都離線，分別改購書日為 2027 年 1 月 3 日，改金額為 279.05 元。
- 重連時在測試傳輸層等到兩端皆提交版本 1 才一起放行。第一次更新寫入版本 2，另一次收到版本衝突。重新核對後合併成版本 3。
- 兩個瀏覽器都從介面查看月份。2026 年 12 月為 0 筆、0 元，2027 年 1 月為 1 筆、279.05 元。再次同步沒有額外寫入。原藏書識別碼、書籤和主收藏逐欄相同，兩種引擎都通過。

版本回退另在 WebKit 和 Edge 測試。從 v44、v45 升級後離線重開，退回各自的舊版，再回 v46 均保有三類主收藏、原分組、兩類歷史與刪除紀錄。v44 原有的一筆書籤加上新版新增的一筆保留共兩筆。v45 路徑保留新版新增的那筆。

## 重現與未通過紀錄

- [網頁](https://github.com/Easonlin1018/Anime/actions/runs/51911265939)、[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51911265936)、[Safari](https://github.com/Easonlin1018/Anime/actions/runs/51911265919) · `5f09fe0` · Safari 通過。主畫面書房離線資源只核對到 2/17，修正測試伺服器的來源和連接埠。短螢幕仍按隱藏按鈕、Firefox 首次點擊位移及舊版重開驗收另行修正。未沿用這輪模擬器結果。
- [網頁](https://github.com/Easonlin1018/Anime/actions/runs/51914744023)、[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51914743942) · `77d1567` · 整站 659/660。Firefox 拒絕不完整備份後，第二次用 Enter 開啟原欄位時，驗收工具未收到選檔事件。錯檔已拒絕且沒有出現還原鍵。本機原例 5/5，根因未能確認。改為整個流程持續監聽，兩次都要求收到同一欄位的原生選檔事件。四種設定各三次共 12/12。主畫面第一次排程的 v7 對照通過，候選因沒有取得 macOS 執行機器而取消，沒有測試結果。
- [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51916168175) · `77d1567` · macOS 26 的候選工作亦因 ARM 執行機器不足未取得機器，沒有測試結果。仍固定 iPhone 17、iOS 26.2，改由 Intel Mac 排程。
- 本機測試 · `73f160a` · Windows 659/660，Firefox 換檔通過。手機 WebKit 重開的啟動文件完成時，書房尚未就緒，測試提早讀取。改為先比對書房網址、入口和就緒狀態，再核對筆數、位置、完整資料、主收藏及版本。兩個修訂案例在四組瀏覽器 8/8。
- [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51917216099) · `77d1567` · Intel Mac 的選擇與開機步驟超過 5 分鐘。排程紀錄顯示該步驟於 08:03:04 UTC 開始，模擬器回報開機完成在 08:08:09，未進入候選的安裝與操作驗收。
- [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51914743942/artifacts/17900984916)、[Safari](https://github.com/Easonlin1018/Anime/actions/runs/51914743975/artifacts/17898543863) · `77d1567` · Safari 13/13。第二次主畫面驗收在加入前遇到 QuickPath 教學。原測試的斷言失敗後仍向下執行，截圖顯示教學未關閉。未完成安裝，未認定通過。
- [Safari](https://github.com/Easonlin1018/Anime/actions/runs/51921231364/attempts/1) · `6e857d1` · macOS 26 的 Safari 兩項工作均因 ARM 主機容量不足而取消。尚未執行測試，重排原提交。
- [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51921448882/artifacts/17902826284) · `d4cf762` · QuickPath 教學已關閉、安裝完成。圖示首次啟動後的截圖可見獨立模式與 v46 版本已驗證，XCTest 在同視窗複查仍讀不到獨立模式文字。未完成離線重開，不列為通過。
- [網頁](https://github.com/Easonlin1018/Anime/actions/runs/51917958732)、[Safari](https://github.com/Easonlin1018/Anime/actions/runs/51921231364/artifacts/17902097805) · `6e857d1` · 前輪主產品的 Node 843/843，Windows 及遠端網頁各 660/660、Edge 50/50、WebKit 49/49、Safari 候選 13/13。獨立 v7 參照沒有取得 Mac。新增舊安裝直達驗收時，Chromium 和 WebKit 都曾在同一個瀏覽器第一次造訪書房時回 v45 首頁。新入口需重驗。
- [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51924082882) · `d4cf762` · macOS 26 的首次視窗對照未取得主機，不算通過。改用有書房入口修正的版本，保留第一次啟動及控制項的原生檢查。
- [網頁](https://github.com/Easonlin1018/Anime/actions/runs/51925635036)、[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51925635022)、[Safari](https://github.com/Easonlin1018/Anime/actions/runs/51925635154) · `2b2df58` · 主畫面和 Safari 候選工作都成功，舊版 Safari 對照沒有取得機器，網頁全套因新候選排入而中止。手動損壞快取後，Edge、WebKit 回線仍卡住，Firefox 自動接管後離線首頁仍送出壞檔。Scout 另發現首次分頁短暫不可操作。這輪結果不計入新候選。
- [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51927272337/job/160548029852) · `535594e` · 歷史 v7 對照使用 6a102a4，主畫面顯示儲存空間不足或暫時無法寫入，版本仍待確認。獨立重排該對照，不把它當成新版結果。同次 v46 候選工作 160548029570 首次啟動與離線皆通過。
- 本機測試 · `7d16f00` · 把離線完整關閉與跨年併發寫入固定回歸。首輪跨年 4/4，磁碟設定檔初版因 Windows 長目錄卡在資源下載 0/4。改用獨立的短目錄後重開 4/4，整個同步檔 24/24，Sentinel 另驗新增案例 8/8。

### 重跑方式

1. 在乾淨的候選工作樹使用 Node 24，執行 `npm ci --ignore-scripts`、`npm run check:shell` 及 `npm test`。資料庫測試使用測試用 PostgreSQL，不需開放正式帳號。

2. 安裝 Playwright 對應的 Chromium、Firefox 和 WebKit 後執行 `npx playwright test library-route.spec.cjs library-cloud.spec.cjs`。完整網站使用 `npm run test:web`。先前失敗的小螢幕與選填查詢使用 `npx playwright test collection-start.spec.cjs integration-acceptance.spec.cjs`。

3. 在授權的隔離測試專案執行 SQL 驗證。打開 iOS 報告，核對實際產品與測試提交、原始套件摘要、首次圖示開啟、停止來源後重開及書房路徑。測試帳號結果與真人收信須分列。

4. 發布前先核對主分支與線上版本，執行 `node .codex/agent-registry.mjs check-release 535594e624a6b85deb5349c51ba75e30bec5e662`。預合併比對 `658257e9d384ae9aef99028773ea863235cf82c3` 與 `7d16f00bff8dbbf3c48795d6675d004e2b5d125c` 無衝突，僅活動檔來自主分支，原 v44、v45 及候選 v46 的發行目錄均保持不變。該檢查不等同於正式發布。
