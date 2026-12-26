# 我的書房獨立審查與交付紀錄

> 這頁保存先前產品 `2c07988` 的證據。後續的使用者走查、退件、資料競態與修復由[本次使用者驗收紀錄](LIBRARY-V44-UX.md)接續。請以[交接索引](handoff-state.json)核對目前候選。

2026-12-20 · [PR #49](https://github.com/Easonlin1018/Anime/pull/49) · [功能與操作](LIBRARY-V44.md) · [交接索引](handoff-state.json)

本輪[候選](https://github.com/Easonlin1018/Anime/commit/2c079880e57f3665883bdfb3054f9137a13ba95e)為 `2c079880e57f3665883bdfb3054f9137a13ba95e`，保留草稿。基準指向 `751bec0d43ff2916edea3d602514f294d821ee5e`。[正式站](https://easonlin1018.github.io/Anime/) 保持 v43，評分系統 PR #45 維持原狀。下列數字分開計算，不將前一版的通過數累加到本次結果。

## 最終產品的證據

| 項目 | 結果與核對內容 | 原始證據 |
| --- | --- | --- |
| Node 與打包 | 813/813，Node v24.22.3。隔離驗收包的 271 個路徑和本機建置相符，文字檔統一換行後比對。首頁、worker 和 14 項產品資源逐位元相符。無正式帳戶設定。 | [工作流程](https://github.com/Easonlin1018/Anime/actions/runs/50571709793) · [產物](https://github.com/Easonlin1018/Anime/actions/runs/50571709793/artifacts/17343252856) |
| 網站操作 | 468/468。Chromium 桌面 117、觸控 117、Firefox 117、手機 WebKit 117。 | [工作流程](https://github.com/Easonlin1018/Anime/actions/runs/50571709793) · [產物](https://github.com/Easonlin1018/Anime/actions/runs/50571709793/artifacts/17344201447) |
| 升級、容量及還原 | Edge 48/48，含 v43 升級中斷和離線保護。設定備份 10/10，另驗封面、跨分頁與額度用盡後還原。 | [工作流程](https://github.com/Easonlin1018/Anime/actions/runs/50571709793) · [產物](https://github.com/Easonlin1018/Anime/actions/runs/50571709793/artifacts/17344201447) |
| WebKit 升級 | Windows WebKit 27.2 成功 47/47，包含 v43。此為主控本機執行。 | [升級測試](../tests/browser/service-worker-upgrade.cjs) |
| 本機雙向回退 | Edge、WebKit 各用獨立資料從 v43 升至 v44，新增第 57 頁書籤，再退回 v43。記一次進度後重升 v44，關網另開分頁，書籤、進度、評分、筆記和兩筆歷史均保留。每次都先確認實際接管的版本及快取雜湊。 | [回退起點](https://github.com/Easonlin1018/Anime/commit/5746d4005d9670a957dcf82360a610cdab1dc8af) · [產品](https://github.com/Easonlin1018/Anime/commit/2c079880e57f3665883bdfb3054f9137a13ba95e) |
| 手機及桌面排版 | 320、390、1380 px 已實測，標準字級的五個分頁、五個篩選與四項藏書工具均呈單列。字級放大至 200% 時可換行。 | [測試](../tests/browser/library-studio.spec.cjs) |
| iPhone 模擬器 Safari | 11/11。iPhone 17、iOS 26.2、arm64。冷啟動、受保護匯入、部分備份先取消再確認、400 部作品、4,000 筆歷史與 3 個還原點、小說、原作接續、版別、想看及離線。 | [工作流程](https://github.com/Easonlin1018/Anime/actions/runs/50573049159) · [產物](https://github.com/Easonlin1018/Anime/actions/runs/50573049159/artifacts/17344098693) |
| 主畫面 Web App | iPhone 17、iOS 26.2、arm64。在 Safari 安裝，從主畫面獨立啟動，伺服器切離線後重開並看到書房。原始記錄有 standalone、offline 和 library offline 三個獨立結果。 | [工作流程](https://github.com/Easonlin1018/Anime/actions/runs/50571709785) · [產物](https://github.com/Easonlin1018/Anime/actions/runs/50571709785/artifacts/17344646252) |

兩份 iPhone 模擬器報告均從 `/Anime/` 開始，沒有預先載入請求。核對 `safari-report.json`、`final-preview.json` 及 `xcodebuild.log` 的實際版本。另跑的 v7 參照環境有獨立結果，不列入 v44 通過數。自動化中的外部資料使用測試回放。下節另列公開來源實查。GitHub 產物有保存期限，交接索引保留版本、執行連結與關鍵結果。

| 比對對象 | 核對值 |
| --- | --- |
| 產品目錄 Git tree | `96143d81f6cf8f148fa3a47c1fa3b2342319da88` |
| 首頁 SHA-256 | `72fde9453efedf8ff63b7f51e88446d2890bf5129db6e8a5f9a8cc7c7ef6f109` |
| v44 App HTML SHA-256 | `46cc4af9d0673c174fe1e4c7b491c63b29d9edb387d07fd7bf7f8ba4ca52ee5a` |
| 隔離包伺服器模組 SHA-256 | `98ea614b5215d3e74c52d936736d0fc43886661610b5a8d0db23a6792336bd1b` |

## 26 項功能的驗收索引

編號依[原始範圍](LIBRARY-V44.md#驗收矩陣)。表內區分規則測試、瀏覽器操作、公開資料與系統功能，避免把一種驗收當作另一種。

| 項目 | 已查核行為 | 證據 |
| --- | --- | --- |
| 01 新動態、06 續作 | 標已讀、改回未讀、加入想看、斷網重開。已刪除或關聯矛盾的續作不列入。 | [瀏覽器操作](../tests/browser/library-studio.spec.cjs#L144)、[衝突](../tests/library-core.test.js#L98)、[Safari](https://github.com/Easonlin1018/Anime/actions/runs/50573049159) |
| 02 台灣出版、15 預購 | 區分台日出版、不同格式、預購和個人提醒。日版完結不會中斷台版查核。 | [公開書目](BOOK_SOURCES.md)、[提醒](../tests/library-books.test.js#L89)、[完結後出版](../tests/library-books.test.js#L204) |
| 03 作品、04 接續、05 順序 | 交換 ID、變更證據、比對手動連結。按季及版別分開，衝突與循環不給確定結論。另查實際來源。 | [作品規則](../tests/library-core.test.js#L27)、[關聯與離線](../tests/browser/library-studio.spec.cjs#L294) |
| 07 年度回顧、12 成就 | 以台北年界算實際紀錄與重看。無歷史時不將總進度列為今年活動。 | [歷史](../tests/library-reader.test.js#L29) |
| 08 名片、10 好友、11 契合度 | 檢查圖片文字、過期預覽、只分享選取欄位、匯入版本及雙方明示評分的交集。裝置分享面板待驗。 | [書單](../tests/library-reader.test.js#L64)、[跨分頁](../tests/browser/library-privacy.spec.cjs#L68) |
| 09 推薦、13 今天看什麼 | 建議列明理由，已看完作品不進入可看名單。指定剩餘時間時排除片長不明者。 | [排序和時間](../tests/library-core.test.js#L98)、[切換可用時間](../tests/browser/library-studio.spec.cjs#L144) |
| 14 實體書、16 支出、18 書籤、19 電子書 | 比對版別、跨月金額、缺卷與頁碼。另用兩個瀏覽器核對同卷不同 ISBN、改價、取消刪除、確定刪除與離線重開。 | [藏書](../tests/library-books.test.js#L60)、[還原](../tests/library-store.test.js#L25)、下方流程 |
| 17 條碼 | 測試 ISBN-10、ISBN-13、全形輸入、反向與直式條碼影像，實機鏡頭權限與取景待驗。 | [輸入](../tests/library-books.test.js#L11)、[解碼](../tests/library-books.test.js#L344) |
| 20 韓國網漫、21 日本網路小說、22 視覺小說、23 動漫遊戲 | 區別同名來源、媒體種類與用途，驗證進度、閱讀入口、路線及平台存取。 | [資料還原](../tests/library-explore.test.js#L16)、[公開來源與操作](LIBRARY-EXPLORE.md#驗證) |
| 24 聲優與製作公司、25 周邊、26 巡禮 | 核對人物與公司、暫停與移除、部分來源失敗、預購與到貨時間、地點及顯示地圖前的操作。 | [追蹤](../tests/library-explore.test.js#L150)、[提醒與地圖](../tests/library-explore.test.js#L271)、[手機表單](LIBRARY-EXPLORE.md#驗證) |

### 紙本和電子版的支出核對

在獨立空收藏中，待原站啟動完成後，從「我的藏書」輸入同一卷的紙本、電子書及兩個不同書號。用臨時測試金額 179.50 和 125.25 驗算當月台幣合計 304.75。把第一筆改為 170.75，合計 296。斷網重開、取消刪除都維持兩筆。確認刪除紙本再離線重開，僅剩電子書、平台與 125.25。測試值只用於驗算，沒有作為書價或真實購買紀錄。

320 px WebKit 和 1280 px Chromium 都經過六次合計核對，主收藏、作品關聯和兩種歷史維持原值。第一次 WebKit 比對抓到作品關聯從未初始化變為空清單。查到[既有開站初始化](../releases/series-storage-integration-44/cross-media.js#L2128)會在頁面就緒後完成。重測先核對初始空清單，再逐位比對儲存值，保留原來的精確檢查。

## 部門互相複驗

主控工作階段 `01a24a60-9aeb-77d1-a43b-b7d10a00ef66` 負責範圍、作品及來源整合、備份與版本控管。以下為本輪 9 個沿用工作階段。本機 Registry 共有 52 次派工，包含主畫面逾時的唯讀診斷和驗收工具差異核對。審查與試用回報互相獨立，主控無法以程式測試代簽。

| 工作及制衡方式 | 工作階段 | 派工 |
| --- | --- | ---: |
| Sentinel 審作品身分、資料完整性及每輪修復 | `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` | 12 |
| Scout 從空收藏及已收藏兩條路徑操作，退回入口與返回問題 | `01a25af0-d43a-74a3-8d40-c074640489ff` | 8 |
| Palette 負責書房排版、窄螢幕、缺圖替代及多主題，Scout 另測觸控 | `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` | 8 |
| 書目、藏書、ISBN 及版別資料保護 | `01a26023-d5ea-7843-897d-e51c279d3112` | 5 |
| 足跡、好友分享與匯入保留歷史的回歸 | `01a24ad2-3b7a-7a82-95b3-1f9693e404c8` | 4 |
| 探索、公開資料、跨分頁啟動診斷 | `01a24b97-0015-7c92-b66c-1a41b339a377` | 3 |
| 換機稽核，獨立以兩個瀏覽器設定檔執行匯出與還原 | `01a24b97-153e-7322-acae-f1d798c92423` | 2 |
| WebQA 核對公開來源、首頁資源與離線重開 | `01a24a60-d284-7710-ac8b-762e427aea4c` | 5 |
| iOS QA 核對實際 MobileSafari、主畫面安裝及備份 | `01a24a60-e1bb-71b0-a872-4cd4be398902` | 5 |

### 確實攔下的問題與重測

| 重現條件與原結果 | 處理、版本與證據 |
| --- | --- |
| 來源不足時出現已播出或確定的原作接續，也可能跨分頁沿用已取消分享的選項。日版完結後仍有台版出版資料被漏掉。 | [cb21734](https://github.com/Easonlin1018/Anime/commit/cb21734e69eb801580a921a95ab7ad375474325a) 初審退回，至 [892a55d](https://github.com/Easonlin1018/Anime/commit/892a55dcaeb874b4a5aeb062760c10c5fc6ec230) 已限制關聯、日期及接續證據，分享時重新確認當下可分享狀態，台版維持獨立查詢。見 [來源](../tests/library-core.test.js) 和[分享](../tests/browser/library-privacy.spec.cjs)。 |
| 兩個分頁先後查詢，較早的回應晚到，撤回的續作可能重現。只對某一分冊有效的識別碼也被錯用。 | [b46f176](https://github.com/Easonlin1018/Anime/commit/b46f1764604a889be4279f2e2dbdd85aca03a72b) 退回，[e72dc51](https://github.com/Easonlin1018/Anime/commit/e72dc518745c7153cb9d760cd8f3ddfd748b8b2a) 改按請求順序合併，檢查分冊限定。[67cb672](https://github.com/Easonlin1018/Anime/commit/67cb6725f45fd01cce3ce997f0c3d446c74171de) 另發現作品撤回後仍有舊指南及來源種類錯配，[f633491](https://github.com/Easonlin1018/Anime/commit/f633491069b7c6342fb4002a33f84933762089d9) 補上跨分頁重查及型態驗證。 |
| WebKit 雙頁同開偶發第二個分頁逾時。舊版同一個 worker 回覆超過兩秒後不再查詢。 | [613c4a2](https://github.com/Easonlin1018/Anime/commit/613c4a2c0bc7d8bb53b3ddc2613cd4ad15a72a04) 及 [f6ed071](https://github.com/Easonlin1018/Anime/commit/f6ed071effeb31e22f845dec4a4211e8ca403db4) 要求啟用中的分頁也須通過當前快取查核，允許晚到與重試，保留 15 秒截止與失敗保護。原 8 輪有 1 次失敗，修正後 8 輪無失敗。另測 [2500 ms 慢回應及壞雜湊](../tests/startup-worker-audit.test.js)。 |
| 部分主收藏備份未帶看過或讀過的歷史，覆蓋時卻清空。損壞的書籤也能通過預覽。 | [f6ed071](https://github.com/Easonlin1018/Anime/commit/f6ed071effeb31e22f845dec4a4211e8ca403db4) 換機測試退回，[8ac93ac](https://github.com/Easonlin1018/Anime/commit/8ac93acbfb6e39b4a2236b760470e200e0771319) 及 [55e4dfd](https://github.com/Easonlin1018/Anime/commit/55e4dfd466ed397fa9bb5e66afaec5a4ea1f6af1) 修正。缺段保留，明列為空才按確認清空，必要欄位不完整拒絕。兩種歷史、取消、確認、重開及復原見[操作測試](../tests/browser/backup-sections.spec.cjs)。 |
| 同一備份內兩份歷史互相矛盾，或只提供媒體清單時丟掉手動標題。動畫與漫畫重用本機編號可能挪用既有歷史。 | [15b1fd8](https://github.com/Easonlin1018/Anime/commit/15b1fd816c053ce3882309b22d628126d4b0e220) 修正第一輪，雙設定檔換機複驗後 Sentinel 仍能重現漫畫來源改掛。[fedb738](https://github.com/Easonlin1018/Anime/commit/fedb73886b0b5bd45cb6a82685652bd9453e272f) 修正，獨立 40/40、行動瀏覽器操作 18/18，另驗 [儲存完整性](../tests/storage-backup-integrity.test.js) 與[同步防護](../tests/browser/cloud-sync-safety.spec.cjs)。 |
| 首頁誤選書房備份只能看到內部欄位名稱。 | 原版 Scout 實測，主控以相同選檔路徑驗證原結果。[2ffff26](https://github.com/Easonlin1018/Anime/commit/2ffff26c99e5421e9d14b361c9b029b1db294d94) 改為依檔案內容指出書房或好友入口。Sentinel 改檔名、加入 BOM、改巢狀欄位，手機 Chromium 與 WebKit 18/18。Scout 在 320 與 390 px 依指引進到正確預覽，再改選主收藏合併。Palette 加測 1380 px。三種尺寸可操作且無橫向溢位。見[受保護選檔](../tests/browser/collection-start.spec.cjs)。 |

先前 [主畫面安裝](https://github.com/Easonlin1018/Anime/actions/runs/50561143681) 在 v7 參照流程遇到 QuickPath 系統提示。[ba7a863](https://github.com/Easonlin1018/Anime/commit/ba7a86398cdde5640189c72ecc0cb299a67862f3) 改由原生測試處理首次安裝提示，後續[跨版安裝重測](https://github.com/Easonlin1018/Anime/actions/runs/50563837302)通過。[f6ed071](https://github.com/Easonlin1018/Anime/commit/f6ed071effeb31e22f845dec4a4211e8ca403db4) 的 [Intel Safari](https://github.com/Easonlin1018/Anime/actions/runs/50563837282) 因截圖逾時失敗，此次沒有算通過。[fedb738](https://github.com/Easonlin1018/Anime/commit/fedb73886b0b5bd45cb6a82685652bd9453e272f) 的 [Intel](https://github.com/Easonlin1018/Anime/actions/runs/50565852448)、[Apple Silicon](https://github.com/Easonlin1018/Anime/actions/runs/50565856412)、[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/50565852479)及[整站](https://github.com/Easonlin1018/Anime/actions/runs/50565852419)均已通過。最後因首頁檔案指引更動，再對 [2ffff26](https://github.com/Easonlin1018/Anime/commit/2ffff26c99e5421e9d14b361c9b029b1db294d94) 分別驗收，之後的文字放大版面另由目前候選驗收。

### 早期候選 2ffff26 的主畫面啟動逾時

[第一次執行](https://github.com/Easonlin1018/Anime/actions/runs/50567256423/attempts/1)中，候選從 `/Anime/` 開啟，XCTest 第 10.72 秒起等標題 40 秒，第 32.79–51.11 秒間的一次畫面查詢耗時 18.32 秒。第 57 秒的輔助使用快照仍顯示「正在開啟 Anime Tracker…」，約第 61 秒才出現標題。此時尚無版本、安裝、獨立模式及離線的通過標記。[第一次的原始報告](https://github.com/Easonlin1018/Anime/actions/runs/50567256423/artifacts/17342405625)保留失敗，進一步原因尚無法確定。只重跑失敗的工作，前後未改產品、測試或逾時長度。[同一版本第二次執行](https://github.com/Easonlin1018/Anime/actions/runs/50567256423/attempts/2)通過。上表另列最新產品的全新結果。

Safari 完成實際操作後，補收最近八分鐘的系統日誌時遇到 `ENOBUFS`，未產生完整的系統日誌。此項在測試結束後才執行。完整的 11 個操作結果、版本、截圖及雜湊核對仍在 Safari 產物中。

### Firefox 選檔與診斷紀錄

[早期整站驗收](https://github.com/Easonlin1018/Anime/actions/runs/50567256429)在 2ffff26 通過 463/464。[失敗追蹤](https://github.com/Easonlin1018/Anime/actions/runs/50567256429/artifacts/17342218459)顯示 Firefox 完成第一個檔案的路徑及資料檢查，第二次按鈕點擊完成，但測試沒有收到第二次選檔事件。本機原測試連續 10 次未重現，無法確認是網站本身的錯誤。

主控分兩次修訂驗收工具，見 [ae8da6c](https://github.com/Easonlin1018/Anime/commit/ae8da6c342807f50fdfdd2220b1ec8a261e5622e) 與 [d653fdc](https://github.com/Easonlin1018/Anime/commit/d653fdc2c8c441f42b9b9e4db374239a51292ffb)。[差異](https://github.com/Easonlin1018/Anime/compare/2ffff26c99e5421e9d14b361c9b029b1db294d94...d653fdc2c8c441f42b9b9e4db374239a51292ffb)只有以下三個檔案。Sentinel 另行核對兩次工具變動。兩次都沿用 2ffff26 的產品目錄，其後修正大字排版才有新的產品 SHA。本輪 Node、整站、Edge、WebKit、隔離包與 iPhone 兩種模式均核對同一個最終產品 SHA。

- [首頁匯入測試](../tests/browser/collection-start.spec.cjs)持續接收兩個選檔事件，逐次檢查實際欄位，關閉通知後再開。兩次都要取得正確檔案選擇器、看到正確的提示，也要確認主收藏、書房、兩份歷史都不變。本機 Firefox 20 次及其他三個瀏覽器環境均通過，[工具版整站](https://github.com/Easonlin1018/Anime/actions/runs/50569383738)另通過 464/464。
- [Safari 測試](../tests/browser/ios-simulator-safari.cjs)將結束後的日誌直接寫檔，原本 25 秒只讀到 2,527,207 位元組便逾時。調整為 90 秒只用於測試結束後匯出系統日誌，查詢條件與實際操作的等待時間不變。最終產品 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/50573049159) 驗收後完整匯出系統日誌，共 3,416,810 位元組。
- [主畫面測試](../tests/ios-pwa/HomeScreenTests.swift)保留第一次等待表單關閉。第一次未確認時仍要檢查、必要時補按一次並再次確認，失敗直接結束。原本[工具版 ae8da6c](https://github.com/Easonlin1018/Anime/commit/ae8da6c342807f50fdfdd2220b1ec8a261e5622e)在 [v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/50569383590/job/156037499156)與 [v44](https://github.com/Easonlin1018/Anime/actions/runs/50569383590/job/156037499473)均遇到系統安裝表單已關閉卻再次向 Safari 查詢，前者失聯、後者逾時。兩者都能找到預期圖示，這一輪未完成啟動。[ae8da6c 第二輪](https://github.com/Easonlin1018/Anime/actions/runs/50569383590/artifacts/17343306940)通過。iOS QA 對照兩份失敗紀錄與成功紀錄，Sentinel 再核對修正沒有改變真正點選圖示、獨立模式、版本及離線驗收。

在 [d653fdc 的 Safari](https://github.com/Easonlin1018/Anime/actions/runs/50570857661/artifacts/17343921183) 中，Apple WebDriver 啟動，但第一個網址指令沒收到回覆，截圖仍是空白 Safari。這次無法判定原因，保留失敗。[其 Web 流程](https://github.com/Easonlin1018/Anime/actions/runs/50570857670)因新提交取代而取消，未計入通過數。

### 大字模式與獨立複測

主控在 320 × 568 視窗將根字級放大到 125%，「已讀」超出篩選區 26 px，200% 時需要左右捲動。Sentinel 以舊樣式獨立重現，文件寬達 496–497 px。Palette 將書房分頁、篩選、藏書和離線提示改成按空間換行，按鈕保留至少 44 px，不裁文字。先以候選樣式完成 423 筆版面及操作量測，再由主控整合 CSS 雜湊。既有全站主導覽有固定 12 px 字級，單獨放大根字級時不跟著變化，這次沒有改動該區域。

- [整合差異](https://github.com/Easonlin1018/Anime/compare/d653fdc2c8c441f42b9b9e4db374239a51292ffb...2c079880e57f3665883bdfb3054f9137a13ba95e)限於新樣式、worker 中的 CSS 摘要及[放大字體回歸](../tests/browser/library-studio.spec.cjs)。標準字級和大字測試在四個瀏覽器環境共 8/8，包含 320、390、620、844 px 及 125–200% 的組合。每個篩選都要能點選和按 Enter，離線備份也須可開啟。
- Scout 以觸控模擬 WebKit 操作 320 px 的 100%、125%、200% 和 390 px 的 150%。四組均逐一使用五個篩選、四個藏書工具，斷網另開、下載書房 JSON 並返回。
- Sentinel 以 Chromium、WebKit 和 Firefox 獨立核對。中止本機伺服器後實際斷線重開，核對 14 項資源、主收藏、兩種歷史與書房資料。新版本在 320 px、200% 時維持 320 px 文件寬。其餘資料和作品處理程式未變，沿用先前逐項稽核。
- 主控另驗鍵盤、橫向畫面與減少動態效果。Chromium 及 WebKit 在 125% 與 WebKit 在 200% 共操作 54 次分頁切換，確認區域名稱、鍵盤焦點、可見按鈕名稱和頁面寬度。此項為本機操作測試，沒有包含實體 iPhone VoiceOver。

## 公開資料和離線實查

WebQA 在乾淨 Edge 的 390 與 1380 px 視窗分別打開產品首頁，用《藥師少女的獨語》的公開動畫及小說識別核對雙向關聯。每種尺寸的七次外部查詢都回應 HTTP 200，可由瀏覽器讀取。從首頁斷網另開分頁，書目和接續指南仍可見，未發出外部請求。另測封鎖第三方網路的空收藏啟動。三次都由網站自行接管，14 項檔案一致。沒有將測試書目寫入正式網站或建立個人觀看及閱讀歷史。

- [台日出版與書目證據](BOOK_SOURCES.md)中台灣版和日本版一般版第 16 冊分開，台灣紙本與電子書有各自 ISBN。出版日期不能代替預購開始日。
- [原作接續和引用依據](LIBRARY-V44.md#公開資料交叉驗證)中第 1 季對應第 1–2 卷，第 2 季對應第 3–4 卷。接續提示可見第 3、5 卷與可能省略、重排的說明。這是本次實查範例，沒有以作品名稱或編號分支。
- 先前在不同版本重現的反例是自動測試，未當作公開搜尋結果。獨立操作的報告存於主控端，公開分支僅保留必要的結果與重現說明。

## 此次產品的模擬器紀錄

[主畫面第一輪](https://github.com/Easonlin1018/Anime/actions/runs/50571709785/artifacts/17344022588)已請求本機網站。等待 40 秒後，XCTest 的無障礙資訊仍是 Safari 開始頁，找不到網站標題，未進入安裝。原始結果保留失敗。同一個產品重新執行完整安裝和離線流程。

[Safari 第二輪](https://github.com/Easonlin1018/Anime/actions/runs/50571709788/artifacts/17343114924)已啟動 MobileSafari，但 WebDriver 第一個網址指令逾時，留下的截圖全白，沒有進入網站操作。這次與第一輪中斷位置不同，根因尚未證實。兩次 Intel 執行都保留失敗，改以同一提交、同一個工作流程的 Apple Silicon 主機執行，未更改產品、測項或逾時。

[Safari 第一輪](https://github.com/Easonlin1018/Anime/actions/runs/50571709788/artifacts/17343349999)在保存第 08 張舊漫畫片名畫面時中止。該步已核對繁中名稱、手動名稱和第 23 話進度，接著 simctl 和 WebDriver 截圖都逾時，後面的測項未完成，此輪列為失敗。上表列出同一產品的完整通過紀錄，未省略截圖。主控另核對兩份檔案中的裝置與提交、PNG 的完整性及原生測試標記。

共核對 Safari 12 張畫面和主畫面 6 張驗收截圖。另保留主畫面第 04 和 07 張啟動瞬間的黑底畫面，只作診斷。[測試程式](../tests/ios-pwa/HomeScreenTests.swift#L150)在系統回報視窗進入前景時立即截圖。13.68 秒和 10.17 秒後才分別拍下已驗證的線上畫面 06 和離線畫面 08。這是模擬器兩次截圖的間隔，無法推算持續黑畫面的秒數。離線點按「我的書房」後，畫面 09 顯示 v44 獨立模式及書房更新中心。

## 交付邊界和重驗方式

1. 在可回復的工作樹核對產品 SHA，執行 `npm ci --ignore-scripts`、`npm test`、`npm run check:shell` 和 `npm run test:web`。依 [Web 工作流程](../.github/workflows/web-acceptance.yml) 準備 v7 worktree，執行離線升級、容量復原、封面及備份驗收。WebKit 升級用同一腳本，環境變數 `POSTER_ENGINE=webkit`。
2. 在附交接文件的 PR 分支執行 `node .codex/agent-registry.mjs current`，再分別以產品 SHA 執行 `check-review` 與 `check-release`。對照 `git diff --name-only 2c079880e57f3665883bdfb3054f9137a13ba95e HEAD`。僅應有交接文件與審查資料。若產品有新變動，重新執行受影響驗收，不能只沿用上表。
3. 實體 iPhone 待驗。用獨立環境核對 Safari 及主畫面版本與離線重開。分別允許及拒絕相機，測試實體 ISBN、無效條碼與手動後備。用測試資料下載、取消系統分享及「儲存到檔案」，不傳給其他人。換機用主收藏和書房兩份備份，依序還原，核對書籤、手動連結、歷史與復原。
4. 書房與雲端主收藏分開。好友是匯出當下的書單，對方收到的舊副本不能遠端收回。只有開站時查詢，關站沒有推播。部分出版社的公告須自行核對官方網站。尚未部署 v44、進行正式帳號驗收或授權合併。後續發布前要再次核對 main、活動資料及新版寫入後的回滾選項。
