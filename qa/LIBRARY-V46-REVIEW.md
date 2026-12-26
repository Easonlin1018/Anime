# PR #49 我的書房與主畫面登入驗收

本次產品為 `series-storage-integration-46`，產品提交 [`bb90cdc8282a4cecb800a29d60ad78702d534935`](https://github.com/Easonlin1018/Anime/commit/bb90cdc8282a4cecb800a29d60ad78702d534935)，發行目錄 Git tree 為 `9a49ecf8133b1be32f629782e345387780da63d5`。與[交接索引](handoff-state.json)及 [PR #49](https://github.com/Easonlin1018/Anime/pull/49) 對照。正式網站仍為 v45。保留 PR #45 獨立評分站的分工。

## 升級與換機

- 原手機、同一個網站或原主畫面 App 更新後直接開啟。書房讀取原有動畫、漫畫和輕小說，保留原始識別、手動分組、進度、筆記、評分、刪除標記與兩類歷史。升級不需要手動匯回收藏。
- 主畫面 App 可以輸入信件中的驗證碼。登入與首次同步分開，取消首次同步不寫入，正式帳戶及郵件服務這輪均未操作。
- 換機時先移轉主收藏。雲端同步或「資料管理」的主收藏 JSON 都可用。藏書、花費、書籤、想看、手動連結、探索與好友另存於原裝置，在「資料管理 → 書房備份」下載書房檔案，在新環境選檔、核對時間與筆數、確認還原。選檔只會預覽。書房還原會替換現有書房，可切回上一次還原前的內容。兩份備份都可能含私人資料。
- 同機的主畫面 App 和另一個瀏覽器可能各自有本機資料。換機前請在原本有收藏的環境準備備份。

## 可核對的版本

| 階段 | 版本與核對內容 |
| --- | --- |
| 原書房 | v44 產品 `2ac0e2ef9862b3642e6b3808c662b481a1dfb3dc`，原草稿 `10ce7392a472a028db242fa83b6f16a7112e5e13`。見 [26 項功能](LIBRARY-V44.md)與[舊版證據](LIBRARY-V44-REVIEW.md)。 |
| 共同基準 | v45 產品 `cf33a6c66b925273c3026507c72e5969e7b5f390`，PR #50 合併 `607fe532100b961c27539867ae141a07730f6f65`。整合所用 main `bb4a0252e23b184e0465b8f084f2296c99d12b30` 在該合併後僅更新活動資料。 |
| 整合 | `3491c68494f435b365f87815e58436c0d3b7779e` 在原 PR 分支接入 main。18 處衝突已處理，新建 v46 鎖定資源，保留舊發行版本。主收藏登入、同步、備份及書房並存。 |
| 操作修正 | `e9b015dc21a12340b7249991a33097a184cd1b4b` 修正搜尋、首次收藏後的下一步、通知遮擋與書房備份入口。 |
| 選檔修正 | `bb90cdc8282a4cecb800a29d60ad78702d534935` 調整書房預覽、狀態與捲動。相較上一輪只有書房介面、發行頁及 worker 的資源摘要、對應測試變動。這輪的產品版本以此提交為準。 |

## 獨立走查與修復

所有使用者走查採隔離資料及本機回放。下列操作數來自指定環境的測試，不用來推估實際使用率。Scout 與 Palette 先各自操作，再比對反例。資料審查與實作使用不同工作階段。

| 角色 | 沿用的工作階段 | 責任 |
| --- | --- | --- |
| 主控 | `01a24a60-9aeb-77d1-a43b-b7d10a00ef66` | 整合兩版、手機操作修正、驗收與交接 |
| iOS QA | `01a24a60-e1bb-71b0-a872-4cd4be398902` | 整合 Safari 與主畫面測項，來源 `7905f833ce0b2470cd042740ccabdf8642b52088` |
| Web QA | `01a24a60-d284-7710-ac8b-762e427aea4c` | 驗證 v44、v45 升級、離線回退與再次升級，來源 `42b3b59fe01fc3c8b6243906157bcd7beb045d21` |
| Sentinel | `01a24b97-153e-7322-acae-f1d798c92423` | 資料完整性與錯誤路徑，通過 |
| Scout | `01a25af0-d43a-74a3-8d40-c074640489ff` | 第一次使用及兩份備份換機，通過 |
| Palette | `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` | 從使用者視角核對可見性、點擊目標與回復，通過 |

### 首次加入與進度

1. 原整合版在 320 × 500 查無結果時，同一段訊息同時出現在欄位和浮窗。浮窗蓋到搜尋欄與按鈕。加入後與記進度後的通知會影響下一步。Scout 在包含一次拼錯的完整流程需 11 次點擊、4 段捲動和 3 次關閉通知。
2. `e9b015d` 改用欄下文字，結果放在第一次使用的說明之前。第一次成功加入後原位置可選「已加入 · 前往作品」，點兩次都不會寫進度。只有按「看了 1 集」後才有一筆觀看歷史。切頁會收起該頁成功提示，保留儲存警告。320 與 390 寬度均用 9 次點擊完成，分別只需 1 段和 0 段手動捲動。320 的新增按鈕從畫面外的 y552–597 移至 y408–453。
3. Sentinel 在 Chromium 與 WebKit 確認，刪除後點舊入口不會復活作品。明確重加沿用原 ID，已收藏不能再加一份，舊媒體補資料保留進度、評分與筆記。最終版未修改新手指導、搜尋及進度邏輯，沿用這部分的實際操作紀錄。

可重現測試在 [collection-start.spec.cjs](../tests/browser/collection-start.spec.cjs) 和 [library-privacy.spec.cjs](../tests/browser/library-privacy.spec.cjs)。量首屏時僅排除隔離預覽額外注入的版本橫幅。曾測得半個像素以內的按鈕裁切，已讓整張結果卡捲入可視範圍，保留完整可見與實際點擊命中檢查。

### 備份、切頁與換機

1. 整合初版把同步範圍說明放在操作後方，320 × 500 滑到底時狀態被導覽列擋住。調整後觸控 Chromium 和 WebKit 均能讀到同步狀態。資料管理摘要現在能分別前往雲端同步與書房備份。
2. `e9b015d` 把選檔欄留在視窗底部，正確選檔後欄位顯示未選，320 × 500 的預覽可以完全落在畫面外。新測試在兩個觸控環境都量到可見比例 0。最終版保留有效檔名，清楚說明已讀取，選錯主收藏檔時提示資料管理入口。失敗後可重選同名檔。
3. Scout 與 Palette 在 320 × 500、390 × 844 各走直接選對、先選錯再修正。兩人各通過四條路徑。還原鈕上緣分別由 y588 和 y839 移至 y373 和 y679，不需再向下找。取消不寫入且預覽仍在，第二次確認只恢復私人藏書。320 的正確預覽在 y193–417，選錯時也能看見重選欄。
4. Sentinel 在最終版獨立驗證無檔、截斷／缺段、遲到的成功和失敗、使用者移開焦點、取消、確認與撤銷。四段主收藏原始儲存逐一相同。兩個瀏覽器的定向流程 6/6 通過。主控以四種瀏覽器驗證 16/16，涵蓋跨分頁草稿、還原與晚到的讀取。參見 [library-studio.spec.cjs](../tests/browser/library-studio.spec.cjs)、[library-book-draft.spec.cjs](../tests/browser/library-book-draft.spec.cjs)。

### 帳號、離線及復原

- `3491c68` 的 Sentinel 以本機攔截認證及同步端點，在兩個隔離環境測試。登入時主收藏零讀寫，首次同步取消零寫入，確認後一次寫入。接收端已有私人書房仍僅下載，沒有上傳。兩端藏書和金額都未送出。缺觀看歷史的較新雲端快照被拒絕，原內容保留，離線重開資料一致。其後兩輪均逐段核對未改動的身分、主收藏同步、書房儲存與還原核心。
- 舊版備份的未列區段保留原值，明列的空陣列只清除指定區段。主收藏與書房檔交叉選擇均被拒。參見 [home-email-login.spec.cjs](../tests/browser/home-email-login.spec.cjs)、[backup-sections.spec.cjs](../tests/browser/backup-sections.spec.cjs)。
- 最終版用隔離測試信箱及本機資料庫驗證 v45 已登入升級、新登入後同步至獨立評分站的待評分清單。WebKit 和 Chromium 共 4/4。取消零寫入、確認一次、重試沒有新增重複寫入，兩部符合條件的作品可接收，無跨帳戶資料及私人筆記。評分站與正式資料庫均未變更。
- 最終版 WebKit 27.2 升級 49/49。包括 v44、v45 安裝中斷、離線繼續使用舊版、成功更新、離線回退和再次升級。原書籤與更新後新增書籤均可接續。延遲 2500 毫秒的正常快取回覆及漏失重試在 [startup-worker-audit.test.js](../tests/startup-worker-audit.test.js) 驗證，歷史主畫面逾時的原因仍未確認。

### 保留的執行紀錄

- 首輪隔離 WebKit 的兩次持久設定檔冷啟動逾時，改用兩個各自獨立的 WebKit 環境完成同組備份測試。第二輪 Chromium 先有一次在自動查詢前置步驟等不到加入想看，候選重跑 2/2、基準 2/2。此紀錄不計入新版通過數。
- 初版 GitHub [Safari](https://github.com/Easonlin1018/Anime/actions/runs/51866543392) 與[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51866543393) 的候選工作未取得 macOS 執行主機，工作未開始。[初版網頁](https://github.com/Easonlin1018/Anime/actions/runs/51866543513)、[第二版網頁](https://github.com/Easonlin1018/Anime/actions/runs/51868231066) 與[第二版 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51868231071) 因新版接替已取消，不算入最終產品驗收。
- 第二版[主畫面候選](https://github.com/Easonlin1018/Anime/actions/runs/51868231125/artifacts/17881890814) 在 iPhone 17 完成安裝、驗證碼、同步、離線與書房。該次的[獨立 v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/51868231125/artifacts/17881456457) 在 `HomeScreenTests.swift` 讀取獨立模式時失去 XCTest 輔助程序連線。兩者都不能代替最終版測試。
- 最終候選[首輪 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51868921826/artifacts/17881408052) 的 WebDriver 建立工作階段花了 297.171 秒，首次查詢啟動狀態時逾時，尚未操作漫畫。截圖可見首頁與書房入口。模擬器紀錄 `simulator-safari.log` 顯示 00:22:45 UTC 的 WebKit GPU 程序因無回應退出，沒有證據把原因歸於漫畫搜尋。該輪 v7 網站對照未取得主機。沿用原提交、裝置條件及測試門檻重新執行。
- 最終候選[首輪主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17881539962) 等待首頁標題 40 秒後停止。XCTest 的 `HomeScreenTests.swift` 第 33 行未通過。首次請求是 `/Anime/`，未呼叫準備頁，15 份發行資源均回應 200。截圖 `65397ECD-D752-4F5A-A9D3-CB70E8D6328A.jpeg` 可見 Safari 的「Start Page」卡片與載入中狀態，當下沒有可讀取的作品頁面。卡片在導覽前已存在，僅憑這輪不能確定造成停頓的原因。未進入安裝步驟。
- 最終候選[第一輪瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/51868921777/artifacts/17882070591) 通過 598/600。Firefox 兩項失敗分別是離線重新載入時的 `NS_ERROR_OFFLINE` 及第二次開啟檔案選擇器逾時。前者在本機以原版重現 2 次。後者的追蹤檔顯示連續兩次點擊的位置相同，第二次沒有收到選檔事件。本機未重現後者，無法僅憑間隔推論瀏覽器成因。

## 瀏覽器重測範圍

[測試調整 `7d47c19cd8be2b31fee4b62830797c51c4fc13fe`](https://github.com/Easonlin1018/Anime/compare/bb90cdc8282a4cecb800a29d60ad78702d534935...7d47c19cd8be2b31fee4b62830797c51c4fc13fe) 僅變更兩個測試檔。原有產品審查保持有效。原 Sentinel 獨立核對差異並在 Firefox 複驗兩項均通過。主控在桌面 Chromium、觸控 Chromium、Firefox 與行動 WebKit 各執行這兩項兩次，16/16 通過。

- [離線重新開啟](../tests/browser/home-email-login.spec.cjs) 先斷線，再移除測試用請求攔截，讓瀏覽器以自己的 Service Worker 接管導覽。核對離線狀態、接管路徑、快取版本、主收藏與書房資料。
- [書房備份](../tests/browser/library-studio.spec.cjs) 桌面首次以滑鼠開啟選檔器，再用鍵盤重選。觸控裝置兩次都點按。每次均等待真正的選檔事件，驗證錯檔被拒、同檔名可重選、預覽可見、還原及撤銷。檔案選擇器等待上限改為 15 秒。
- [產品打包](https://github.com/Easonlin1018/Anime/actions/runs/51868921777/artifacts/17879634634) 與[重測打包](https://github.com/Easonlin1018/Anime/actions/runs/51871603204/artifacts/17881723901) 各通過 816/816 項 Node 測試。從兩個工件分別解析隔離預覽的 294 個路徑，以 Git 原始內容逐一檢查首頁、Service Worker、圖示與 15 份發行資源。兩包共同比對的 18 個檔案 SHA-256 完全相同。首頁為 `cb96dc6e39029b5918faf3b688cfce7cbc956277e24ae29958dd2a472c18a607`。隔離設定及回放資料不作為正式服務已驗收的證據。

## iPhone 模擬器的同步切頁

[第二輪 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51868921826/artifacts/17882421189) 在同一產品通過前 11 項，包含離線重開。最後一項在第二次從「資料管理」前往「雲端同步」時失敗。WebDriver 首次回報未收到點擊，重試時按鈕無法操作。失敗截圖為「外觀」對話框。這次尚未點到「立即同步」，因此無同步驗收結果。

本機以 402 × 874、390 × 688、320 × 500 的 WebKit 與 Chromium 逐幀讀取命中位置。320 寬的部分場景從 309 移到 439，沿用舊座標會點到別處。這可重現過期座標，無法單憑畫面確定雲端的錯誤由同一原因造成。

[Safari 同步操作](../tests/browser/ios-simulator-safari.cjs) 在兩次連續讀到穩定位置及命中目標後才送出點擊，確認事件送達。若點到其他按鈕、出現其他對話框或操作結果不明就停止。同步流程要求可信點擊一次、讀取一次、取消後零寫入、未綁定、原有收藏與書房不變。兩種瀏覽器均測了正常操作和延後送達，隔離測試共 12/12 通過。這組本機結果與 Apple 模擬器結果分開計算。

兩份模擬器工作流程允許額外兩個瀏覽器測試檔及此驗收文件的差異。仍須確認產品為祖先提交，從原提交另建工作樹、檢查版本資源雜湊，並核對模擬器實際執行的產品與首個路徑。

## 完整重測

- [四組瀏覽器完整重測](https://github.com/Easonlin1018/Anime/actions/runs/51871603204/artifacts/17882563842) 在工具 `7d47c19cd8be2b31fee4b62830797c51c4fc13fe` 通過 600/600。Chromium 桌面、Chromium 觸控、Firefox 及行動 WebKit 各 150 項。報告沒有略過、不穩定或失敗的案例。Edge 50/50 升級、五項封面儲存、十項設定與備份均通過。配額不足後回復原值、大型匯入、過大檔案拒絕、離線重開及撤銷後的作品和歷史均已核對。
- 在行動 WebKit 另測六個點擊時序情境。若阻擋、誤中其他按鈕、收到非可信事件或傳輸錯誤，檢查會停止。事件延後送達時只送出一次。模擬原生提示吃掉第一次點擊時，只有在網頁尚未收到事件的情況下再試。
- [主畫面第二輪](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17882671714) 在全新模擬器依舊沒有取得首頁標題。這次本機服務只記錄了首頁，XCTest 顯示 Safari 仍在載入且原生起始頁卡片尚在，該輪截圖未成功輸出。
- [Safari 更換主機](https://github.com/Easonlin1018/Anime/actions/runs/51873457893/artifacts/17882284167) 鎖定產品與工具 `73c5b16f14ff213935e0308ff0fadb156a718471`。Intel 模擬器在作業系統資料遷移階段啟動逾時，未操作網站。
- [驗收調整 `bd87d1be9bd2e08e96df8176f6fa78986282fd42`](https://github.com/Easonlin1018/Anime/commit/bd87d1be9bd2e08e96df8176f6fa78986282fd42) 只在首次導覽前處理原生 Safari 自訂起始頁卡片，限制在該卡片內的關閉按鈕，沿用 40 秒標題門檻。新增伺服器回應完成或中斷紀錄，可另選 Intel 主機。仍驗證首頁雜湊、第一次路徑、快取、原生安裝、獨立開啟與關站後重開。
- [Safari 送出點擊但進入文字選取](https://github.com/Easonlin1018/Anime/actions/runs/51874368073/artifacts/17883801093) 的 11 項已通過，最後從「我的書房」進入資料管理時，兩次座標一致，網頁都未收到點擊。截圖顯示「資料」反白及複製選單。未進入同步前就失敗。此後改在按鈕內避開字形的位置使用明確的短按手勢，並核對「資料管理」的作用中狀態和同步入口。仍要求可信點擊，加驗 3 個還原點在取消前後的內容摘要。兩種引擎的本機觸控驗證 12/12，含模擬延遲送達。另以完整同步檢查測試 402 與 320 寬，4/4 通過。

### 歷史對照

- v7 固定為 `6a102a42fb0a4194acba6a6fec389c6490dd86fc`。[Safari 準備離線資源逾時](https://github.com/Easonlin1018/Anime/actions/runs/51868921826/artifacts/17880743934)，再由[另一台主機](https://github.com/Easonlin1018/Anime/actions/runs/51873457893/artifacts/17883002225)通過 HTTPS、版本與資源檢查。v7 主畫面[第一輪](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17882537139)在獨立模式未取得驗證標籤，[第二輪](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17881479957)完成安裝、獨立開啟及停止服務後重開。這些結果單獨保留，均不計入 v46。
