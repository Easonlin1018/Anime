# Anime Tracker 開發交接

<a id="updates-v49"></a>
## v49 更新紀錄已上線 · 2026-12-28

已合併 [#53](https://github.com/Easonlin1018/Anime/pull/53) [`7489231`](https://github.com/Easonlin1018/Anime/commit/74892313d38e7ed018ab73cfe934d20abbfa07cb)，正式站由 [GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/52269961557) 更新至 v49。[主站](https://easonlin1018.github.io/Anime/)、[我的書房](https://easonlin1018.github.io/Anime/library/)、[v49](https://easonlin1018.github.io/Anime/updates/#v49) 和 [v48](https://easonlin1018.github.io/Anime/updates/#v48) 已實際開啟。

- 合併前 [`ab179d4`](https://github.com/Easonlin1018/Anime/commit/ab179d470b97ef628a62004d1a67230fcf52e6bf) 的活動資料保留。產品與合併結果的檔案差異僅 `events.json`。正式網址 38 項內容與合併提交逐位元相符，包含 20 個當版資源及上一版入口。
- 兩個未登入瀏覽器各開啟 32 個正式更新連結，主站、書房、只看修復及返回均通過。更新前已安裝 v48 的 WebKit、Chromium 各自在保留原搜尋時讀取 v48 分享頁。待背景更新下載完成，關閉再開即進入 v49。斷網可讀兩版分享頁、回主站並篩選修復。全程使用未登入的隔離設定檔。

產品 `ff9aa2f26ab9ecf6bce82d436280b8c74de4c8a0`，版本目錄 `17ea1a5e92c2bb07d139ce68019d43c2907992b1`。合併 `74892313d38e7ed018ab73cfe934d20abbfa07cb`。獨立的 PR #45 不在本次範圍。最新平台狀態請查 `node .codex/agent-registry.mjs current`。

主站及書房的「更新紀錄」可搜尋全部 32 則已發布的更新，15 則含修復。v49 同時修正書房列表更新時的點按失效。下次上線前請依 [發布規範](AGENTS.md#公開更新紀錄) 在 [更新清單](updates/releases.json) 補上實際異動並重建。

### 本次驗收

- 12 月 27 日草稿 [`5fae30b`](https://github.com/Easonlin1018/Anime/commit/5fae30b426f4cf0e6ad2ff42197c64a8f733a635) 改為台灣實際上線日期 12 月 28 日，重建兩個閱讀器和完整性資料。31 則舊紀錄逐一相同。Sentinel 獨立核對新、舊版各 4 項瀏覽器測試及 33 項 Node 測試。Scout 兩入口與兩個手機寬度 4/4。Palette 確認亮暗模式及窄螢幕，320px 可收合最新卡片比較日期。
- WebKit 27.2 升級與回滾 59/59。原分頁未完成搜尋、分享頁、新版離線重開在 WebKit 與 Chromium 皆通過。
- [Node 862/862](https://github.com/Easonlin1018/Anime/actions/runs/52257802897/job/161604048418)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52257802897/artifacts/18034222457)）。隔離套件 303 條路徑與本機重建結果一致。逐一比對 26 個資源與入口，含當版的 20 個離線檔。
- [瀏覽器 784/784](https://github.com/Easonlin1018/Anime/actions/runs/52257802897/job/161604048205)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52257802897/artifacts/18035394125)）。四種設定各 196 項，含更新紀錄 32 項與書房 244 項。跳過 0 項，重試 0 次。另通過升級與回滾 60/60、備份設定 10 項與海報 5 項。
- [iPhone 模擬器 Safari 13/13](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/job/161604048860)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/artifacts/18033889974)）。iPhone 17，iOS 26.2。線上和離線均能讀更新、查修復、返回。取消同步後 400 部作品、4,000 筆歷史及 3 個還原點未變。原生點按一次，進度 5 → 6，歷史 4,000 → 4,001。
- [iPhone 模擬器主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52257802900/job/161612038229)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52257802900/artifacts/18037072080)）。iPhone 17，iOS 26.2。安裝、獨立開啟、停站後離線重開、更新紀錄、只看修復、書房與年度海報均通過。
- 對照組 [v7 HTTPS 3/3](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/job/161623758501)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/artifacts/18036129250)） 和 [v7 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52257802900/job/161612037852)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52257802900/artifacts/18037431133)） 已單獨核對。對照版只用於確認測試環境。
- 匿名訪客在 WebKit 和 Chromium 各逐一核對 32 個版本連結與全文。主站和書房可返回原處，複製連結不帶收藏資料。首次本機取樣早於空的作品索引初始化。v48 和 v49 使用相同程式，等 `initialReferencesReady` 後對照，資料逐值相同。
- 原工作階段 Sentinel `01a24b97-153e-7322-acae-f1d798c92423`、Scout `01a25af0-d43a-74a3-8d40-c074640489ff`、Palette `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d`。未以實體 iPhone、VoiceOver 或系統剪貼簿驗收。
- Mac 容量不足造成 4 次排隊未分配到執行機器，均未開始測試。僅重排未完成項目。[1](https://github.com/Easonlin1018/Anime/actions/runs/52257802900/job/161604047980) · [2](https://github.com/Easonlin1018/Anime/actions/runs/52257802900/job/161604048386) · [3](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/job/161604048370) · [4](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/job/161612074098)
- [MobileSafari (hosted v7 reference) 第 3 次](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/job/161620278908)（[原始資料](https://github.com/Easonlin1018/Anime/actions/runs/52257802899/artifacts/18036049704)）。v7 對照組建立 Safari WebDriver 工作階段逾時，尚未開啟 HTTPS 對照站。保留報告並只重排對照工作。
- 解除草稿後 GitHub 在相同產品上再次執行 [Node 862/862](https://github.com/Easonlin1018/Anime/actions/runs/52265086993/job/161628037689)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52265086993/artifacts/18038685786)） 與 [瀏覽器 784/784](https://github.com/Easonlin1018/Anime/actions/runs/52265086993/job/161628038139)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52265086993/artifacts/18039812184)）。預覽套件雜湊相同。

<details>
<summary>12 月 27 日的書房點按修正、驗收與重測紀錄</summary>

### 12 月 27 日的 v49 草稿 · [PR #53](https://github.com/Easonlin1018/Anime/pull/53)

此輪驗收時正式站為 v48。候選 [`5fae30b`](https://github.com/Easonlin1018/Anime/commit/5fae30b426f4cf0e6ad2ff42197c64a8f733a635)，產品 SHA `5fae30b426f4cf0e6ad2ff42197c64a8f733a635`，目錄 `8d30689c2722279bb76d7e6125ea781eb4836d43`。從 `32ce4ae9abb4c75e9b789d1124e4731410dc3a62` 接續。保留 PR #45 和全部既有資源。此輪僅驗收，沒有改資料庫。

- 主站和「我的書房」頁首都有「更新紀錄」。搜尋支援多個詞和版號，能只看修復。指定版連結形如 `/Anime/updates/#v48`，不帶登入或搜尋內容。獨立頁不載入收藏、驗證或同步服務，可直接轉傳。安裝過本版後，離線也能打開更新紀錄。
- 31 則已核對的歷史加上當版。v29 的內容隨 v30、v47 的內容隨 v48 更新。兩次未單獨上線的版本不另列。v18 連結預覽和 v38 開放正式登入各按實際日期補記。歷史由 [更新清單](updates/releases.json) 維護，後續依 [發布規範](AGENTS.md#公開更新紀錄) 編輯。檢查標題、日期、當版三類內容、舊紀錄及產物一致性，仍需以產品差異核對文案。
- 從主站或書房開啟可回到原畫面，不需清除快取或還原。保留已展開的清單，從頁首回原卡仍需捲動。未用實體 iPhone、原生剪貼簿或 VoiceOver 驗收。

### 書房點按修復與驗收

- [Firefox 測試](https://github.com/Easonlin1018/Anime/actions/runs/52093161397/artifacts/17971001211) 在 `20fdb7b` 有 779/780 通過。按下第 13 筆「作品中心」時中心點可見，放開前 17 筆動態全部被換掉，導致第一次點擊失效。追查發現返回時重複隱藏已關閉的詳情，觸發書房監聽器，約 180 毫秒後重畫。長按四分之一秒可重現。用關閉和瀏覽器返回都確認有相同行為。
- `3b4c2ca17e6bbe24fe927af16c6f8f4373bad3c0` 避免重寫隱藏狀態和替換相同的清單。Sentinel 在另一分頁把第 1 筆已播 6 改為 9，原來第 13 筆即使位置和內容相同，首次點按仍會失效。主控在 Chromium 和 Firefox 都重現，已加入 [跨分頁回歸](tests/browser/library-studio.spec.cjs)。
- `5fae30b` 按相同位置的節點逐一比對，保留不變的卡片，只替換變動項目。兩個長清單案例、四種瀏覽器設定各跑兩次共 16/16。保留點按命中、作品歸屬、17 筆展開、返回及逐值比對。此版已把書房漏點列在「修復」。v49 共 32 則更新，其中 15 則含修復。
- Sentinel 的兩種瀏覽器獨立測試 8/8、加強返回 2/2、定向 6/6，確認未改動按鈕只收到一次可信點擊，17 → 21 → 16 筆、已讀與空清單正確。Scout 在 320 和 390px 各實際開啟第 13 筆並返回。Palette 核對相同尺寸下的排列、點按和 44px 目標。詳細報告、時間和檔案摘要見[驗收索引](qa/handoff-state.json)。
- 本機 Node 862/862、WebKit 27.2 升級與回滾 59/59。從已安裝的 v48 保留原搜尋和分享頁，下載新版後關閉舊分頁再開可回書房。WebKit 與 Chromium 各 1/1，離線分享可回主站。初次分配到 5061，瀏覽器拒絕或逾時，兩者均未載入網站。改固定使用本機 43667 後重新驗證。後續兩版及補記檢查 9/9。更新閱讀器、清單與獨立頁和 `3b4c2ca` 逐位元一致，沿用其四種設定 32/32 及兩種瀏覽器各 32 則連結的結果。
- [Node](https://github.com/Easonlin1018/Anime/actions/runs/52097607556/job/161090909728)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52097607556/artifacts/17972010065)） 862/862，隔離套件 303 條路徑。20 個當版資源、分享頁與主要入口均與已驗證版本一致。
- [瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/52097607556/job/161090910073)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52097607556/artifacts/17971908523)） 四種設定各 196 項，合計 784/784，未跳過、未重試。含更新紀錄 32 項、書房 244 項。升級回滾 60/60，備份設定 10/10，海報 5/5。
- [iPhone Safari](https://github.com/Easonlin1018/Anime/actions/runs/52097607563/job/161133233208)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52097607563/artifacts/17977566322)） iPhone 17 模擬器，iOS 26.2，Xcode 26.3，13/13。線上、離線皆可開啟更新紀錄，確認 v49、v48 書價修復、篩選與返回。原生取消同步後，400 部、4,000 筆歷史、三個還原點均未變動。再實際點一次，進度 5 → 6，歷史 4,000 → 4,001。
- [iPhone 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52097607537/job/161105017964)（[原始報告](https://github.com/Easonlin1018/Anime/actions/runs/52097607537/artifacts/17973674393)） 同產品與系統版本，已確認安裝、獨立啟動、離線重開、更新紀錄與只看修復、書房返回、年度海報。
- 舊版對照 [v7 Safari，iOS 26.5](https://github.com/Easonlin1018/Anime/actions/runs/52104874566/artifacts/17974592686) 和 [v7 主畫面，iOS 26.2](https://github.com/Easonlin1018/Anime/actions/runs/52097607537/artifacts/17974200861) 已獨立核對，沒有計入本版。原 Safari 流程的 v7 對照未取得主機，整體狀態仍是取消。上列 v49 已按成功的候選工作和原始報告逐項核實。
- 先後有 12 個 Mac 工作在分配前由 GitHub 取消，執行 0 步。[v7 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52097607537/artifacts/17972976231) v7 對照在主畫面啟動兩次都出現本機儲存暫時無法寫入的保護提示，沒有已驗證標籤，HomeScreenTests.swift:121 失敗。 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/52097607563/artifacts/17971639553) Safari 12/13，含更新紀錄線上與離線。XCTest 顯示已點資料管理，畫面仍停在我的動漫，20 秒未找到前往雲端同步，未取得原生取消結果。 [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52097607537/artifacts/17972924246) 首個視窗截圖顯示 v49 已載入且在獨立模式。XCTest 在 HomeScreenTests.swift:669 查詢畫面時與輔助程式失聯，尚未進到離線驗收。 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/52104874566/artifacts/17974739219) Intel Mac 在系統開機步驟 simctl bootstatus 等待超過 240 秒。尚未打開 Safari 或網站。 同版另做 12 次資料管理首按對照，均收到完整觸控事件並切到正確頁面。沒有確認前次漏點的原因。交接檔逐筆保留先前嘗試。
- 12 月 27 日通過兩項檢查。12 月 28 日取得發布授權並以新日期重建，後續驗收另列於本頁最上方。

<details>
<summary>先前的 v49 候選與測試工具紀錄，最晚至 20fdb7b</summary>

- 初版 `a1a27dd0a63c6d02d186763ccceacc72326aaf68`。在書房新動態或作品再展開一批，回到頁首開啟並關閉更新。原先從 17 筆縮成 10 筆。開著紀錄重新整理再切頁返回也會重開。短螢幕直達 v45 偶發錨點捲動蓋住搜尋；舊版只看修復會失去範圍。另有多關鍵字和剪貼簿被拒時的操作問題。
- `58b4b31218f89140c6c832a3f2bcf5aad32adeb4` 已保存清單頁數、清理重整殘留狀態、保留指定版、修正窄螢幕及搜尋。Scout 實際看見第 13 筆仍可用，320px 連續十次未遮住搜尋。Palette 在剪貼簿被拒後核對替代欄完整可見，Sentinel 在兩個引擎確認 21 筆與原始資料一致。此版 WebKit 升級有一次 v48 自動下載逾時，原時限重跑該情境 5/5。
- Sentinel 再發現舊連結不存在時，篩選後提示仍說顯示全部。當時的候選 `9168c31` 修正後，Sentinel 4 項獨立與 6 項定向複驗、Scout 6 組實際操作、Palette 3 組窄版畫面均通過。真實工作階段和各輪本機證據摘要見 [驗收索引](qa/handoff-state.json)。
- 初版 iPhone 主畫面離線已開啟，測試查找按鈕而 iOS 暴露為開關。[原始失敗](https://github.com/Easonlin1018/Anime/actions/runs/52079505107/artifacts/17964277697)保留。改為點實際開關，同時查核篩選狀態、書價修復和返回。初次本機測試另修正測試網址、Firefox 連線攔截及畫面重繪期間取到的脫離文件卡片。保留原有觸點檢查與收藏逐值比對。
- 本機 Node 862/862，更新和長清單跨瀏覽器 36/36，Chromium 另連續 5/5。WebKit 27.2 升級、離線與回滾 59/59。
- 訪客連結逐一開啟。WebKit、Chromium 各 32 則，搜尋與分享不含個人資料。核對標題、三類變更、日期及複製的網址，14 則含修復。320px 無橫向溢出。連結用測試剪貼簿讀取，未宣稱系統剪貼簿已測。
- 舊分頁開著時，v48 保留搜尋，新分頁可讀分享連結。第一輪探針過早結束，下載中關站仍可能回 v48。修正探針，實際確認離線新檔已安裝待切換後立即關閉並重開。WebKit 3/3，Chromium 1/1，回原書房、斷網分享頁和回主站均正常。另用隔離副本跑兩次後續發版和同版補記，9 項皆符合預期，包括拒絕刪改歷史、漏記、舊產物。
- 驗收提交 `c8d852da8c4e272d8dcc527325e4cfff5931423b` 相對產品只增加交接與長清單測試。由 303 路徑的 [隔離套件](https://github.com/Easonlin1018/Anime/actions/runs/52081407471/artifacts/17963629890) 重建比對 26 個產品路徑，含 20 個離線檔、兩個更新頁網址，與產品一致。沒有將此套件發布到公開站。
- iPhone 17、iOS 26.2 [主畫面首輪](https://github.com/Easonlin1018/Anime/actions/runs/52081407426/artifacts/17965425913) 冷啟動顯示下載逾時，入口回傳至 20 份檔案開始回傳相隔約 25 秒，沒有證據定位到單一原因。同一提交及原時限 [第 2 輪](https://github.com/Easonlin1018/Anime/actions/runs/52081407426/artifacts/17965998303) 已通過安裝、首窗獨立啟動、停站後離線重開、實際點「只看修復」、v48 書價內容和返回、年度海報及備份。v7 對照組原顯示寫入警告，第 2 輪通過。
- iPhone Safari [第 1 輪](https://github.com/Easonlin1018/Anime/actions/runs/52081407461/artifacts/17965087166) 建立工作階段逾時，操作 0 次。[第 2 輪](https://github.com/Easonlin1018/Anime/actions/runs/52081407461/artifacts/17966740344) 線上更新紀錄通過，觀看進度截圖開始出現選取和放大，書房截圖在年度回顧前就已裁切，暫停鍵中心連續六次在可見範圍外。iOS 驗收工作階段 `01a24a60-e1bb-71b0-a872-4cd4be398902` 也檢查過原始圖與紀錄。無法從當輪資訊證明是哪次手勢造成。兩輪 v7 對照均未取得 Mac。
- [Web 第 1 輪](https://github.com/Easonlin1018/Anime/actions/runs/52081407471/artifacts/17965577840) 已通過 780 個瀏覽器案例，升級通過 37 項時達整批工作 30 分鐘上限。將完整工作上限改為 45 分鐘，未更改個案時限。Safari 允許僅 Web 流程檔和既有測試或交接差異沿用產品。用實際前後差異驗證，更新頁或版本檔有異動就不能沿用。
- 在 `e6cebf6` 這一輪，Safari 驗收工具會先確認進度按鈕位置穩定，觸控未回應時先等 650 毫秒並複查，避免短時間連點與重複記錄。保留縮放、命中與選取證據，重試上限和年度回顧的命中條件不變。原有 DOM 代點仍分開記錄，進度代點另需通過命中檢查。本機 WebKit 驗證正常、晚回應、未送達、選取、遮擋及捲動復位 6/6。
- 同版 Safari [第 3 輪](https://github.com/Easonlin1018/Anime/actions/runs/52081407461/artifacts/17967066717) 在 iPhone 17、iOS 26.2 以原工具完成 13/13，線上和離線均驗證 v49 最新、搜尋 v48、只看修復、書價內容、連結按鈕及返回。年度回顧可暫停、翻頁、顯示 1080 × 1920 海報，前後資料一致。進度案例是 DOM 操作，原生同步另由 XCTest 驗證。這輪 v7 對照仍未獲分配 Mac，PR 的獨立 HTTPS 對照改用與候選相同的 Mac 及 iOS 26.2，保留手動 macOS 26。
- 同一候選另在 Windows Edge 159.0.4402.78 補驗 60/60 升級與回滾、容量和歸檔復原。封面儲存 5/5、設定備份 10/10，回滾基準為 `1cce7d843a227ddb02cf1804e3e0cb8047a7245f`。
- GitHub [Node](https://github.com/Easonlin1018/Anime/actions/runs/52081407471/job/161038903382) 862/862。[網站第 2 輪](https://github.com/Easonlin1018/Anime/actions/runs/52081407471/job/161049916370) 四種瀏覽器 780/780，含 32 項更新紀錄、240 項書房。無跳過、重試或不穩定項目。Edge 升級 60/60、容量復原、封面 5/5、設定 10/10 通過。
- 驗收工具 `e6cebf6e3f547af11b73a20a15973a408956995f` 的 [Node](https://github.com/Easonlin1018/Anime/actions/runs/52088456728/job/161061310123) 862/862、[瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/52088456728/job/161061309890) 780/780、Edge 60/60。303 個預覽路徑中 302 個內容完全相符，另一個只有驗收工具版本字串不同。[Safari v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/52088456664/artifacts/17967996927) 3/3。候選首輪沒有取得 Mac，主畫面第一次未辨識到已呈現的 v49 控制項，v7 主畫面停在起始頁。兩者都未計入通過。
- [Safari 點按重現](https://github.com/Easonlin1018/Anime/actions/runs/52088456664/artifacts/17969096155)。按鈕已停止移動且中央可見，第一次點按後卡片文字被選取，畫面比例維持 1，按鈕也沒有收到點擊。之後在原頁檢查中央命中後明確記錄網頁操作。另在同版同模擬器的隔離副本核對取消同步後 400 部、4,000 筆和 3 個還原點均未變，再由 XCTest 點一次「看了 1 集」。須驗證七次操作的真實觸控事件、進度 5 到 6、歷史 4,000 到 4,001 且增加的是對應作品與集數。本機 WebKit 和 Chromium 兩種尺寸共 4/4，刻意移除可信事件或多加歷史均會被拒。模擬器結果另見 [PR 檢查](https://github.com/Easonlin1018/Anime/pull/53/checks)。
- `20fdb7bc4511d8a9858e40c098d405d5102afd75` 的 [Safari 13/13](https://github.com/Easonlin1018/Anime/actions/runs/52093161405/artifacts/17969653891) 記錄七次真實觸控。原生單次進度 5 → 6，歷史 4,000 → 4,001。主畫面第一次出現[獨立視窗可見但 XCTest 未讀到網頁內容](https://github.com/Easonlin1018/Anime/actions/runs/52093161392/artifacts/17970646555)。v7 對照另出現[儲存警示](https://github.com/Easonlin1018/Anime/actions/runs/52093161392/artifacts/17969592637)。兩個主畫面工作[同版本重測均通過](https://github.com/Easonlin1018/Anime/actions/runs/52093161392/attempts/2)。Safari 的 v7 HTTPS 對照沒有取得 Mac。以上結果只適用於先前的 `9168c31` 產品。

</details>

</details>

## v48 已上線 · 我的書房與年度回顧

[正式站](https://easonlin1018.github.io/Anime/) · [我的書房](https://easonlin1018.github.io/Anime/library/) → 足跡 → 播放年度回顧。沿用目前裝置原有的動畫與漫畫歷史。安裝過的 v46 開著時會先下載並驗證新版本，儲存後關閉原分頁或主畫面 App 再開即可。無須重新匯入或清除資料。

- 依維護者授權先合併 [#51](https://github.com/Easonlin1018/Anime/pull/51) [`f8908ee5b561857157a2bfa45e40e590ae5953d0`](https://github.com/Easonlin1018/Anime/commit/f8908ee5b561857157a2bfa45e40e590ae5953d0)，再將 [#52](https://github.com/Easonlin1018/Anime/pull/52) 目標切到 `main`，合併 [`74fd1e4d302fa903e655c4f01a156bc3a2a0129c`](https://github.com/Easonlin1018/Anime/commit/74fd1e4d302fa903e655c4f01a156bc3a2a0129c)。GitHub Pages 取消了 [v47 建置](https://github.com/Easonlin1018/Anime/actions/runs/52073525509)，直接發布包含兩項功能的 [v48](https://github.com/Easonlin1018/Anime/actions/runs/52073550734)。沒有單獨部署 v47。#45 保持獨立。這次沒有修改資料庫或同步設定。
- 年度回顧產品 [`eb55344734e05f4af8c15bf2c31a3181c2727bab`](https://github.com/Easonlin1018/Anime/commit/eb55344734e05f4af8c15bf2c31a3181c2727bab)，審查紀錄 [`d977669f0a12c12e2e1a5fb1e94d0aa4c0c84eee`](https://github.com/Easonlin1018/Anime/commit/d977669f0a12c12e2e1a5fb1e94d0aa4c0c84eee)，發行目錄 `4bbd689ff874fb2641b634808c13eb33a5846777`。先前的主分支 [`b8a4009e17605702479672aa8b68a630212187cc`](https://github.com/Easonlin1018/Anime/commit/b8a4009e17605702479672aa8b68a630212187cc) 更新了活動資料，合併保留該檔。對照已驗收的產品，網站執行檔案一致。完整的 [驗收過程](#year-story-v48) 和 [目前索引](qa/handoff-state.json) 分開保存。
- 兩個 PR 各八項檢查通過。解除草稿後，[v47 Node 848 項](https://github.com/Easonlin1018/Anime/actions/runs/52070943320/artifacts/17960666874)、[四組瀏覽器 716 項和升級 56 項](https://github.com/Easonlin1018/Anime/actions/runs/52070943320/artifacts/17960688358)、[v48 Node 858 項](https://github.com/Easonlin1018/Anime/actions/runs/52070943414/artifacts/17960701743)、[四組瀏覽器 748 項和升級 58 項](https://github.com/Easonlin1018/Anime/actions/runs/52070943414/artifacts/17961522317) 全部通過。兩個交接版本分別與對應產品僅差兩份文件，重新建置的網站套件也分別和上次同版的套件一致。兩次瀏覽器複測均沒有跳過或重試，亦驗證容量、海報及設定備份。
- 原 Sentinel、Scout 和 Palette 的同版驗收已核對。iPhone 17 模擬器 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/52056337785/artifacts/17957191370) 13/13，[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52056337624/artifacts/17957491443) 完成安裝、獨立模式、離線開啟與海報。歷史對照和失敗重測分列在下方。
- 2026-12-27T07:14:07Z 正式發布。逐一核對 28 份檔案、5 個入口或離線更新網址及 4 份舊版檔案。Chromium 與 WebKit 的新瀏覽器能進書房及足跡，空收藏沒有虛構活動。另在發行前建立的 v46 隔離環境中，保持舊頁開啟直到背景下載完成，關閉再開後自動使用 v48。斷網完全重開瀏覽器及恢復連線各跑一次，均可播放七頁、下載 1080×1920 PNG。兩類收藏和兩份歷史的儲存內容前後完全相同。
- 最初測試工具讀取等待中的版本過早，改為等下載完成後核對所有檔案，同一批瀏覽器均通過。離線時 WebKit 無法連線檢查更新，重開、播放及下載仍正常。上線驗收只用獨立測試紀錄，未測實體 iPhone、VoiceOver、真人雙端或實際分享收件。

以下各版的草稿狀態和授權僅描述當時的情況。

## v48 合併前的年度回顧驗收（歷史紀錄）

[PR #52](https://github.com/Easonlin1018/Anime/pull/52) 在 `feat/annual-story-v48`，基於 [PR #51](https://github.com/Easonlin1018/Anime/pull/51) 的 [`56536408beff75f4e231adb201f787120430e451`](https://github.com/Easonlin1018/Anime/commit/56536408beff75f4e231adb201f787120430e451)。年度回顧產品 [`eb55344734e05f4af8c15bf2c31a3181c2727bab`](https://github.com/Easonlin1018/Anime/commit/eb55344734e05f4af8c15bf2c31a3181c2727bab)，發行目錄 `4bbd689ff874fb2641b634808c13eb33a5846777`。正式站維持 v46。兩件 PR 保持草稿，#45 保持獨立。

- 從「我的書房 → 足跡」選年份播放，統計也有入口。點兩側、左右滑或用方向鍵翻頁，長按暫停。畫面太長、開啟減少動態效果或切去別頁會停下。作品明細及徽章可另外展開。
- 直接採用既有歷史。標準時區為台北，有紀錄的年份依資料顯示 3 至 7 頁。無須重新匯入。校正進度不產生回顧，輕小說目前僅顯示累計。沒有歷史的年份提供前往動畫及漫畫的入口。
- 兩個海報入口都能先預覽再下載，支援檔案分享的瀏覽器也可主動分享。1080×1920 PNG 只含年度統計，不印出個人稱號、作息、片名、暱稱、筆記及評分。原有個人名片和具名年卡仍需填暱稱。
- [驗收與反例](#year-story-v48) · [目前版本與證據](qa/handoff-state.json) · [自動驗收](https://github.com/Easonlin1018/Anime/pull/52/checks)。

<a id="year-story-v48"></a>

<details>
<summary>v48 統計規則、操作驗收、歷史保護與重測</summary>

### 從哪裡取得數字

沿用 `library-reader.js` 的有效歷史事件及台北年界。動畫按實際集數排名，重看另列。漫畫按有紀錄的不同日期排名，話與冊保持分開。最活躍月份按有觀看或閱讀的天數計，允許並列。時段取台北時間 0、6、12、18 時分界。至少三筆且單一時段領先才展示時段，該時段橫跨三個不同日期才給稱號。這是記下進度的時間，不能推算觀看時數。

列片名時要求本機編號唯一、媒體類別正確，漫畫另須對上所屬作品。有建立或重設時間可供比對時，早於該時間的歷史只保留總量。已刪除、找不到或歸屬不清的作品也不猜測名稱。早年 ISO 日期可用。負數數值時間戳仍沿用舊版限制。未更改 v11 核心、本機或同步結構。

### 年度回顧的獨立檢查（ab2fef4）

| 角色與工作階段 | 驗證結果 |
| --- | --- |
| Sentinel · `01a24b97-153e-7322-acae-f1d798c92423` | 舊編號、手動片名、漫畫父作品與校正。台北時段八個邊界、三個日期和並列等反例通過。檢查實際畫布與分享內容。最後差異測試 17、9、8 項分別通過，與 CI 有重疊。 |
| Scout · `01a25af0-d43a-74a3-8d40-c074640489ff` | 320 和 390 px。暫停時中央輕觸停在原頁，點兩側翻頁。跨分頁更新後海報撤下，回足跡保留有效的 2025 年，統計從 5 集更新成 9 集。稱號與海報八組都可完成。 |
| Palette · `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` | 兩入口匿名 PNG 一致，具名年卡另存。深色連結由 2.95:1 提高至 10.94:1。稱號對比 9.64:1，小手機和 200% 字級可操作。 |

### 反例與修正

1. [`4a86ffb9c0d7a9dbbd04525980d3cd27aa7178c4`](https://github.com/Easonlin1018/Anime/commit/4a86ffb9c0d7a9dbbd04525980d3cd27aa7178c4) 把舊紀錄的 7 集與 8 話掛到隔年同編號的新作品。以 Chromium Touch、手機 WebKit 複現。另有中央誤翻、舊圖片預覽、低對比及選年遺失。
2. [`49b783a7716c55406320600a5f919ab8f8bf9f8f`](https://github.com/Easonlin1018/Anime/commit/49b783a7716c55406320600a5f919ab8f8bf9f8f) 修復歸屬、同秒不同集、點按及分享入口。覆測發現 1964 年的有效 ISO 日期仍被 1970 起點擋下，僅記 `reviewEpisode` 的同秒不同集仍少算。
3. [`ab2fef4063a7e67afa925cee1ae6e654c2a5c6ae`](https://github.com/Easonlin1018/Anime/commit/ab2fef4063a7e67afa925cee1ae6e654c2a5c6ae) 對有證據的時間設下界，保留舊重看集數。兩集與同義副本實算兩集。原始資料不變。以 v47 的年度總量對照。
4. 首輪 WebKit 曾等不到 v46 準備完新書房。隔離重測 3/3，第二版及候選的完整 WebKit 各 57/57。另從 v46、v47 各升級到候選一次，斷網重開、直接播放 4 集與 1 話 1 冊、產生海報，含手動分組、拆組、書籤及兩種歷史的儲存內容保持一致。早期 Firefox 離線重開受測試攔截影響，移除攔截後仍以瀏覽器離線模式重開。具名圖先保留 3:4 版面再捲到預覽，舊控制也能在小手機同屏看到圖及操作。
主畫面 [首次證據](https://github.com/Easonlin1018/Anime/actions/runs/52049646656/artifacts/17952306715) 顯示第一次 /Anime/ 入口在 03:30:13.793 UTC 才成功回應，約半秒後 XCTest 等待標題逾時。當下仍在載入，19 份發行資源隨後才回傳。未進入安裝。[僅重跑失敗的候選](https://github.com/Easonlin1018/Anime/actions/runs/52049646656/attempts/2)，同一產品與驗收程式碼，未改逾時、安裝或離線條件。第二輪列舉模擬器曾逾時一次，既有選機流程恢復並在 iPhone 17、iOS 26.2、Xcode 26.3 完成驗證。

### 最新產品的驗收與同步修正

1. [`eb55344734e05f4af8c15bf2c31a3181c2727bab`](https://github.com/Easonlin1018/Anime/commit/eb55344734e05f4af8c15bf2c31a3181c2727bab) 只調整書房背景核對排程、資源雜湊及測試。年度回顧、歷史、海報、樣式、同步合併規則和 SQL 一致。前版 [交接複跑](https://github.com/Easonlin1018/Anime/actions/runs/52052868879/artifacts/17954475682) 有 743/744 通過，其中年度回顧 28/28。首次同步後回書房，若舊核對恰好在編輯儲存時結束，會取消後續同步。本機書價已變更，遠端 15 秒後仍在第 1 版。重跑中的舊檢查由新提交取代。
2. 最新版將排程需求保留到最後一次有效讀取，仍須通過啟用狀態、網路、畫面可見性、帳號和衝突防護。用 `npx playwright test library-cloud.spec.cjs --grep "earlier book check|Offline bookmark survives"` 固定兩次操作的先後順序，並測試另一裝置離線修改書籤。Firefox、WebKit 原本都重現，修後四個設定都自動送出 290.50 元且保留第 49 頁。第二項重開另一個瀏覽器，合併第 33 頁和筆記，沒有重複寫入。
3. 前版的主畫面 [首次測試](https://github.com/Easonlin1018/Anime/actions/runs/52052868858/artifacts/17953462917) 已完成離線回顧，第二個 Safari 測試來源未載入發行資源便下載逾時。[相同產品重跑](https://github.com/Easonlin1018/Anime/actions/runs/52052868858/artifacts/17953489087) 成功。以下改用新產品的獨立驗收結果。

| 同一工作階段的增量複驗 | 結果 |
| --- | --- |
| Sentinel | 原版兩種瀏覽器都能重現，新版兩種都通過。定向 12/12，另有 6/6 獨立案例。連改價格和書籤僅上傳一次。暫停不傳，恢復後才送，切換帳號不互寫。 |
| Scout | 手機 320／390 px 從統計到 2025 海報，下載及返回原年，毋須捲動。未設定同步說明清楚，17 部動畫及漫畫的進度、筆記與歷史不變。 |
| Palette | 320 px 同步中及完成後均能使用海報按鍵，未跳頁。320 與 390 px 實際下載 1080×1920 PNG。沿用前版的樣式量測。 |

- [Node 與隔離站套件](https://github.com/Easonlin1018/Anime/actions/runs/52056337702/artifacts/17955025650) 858/858。以 Git 原文重建 300 條路徑，整包 SHA-256 `0da05f070a30549b44ba9dc3956b12f28efdb6fe71793bb24b770c2d5d1e4e11`。核對全部 23 份執行資源。
- [瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/52056337702/artifacts/17955816565) 748/748，各 187 項，沒有跳過和重試。書房 240 項，含年度回顧 28 與書房同步 28。Edge 升級 58/58，另核對容量、圖片與設定備份。
- 本機 Windows 的 Node 858/858、書房同步與回顧 56/56、WebKit 升級 57/57。另從 v46 與 v47 自動升級，斷網重開可直接播放 4 集、1 話、1 冊並產生海報。書房及主收藏維持原內容。從統計進入，完整七頁在 54 秒到海報後停留，無自動分享。
- [iPhone 17 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/52056337785/artifacts/17957191370) 13/13。iOS 26.2 線上與離線年度及頁序一致。400 部作品、4,000 筆歷史、3 個還原點，不影響收藏和進度。
- [同版 iPhone 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52056337624/artifacts/17957491443) 測試安裝、獨立模式、停站離線重開、年度回顧、海報、備份、回主站及隔離的登入操作。保留原本七集進度。實體 iPhone、真人雙端、VoiceOver 和實際分享目的地尚未驗收。

### 模擬器中斷與重跑

- [Safari 第一輪](https://github.com/Easonlin1018/Anime/actions/runs/52056337785/artifacts/17955281723) 線上及離線回顧通過，首次同步取消流程的原生測試點了「資料管理」後未切頁。當次未留下逐事件收據。[第二輪](https://github.com/Easonlin1018/Anime/actions/runs/52056337785/artifacts/17955528102) 在 Apple WebDriver 連線逾時，未進網站。[另一台 Mac](https://github.com/Easonlin1018/Anime/actions/runs/52059286091/artifacts/17956082375) 在外觀頁的系統截圖與 WebDriver 截圖都逾時。維持完整檢查，在原工作流程重跑候選。
- [主畫面第一輪](https://github.com/Easonlin1018/Anime/actions/runs/52056337624/job/160958917521) 因 GitHub 缺少可用主機，沒有執行任何測試步驟。[換機](https://github.com/Easonlin1018/Anime/actions/runs/52058040572/artifacts/17955980548) 成功安裝並驗證首窗。原生點按「資料管理」後只收到按下及取消，沒有放開和點擊。這輪沒有進入離線測試。[原流程第二輪](https://github.com/Easonlin1018/Anime/actions/runs/52056337624/artifacts/17956122421) 在安裝面板關閉時與 XCTest 輔助行程失去連線，未能進入獨立模式的驗證。
- iOS 驗收工作階段 `01a24a60-e1bb-71b0-a872-4cd4be398902` 複核。主畫面未收到完整點擊，Safari 第一次失敗的原因仍不確定。兩者沒有改成補點或跳過。以本機 WebKit 另測 320、390 和 402 px，皆能從資料管理進入同步並取消，不綁定、不修改資料。本機結果另計。
- 原工作流程各自只重跑失敗候選，均在第三輪通過。Safari 5 次原生按鍵都記錄了可信按下、放開及點擊。主畫面點「資料管理」一次就切頁，首窗與離線重開均未另開重試視窗。

### 前一版 `ab2fef4` 的驗收紀錄

- [Node 和隔離站套件](https://github.com/Easonlin1018/Anime/actions/runs/52049646603/artifacts/17951778182) 858/858。以 Git 內容重建 300 條路徑，整包 SHA-256 `cc72b7a441ff6703174e107251363103d48324163d2d708a61d81d6349278497`。主站、書房、離線程式、圖示與 19 個發行資源共 23 份逐一比對。
- 本機 Windows WebKit 27.2 升級 57/57。四個瀏覽器設定的年度回顧 28/28。320 至 1280 px、橫向及大字共 64 個版面紀錄。從統計進入讓七頁自動播完，54 秒抵達海報並停留，無自動下載或分享，關閉後可返回統計。Chromium 觸控實測長按放開續播、左右滑和長頁停留後垂直捲動，沒有誤翻。
- [跨瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/52049646603/artifacts/17953370168) 744/744。四個設定各 186 項，書房 236 項包含本輪 28 項。Edge 升級 58/58。容量復原、圖片及設定備份也通過。
- [iPhone 17 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/52049646551/artifacts/17952686399) 13/13。v48 線上及離線的 2026 年回顧頁序相同，海報 1080×1920。退出保留選年及原紀錄。年度播放器以 Safari 網頁控制操作。模擬器截圖右上方的透明浮層在 v47 同樣可見，未遮住播放器操作鍵。
- [主畫面 App](https://github.com/Easonlin1018/Anime/actions/runs/52049646656/artifacts/17952714558) 驗證實際安裝、獨立開啟、分離的測試登入、停站離線重開。透過 XCTest 從書房開啟 2025 年回顧，抵達海報與可操作的下載入口，關閉、進備份並回主站。保留 7 集進度和測試筆記。
- Safari 及主畫面的 v7 對照項目分開通過。上列驗收只列 v48 產品證據。自動測試的統計、作品及名字來自隔離紀錄。
- 只使用隔離資料及替代登入服務。未測實體 iPhone、VoiceOver、真人帳號雙端與分享目的地。沒有對外部署。先處理 #51 的基底，再核對 #52 目標分支、產品雜湊、目前授權與發布檢查。任何新版產品需再取得同版驗收。

</details>

## v47 合併前的書房首頁驗收（歷史紀錄）

[PR #51](https://github.com/Easonlin1018/Anime/pull/51) 在 `feat/library-home-v47`，產品 [`c7a87d14896ab68a89cff7c4bddf21d6f07bdab9`](https://github.com/Easonlin1018/Anime/commit/c7a87d14896ab68a89cff7c4bddf21d6f07bdab9)，發行目錄 `a8a938e080851a6bf76016cfd125d9dd16134b19`。正式站維持 v46。PR #49 的既有授權只適用 v46。

- 新首頁依收藏提供一個主要動作，附五項功能說明。17 則未讀的 320 × 568 首頁由 1,905 px 減為 568 px。從第 13 筆換去年度回顧或挑片再回來，清單可原地接續。「回頂端」可直接從頭看。缺冊存檔就地顯示。
- Palette 完成設計與走查，Scout 和 Sentinel 獨立驗收通過。挑片原會誤清作品位置，已用同腳本對照修前修後。書房與主收藏、進度、歷史、支出、書籤和同步格式保留，無須手動遷移。
- [Node](https://github.com/Easonlin1018/Anime/actions/runs/52028092947/artifacts/17943660690) 848/848，WebKit 升級 55/55。[跨瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/52028092947/artifacts/17945020179) 716/716，升級 56/56。[iPhone 17 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/52028092933/artifacts/17943441763) 13/13，[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52032084596/artifacts/17945765573) 安裝、獨立開啟、離線重開通過。實體裝置、真人雙端與正式發布另計。
- [走查、反例、重測與操作成本](#library-v47) · [目前版本與證據](qa/handoff-state.json)。

<a id="library-v47"></a>

<details>
<summary>v47 手機操作、歷次反例與驗收證據</summary>

#### 首頁與任務

同一個隔離測試情境含 17 部動畫、1 部漫畫與 17 則未讀。Scout 在 Windows 觸控 WebKit 27.2 的 320 × 568 視窗，以相同資料和起始位置量測 v46 與 v47。畫面及逐步紀錄留在工作機，未放入公開倉庫。距離是畫面像素，沒有折算成使用者滑動次數。

| 想做的事 | v46 觀察 | v47 操作與結果 |
| --- | --- | --- |
| 先看書房有什麼 | 首頁 1,905 px，先遇到動態清單和篩選 | 首頁 568 px。主要動作及五個附用途的分區均可直接點，未讀只顯示一次 |
| 新使用者或只有書 | 先看動態控制項 | 空收藏「找第一部動畫」直達搜尋。已追完顯示「找下一部動畫」。只有漫畫或輕小說時「查新書」直達出版查詢 |
| 只有半小時 | 要找作品頁再選挑片，4 次點按 | 幫我挑動畫 → 30 分 → 抽一部，共 3 次點按。片長 24 分鐘符合、46 分鐘排除。片長未知可改不限時間，避免猜測 |
| 查原作接續 | 容易先找新動態 | 作品 → 搜尋片名 → 查看。短螢幕可讀接續答案，返回仍有原查詢和結果 |
| 找缺冊 | 存檔後還要往下捲約 228 px | 藏書 → 我的藏書。第 1 冊已入藏、目標 3，儲存當下看見「缺 2、3 冊」。長結果可展開 |
| 查帳或記書籤 | 較難從頁籤名稱判斷 | 藏書入口明示缺冊、支出、書籤。進購書支出記一筆後回清單核對明細 |
| 逛書或看統計 | 功能藏在分頁內 | 探索列明網漫、遊戲、周邊與巡禮地點。足跡一點看年度回顧，亦可分享書單 |

空收藏和有收藏都測 320 × 568。另量 390 × 844 及 1365 × 900 的所有入口，手機 144 部測試收藏不會撐高首頁。一般字級每列至少 56 px。深色與紙感、離線、長狀態文案及 200% 字級的檢查分開記。窄螢幕 200% 字級下，頁首隨畫面捲動以免遮住內容，使用頁內返回需捲回頂部。

#### 反例及修正

1. 初版由主站重新進入會沿用舊分頁。新進書房先開首頁，瀏覽器返回則保留該段歷史。舊測試兩處誤把回到首頁當成藏書頁，改由可見入口進入，保留草稿、身分和跨分頁還原的原斷言。
2. [第一輪](https://github.com/Easonlin1018/Anime/commit/9940c6b5427b4553e9d80d7855376d4f65a4bf3b) 查原作時小手機答案底部超出首屏，從第 13 筆要上捲約 1,400 至 1,500 px 才能換任務。縮短內頁頁首，讓清單能直接回書房首頁。先以控制項中心的實際命中測試，再用觸控或滑鼠座標點選，防止測試工具代為捲動。
3. [第二輪](https://github.com/Easonlin1018/Anime/commit/48498e0f7294477ad00aa26f201cd4a6f65d5e1d) 透過瀏覽器返回可恢復。沒有瀏覽器按鈕時，從首頁點原分區仍回頂端、只剩首批 10 筆。改在同一次瀏覽記錄兩份長清單的卡片、位置、展開批次和動態篩選。切換到「足跡」且看見年度回顧後，320 及 390 各走動態、作品四組，原卡都能直接開啟。
4. [第三輪](https://github.com/Easonlin1018/Anime/commit/53685819016d59d24315edc976f4887b00088ffd) 的時間挑選器和作品共用分頁。Sentinel 在三引擎重現回首頁時誤清作品位置。增加回歸後，觸控 Chromium 和手機 WebKit 預期保留 17 筆，修正前均只剩 10 筆。修正為正在顯示清單時才能寫入該清單的位置，四組瀏覽器定向通過。
5. [本輪](https://github.com/Easonlin1018/Anime/commit/c7a87d14896ab68a89cff7c4bddf21d6f07bdab9) 由作品第 13 筆 → 書房首頁 → 幫我挑動畫 → 30 分 → 抽一部 → 書房首頁 → 作品。Scout 在兩尺寸經 6 次點按、0 px 額外手動捲動後，18 筆仍展開，y1266 和 y1217 均精確恢復，可立即開原卡。「回頂端」一點回 y0，再進入從首批開始。Palette 在 320 離線操作，回到 y1343，回頂後同步與備份恢復可用。

頁首只有在下捲越過分頁列後才切換控制項。接續只在本次書房瀏覽有效，回主站或替換書房資料會清除，不寫入網址、備份或雲端。長清單透過可見控制項恢復畫面，若原資料已移除就不聚焦該筆。焦點可能落在同一畫面的相鄰項目。系統鍵盤及 VoiceOver 仍需實機檢查。

#### 分工與完整性

| 續用角色 | 真實工作階段 | 審查範圍 |
| --- | --- | --- |
| 主控 | `01a24a60-9aeb-77d1-a43b-b7d10a00ef66` | 整合、重現、互動修復、自動驗收與證據核對 |
| Palette | `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` | 從讀者角度試用、版面與樣式設計。末輪確認離線挑片往返，未變動樣式沿用前輪 |
| Scout | `01a25af0-d43a-74a3-8d40-c074640489ff` | 獨立完成任務、量可見位置及點按、與 Palette 交叉確認。末輪同腳本比對修前修後 |
| Sentinel | `01a24b97-153e-7322-acae-f1d798c92423` | 獨立讀取差異、提出挑片反例及核對資料。末輪反例 3/3，返回及跨頁還原定向 6/6 |

主畫面失敗由原 iOS 驗收工作階段 `01a24a60-e1bb-71b0-a872-4cd4be398902` 複查。首視窗影像顯示獨立模式與已驗證的 v47，XCTest 只讀到容器，不能靠截圖認定後續功能通過。

Sentinel 以真實表單及 SDK 連到隔離的本機 PostgreSQL。主收藏、歷史、書房、書籤和伺服器資料列相同，雲端寫入次數未增加。自動核對仍會更新本機上次同步時間。切回主站、等值還原及其他分頁換資料的檢查沿用相同保護邏輯的前輪。沒有讀取或變更使用者的實際收藏。以上為 Agent 操作，與真人測試分開記錄。

#### 同版驗收

- [Node 與隔離預覽](https://github.com/Easonlin1018/Anime/actions/runs/52028092947/artifacts/17943660690) 和本機皆 848/848。從 Git 原始換行重建隔離預覽，298 條路徑及完整檔案均一致，套件中伺服器程式 SHA-256 為 `3472e75c68707c1da8e61e80e5b457a1fba896d2ccdbf786a09241d96351ad8c`。入口、書房、離線程式、圖示及 17 份發行資源共 21 份與 Git 內容逐位元相同。舊版檔案保留。
- Windows WebKit 27.2 升級 55/55。前輪曾有首次啟動或等候下載逾時，保留該輪失敗。新版另以相同步驟從 v46 已安裝書房連續 5/5，自動下載 17 份資源、關閉後切換、停站離線重開、資料一致。沒有手動強迫舊版切換或調寬時限。
- [先前主畫面失敗](https://github.com/Easonlin1018/Anime/actions/runs/52026422997/artifacts/17942679226) 發生在 `48498e0` 的 Safari 首次載入。等候 40 秒時仍顯示 Safari 起始畫面，逾時後本機服務才收到其餘資源請求。當次尚未進入安裝，和取消的舊候選均不計入本版通過。
- [iPhone 17 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/52028092933/artifacts/17943441763) 13/13。Xcode 26.3、iOS 26.2。從正式入口原始檔冷啟動、驗證 17 份快取、新首頁五區、進入和返回、想看與出版、書房和主站往返及停站離線重開均完成。400 筆有效動畫、4,000 筆歷史、3 個還原點與測試帳號的首次同步取消都已核對。
- [跨瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/52028092947/artifacts/17945020179) 716/716，升級 56/56。Chromium、觸控 Chromium、Firefox、手機 WebKit 各 179 項，零跳過、零重試。書房五份測試 208 項，含同步 24 項，均已計入。另核對容量不足回滾、還原點與歷史、封面 5 項及設定備份 10 項。
- [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52032084596/artifacts/17945765573) 安裝、獨立開啟、離線重開通過。[第一輪原始工件](https://github.com/Easonlin1018/Anime/actions/runs/52028092931/artifacts/17943711841) 已安裝並由主畫面圖示啟動，截圖顯示 v47 和獨立模式，但 XCTest 當時無法讀取視窗內的網頁元素，尚未驗到書房或離線重開。保留該輪失敗，不以畫面替代操作。[第二輪](https://github.com/Easonlin1018/Anime/actions/runs/52028092931/attempts/2) 未分配到主機，改用 macOS 26，維持 iPhone 17、iOS 26.2、Xcode 26.3 與原本的驗收條件。新版兩次線上與一次離線均實際從目錄開啟新動態再回首頁。停站後重開可進備份、回到主站並保留原進度。
- 另外用 WebKit 在 320 × 568（17 部）與 390 × 844（144 部）逐一選用十二個預設外觀和相片外觀。26 組都能直接點到主操作與五列入口，無水平或垂直溢位。實際開「足跡」再回首頁，主收藏不變。相片用隔離測試圖片，未存取個人相簿。

#### 重跑與範圍

在上述產品提交安裝鎖定依賴後，執行 `npm test`、`npm run check:shell` 和 `npm run test:web`。定向重現用 `npx playwright test tests/browser/library-studio.spec.cjs -g "Back and the visible"` 與 `npx playwright test tests/browser/library-route.spec.cjs`。將環境變數 `POSTER_ENGINE` 設為 `webkit`，以 `node tests/browser/service-worker-upgrade.cjs` 核對舊站更新與離線重開。

模擬器的兩個工作流程分別是 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/52028092933) 及[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/52032084596)。歷史 v7 對照不列入 v47。原 iPhone、系統鍵盤、讀屏及兩台真人裝置的端對端同步未驗。本輪沒有要求重新登入、重新匯入或修改正式帳號。PR #45 仍獨立。

</details>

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

## v46 合併前驗收（歷史紀錄）

[PR #49](https://github.com/Easonlin1018/Anime/pull/49) 接續前輪書房與 v45 的登入機制。[正式站](https://easonlin1018.github.io/Anime/) 合併前核對版本 v45，[Pages](https://github.com/Easonlin1018/Anime/actions/runs/51905460083) 來源 `658257e9d384ae9aef99028773ea863235cf82c3`，16 份線上檔案相符。[交接索引](qa/handoff-state.json) 區分正式版本、候選與前輪驗收。

從原 App 按「我的書房」，或於部署後造訪 `/Anime/library/`。主站收藏和進度直接沿用。從書房標題下「設定書房同步」登入並確認，兩端各開啟一次。藏書、金額、日期、缺冊目標與書籤另行核對。原主收藏同步與兩種備份仍在。詳見 [使用及部署說明](SYNC_SETUP.md)。

產品 [`535594e624a6b85deb5349c51ba75e30bec5e662`](https://github.com/Easonlin1018/Anime/commit/535594e624a6b85deb5349c51ba75e30bec5e662)。書房同步加測 [`7d16f00bff8dbbf3c48795d6675d004e2b5d125c`](https://github.com/Easonlin1018/Anime/commit/7d16f00bff8dbbf3c48795d6675d004e2b5d125c) 在四個瀏覽器設定通過 24/24。Sentinel、Scout 與 Palette 已複驗，[本輪書房驗收](qa/LIBRARY-V46-CLOUD.md) 記錄各自實際操作的版本、結果及驗收工具差異。

- [Node 與隔離套件](https://github.com/Easonlin1018/Anime/actions/runs/51927272461/artifacts/17903308293) 848/848。21 份產品檔案比對一致，含 17 份離線資源及書房入口。隔離預覽 298 條路徑，不含正式同步連線設定。
- [瀏覽器及升級](https://github.com/Easonlin1018/Anime/actions/runs/51927272461/artifacts/17904477542) 664/664，Chromium、Chromium 觸控、Firefox 及手機 WebKit 各 166 項。跳過 0，重試後才通過 0。Edge 升級 54/54、設定備份 10/10、海報 5 項、容量不足與復原通過。本機 WebKit 升級另驗 53/53。
- [iPhone 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51927272291/artifacts/17904008460) 13/13。iPhone 17，iOS 26.2。從主站冷啟動，核對 17 份檔案。書房直達、未設定同步、離線重開及回主站均通過。主收藏用隔離帳號驗證原生點按與取消。
- [iPhone 模擬器主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51927272337/artifacts/17904423548)。iPhone 17，iOS 26.2。安裝後從圖示啟動一次，確認獨立顯示與書房同步入口。停止來源服務後再次點圖示離線開啟。核對書房網址、原生點按備份及回主站、原進度仍在。

隔離專案以兩個臨時識別完成資料庫驗收，兩個瀏覽器以本機 PostgreSQL、正式用戶端與測試身分驗收。正式專案新增獨立資料表，八項結構核對及三個匿名拒絕檢查通過。合併前的正式站為 v45。維護者已授權發布，正式書房資料表及存取權限已驗證。合併與 Pages 上線結果以 PR #49 的發布紀錄為準。未以真人信箱驗收遠端書房，也未驗收原 iPhone 的 Safari 與主畫面 App。PR #45 保持獨立。

### 歷史交接 · 以下結論只屬於各節所列版本

## 歷史 v46 我的書房與驗證碼登入（書房尚未接入雲端）

[PR #49](https://github.com/Easonlin1018/Anime/pull/49) 接續原有書房功能及已發布的 [PR #50](https://github.com/Easonlin1018/Anime/pull/50)。[正式站](https://easonlin1018.github.io/Anime/) 仍為 v45，最近核對的 [Pages 部署](https://github.com/Easonlin1018/Anime/actions/runs/51905460083) 與 v45 發布時只相差活動檔。舊版驗收分別留在下方。PR #45 維持獨立。

同一個網站或主畫面 App 直接沿用原有收藏，請保留原圖示與網站資料。從「資料管理 → 雲端同步」以驗證碼登入。主收藏沿用現有同步，書房的藏書、書籤與支出另由「前往書房備份」匯出。沒有改動登入服務、資料表或正式網站。

產品提交 [`eb8674600f196ac6bed621e721bbec4fdd116590`](https://github.com/Easonlin1018/Anime/commit/eb8674600f196ac6bed621e721bbec4fdd116590)。Sentinel、Scout、Palette 複驗通過。完整 Web、iPhone 模擬器 Safari 與主畫面都通過。 [驗收紀錄](qa/LIBRARY-V46-REVIEW.md)、[交接索引](qa/handoff-state.json) 和 [26 項功能](qa/LIBRARY-V44.md) 分別保留平台證據、版本與範圍。

本輪使用隔離測試資料，沒有讀取私人備份、寄信或操作正式帳號。原 iPhone 的收信、跨裝置同步、分級站收件、鍵盤、VoiceOver、相機、系統分享和檔案存取尚未驗收。PR #49 保持草稿，尚未授權合併或更新正式站。

## v44 我的書房（整合 v45 前的歷史驗收）

[PR #49](https://github.com/Easonlin1018/Anime/pull/49) 保留草稿，產品候選 `2ac0e2ef9862b3642e6b3808c662b481a1dfb3dc`。從 `751bec0d43ff2916edea3d602514f294d821ee5e` 接續。當時正式站為 v43，發布合併 `5746d4005d9670a957dcf82360a610cdab1dc8af`。最近核對的 [Pages 部署](https://github.com/Easonlin1018/Anime/actions/runs/50583462022)為 `b6cbdc71ede39512f4e716f0dd63f3e1860cf01b`，公開 16 個資源均與該部署一致，比 v43 初次發布只變更 `events.json`。沒有修改或合併評分系統 PR #45。

[26 項功能與使用方式](qa/LIBRARY-V44.md) · [原機免匯入升級](qa/LIBRARY-V44-UPGRADE.md) · [前輪手機操作走查](qa/LIBRARY-V44-UX.md) · [前輪審查](qa/LIBRARY-V44-REVIEW.md) · [當前索引](qa/handoff-state.json)

- 上方「我的書房」包含新動態、作品、藏書、探索、足跡。出版、原作範圍與續作以各自的來源為準。只有資料足夠才提出接續建議。
- 主收藏與書房分開備份。換機先還原主收藏，再還原書房。書房不在主收藏的雲端同步中。缺少歷史的主備份會保留本機該段，完整檔明列空歷史會在確認覆蓋後清空。書單只分享自行勾選的資料。
- 在原有網站儲存空間第一次載入 v44 就會沿用舊收藏，從首頁自動核對書房來源。舊版可能先提示關閉並重開。已清空或損壞的收藏不以更早資料替代。
- Scout 比對四份資料，升級前與進書房前後八項均相等。Palette 驗證小螢幕上的暫停與恢復。Sentinel 重測五個延遲回應案例，停用或刪除後未再查詢。
- [Web](https://github.com/Easonlin1018/Anime/actions/runs/50593150026) 的工具提交 `e942b1a2b02cf5007aca2fa8f00d1f96c8fc85b8` 僅修改兩個驗收檔案。產品資源相同，Node 816/816、瀏覽器 516/516、Edge 升級 48/48，本機 WebKit 升級 47/47。iPhone 17 模擬器 iOS 26.2 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/50593149957) 11/11，[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/50593149956) 安裝、獨立啟動、離線重開與書房通過。失敗與重試另列於升級紀錄。
- 尚未做實體 iPhone 鍵盤、VoiceOver、相機、系統分享及檔案存取驗收。開站期間才會批次更新，關站無推播。未連正式帳戶執行測試，也沒有將此版本部署至正式站。
- 以 `node .codex/agent-registry.mjs current` 查看正式版與候選。核對 PR head 相對驗收通過的產品 `2ac0e2ef9862b3642e6b3808c662b481a1dfb3dc` 是否僅增加上述兩個驗收檔案的變更及交接紀錄，並以完整產品 SHA 執行 `check-review`、`check-release`。若後續要合併，需再取得本次發布授權，核對新的 main、活動檔、產品及回滾條件。

## v45 主畫面 App 驗證碼登入已上線

[PR #50](https://github.com/Easonlin1018/Anime/pull/50) 已合併。[正式站](https://easonlin1018.github.io/Anime/) 和 [GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/50645335150) 都已確認 v45。產品 `cf33a6c66b925273c3026507c72e5969e7b5f390`，驗收提交 `5696fac0f9122123d08c515879d7db86438f8a57`，合併與部署 `607fe532100b961c27539867ae141a07730f6f65`。

- 正式服務的登入信和註冊確認信已加入 8 位數驗證碼，原本的連結與主旨保留。重新載入後已核對兩份範本。從有原收藏的主畫面圖示開啟，在「資料管理 → 雲端同步」寄信。回到同一個 App 輸入驗證碼。若 App 已重啟，按「已有驗證碼」並填入原信箱。請保留原圖示。
- [Web 驗收](https://github.com/Easonlin1018/Anime/actions/runs/50643335738)、[Safari](https://github.com/Easonlin1018/Anime/actions/runs/50638821861/artifacts/17371402170) 及[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/50638821882/artifacts/17371841525) 均已通過。Safari 11/11。主畫面的連線與離線辨識各重開一次。原生點按取消沒有寫入，確認首次同步只寫入一次。模擬器使用隔離登入服務。
- 正式站 16 項資源和 3 個額外網址與合併版本一致。Chromium 和手機尺寸的 WebKit 在隔離環境開啟正式站，核對 8 個使用中的快取檔、驗證碼入口及離線重開。也以保留 v43 快取的瀏覽器驗證更新。
- 尚待原 iPhone 實際收信、核對帳號與首次同步方向，顯示「同步完成」後再核對分級站收件。發布驗證未寄信或傳送私人收藏。保留 #45 和 #49。[操作說明](SYNC_SETUP.md) · [驗收索引](qa/handoff-state.json)。

## PR #50 合併前的驗收紀錄（歷史）

[PR #50](https://github.com/Easonlin1018/Anime/pull/50) 的 v45 產品候選為 `cf33a6c66b925273c3026507c72e5969e7b5f390`。當時正式站為 v43。從原主畫面寄信，點開連結後進入 Chrome，即使該瀏覽器登入，原 App 仍未登入。請保留原主畫面圖示，勿清除資料。新版讓使用者在同一個 App 內使用驗證碼，原瀏覽器連結仍可用。從信箱返回時若已重啟，按「已有驗證碼」接續，不需再寄信。原收藏和帳號核對後才開始首次同步。

- iPhone 17 模擬器使用驗收工具 `ef5faddf0da11a4a3db7985dd22b81ff2e4dc7cc`，從同一份產品檔案開始。主畫面安裝後，從原 App 輸入測試信箱和驗證碼，登入時沒有讀寫收藏。確認建立第一份備份後寫入一次。停止來源後離線重開，原進度與筆記都保留。Safari 網頁自動化使用程式點擊，另有 XCTest 原生點按及系統取消對話框的驗收，取消後沒有綁定或上傳。[主畫面與 Safari 原生證據](https://github.com/Easonlin1018/Anime/actions/runs/50636437942) · [MobileSafari 11/11](https://github.com/Easonlin1018/Anime/actions/runs/50636437968/attempts/2)。
- `f779f37d8765168e7ac784e09aca178b31b73818` 的跨頁登入先後順序和信箱不符問題由原 Sentinel 提出。該輪及續接失敗後，沿用已登記的獨立審查工作階段 `01a24b97-153e-7322-acae-f1d798c92423`。原始審查無法作為新候選通過證據。小手機的驗證步驟現已自動顯示。
- 接手的 Sentinel 在 `805770482def732e7702cc89d3b4eeb906b45e39` 發現，驗證後帳號核對如果回傳不同信箱，重開時可能仍顯示已登入。現在先核對使用者 ID 和信箱，再保存登入。未確認時重開、核對失敗與同時間另一頁已登入都有獨立回歸。兩個引擎的獨立驗收 16 項及定向 22 項通過。Scout 重測四條動線，Palette 在 320 × 500 紙感主題重測，兩者都通過。
- 正式登入服務已有瀏覽器和安裝版的回跳網址。較早的模擬器測試服務只接受 `/Anime/`，原生安裝入口 `/Anime/index.html` 導致測試寄信失敗。現已精確比對當前入口並拒絕額外參數與重複回跳。先前 Safari 驅動啟動或建立連線逾時，改由另一台執行器重驗。歷史失敗仍保留於驗收索引。
- 四種瀏覽器環境共 124 項針對登入及同步的測試通過。這些案例也包含於[完整 Web 驗收](https://github.com/Easonlin1018/Anime/actions/runs/50636438053)的 468 個瀏覽器案例。另有 Node 760 項及 Edge 升級 48 項通過。以兩個隔離瀏覽器重現舊版登入連結只登入外部瀏覽器，原主畫面 App 帶著原收藏升級，回 App 驗證並同步後，分級站僅收錄已完成的測試作品，重查不重複。
- Sentinel 與 Scout 另行核對模擬器原始紀錄。Scout 在 06e 圖看見兩行相同的測試摘要。兩瀏覽器對照都證實送出一次、只存一次，第二行來自驗收程式在等候儲存結果時收到重繪通知。已調整測試摘要的產生時機，兩個入口的 WebKit 與 Chromium 本機重跑都只顯示一次。此調整不影響正式畫面或先前的產品驗收。
- 當時尚待維護者同意更新兩份寄信範本及正式站。寄信範本需保留連結並加上數字驗證碼。兩種範本只做過本機預覽，沒有發送真實郵件。原 iPhone 需在更新後以原圖示操作，確認收藏和帳號再同步，最後核對接收端。PR #45 和 #49 分開保留。[設定與使用說明](SYNC_SETUP.md) · [驗收索引](qa/handoff-state.json)。

## PR #50 先前只提供連結的版本（歷史）

正式站維持下方 v43。這次從 `b6cbdc71ede39512f4e716f0dd63f3e1860cf01b` 建立 `fix/mobile-sync-entry`，只修同步。v45 產品為 `f011540fb83ee121d68dd8234a0335662e8f7afb`。PR #49 的 v44 與 PR #45 都留在各自分支。未獲授權合併 PR #50。日後整合 #49 時需保留兩邊的改動，為整合後產品使用新的版本路徑。

- 在 v43 的「資料管理」點「雲端同步」沒有作用。從「更多頁面 → 設定／同步 → 雲端同步工具」才看得到按鈕。Safari 可[直接打開同步區](https://easonlin1018.github.io/Anime/#v11-sync-controls)。若收藏在主畫面 App，請在原 App 操作。核對原收藏和帳號，再確認第一次同步的方向。完成登入仍要核對同步結果。
- v45 可從資料管理直達工具。斷線重開、切回前景時能重新核對。只在瀏覽器內保留原帳號登入狀態，顯示遮蔽後的信箱。帳號核對、寄送及登出有 15 秒等待上限與明確回饋。寄信回覆不明時要先查看信箱。若服務尚未結束舊操作，畫面提供重新載入核對，不自動再寄或強制登出。
- 既有單次確認、首次同步綁定、衝突處理與寫入保護沿用原流程。沒有變更主站雲端設定、資料表、備份格式或分組核心。手機小畫面可直接看見同步結果。登入元件隨版本安裝，保留來源授權，見 [SYNC_SETUP.md](SYNC_SETUP.md)。
- 前一候選 `b28d52a15e593d5b8d667b4719308429a0080998` 的寄信／登出延遲會鎖住面板，320px 的長信箱會讓按鈕超出首屏。首次主畫面驗收發現登入元件未回報載入完成，8 項資源中 1 項未通過。Safari 初次啟動逾時，沒有操作網站。已修正面板與載入標記，保留驗證條件。離線重開也核對每個資源的雜湊與載入證據。
- Sentinel、Scout 與 Palette 沿用原工作階段並通過產品複驗。隔離帳號驗收涵蓋首次取消無寫入、同意僅寫一次、遲到的登出不清除新帳號、沒有重寄。760 項核心、76 項同步、47 項 WebKit 升級通過。未使用真實帳號做候選版上傳或驗收實體 iPhone。
- 由 [當前驗收索引](qa/handoff-state.json) 的 `nextProductCandidate` 核對產品與驗收工具，對照 [GitHub 檢查](https://github.com/Easonlin1018/Anime/pull/50/checks)。Safari 新案例以封鎖外部連線的隔離資料，實際操作同步按鈕並取消首次綁定。主畫面檢查離線重開後入口及未設定狀態。這些測試不寄送真信。保留 v43 原始歷史證據。

[Web 驗收](https://github.com/Easonlin1018/Anime/actions/runs/50624678655) 在產品提交上通過 420 項瀏覽器操作、48 項 Edge 升級、容量復原及 10 項設定備份測試。[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/50624678647/artifacts/17365718355) 已驗過安裝、獨立及離線重開。該輪尚未檢查同步捷徑。[Intel Safari](https://github.com/Easonlin1018/Anime/actions/runs/50624678779/artifacts/17365479093) 在模擬器截圖接連逾時後，等候套用本機照片逾時。後續 PR 使用與主畫面相同的 Apple 晶片主機，仍可手動選 Intel。原有照片與資料保護斷言均保留。新增截圖、檢查載入的測試圖片與記錄等待失敗的畫面狀態。

驗收工具 `d8fb4b6302a6475ffa87847a0d31bab622c30b94` 只改測試、流程與交接，與產品 `f011540fb83ee121d68dd8234a0335662e8f7afb` 的網站資源一致。[Web](https://github.com/Easonlin1018/Anime/actions/runs/50626232676) 通過核心 760 項、瀏覽器 420 項、Edge 升級 48 項。[Safari](https://github.com/Easonlin1018/Anime/actions/runs/50626232663/artifacts/17366526826) 切換 Apple 晶片後 11 項均通過，包含照片。同步查詢一次、取消一次且資料與綁定不變。不過 WebDriver 三次未送達同步按鈕，最後使用頁面程式觸發，尚未證實原生點按。[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/50626232619/artifacts/17366018954) 安裝、獨立、停止來源後重開與離線同步入口均通過。兩份報告實際運行 `f011540fb83ee121d68dd8234a0335662e8f7afb`，首頁雜湊均為 `8929486e5e85c50d44476cb87adb3c79fb7816fa61f25dbd60b0bf96251ea8c7`。

補驗時以另一個本機來源提供隔離的測試登入，和安裝用網站分開。XCTest 直接在 Safari 按「立即同步」，再按系統確認框的「取消」，核對觸控次數、雲端讀取、綁定及重試狀態，不允許改用程式代按。

驗收工具 `0945dff94fa29a78f5e4bf849ba5622d684674a9` 與同一產品只有測試、工作流程和交接檔的差異。[Safari 第一次](https://github.com/Easonlin1018/Anime/actions/runs/50627972782/attempts/1) 在開啟瀏覽器時逾時，[主畫面第一次](https://github.com/Easonlin1018/Anime/actions/runs/50627972720/attempts/1) 安裝後 XCTest 失去連線。保留失敗紀錄，使用同一提交重測。[MobileSafari](https://github.com/Easonlin1018/Anime/actions/runs/50627972782/artifacts/17367620731) 11 項通過，其中同步按鈕以頁面事件觸發，只計功能驗收。

[XCTest](https://github.com/Easonlin1018/Anime/actions/runs/50627972720/artifacts/17368100213) 在 iPhone 17 模擬器完成安裝、獨立開啟、停止來源後的離線重開與同步入口。另在真正的 Safari 介面點一次「立即同步」，系統首次同步確認框出現，取消後可重試。紀錄顯示一次可信點按、一次讀取、零寫入且未綁定。附件 10 至 12 分別留存按鈕、首次確認框和取消結果。這次補驗使用本機隔離帳號，未讀寫使用者的雲端收藏。[Web](https://github.com/Easonlin1018/Anime/actions/runs/50627972704) 核心 760/760、瀏覽器 420/420、Edge 升級 48/48、容量復原、封面及 10 項設定備份測試均通過。

Sentinel 與 Scout 沿用原工作階段，核對上述模擬器報告及 09 至 12 的原始截圖。兩者確認 WebDriver 的替代操作只能驗證功能，XCTest 另有真正的觸控與原生確認框證據。主畫面 App 驗到未設定帳號時的離線入口。正式帳號上傳、主畫面登入後的同步與實體 iPhone 仍未驗證。

v7 對照在前兩輪主畫面顯示「更新待確認」，並有啟動寫入警示。保留原條件在同一個驗收提交[單獨重測 v7](https://github.com/Easonlin1018/Anime/actions/runs/50627972720/attempts/3)，安裝、獨立開啟、離線重開均通過。這項重測只證明本輪結果，歷史版本偶發啟動警示的成因仍待定位。

## v43 輕小說已出版卷數

[PR #48](https://github.com/Easonlin1018/Anime/pull/48) 已合併。台北時間 2026-12-20 07:26，[GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/50553535407) 已發布到[正式站](https://easonlin1018.github.io/Anime/)。產品 `f2a758e1aa9ce4ca906ba15ff1a6836c76a62ca6`，合併與部署 `5746d4005d9670a957dcf82360a610cdab1dc8af`。

正式站 16 項資源與合併版本一致，活動資料未變。全新的 390px 觸控 Chromium 和 WebKit 首次開啟即載入 v43。兩者都從輕小說搜尋「薬屋のひとりごと」並收藏，書架顯示「日版文庫已出 16 卷」，斷網重開後仍停在輕小說，卷數不變。此數字為來源回傳的紀錄，未另向出版社核對。未做實體 iPhone 驗收。PR #45 仍是草稿。

從正式 v42 `89a25b261de616b8a7f5fa585e0c3e521e1e60da` 接續開發。首版候選 `c5d2e0b5363b3f3efa9472834a0a36367af1681a`。不併入評分系統 PR #45。

- 搜尋結果顯示 Wikidata 已知的出版卷數。新增和已收藏的輕小說會按經核對的 Wikidata ID 批次更新，書架及詳情分別顯示日版已出卷數與閱讀進度。
- 日文維基百科補充資料須核對同一 Wikidata ID 和小說資訊框。明列的本篇與文庫版會標註，排除漫畫、外傳及未發售數字。矛盾且缺乏日期依據時顯示待確認。
- 網站開啟、回到前景與恢復連線會檢查到期項目，每 6 小時更新。離線使用獨立快取。自動查詢不改動手動總冊數、進度、筆記、評分、備份或同步內容。
- 未能辨識來源的舊書不依名稱猜測。偵測的是日版，內容更新時間取決於公開資料。

### 驗收與限制

- 初版 c5d2e0b 在巢狀備註、估計區間和只含來源網址的刪除標記上會誤判。修正版限定小說資訊框最外層欄位、精確卷數和不重複的作品身分。重跑 `node --test tests/novel-volume-updates.test.js` 及 `npx playwright test tests/browser/novel-library.spec.cjs` 可核對。
- Sentinel `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 獨立複驗 14／14，小說定向測試 18／18。Chromium 與 WebKit 驗證既有收藏、下載備份、雙向合併與快取空間不足的資料保護。此輪未連線測試真實同步帳號。
- Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 以 390px 觸控 WebKit 實際操作，已採用「未讀」文案，舊書自動回查、編輯中筆記和離線重開通過。Palette `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 確認 320px 及 390px 深淺主題。
- 公開 API 抽查 8 部，7 部有卷數，1 部來源不一致。這是抽查，不能推算全站覆蓋率。以《藥師少女的獨語》回放 [日文維基固定修訂](https://ja.wikipedia.org/wiki/Special:PermanentLink/112183434) 的文庫版 16 卷，排除軟皮版和漫畫。資料截至 2025 年 5 月。
- [Web](https://github.com/Easonlin1018/Anime/actions/runs/50475539749) Node 760／760、WebKit 升級 46／46。瀏覽器 396／396、Edge 升級 47／47 及容量測試通過。
- [iPhone 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/50476507223/artifacts/17305956194) 10／10 通過。回放出版 7 卷、進度 0、總卷數未知的情境，離線重開卷數仍在。Intel 模擬器未建立 Safari 工作階段，改用 Apple 晶片、同一產品與測試版本重測。
- [iPhone 模擬器主畫面](https://github.com/Easonlin1018/Anime/actions/runs/50475539724/artifacts/17305291840) 從正式入口安裝、獨立啟動和中斷來源後離線重開均為 v43。舊版 v7 對照首次卡在安裝步驟，單獨重跑後通過。

## v42 輕小說主導覽

[PR #47](https://github.com/Easonlin1018/Anime/pull/47) 已合併。台北時間 2026-12-19 14:33，[GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/50454737346) 已發布到[正式站](https://easonlin1018.github.io/Anime/)。產品 `831bb4c310353c995bf50612f01e87925d9fc143`，合併與部署 `9b418aef47e6abc6befbeb01a92bac3a9532df2b`。

正式站 16 項資源逐一符合合併版本，保留主分支最新活動資料。全新 390px 觸控 Chromium 直接開啟正式網址，無須手動重新整理即載入 v42。點選「漫畫」旁的「輕小說」後，斷線重開仍為 v42，搜尋欄可見。Scout 另以全新 390px 觸控 WebKit 驗證，首頁第一排「漫畫」右側的「輕小說」可一點進入，不必打開「更多頁面」。原 iPhone 尚未實機驗收。PR #45 維持草稿。

從正式 v41 基準 `6ed25db32d362d98bcb114ee3fc0a860e82b67b6` 建立候選 `831bb4c310353c995bf50612f01e87925d9fc143`。#45 評分系統保持獨立草稿。

- 「輕小說」直接顯示在「漫畫」右邊。首頁一鍵進入，不必打開「更多頁面」。漫畫頁「輕小說書架」保留。
- 六個入口使用相同頁面名稱。窄螢幕調整首尾欄寬，保持單列和至少 44 × 44 的觸控區。從已展開的選單切到主要頁面會收起選單。
- v41 原始網址和既有書架、進度、筆記及離線資料保留。新增 v41 → v42 升級路徑及 iPhone Safari 直接從主導覽收藏的測試。

本機 Chromium、觸控 Chromium、Firefox、手機 WebKit 的八種寬度測試已通過，涵蓋 320、360、375、376、390、760、761、1280 像素。

### 審查與驗收

- 首次候選 `b35b2180b35942dc60de96de156d4cde73b3569f` 的導航有延遲載入問題。進入漫畫後立即點回動畫或使用瀏覽器返回，書架載入完成可能再次跳頁。Sentinel 在 Chromium 和 WebKit 獨立重現。我在 WebKit 亦確認兩項失敗，並在新版本取消過時的換頁請求。初版工作已取消，未沿用初版模擬器結果。
- 第二版 `8d092ce8e05a99c74511c0d29f1f35bbe2bfd5cc` 的 [Linux Firefox 驗收](https://github.com/Easonlin1018/Anime/actions/runs/50446559459/artifacts/17293805443) 發現 320px 時兩側按鈕的文字會換行。四個中文字寬 49px，原本只剩 48.93px 可用。修正版保留 53px 給兩側按鈕，補測 375px 和 376px。前版 iPhone 主畫面通過，Safari 初次開站逾時。最新候選獨立重跑所有驗收。
- Sentinel `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 在新候選複驗 8 項通過，包括書架延後載入、返回、切換其他頁和舊收藏資料。核心與正式 v41 相同。
- Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 用 320 和 390px 觸控 WebKit 直接開啟輕小說、切換分頁、返回、前進及離線重開。原書架、筆記和輸入中的搜尋文字均依預期保留。
- Palette `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 驗證深淺主題及 320、390、761 和 1280 像素的畫面。在 320px 的畫面，左右兩個按鈕各寬 53.06px，中間四個各寬 44.22px，六個都能直接點按。
- 修正延遲導覽後，第二版四種瀏覽器的回歸測試 8／8 通過。可用 `npx playwright test tests/browser/novel-library.spec.cjs tests/browser/navigation-resume.spec.cjs` 重測。
- [Web 驗收](https://github.com/Easonlin1018/Anime/actions/runs/50448207450) Node 754／754，本機 WebKit 升級 45／45，包含 v41 升級與中斷復原。瀏覽器 384／384、Edge 升級 46／46 及容量復原通過。
- [主畫面驗收](https://github.com/Easonlin1018/Anime/actions/runs/50448207516/artifacts/17294101694) iPhone 17、iOS 26.2 安裝、獨立開啟、停用來源後離線重開皆為 v42，首次入口為 /Anime/，未經預備頁。
- [Safari 驗收](https://github.com/Easonlin1018/Anime/actions/runs/50449933142/artifacts/17295010533) 10／10 通過。直接從漫畫右邊的「輕小說」進入，使用 Wikidata 回放資料驗證搜尋、繁中欄位、單次收藏及離線讀回。Intel 環境首輪出現下載逾時，次輪未建成 Safari 工作階段。改用主畫面相同的 Apple 晶片環境，Xcode 26.3 和 iOS 26.2。驗收工具 6afd8c4cc50ee1c68a6c832cde57ecc64982b1df 與候選只差 Safari 工作流程及兩份交接檔。報告與首開檔案雜湊均核對到相同的 v42 產品。
- v7 獨立對照首次通過。換機後對照環境的 Safari 配對失敗，[單獨重跑](https://github.com/Easonlin1018/Anime/actions/runs/50449933142/artifacts/17295071113) 通過。

## v41 日本輕小說書架

[PR #46](https://github.com/Easonlin1018/Anime/pull/46) 已合併。台北時間 2026-12-19 11:58，[GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/50440505073) 已發布到[正式站](https://easonlin1018.github.io/Anime/)。產品 b04415246fd6d9020c08124b5996042cece67de4，合併與部署 72480d18946acd11e614beabd860879a75994dfc。正式站 16 項資源與候選完全一致，包含入口、Service Worker、7 項版本檔案與活動資料。評分與分級圖 [PR #45](https://github.com/Easonlin1018/Anime/pull/45) 保留草稿，與 v41 有版本入口及測試檔衝突，日後整合需重新驗收。

Scout 以全新 390 × 844 手機版 WebKit 直接開啟正式網址，未登入也未手動重新整理。從漫畫頁進入輕小說書架，用 [Wikidata 實際書目](https://www.wikidata.org/wiki/Q48751907) 搜尋《藥師少女的獨語》，按一次加入後，斷網重開仍顯示書名和作者日向夏。實體 iPhone 另列為未驗收。

- 從「更多頁面 → 輕小說」或「漫畫 → 輕小說書架」進入。輸入中文、日文或英文書名，按搜尋，在結果按一次「加入收藏」。可離線查看、改名、記錄冊數與筆記。
- 核對 Wikidata 的輕小說類型及日本來源或日語，排除衝突及同名改編。台灣繁中書名優先，中文轉繁體。無中文書名時嘗試翻譯來源的公開書名，標明機器翻譯，失敗保留原名。作者及出版者依書目帶入，可能包含海外出版社，資料不足時不猜總冊或封面。
- 重複搜尋已收藏來源可開啟原紀錄。遇到同名舊資料只供查看，避免自動覆蓋。不同媒體即使使用相同本機編號，進度、評分、筆記和刪除標記仍分開。沒有新增小說移除按鈕。
- 隔離的手機 WebKit 在本機放行 Wikidata 查詢，以《藥師少女的獨語》實測收藏，斷網重開仍有日文原名與作者日向夏。曾遇到來源限流，已加上短期快取及提示。公開 CI 使用模擬書目，無須帳號或私人備份。

### 審查與驗收

- Sentinel `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 獨立複驗通過。前兩版 `cfdc807` 和 `42bf30b` 曾重現手改冊數被來源預設覆蓋、清空後讀回舊值、同編號動畫覆蓋小說，以及同步誤帶另一側的手動標記。回歸確認 12／15 保留，15／20 與 5／10 互斥時只需選一次，書名、來源和手動標記一起套用。
- Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 驗收通過。測過 320 與 390 像素、同名舊書、離線重開、改名及重複收藏。儲存狀態已移到詳情表單內。兩個隔離設定檔以模擬同步服務驗證取消不寫入、選擇雲端書名與本機冊數後只寫入一次。
- [GitHub Web 驗收](https://github.com/Easonlin1018/Anime/actions/runs/50328480461) 全數通過。Node 754／754，瀏覽器 372／372，輕小說涵蓋其中 20 項，Edge 升級 45／45，設定備份 10／10。資源雜湊、容量復原和離線測試通過。首次本機完整測試遇到資源修改，已固定版本重跑。舊版升級 6 個 WebKit 逾時案例在首次查詢延後 350 毫秒後，連同其他版本全部通過，本機 WebKit 升級 44／44。四個並行程序曾有一項切頁捲動位置逾時，原測試單獨連跑 4 次都通過。預設兩個並行程序整套重跑 372／372 通過。
- [Web 追加驗收](https://github.com/Easonlin1018/Anime/actions/runs/50424652682) 第一輪在容量資料寫入前，啟動頁換頁中斷了檢查。Edge 本機重測成功，雲端重跑 372／372、升級 45／45 和容量復原全數通過。
- [iPhone 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/50428693142) 已通過，[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/50328480487) 已通過。Safari 首輪未取得 Mac，第二輪在「資料管理」點擊時 WebDriver 逾時，第三輪截取舊漫畫頁逾時。改用 Intel Mac 測試相同產品，保留全部驗收項目。主畫面首次安裝前發生 15 秒啟動逾時，v39 也曾出現，尚未定位瀏覽器端等待階段。同一產品在 iPhone 17、iOS 26.2 重測後，已核對安裝、獨立啟動和停用來源後離線重開的 v41 驗證標記。[主畫面追加測試](https://github.com/Easonlin1018/Anime/actions/runs/50424652781) 首次未及時讀到第一層 WebView 的標題，事後記錄已在內層畫面中出現。重測成功，再次取得三個 v41 標記。
- [Intel 測試](https://github.com/Easonlin1018/Anime/actions/runs/50424652712) 第一次在 Safari 開啟前置頁逾時。第二次已驗完 400 部和 4,000 筆歷史，在切頁後立即判定「輕小說書架」被遮擋，截圖可見按鈕。驗收工具 `b3d2a2ef7493e63528acb73793751735bba439d0` 只在按鈕中心受遮擋時等待重新定位，仍須命中才點一次，保留原有驗收及截圖。本機 WebKit 重現短暫遮擋、永久遮擋、停用和連線中斷 4／4 通過。[後續兩輪](https://github.com/Easonlin1018/Anime/actions/runs/50427070350) 分別在漫畫頁截圖 06、首頁截圖 01 逾時，其中一輪後續錯誤畫面卻能截圖。`30daad917d9c0e4c87f2ffdf7a5b12dbed412b5e` 增加同畫面最後一次原生截圖，仍要求完整 PNG。6 個擷取分支測試通過。觸控 Chromium 重播時曾記錄匯入提示擋住下一個分頁，等待提示消失後，從啟動到離線讀回小說的 7 個步驟通過。這次本機重播不計入 iPhone 驗收。與產品差異限於驗收工具和交接文件。
- 最新一輪首台主機在開啟 Safari 前，模擬器開機逾時。v7 對照已通過。新主機驗證 v41 10／10 通過，包含排除同名漫畫、書名與作者、單次收藏、動畫與歷史未變、離線重開。實體 iPhone 未測。
- [Safari 原始報告](https://github.com/Easonlin1018/Anime/actions/runs/50428693142/artifacts/17286021582) 和 [主畫面原始報告](https://github.com/Easonlin1018/Anime/actions/runs/50328480487/artifacts/17282917024) 均直接開啟 `/Anime/`，未呼叫預備頁，根檔 SHA-256 均為 `f5f8d5bb2ac0b87ed62bb0482ffb2d0f133458c2a028e3a201ba211278373b92`。Safari 驗收工具為 `30daad917d9c0e4c87f2ffdf7a5b12dbed412b5e`，實際服務產品為 `b04415246fd6d9020c08124b5996042cece67de4`。完整 11 張截圖已核對。
- 重跑可用 `npm test`、`npm run check:shell`、`npm run test:web`，另設定 `POSTER_ENGINE=webkit` 後執行 `node tests/browser/service-worker-upgrade.cjs`。

以 `qa/handoff-state.json` 的 `nextProductCandidate` 和 `productionRelease` 核對產品驗收及正式站部署。下方保留歷史版本與其他待辦。

## v39 動態新手指導

正式站 v39 已於台北時間 2026-12-14 22:15 發布，合併 45007c1ae35ad7d1144c82fe328f05f27f47cda4。已逐一核對公開資源，Scout 在正式站手機 WebKit 實際完成動畫與漫畫的動態指導。 [正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/49306365532)

候選 df1f2968a4501fc000582d16a1d580197ae2c3f3。從首頁或「更多頁面」選動畫或漫畫後，導覽在真正的搜尋、收藏與進度操作旁移動。只有目前的可加入結果、成功收藏與指定作品成功寫入的 +1 會推進。可跳過，搜尋失敗或過期回應不會更動導覽步驟。

Scout 與 Sentinel 複驗 320／390px 觸控 WebKit。篩選遮住剛收藏的作品時，可以直接開啟正確詳情，記一筆進度後就在詳情內完成，離開焦點回到詳情的關閉按鈕。已修正成功通知遮擋，以及單話標記讀完和過期搜尋結果誤觸發的問題。

Web CI 通過 Node 742／742、完整瀏覽器 352／352、Edge 升級 44／44。Sentinel、Scout 和 Palette 已複驗同一候選。iPhone 17／iOS 26.2 的 Safari 已通過 9／9。iPhone 17／iOS 26.5 的主畫面也通過安裝、獨立開啟、停止來源後離線重開及備份入口。兩項均為同一產品，已取得合併與部署授權。 [Draft PR #44](https://github.com/Easonlin1018/Anime/pull/44) · [Web CI](https://github.com/Easonlin1018/Anime/actions/runs/49279929787) · [Safari 9／9 工件](https://github.com/Easonlin1018/Anime/actions/runs/49286927356/artifacts/16752640204) · [iPhone 主畫面通過工件](https://github.com/Easonlin1018/Anime/actions/runs/49302548694/artifacts/16760856935)

Sentinel 在 v38 和 v39 複現既有的啟動問題。已啟動的 Service Worker 若超過 2 秒才回覆快取驗證，入口在同一次開啟不會再查，可能等到 15 秒後要求重試。iOS 26.2 這輪同樣顯示下載逾時，工件無法判定是否為此原因。 [iOS 26.2 主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/49295243827/artifacts/16759292202)

## v39 早期靜態新手指導

候選 700f967d6d5a5a768fc02beeda01c4993fb283ab。首次空收藏在既有搜尋區提示加入動畫與記錄集數，保留 JSON 選檔入口。任何時候可從「更多頁面 → 新手指導」查看新增動畫、漫畫、記錄集數／話數、備份與雲端登入。搜尋捷徑定位到原有表單。

Scout 在初版 1c556f7952bd01e3582bf6ae822965174ddee5fb 重現成功加入後的提示仍顯示。修正後 320／390px 手機 WebKit 都會收起已完成的提示，一次進度操作只新增一筆歷史。離線備份匯入及既有漫畫進度保持正常。Sentinel 完成資料完整性複驗，Palette 完成午夜紫與紙感主題驗收。三位都沿用既有工作階段。

Web CI 通過 Node 742／742、完整瀏覽器 340／340、Edge 升級 44／44。本機 WebKit 升級 43／43，涵蓋正式 v38。iPhone Safari 驗收遇到 自訂照片主題等待逾時，另有 Safari WebDriver 回應逾時。iPhone 主畫面驗收遇到 已確認 v39 在 Safari 開啟，加入主畫面時 XCTest 的介面查詢逾時。正式站目前為 v38。 [Draft PR #44](https://github.com/Easonlin1018/Anime/pull/44) · [Web CI](https://github.com/Easonlin1018/Anime/actions/runs/49268936764) · [iPhone Safari](https://github.com/Easonlin1018/Anime/actions/runs/49273795331/artifacts/16742879159) · [iPhone 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/49271997998/artifacts/16746495222)

## v38 正式站登入設定

正式 Supabase 專案 anime-tracker-prod 已與測試專案分開。已用隔離頁驗證真實 Brevo 郵件到達收件匣，點擊後網頁顯示已登入。後端記錄一筆登入，雲端收藏仍是零筆。臨時本機回跳已移除。Brevo 的交易郵件會改寫點擊連結，這次回跳成功。帳號介面提供追蹤匿名化。

正式站的雲端登入已於台北時間 2026-12-14 18:05 啟用，產品 cbf1dce825ead7bfa2aa16bbf7120d527dd5ee22，合併 b945976f281e2bae081f7762cdb0a96affed6a48。同版 v38 保留離線資源和資料模型。已核對正式站 16 項資源、設定與最新活動。 [正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/49260995758)

Scout 用正式站的新 WebKit 工作階段及部署前就使用 v38 的工作階段重測。兩者都看得到登入及備份入口，舊工作階段連線重開一次就取得新設定。

Web CI 通過，Node 742／742、瀏覽器 332／332。iPhone 模擬器 Safari 9／9，主畫面安裝、獨立開啟及斷線重開均通過同一候選。 [PR #43](https://github.com/Easonlin1018/Anime/pull/43) · [Web CI](https://github.com/Easonlin1018/Anime/actions/runs/49254724342) · [iPhone Safari](https://github.com/Easonlin1018/Anime/actions/runs/49254724296/artifacts/16735859040) · [iPhone 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/49258169790/artifacts/16738745328)

## v38 安全跨裝置同步

v38 已於台北時間 2026-12-13 23:28 發布。產品提交為 a5cc09672317da708438c6300bb478efe2c184d0，合併提交為 8a7d327b19dad9156a8ec8688b409e896bb2160d。正式站 16 項資源已逐一核對，包含 v38 啟動頁與工作器、漫畫排程及主分支最新活動。v36 的早期驗收和 v37 發布紀錄留於交接索引。 [PR #40](https://github.com/Easonlin1018/Anime/pull/40) · [正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/49127849391)

v36 已重現純下載多寫以及舊筆記別名造成的誤判衝突。v38 分開保留雲端基準和實際套用後的本機基準。未變更時只下載，既有舊收藏的作品 ID 在下載後保持一致。可能因正規化造成重複的識別欄位在套用前會拒絕，保留裝置原有資料。

真實 Supabase 測試專案以兩個獨立 Chromium 環境重測同一帳號，四次讀取均保留雲端版本 7，寫入次數為零。離線編輯同步後能保留不同裝置的修改與下修進度，同欄位真正衝突可取消或選擇，刪除標記同步成功。另一測試帳號保持在原版本，資料相互隔離。

Node 742／742、完整 Web 332／332、同步定向 52／52、Edge 升級 43／43、WebKit 27.2 完整升級 42／42。WebKit 只調整測試等待，35 條歷史直升都驗證實際離線控制與原樣資料。Sentinel 01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923 和 Scout 01a25af0-d43a-74a3-8d40-c074640489ff 已核對同一產品。台北時間 2026-12-13 22:42，隔離 Supabase 的真實信件登入完成，使用者介面與後端登入時間均已核對。 [Web CI](https://github.com/Easonlin1018/Anime/actions/runs/49122211241) · [WebKit 升級報告](https://github.com/Easonlin1018/Anime/blob/96bcc275b4b36a62953a994b0eb40c7cd2cb07ff/qa/evidence/v38-webkit-upgrade.json)

iPhone 17（iOS 26.5）Safari 通過 9／9。iOS 26.4.1 主畫面通過安裝、獨立開啟及切斷來源後重開。兩份報告都驗證同一產品 SHA、正式入口與 HTML 雜湊。 此段記載 v38 首次部署，正式登入已在後續啟用，見上節。 [iPhone Safari](https://github.com/Easonlin1018/Anime/actions/runs/49125138361/artifacts/16680439606) · [iPhone 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/49126484078/artifacts/16681437597)

## v37 漫畫下一話公告

v37 已於台北時間 2026-12-13 19:31 發布。產品提交為 `a6a57117c24cd1205e3aa0980c069d47148d1757`，合併提交為 `afbaca07d8c0ab620e676be7fad9b05862287e5a`。正式站首次使用的手機 WebKit 載入 v37，同時核對 K MANGA 公告、兩場去重後的活動與《我們不可能成為戀人》快閃店。正式站 16 項資源與產品版本一致。 [PR #42](https://github.com/Easonlin1018/Anime/pull/42) · [正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/49104160196)

已核對《FAIRY TAIL 100 YEARS QUEST》K MANGA 英文版下一次更新是 2026 年 12 月 22 日。只對主要 AniList 來源一致的收藏顯示，手動日期優先。撤回公告後，各分頁和離線重開都清除舊日期，保留閱讀進度、筆記、評分及歷史。公告收錄仍需核對。 [出版社公告](https://kmanga.kodansha.com/title/10027/episode/369932) · [收錄流程](MANGA-SCHEDULE-SOURCES.md)

Node 727／727、四種瀏覽器定向 48／48、完整 Web 280／280、原生共用核心 4／4。Sentinel 與 Scout 核對同一候選。 [Web 驗收](https://github.com/Easonlin1018/Anime/actions/runs/49098070070)

iPhone 17 / iOS 26.5 主畫面通過安裝、獨立開啟、停掉來源後離線重開和備份匯出入口。Safari 9／9。 [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/49100563697/artifacts/16670749191) · [Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/49103075254/artifacts/16672320773)

## v35 同場活動去重

v35 已於台北時間 2026-12-13 19:22 發布。產品提交為 `35d234258417cbe347b3216145ecf69d245bfb7e`，合併提交為 `daeadf64b9da8b81ce6edd8484908929823713e2`。正式站 15 項資源與驗收產品一致，快閃店仍在，松菸 3 篇及華山 5 篇報導分別整理成一張活動卡。 [PR #41](https://github.com/Easonlin1018/Anime/pull/41) · [正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/49103283873)

正式 v34 的 49 筆現行報導整理為 43 張卡，保留 23 張歷史活動及全部 72 個舊 ID。松菸 3 篇報導、華山 5 篇報導各整理為一場。活動日期、來源、舊 ID 偏好、人工修正及七天留存通過跨瀏覽器重測。 [松菸原文](https://gnn.gamer.com.tw/detail.php?sn=315700) · [華山原文](https://woman.tvbs.com.tw/lifestyle/69068)

Node 720／720，跨瀏覽器定向 32／32。 Sentinel 與 Scout 已沿用實際工作階段，核對同一候選的手機畫面、舊 ID 偏好、人工改期、來源連結與離線七天留存。 [Web 驗收](https://github.com/Easonlin1018/Anime/actions/runs/49096479359) · [iPhone Safari](https://github.com/Easonlin1018/Anime/actions/runs/49096479345) · [iPhone 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/49096479383)

iPhone 17 / iOS 26.5 主畫面通過安裝、獨立開啟、停掉來源後離線重開和備份匯出入口。Safari 9／9。 [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/49101959571/artifacts/16671247610) · [Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/49096479345/artifacts/16669631455)

## v34 活動排序與來源

v34 已於台北時間 2026-12-13 16:52 發布，產品提交為 709565b6e1c8c33a19e691f7545d98f7e46e4245，合併提交為 0ac936914974a3e225079a76c7de93e1e05c89f0。正式站從全新手機尺寸瀏覽器開啟新版，在「活動」搜尋「我們不可能成為戀人」找到一張台北快閃店卡片，展期 2026/12/03–12/17，地址台北市大安區忠孝東路四段181巷33號1樓，來源可開啟文章。正式站 15 項公開資源與已驗證候選一致。 [正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/49089371523) · [快閃店原文](https://www.moelong.com/moelongnews/archives/70870)

候選 709565b6e1c8c33a19e691f7545d98f7e46e4245。已追完作品的活動優先，同組維持原本的狀態與日期排序。標題明示特定續季時，依該季判定。保留已結束活動七天規則。 [PR #39](https://github.com/Easonlin1018/Anime/pull/39)

每日更新與即時搜尋加入媒體快閃索引，以實際原文核對日期、來源和地點。確切總展期與立牌輪替、售票日期分開。正式資料與候選比較原有 71 筆逐欄相同，新增一筆已查證的台北快閃店。手機 WebKit 輸入相同作品名稱，舊資料 0 筆、候選 1 筆。 [萌朧動漫情報網](https://www.moelong.com/moelongnews/archives/70870) · [4Gamers](https://www.4gamers.com.tw/news/detail/83505/watashi-ga-koibito-ni-nareru-wakenaijan-muri-muri-pop-up-store)

Node 707／707；最終括號版名與續季對照在四種瀏覽器均通過。前次排序、留存與導覽 24／24 的結果另留在測試紀錄。Sentinel 01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923 與 Scout 01a25af0-d43a-74a3-8d40-c074640489ff 均已核對確切候選。

Web 256／256、離線升級 40／40（含正式版 v30），iPhone 17 模擬器 Safari 9／9。iPhone 17／iOS 26.2 主畫面通過安裝、獨立開啟、關閉來源後離線重開及開啟備份匯出入口。測試工具提交 51a680d5de0d2c931b0c5d523cf77d6362b997a8 仍驗證原候選產品，透過前景 App 核對排除主畫面誤觸。 [Web 工件](https://github.com/Easonlin1018/Anime/actions/runs/49084513009/artifacts/16664465659) · [Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/49084513020/artifacts/16664376044) · [主畫面通過工件](https://github.com/Easonlin1018/Anime/actions/runs/49088314094/artifacts/16665772146) · [前兩次工件](https://github.com/Easonlin1018/Anime/actions/runs/49084513015)

## v34 已結束活動保留一週

候選產品 9478277bd91d299ab2158dfd796542abab892bda。活動結束後以台灣日曆計算，留到第 7 天的最後一刻，第 8 天 00:00 自動從活動列表、月曆與作品相關活動移除。可確認落幕但欠缺結束日的活動沿用現有分類。原始資料、收藏、隱藏及手動修正保留供備份與還原。 [草稿 PR #39](https://github.com/Easonlin1018/Anime/pull/39)

同候選 Node 706／706，四種瀏覽器環境的活動回歸 24／24。Sentinel 01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923 以手機 Chromium（洛杉磯）和 WebKit（巴黎）確認台灣午夜、即時搜尋、手動改期及既有偏好。Scout 01a25af0-d43a-74a3-8d40-c074640489ff 通過 Edge 及 WebKit 的 320／390 px 觸控、離線跨日、設定保留及人工改期。正式站為 v30。

Web 252／252、離線升級 40／40（含正式版 v30）。iPhone 17 模擬器 Safari 9／9，主畫面通過安裝、獨立開啟和斷線後重開。兩份模擬器證據使用同一候選與正式入口雜湊。 [Web 工件](https://github.com/Easonlin1018/Anime/actions/runs/49078708755/artifacts/16661920115) · [Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/49078708754/artifacts/16661787006) · [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/49078708749/artifacts/16661528448)


## v30

v30 已於台北時間 2026-12-13 14:37 發布。先合併 #37，再合併 #38，產品提交為 1d93f50fe88e45f8c1a7bc9b80fad758a416d35c，部署的合併提交為 7a2eb25478c04d69af8effacff6ece0c2002d56c。兩個正式入口及共 15 項公開資源皆與同一產品一致。 [正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/49077562411) · [PR #38](https://github.com/Easonlin1018/Anime/pull/38)

Scout 沿用工作階段 01a25af0-d43a-74a3-8d40-c074640489ff，以全新 390 px Edge 手機瀏覽器直接進入正式網址。無須手動重新整理即載入 v30。離線可重開首頁，切到漫畫後關閉分頁再開也能返回漫畫頁。

- T06／T07 可保存分頁及捲動位置，也可選擇開啟頁。返回先關閉動畫或漫畫詳情。首屏可搜尋或匯入，離線、篩選和讀取失敗各自提示。
- T08 離線續讀會將進度及唯一新增歷史寫入同一交易。舊控制拒絕對同 ID 換來源或重新還原的漫畫寫入。
- T09 活動主畫面顯示日期、可信來源、可用狀態及最後成功更新時間。HTTP 細節收合，巢狀欄位格式錯誤的回應不能取代先前的活動快取。保留完整備份、還原和診斷入口。
- Sentinel 01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923 與 Scout 01a25af0-d43a-74a3-8d40-c074640489ff 已核對確切產品。Scout 以 320 和 390 px WebKit 及 Edge 重測，含實際工作器、離線重開與有效空清單。Node 706／706，活動診斷與快取定向 12／12。
- Web 248／248，離線升級 39／39。第一次驗收有 4 項操作腳本關閉了已開啟的新增表單。修正後的驗收提交 edf846583dba8cae87eb7264693c3904d3a726e7 只改 tests/browser/integration-acceptance.spec.cjs，產品資源逐位元相同。 [Web 工件](https://github.com/Easonlin1018/Anime/actions/runs/49074007733/artifacts/16659741923)
- iPhone 17 模擬器 Safari 9／9（iOS 26.5），主畫面（iOS 26.2）通過安裝、獨立開啟及斷線後離線重開。從正式入口開始，兩項工件的首頁雜湊都是 8bd4575a3705db945e246f9e902b8d289b156baea81a8966a600041abaa8dca9。實體 iPhone 尚待驗收。 [Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/49072888830/artifacts/16658134557) · [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/49072888871/artifacts/16659308057)

## v29

v29 先合併至 main，合併提交為 902cbbf9411fa5e8eb38f8108f36fdeb17010ce4。v29 的 Pages 工作被後續 v30 部署取代。v29 的驗收結果保留在歷史紀錄。 [PR #37](https://github.com/Easonlin1018/Anime/pull/37)

- T01 核對 44 篇既有 GNN 原文，38 筆補到日期或來源的充分證據。活動資料保留全部 71 個 ID。高雄黏土人展是 8/5–8/20，東京復仇者台北原場是 11/27–12/6。G-EIGHT 後記只確認 12/6 落幕。三筆均可從歷史活動核對。 [高雄原文](https://gnn.gamer.com.tw/detail.php?sn=309443) · [東京復仇者原文](https://gnn.gamer.com.tw/detail.php?sn=315692) · [G-EIGHT 原文](https://gnn.gamer.com.tw/detail.php?sn=316471)
- T02 顯示原始發布者與發現管道，主辦方核實依據可另開。發布者類型與查證方式須一致。
- T03 部分匯入只改指定欄位。損壞設定降級為預設值並保留原始 bytes，寫到一半失敗或重開可復原，測得收藏、進度、筆記、評分與兩種歷史仍可保留及匯出。
- Sentinel 01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923 通過同候選，獨立核對配額回滾、IndexedDB 未完成交易重開、同證據替換日期與識別及 71 個原 ID。Scout 01a25af0-d43a-74a3-8d40-c074640489ff 通過同候選，WebKit 與 Edge 320／390 px 共 20 項。 Node 705／705，活動瀏覽器定向共 20／20。 [回歸驗收](tests/browser/event-evidence.spec.cjs)
- Web 192／192，Service Worker 升級 38／38。首輪舊活動 fixture 未提供核實日期，依新規則顯示待確認。更新測試資料後，驗收提交 4a5dc0f6d0abc5d69f26880c488ab019b70ac4a1 與 v29 首頁、工作器、manifest、完整版本資源、活動資料及擷取程式逐位元相同。 [Web 工件](https://github.com/Easonlin1018/Anime/actions/runs/49070255109/artifacts/16657932396)
- iPhone 17 Simulator Safari 9／9（iOS 26.5），主畫面（iOS 26.2）通過安裝、獨立開啟、斷開來源後離線重開。兩份工件的正式入口雜湊皆為 6b9a5dbb33aca18abcabbba9e54fb013c7c7921a487e743909c7c78c5387ee52，驗收及產品都是相同 SHA。v29 實體 iPhone 未測。 [Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/49069342151/artifacts/16657750421) · [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/49069342133/artifacts/16657547478)

## 2026-12-12 v24 漫畫搜尋、收藏與下一話

[PR #27](https://github.com/Easonlin1018/Anime/pull/27) 的產品提交為 `b06f93bc99d9844862da92144ff4e82a36f8aa76`。

- 漫畫的新增入口集中在「搜尋並加入漫畫」。搜尋無結果、離線或服務不可用時，手動備援在原位帶入書名。加入、補來源及恢復後聚焦下方收藏卡，直接記閱讀進度。篩選藏住卡片時可保留篩選查看詳情，或明確選「顯示於收藏」。
- 出版話數仍由 MangaBaka 提供。AniList 和 MangaBaka 的現有資料沒有可靠的下一話排程。卡片顯示有效的自訂未來時間，未確認的連載日期維持未知。保存別的欄位時保留原始排程，台北時區重開不漂移。Wikidata 未核對且舊收藏從另一分頁出現時，須重新搜尋，避免為改名過的作品建立副本。[AniList 欄位](https://docs.anilist.co/reference/object/media) · [MangaBaka 資料欄位](https://mangabaka.org/developers/dumps)
- 同一 SHA 的 Sentinel `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 通過 27 項定向測試，兩組 ID 的跨分頁防重複與無效日期回歸通過。Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 於 320 和 390 px 通過新增、備援、篩選和日期。用 AniList 與 Wikidata 真實資料搜尋《怪獸8號》，從卡片直接記第 1 話。Palette 另檢查了相同版面資源的兩個手機寬度。[Sentinel](https://github.com/Easonlin1018/Anime/pull/27#sentinel) · [Scout](https://github.com/Easonlin1018/Anime/pull/27#scout)
- Node 691／691、瀏覽器 120／120、Service Worker 升級 33／33。原生基準 `08fc8c97` 打包同一核心，原生 JavaScript 4／4，Chromium 和 WebKit 模擬原生橋接 2／2。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48968361709)
- iPhone Simulator Safari 9／9，含直接加入並聚焦收藏卡、不開詳情、已出 147 話、第 1 話及一筆歷史。主畫面首輪 Safari 啟動逾時，第二輪成功冷開但原生分享面板未載入操作，修復驗收工具後用完全相同的 v24 產品通過安裝、獨立開啟及離線重開。實體 iPhone 待驗。[Safari](https://github.com/Easonlin1018/Anime/actions/runs/48968361687/artifacts/16614757375) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48970839591/artifacts/16615801048)

- v24 已發布，部署提交為 `7de5136ea6946c7532d94fde61062a55c295b0d1`。正式站用實際 AniList 搜尋、卡片加入與第 1 話、台北自訂日期和離線重開均通過。正式資源雜湊與同一產品相符。[正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/48971927417)

## 2026-12-12 v23 第一次開啟網站

[PR #25](https://github.com/Easonlin1018/Anime/pull/25) 的產品提交是 `37488fcf98784c3e8a677810ef8ff848eccdf5ae`。

- `/Anime/` 和 `/Anime/index.html` 第一次開啟先顯示啟動狀態。等 Service Worker 驗證完整資源後，自動導覽到原網址並開啟新版。下載失敗時可重試，自動導覽最多一次。兩個入口沿用原主畫面識別與既有分頁寫入保護。帶 BOM 或 CRLF 的傳輸回應以通過校驗的 bytes 存入快取。
- Sentinel `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 對同一產品通過 25 項定向測試與 WebKit 實測。Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 在 320 和 390 px 通過五項首次開啟、進度、離線重開與可重試故障測試。[獨立紀錄](https://github.com/Easonlin1018/Anime/pull/25#sentinel) · [使用者驗收](https://github.com/Easonlin1018/Anime/pull/25#scout)
- Web CI 通過 Node 691／691、瀏覽器 108／108、Service Worker 升級 32／32，包含寫入保護及配額回歸。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48921873208)
- iPhone 17 Simulator Safari 9／9。主畫面通過安裝、獨立模式及停止來源後離線重開。兩項都從正式首頁直接開啟，驗證相同 v23 首頁雜湊且沒有使用驗收預備頁。Safari 歷史 v7 線上對照在 Apple WebDriver 導覽失敗，採用同一 v7 部署的既有通過紀錄。實體 iPhone 尚待驗收。[Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/48921873319/artifacts/16593944551) · [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/48921873181/artifacts/16594017340) · [v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/48912373002/artifacts/16590190919)

- 已合併並發布 v23，發布提交為 `b95e279f98d55805e71906e367a9bfcc08fc9060`。正式站兩個入口均以全新 Edge 設定檔測過，自動進入 v23，可開啟漫畫搜尋及備份驗證，離線重開通過。[正式站](https://easonlin1018.github.io/Anime/) · [部署紀錄](https://github.com/Easonlin1018/Anime/actions/runs/48923240928)

## 2026-12-12 v22 漫畫已出版話數與收藏操作

[PR #23](https://github.com/Easonlin1018/Anime/pull/23) 已合併並發布 v22。實際產品為 `804dd9458ab8023a5ba5c259bb1e2249ad25cae3`，正式部署提交為 `76ccee5241013a0e8a1ce5416b2707a34688dc6a`。[GitHub Pages 部署](https://github.com/Easonlin1018/Anime/actions/runs/48913488337)

- 開啟網站、返回前景或恢復連線時，符合條件的收藏會分批更新。已核對的 AniList 漫畫識別碼直接查詢 MangaBaka。只有 Wikidata QID 的早期收藏先核對唯一的漫畫 P8731。手動收藏缺少識別證據時維持未知，已完結作品沿用收藏總話數。畫面把「已出」與閱讀進度分開，詳情顯示來源、授權與查詢日。話數是 MangaBaka 收錄的出版量，資料更新時間依來源而異。[識別碼查找文件](https://mangabaka.org/developers/guides/map-your-ids) · [資料授權](https://mangabaka.org/about/data-license)
- Edge 用實際來源查到《航海王》1201 話及《葬送的芙莉蓮》147 話。兩筆測試收藏保留原先第 1199 話及第 140 話、筆記、評分和閱讀歷史。《航海王》與 VIZ 列出的最新一話相符。[VIZ 最新連載](https://www.viz.com/shonenjump?locale=en)
- 首版審查重現 Wikidata 對應變更、查無可靠資料時舊話數殘留，以及跨分頁來源已變動仍繪製舊話數。收藏接近 localStorage 容量時，選用快取也可能占用閱讀寫入的空間。新版追蹤已核對的來源 ID、以持久化的收藏驗證畫面所屬，並把話數快取移到獨立 IndexedDB。404 或來源身份歧義時移除舊值，暫時斷線或 503 保留最後一次成功值。
- 正式 v21 在獨立 Edge 設定檔可成功搜尋和新增新作品，先前已手動建立的同名漫畫只能開啟核對詳情。新版增加明確的「加入來源」，核對成功後沿用原作品 ID、閱讀進度、筆記及歷史。查詢不可用時可用「改用手動新增」，自動帶入輸入的書名。卡片右上新增「刪除」與刪除後的復原操作，相關動畫、小說及原本的閱讀資料保留。
- 新增與刪除使用既有寫入協調和單一收藏寫入。舊備份或未更新的分頁不能讓漫畫自動回到收藏。明確復原後保留該次復原證據，接受真正更新的刪除。跨分頁驗收確認已刪漫畫的舊編輯表單會拒絕儲存，原筆記、第 12 話進度及歷史維持原樣。Edge 用實際 AniList 與 MangaBaka 回應補上《葬送的芙莉蓮》來源、查到 147 話、刪除再恢復同一筆，仍保留第 1 話與原歷史。
- Node 690／690、瀏覽器 108／108、Service Worker 升級 30／30。Sentinel 沿用 `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923`，定向 23／23，並核對前階段話數快取審查。最終共用核心搭配原生基準 `08fc8c97` 打包，原生 Node 4／4、Chromium 與 WebKit 模擬原生儲存橋接 2／2。與本版同一提交的 iPhone 模擬器驗收及正式發布狀態見 PR。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48910058994) · [Safari 模擬器](https://github.com/Easonlin1018/Anime/actions/runs/48910059031) · [主畫面模擬器](https://github.com/Easonlin1018/Anime/actions/runs/48910059016)

- 2026-12-12 維護者批准兩項 iPhone 模擬器驗收通過後合併並更新正式站。同一產品提交 `804dd94` 在 iPhone 17／iOS 26.5 Safari 通過 9／9，包含搜尋《葬送的芙莉蓮》、載入已出版 147 話、記第 1 話及一筆閱讀歷史，來源回應使用驗收錄製資料。iPhone 17／iOS 26.2 主畫面通過安裝、獨立開啟、關閉測試站後離線重開。Safari 首輪導覽逾時，第二輪截圖逾時，最終以驗收工具提交 `06f8a2f` 通過，產品資源仍為 `804dd94`。瀏覽器回歸重跑 108／108。[Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/48912373002/artifacts/16590380463) · [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/48910059016/artifacts/16588887447) · [Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48910058994/attempts/2)

- 合併後續用 Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 補驗同一 v22。320 px Edge 空收藏在首屏查到《怪獸8號》，加入後顯示第 1／129 話。390 px 既有收藏從離線搜尋改用手動新增《葬送的芙莉蓮》，重開後接上 AniList，確認 MangaBaka 已出 147 話與閱讀第 5 話各自顯示。卡片刪除後可立即復原，也可於重開後從搜尋恢復原收藏。作品 ID、筆記與閱讀歷史保留。沒有阻擋項。[補驗紀錄](https://github.com/Easonlin1018/Anime/pull/23#scout-補驗)
- 後續正式網站合併使用 [驗收與發布規範](AGENTS.md#驗收與發布)。Sentinel、Scout、iPhone 模擬器 Safari 及主畫面都須涵蓋同一產品候選。

## 2026-12-11 v21 漫畫搜尋優先使用 AniList

[Draft PR #22](https://github.com/Easonlin1018/Anime/pull/22) 的產品為 `611de9ba6bbecde4c47d9b56050745203f79570c`，基準為正式 v20 `38f4f470f91bd1611c14e1650612e9bf6b78f1e4`。

- 漫畫分頁可輸入作品名稱，從 AniList 的漫畫結果選取並帶入封面、作者、年份、狀態及已知完結話冊數。搜尋沒有確切命中或服務暫時不可用時用 Wikidata 補查。動畫詳情的原作偵測繼續使用原有可核對的關聯。
- 同一組五個真實繁中片名，兩個來源各五個都把正確作品排第一。AniList 記有《怪獸8號》129 話、16 冊。本機 Edge 驗收連線成功，確認封面真正載入、加入後記第 1 話，並保持動畫收藏為空。《進擊的巨人》兩源話數為 141 與 139，新版提示來源不同，話數保留未知並可正常記進度。[怪獸8號](https://anilist.co/manga/120760/) · [講談社本篇話數](https://kodansha.us/series/the-best-of-attack-on-titan-in-color/)
- Sentinel `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 在首版 `b8a1c15a543b7a61c992fb737b6792f1d6f6a409` 重現舊收藏改名後新增副本、刪除標記漏擋，以及原作建議可能重複新增。新版以同一個 AniList 漫畫 ID 核對 Wikidata P8731，再使用核對到的 QID 找回既有紀錄。只有同名、沒有共同 ID 時顯示待核對。四種瀏覽器設定的定向測試 24／24 通過，包含舊收藏第 12 話、筆記與歷史，以及舊刪除標記，寫入前後的資料逐欄相同。
- 最終 SHA 通過 Sentinel 獨立複核，定向 34／34。新舊版本往返備份保留作品 ID、進度、評分、筆記、歷史及來源證據。v21 的「尚未出版」在 v20 重存後會顯示為「未知」。
- Node 677／677、瀏覽器 84／84、Service Worker 升級 29／29 及版本完整性通過。既有原生程式 `08fc8c97` 打包同一份共享核心，原生 JavaScript 測試 4／4、Chromium 和 WebKit 模擬原生儲存橋接 2／2。iPhone Simulator 的 Safari 與主畫面由同一候選提交各自執行。[Safari](https://github.com/Easonlin1018/Anime/actions/runs/48805617249) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48805617306) · [Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48805617310)
- Palette 沿用 `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d`，重現 320 px 手機詳情中的長作者名會溢出。最終候選讓文字可換行，320 和 390 px WebKit、1280 px Chromium 都通過。
- Scout 沿用 `01a25af0-d43a-74a3-8d40-c074640489ff`，在 320 px 手機畫面看見第一屏搜尋與加入。搜尋《怪獸8號》、加入並點「+1 話」後，回到收藏卡片顯示第 1／129 話，頁面沒有橫向溢出。
- 2026-12-12 維護者批准兩項 iPhone 模擬器驗收通過後直接合併。首輪 GitHub 未能分配 macOS 執行機。重跑的候選 SHA 仍為 `611de9b`。Safari 在 iPhone 17／iOS 26.5 通過 9／9，包含搜尋《葬送的芙莉蓮》、加入漫畫、記第 1 話及只新增一筆閱讀歷史。主畫面在 iPhone 17／iOS 26.2 驗證安裝、獨立開啟，以及伺服器關閉後離線重開。主畫面的歷史 v7 對照未分配執行機。正式部署驗證記錄見 PR。[Safari 驗收工件](https://github.com/Easonlin1018/Anime/actions/runs/48805617249/artifacts/16586695536) · [主畫面驗收工件](https://github.com/Easonlin1018/Anime/actions/runs/48805617306/artifacts/16585372726) · [交接狀態](qa/handoff-state.json)

## 2026-12-11 v20 漫畫名稱搜尋與收藏

[Draft PR #21](https://github.com/Easonlin1018/Anime/pull/21) 的產品為 `c3ff695140e78cefb3e1a9790111788798c2e30d`，從正式 v19 `dbb1fb2e531663dd89ba670d655e98425a3ebfb8` 接續。

- 漫畫分頁可直接搜尋作品名並按「加入收藏」。搜尋從 Wikidata 核對漫畫類型及識別碼，帶入來源可提供的名稱、別名、作者、年份和話冊資料。搜尋我的漫畫收藏仍是本機篩選。只有來源可確認時才顯示總量，資料不足時保留未知。
- 用 Edge 連到真實 Wikidata，從空收藏輸入《葬送的芙莉蓮》，取得作者山田鐘人、2020 年及有日期的 15 冊紀錄。成功加入後記第 1 話，只有一筆閱讀歷史，動畫收藏仍為空。[來源](https://www.wikidata.org/wiki/Q98642652)
- Sentinel 沿用 `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 通過相同 SHA 的獨立審查與 25 項定向測試。兩組一致換 ID、不同來源的同名漫畫、同源舊紀錄和刪除標記皆通過。v19→v20 與 v20→v19 備份保留作品 ID、筆記、閱讀進度及歷史。
- Scout 在 320 和 390 px 確認可從首屏搜尋及按加入，且再查可開原紀錄。Node 667／667、Service Worker 升級 28／28、本機手機 WebKit 的 iOS 驗收腳本相容性，以及既有原生基準共用核心的 Node 4／4 與 Chromium／WebKit 橋接測試通過。各平台驗收、批准及部署狀態見 [交接狀態](qa/handoff-state.json)。
- 雲端四種瀏覽器 68／68，既有的容量、離線、雙分頁與備份回歸通過。iPhone 17／iOS 26.5 的獨立漫畫搜尋案例已通過，從空收藏查到原作並加入，進度記第 1 話、只新增一筆歷史，動畫收藏仍為空。後續原有的無效／重複備份案例在離開搜尋欄時遇到 WebDriver 逾時，已改用同一個可見頁面按鈕並安排重測。[Web](https://github.com/Easonlin1018/Anime/actions/runs/48756696333) · [iPhone 工件](https://github.com/Easonlin1018/Anime/actions/runs/48755097827/artifacts/16507073965)
- 維護者於 2026-12-11 批准 Safari 與主畫面同時通過後合併與發布。iPhone 17／iOS 26.5 的 Safari 完整重測通過 9／9。iPhone 17／iOS 26.2 的主畫面在同一份 v20 通過安裝、獨立模式及關閉來源後離線重開。兩輪的固定 v7 對照也通過。正式部署紀錄見 PR 說明。[Safari 工件](https://github.com/Easonlin1018/Anime/actions/runs/48758106908/artifacts/16509990475) · [主畫面工件](https://github.com/Easonlin1018/Anime/actions/runs/48755097799/artifacts/16510340150)

## 2026-12-10 v19 漫畫自動偵測

[PR #20](https://github.com/Easonlin1018/Anime/pull/20) 的產品是 `aa0613264422150e4ca7ebacba25292d3b134b4c`，由正式 v18 的 `b7487635a2804100baa7e7b967b9a7154a1260dc` 接續。v19 已合併並由 `dbb1fb2e531663dd89ba670d655e98425a3ebfb8` 發布。[正式部署](https://github.com/Easonlin1018/Anime/actions/runs/48673019817)

- 動畫詳情與空的漫畫分頁可查詢 Wikidata 上明確標注的原作漫畫。可一鍵加入，或開啟已收藏的同源紀錄。同名但來源無法核實的收藏可先打開核對。無法取得證據、離線或限流時仍可手動新增，舊進度、筆記與歷史照常可用。已出版冊數若有來源日期，會與總量分開顯示。
- 以實際 Wikidata CORS 回應在 Edge 重測《葬送的芙莉蓮》第 1 季。四次請求均為 200，可正常加入並記第 1 話，新增 1 筆閱讀歷史，動畫仍為 0 集。畫面將來源記錄的 15 冊標為 2025-12-18，總話數維持未知。同一核心用即時公開資料也找到《青春之箱》及《聲之形》的漫畫，原作為輕小說的《刀劍神域》未出現漫畫建議。[芙莉蓮](https://www.wikidata.org/wiki/Q98642652) · [青春之箱](https://www.wikidata.org/wiki/Q106447820) · [聲之形](https://www.wikidata.org/wiki/Q11611205)
- Sentinel 沿用 `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923`。首版 `f0bb83a` 會在漫畫跨來源 ID 衝突時遺失比對證據，可能在原本第 17 話的紀錄或刪除標記旁建立新紀錄。用兩套識別碼重測，修正後皆不提供可加入候選，既有紀錄保持原值。動畫身分、作品類型或原作證據互相矛盾時也會停止建議。16 項定向測試與資源完整性檢查通過。[修正提交](https://github.com/Easonlin1018/Anime/commit/aa0613264422150e4ca7ebacba25292d3b134b4c)
- 本機 Node 659／659、四種瀏覽器設定 60／60、Service Worker 升級 27／27。容量上限、匯入、匯出、離線重開與回滾驗收通過。既有原生基準 `08fc8c97` 使用同一核心打包，Node 4／4 及 Chromium／WebKit 橋接測試通過。
- Palette `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 實作建議面板。Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 在 320 px 視窗確認首屏可加入、可返回原動畫、無橫向溢出，以及離線保留手動入口。來源衝突修正維持相同畫面與寫入操作。
- Web CI 首輪 59／60，私有預覽的離線案例在所有畫面驗證後卡在伺服器關閉。測試清理會主動關閉連線，本機四種設定各重跑 3 次全數通過。MobileSafari 首輪在驗收頁已繪製後回報 WebDriver 導覽逾時，漫畫案例尚未開始。重測改用 DOM 載入就緒與一次冷啟動導覽重試，維持原有離線資源、互動與資料比對。[Web 首輪](https://github.com/Easonlin1018/Anime/actions/runs/48560318898) · [Safari 首輪](https://github.com/Easonlin1018/Anime/actions/runs/48560318756/artifacts/16413376792)
- Web CI 重跑全數通過。iPhone 17／iOS 26.2 主畫面完成安裝、獨立模式及關閉站台後的離線重開。MobileSafari 26.5 的同一產品通過原有 8 項驗收，新增案例在 400 部作品的頁面切換觸發 iOS 文字放大鏡時逾時。新版讓漫畫案例先在乾淨的測試來源執行，原有容量、離線及資料比對仍照常執行。[Web](https://github.com/Easonlin1018/Anime/actions/runs/48562373474) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48560318886/artifacts/16414195645) · [Safari 8 項結果](https://github.com/Easonlin1018/Anime/actions/runs/48562373272/artifacts/16414926274)
- 乾淨驗收頁的漫畫案例已在手機尺寸 WebKit 走完觸控加入、+1 話與歷史比對。驗收提交 `16da4eac9ba48c4787a162d48616d5cdf8b3b485` 的 Web CI 第二次通過。[Web 最新結果](https://github.com/Easonlin1018/Anime/actions/runs/48565735378/attempts/2)
- 2026-12-11 維護者批准 iPhone 模擬器成功後合併。首輪因 GitHub 未能分配執行機而取消。第二輪 MobileSafari 已偵測原作並加入，在「+1 話」時 WebDriver 觸發相鄰的小說分頁，回報元素參照已失效。重測使用可見按鈕的中心命中檢查與一次 DOM 點擊，沿用原動畫進度及歷史、漫畫章數和單筆新增歷史的驗收條件。[iPhone 重現工件](https://github.com/Easonlin1018/Anime/actions/runs/48565735432/artifacts/16467208940)
- Safari 驗收提交 `083d66df97d988f60b75be8a4455f659d03f27db` 在 iPhone 17／iOS 26.5 對產品 `aa06132` 通過 9／9。《葬送的芙莉蓮》從原作建議加入後記到第 1 話，新增一筆閱讀歷史，動畫仍在第 3 集及維持原觀看歷史。同次固定 v7 線上對照下載逾時，上一輪的同一 v7 和相同對照流程通過。兩項 v19 模擬器合併條件已滿足，正式部署紀錄見 PR。[v19 Safari](https://github.com/Easonlin1018/Anime/actions/runs/48671685916/artifacts/16466988022) · [同一 v7 對照通過工件](https://github.com/Easonlin1018/Anime/actions/runs/48565735432/artifacts/16467188737) · [交接狀態](qa/handoff-state.json)

## 2026-12-09 v18 網站美術與使用者體驗

[Draft PR #18](https://github.com/Easonlin1018/Anime/pull/18) 的 Web 候選為 `eac6c9d76b47e11179e018f7e1e6d3ef818273bd`，基準是正式 v17 的 `49c0208fae523f61c7abaedd405110ab213b5e25`。

- Palette `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 統一頁首、深色配色、文字與卡片、欄位及焦點狀態。依同一候選的桌面及 390、320 px 手機畫面通過視覺審查。五個手機主導覽按鈕皆高 44 px。
- Scout `01a25af0-d43a-74a3-8d40-c074640489ff` 在 390 × 844 Chromium 使用空白收藏及原先的 23 部合成動畫重測。收藏搜尋從頁面約 2,177 px 移到 307 px，漫畫卡片的「+1 話」從約 1,774 px 移到 693 px。從深處連續跳轉分類時導覽持續可見，新增的動畫能在收藏中找到，動畫進度移動時有提示，漫畫進度與筆記可儲存，匯出仍有 23 部。漫畫被現行條件篩除時，可以保留條件並從「查看新作品」開啟。
- Scout 的一部搜尋結果在同組測試中仍需往下滑約 65 px 才看得到「+1 集」。原生 App 與正式部署沿用既有版本。
- 本機 Node 643／643、四種瀏覽器 Playwright 48／48、Service Worker 升級 26／26，近容量上限、原始欄位、雙分頁與離線重開通過。瀏覽器獨立複核也通過桌面、390 和 320 px 視窗，以及作品卡片重新渲染後的鍵盤焦點回復。驗收狀態與證據索引見 [交接狀態](qa/handoff-state.json)。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48312333248) · [Safari](https://github.com/Easonlin1018/Anime/actions/runs/48312333341) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48312333191)
- Sentinel 沿用 `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923`，通過精確候選的獨立 WebKit 審查及 73 項針對性測試。重測有篩選時新增漫畫、作者與筆記、逐次閱讀歷史、同名刪除標記及既有分組與來源規則。設定和備份 10／10，包含 v7 回滾。

- 搜尋驗收在 iPhone 17／iOS 26.5 的 Safari 通過 8／8。自動測試從搜尋欄送入固定文字，避開模擬器原生鍵盤卡住的情況。主畫面在 iPhone 17／iOS 26.2 確認以預設名稱安裝、獨立模式及伺服器關閉後離線重開。兩份報告皆驗證產品 `eac6c9d76b47e11179e018f7e1e6d3ef818273bd`，測試程式的提交分別為 `41dbb29`、`26f8b97`。維護者已批准通過後合併並更新正式站。[Safari 報告](https://github.com/Easonlin1018/Anime/actions/runs/48317572300/artifacts/16293851430) · [主畫面報告](https://github.com/Easonlin1018/Anime/actions/runs/48316535211/artifacts/16293611768)

## 2026-12-09 v17 手機收藏與詳情

[PR #17](https://github.com/Easonlin1018/Anime/pull/17) 的產品提交為 `411e6f4d960074c66dab8ec1c1a45e9c70cc7779`。驗收提交 `08b28d11c0922cfc9eb74db3bf8f3cc7272b610b` 只再變更瀏覽器驗收操作。升級前的 v16 發布提交為 `65ea1909e66ed88655b944c66de1212d91649083`。

- 收藏卡片移除「查活動」及「改名」，主要進度操作維持直接可見。「更多」收起評分筆記、主題曲及刪除。單一「跳到分類」可從主導覽到搜尋或任一收藏分類。
- 詳情頁移除劇情簡介及分類、集數、平台、標籤、年份、季度、評分、播出日期與提醒、筆記的舊表單。名稱及別名、AniList、系列與歷史可按需展開，進度及評分快捷操作在上方。既有欄位保留。新筆記同步兩欄，單獨改評分保留既有筆記，寫入時間遵守已儲存版本。同名與重複作品 ID 的文字活動搜尋不套用作品專屬設定。
- Node 643／643、Playwright 44／44、Service Worker 升級 25／25、近容量上限與雙分頁封面測試通過。Sentinel 沿用 `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923`，以兩組 ID 獨立重測通過。[Web](https://github.com/Easonlin1018/Anime/actions/runs/48295470858) · [Safari 模擬器](https://github.com/Easonlin1018/Anime/actions/runs/48295470642) · [主畫面模擬器](https://github.com/Easonlin1018/Anime/actions/runs/48295470934)
- 同一驗收提交的 iPhone 模擬器 Safari 與主畫面均通過，兩項固定 v7 對照也通過。Safari 前兩輪有 WebDriver 回應逾時，第三輪通過。主畫面第一輪未取得 Mac 執行機，第二輪確認安裝、獨立視窗及停止測試網站後離線重開。維護者已批准兩項通過後合併並更新正式站。[Safari 結果](https://github.com/Easonlin1018/Anime/actions/runs/48295470642/artifacts/16287160611) · [主畫面結果](https://github.com/Easonlin1018/Anime/actions/runs/48295470934/artifacts/16284104897)

## 2026-12-09 v16 首次新增與舊收藏的播出資訊

[Draft PR #16](https://github.com/Easonlin1018/Anime/pull/16) 的產品提交是 `f4d4eedf3f8ed76aaf3d92200c3c9dd5453b0d91`，追加瀏覽器測試的驗收提交是 `906d3c58209bcc382eb2340dc6bbefda789d82e6`。正式站仍是 v15，由 `afbc4e2d8a207e89fe2dd67e4f43eb6489659677` 發布。[正式站部署](https://github.com/Easonlin1018/Anime/actions/runs/48279713356)

- 正式 v15 的空白瀏覽器可在批次新增選「正在連載」後重現。《青春之箱》即使確認完播，仍依明確選擇顯示在該區，並看到 0／25、目前已播 25 及外傳標籤。重整就能重現兩個 Netflix。單部搜尋的自動分類及批次預設均是「補番中」。原始回報使用的入口未知。
- v16 在信任播出資料時顯示「已完播」，以可信動畫母作證據判定外傳，並去除重複平台標籤。舊紀錄可按完成證據在「補番中」顯示，已有的手動分類仍依使用者選擇。同步與改綁修正保留進度、歷史及筆記。
- Node 645／645、四種設定的 Playwright 40／40、Service Worker 升級 24／24。Edge 實際公開 AniList 資料四條新增路徑與重開通過。Sentinel 原工作階段 `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 通過精確產品 SHA。以 Native 基準 `08fc8c97` 打包共用核心，Node 4／4 及 Chromium／WebKit 模擬橋接通過。
- 同一驗收 SHA 的 Web 和兩項 v16 iPhone 模擬器驗收通過。Safari 首次輸入時 WebDriver 逾時，重跑通過。主畫面在 iPhone 17／iOS 26.2 通過安裝、獨立模式及關閉測試伺服器後的離線重開。固定 v7 主畫面對照首輪卡在 Safari 系統按鈕，採用相同 v7 與測試程式的既有通過紀錄，重跑獨立追蹤。[Web](https://github.com/Easonlin1018/Anime/actions/runs/48285628912) · [Safari](https://github.com/Easonlin1018/Anime/actions/runs/48285628841/artifacts/16275815744) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48285628909/artifacts/16274309606) · [既有 v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/48274690959/artifacts/16268923771)
- 維護者批准合併 PR #16，正式發布後的 SHA、部署和站上驗收記在 PR。[PR #16](https://github.com/Easonlin1018/Anime/pull/16)

## 2026-12-09 v15 動漫活動偵測

[PR #15](https://github.com/Easonlin1018/Anime/pull/15) 的產品提交是 `c6c2e42c5fd03f0284d96af17cfc5ec1c19ee888`。升級前的 v14 正式站合併提交為 `1f46ad4633e10b1e7801718533abe92d6c19865f`。

- 正式站同一份 61 筆資料，v14 誤把許多只有文章參數不同的網址合併，只顯示 19 張卡片。v15 回放顯示全部 61 張，巴哈姆特文章由 1 則恢復到 43 則。已編輯、收藏或關聯到作品的活動沿用原 ID。
- 每日抓取和即時搜尋共用活動日期及台灣場地判斷。場次依實際日期、場地與文章身分區分。《膽大黨》原先誤採預售日 10/29，重播後開展為 12/25。資料回放保留原 61 個 ID，其中 5 筆改入歷史。來源都無法取得時，保留現有活動及歸檔。[場館公告](https://www.huashan1914.com/exhibition/DAN%20DA%20DAN)
- Node 641／641、Playwright 32／32、Service Worker 升級 23／23 與固定版本雜湊通過。以 Native 基準 `08fc8c97` 打包同一個核心 blob，Node 4／4 及 Chromium、WebKit 模擬橋接通過。Sentinel 複核同 SHA，包含一致替換 ID、轉載、舊活動恢復、即時日期更新與使用者修改保留。
- 同一提交的 GitHub Web、iPhone 模擬器 Safari 和主畫面工作全數通過。Safari 候選 8／8，v7 站台首次導覽逾時後重跑通過。主畫面驗證 v15 安裝、獨立模式及停止測試伺服器後的離線重開。維護者批准模擬器通過後直接合併。正式站驗收記在 PR，合併保留原活動資料。[Web](https://github.com/Easonlin1018/Anime/actions/runs/48274690455) · [Safari](https://github.com/Easonlin1018/Anime/actions/runs/48274690681/attempts/2) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48274690959)

## 2026-12-09 v14 主題曲查詢

[PR #14](https://github.com/Easonlin1018/Anime/pull/14) 的產品提交是 `bdcae50718ab0ef4558070e39c39390af6a479c8`。升級前 GitHub Pages 的 v13 合併提交為 `1d566a0f409bc8ae8b8e4f57fbd2c7d9dd782bf8`。

- 正式 v13 在 Edge 查公開作品《死亡筆記本》時，AnimeThemes 回傳 403 且缺少 CORS 標頭，Jikan 接著逾時。v14 增加 AnisongDB 精確 AniList／MyAnimeList ID 備援，核對回傳作品與原始來源證據，避免舊版猜測的 ID 或衝突年份自動套用錯季。搜尋、原名補充各有時限，快取容量不足時仍可處理已取得的歌曲。
- 同一提交通過 Node 635／635、Playwright 28／28、Service Worker 升級 22／22 與雜湊檢查。Edge 在模擬 AnimeThemes 403 時連到實際 AnisongDB，《死亡筆記本》4 首、《堀與宮村》2 首、《堀與宮村 -piece-》3 首、《葬送的芙莉蓮》3 首。重新整理和離線重開後曲目、進度、筆記與觀看歷史一致。
- 沿用 Sentinel `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923`。同一 SHA 的獨立審查通過，包含一致替換 ID、來源衝突、查詢途中資料變更及同畫面改綁後的晚到回應。Web 驗收沿用 `01a24a60-d284-7710-ac8b-762e427aea4c`。[驗收狀態](qa/handoff-state.json)
- 同一產品提交的 Web、iOS Safari 與主畫面工作全數通過。v14 候選在 iPhone 17／iOS 26.2 完成安裝、獨立模式和關閉伺服器後的離線重開。主畫面工作首輪的 v7 對照啟動失敗，第二輪只重跑 v7 對照並通過。維護者批准模擬器全數通過後直接合併。實際發布結果與站上驗收記錄在 PR 說明。[Web](https://github.com/Easonlin1018/Anime/actions/runs/48188725929) · [Safari](https://github.com/Easonlin1018/Anime/actions/runs/48188725848) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48188725773/attempts/2)

## 2026-12-08 v13 AniList 封面候選

本輪從已上線的 v12 合併提交 `8a75ce963bf5ab87ff358039c99f982c65ef75aa` 接續。[Draft PR #13](https://github.com/Easonlin1018/Anime/pull/13) 的 v13 產品提交是 `ae90f7967a2fff8d6c85503401f8676ac4b59da5`。

- 詳情頁將 AniList 查詢與套用合成一次操作，已套用的 ID 仍可在同一頁更正。自動補圖會核對舊紀錄保存的 AniList 片名和可比對的格式、日期，並只寫入封面。手動更正採用新 ID 的來源片名與關聯，並保留原先的追蹤資料、手動封面與系列歸屬。
- 同提交 Node 635／635、Playwright 24／24、Service Worker 升級 21／21，以及 Chromium 和 WebKit 的封面流程均通過。共用核心的 Native 打包與模擬橋接也通過。Sentinel 在同一工作階段複核了預填衝突、查詢期間更新與更正後的關聯。候選狀態見 [驗收紀錄](qa/handoff-state.json)。
- 產品內容相同的驗收提交 `ac2e461` 已通過 Web、iOS Simulator Safari 和主畫面三項 CI，包含 v7 參考。主畫面在同一輪確認 v13 安裝、獨立模式和離線重開，伺服器結束時為 `online:false`。維護者批准 CI 通過後合併 PR #13 並更新正式站。[Web](https://github.com/Easonlin1018/Anime/actions/runs/48070524506) · [Safari](https://github.com/Easonlin1018/Anime/actions/runs/48070524505) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48070524442)

## Sentinel 獨立稽核

Sentinel 是固定的分組規則與資料完整性 Reviewer。v18 沿用工作階段 UUID `01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923`，最新已審查產品為 `eac6c9d76b47e11179e018f7e1e6d3ef818273bd`。重現方式和驗收結果記在 `sentinel` 段落。[續接方式](.codex/agent-lifecycle.md) · [交接狀態](qa/handoff-state.json)

## 2026-12-08 現行候選 v12

v12 產品提交為 `56e6e0511cb153dd7be10f867192737c64ea77aa`，由 [Draft PR #11](https://github.com/Easonlin1018/Anime/pull/11) 的整合分支接續。私有隔離站版本 1 已部署，套件內的應用程式版本和資源雜湊已核對。v11 先前的私有驗收入口仍可用。[v12 私有隔離站](https://anime-series-storage-v12-qa.belovedquail1.chatgpt.site/) · [產品差異](https://github.com/Easonlin1018/Anime/compare/32a0b53b63ed4b699f25e35400cc2b4de038c3e0...56e6e0511cb153dd7be10f867192737c64ea77aa)

- v11 有雙向篇章或替代版本關聯的舊作品，在缺少來源欄位時可能未列入分組。v12 核對雙端唯一的 AniList ID、動畫關聯方向、節點原始片名與格式、日期。這些證據只授予顯示分組資格。同步身分與前後作續接繼續採用原有規則。篇章與替代版本維持為系列末端成員，手動拆組和來源衝突防護保留。
- 原備份兩個回報系列各有三張可操作卡片，原始離線資料與補充公開證據兩種模式都能各自同組。外部證據前後的配對差異為零。144 張完整卡片、22 筆刪除標記、11 張直接可見的等待開播卡片及原有 10 組共 30 部皆通過。重新整理、離線重開與受保護資料雜湊一致。私人明細保留在本機。
- 同提交本機驗收通過 Node 629／629、Playwright 24／24、Service Worker 升級 20／20，含 v11 至 v12 的中斷安裝。獨立審查與備份驗收沿用原工作階段。雲端及原 iPhone 狀態見下方連結與驗收紀錄。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48034712365) · [iOS Simulator Safari](https://github.com/Easonlin1018/Anime/actions/runs/48034712449) · [iOS Simulator 主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48034712636) · [機器可讀驗收狀態](qa/handoff-state.json)
- 雲端 Web CI 兩項工作均通過。以 v12 核心對 Native 基準 `08fc8c97c083f03bb57ea4dac4e2b4fef26f6b57` 實際打包，Node 4／4 及 Chromium、WebKit 的模擬橋接通過。Native 的實體裝置里程碑另行記錄。
- 同提交的 iPhone 17 模擬器 MobileSafari 26.5 通過 8／8，涵蓋舊備份、受保護欄位、等待開播和離線重開。[Safari 驗收報告](https://github.com/Easonlin1018/Anime/actions/runs/48034712449/artifacts/16155538086)
- 主畫面重測固定原 v12 產品提交 `56e6e05`，在 Apple silicon、Xcode 26.3、iPhone 17／iOS 26.2 的同一輪 XCTest 通過安裝、獨立模式與離線重開。首次線上啟動未就緒時重開一次，驗證同一份 v12 快取後終止 Web App、關閉伺服器，再由原圖示重開並檢查 JSON 匯出入口。證據標示三次完整版本字樣和伺服器由 `online:true` 切換為 `online:false`。[候選工作](https://github.com/Easonlin1018/Anime/actions/runs/48049002538/job/147417534005) · [報告與截圖](https://github.com/Easonlin1018/Anime/actions/runs/48049002538/artifacts/16163202586)
- 維護者於 2026-12-08 回報原 iPhone 的 v12 實機驗收通過，並批准合併 PR #11 及隨合併更新正式 GitHub Pages 站。實機結果來自維護者回報，相關自動化證據見前述報告。

## 2026-12-08 v11 歷史驗收

工作從 [Draft PR #11](https://github.com/Easonlin1018/Anime/pull/11) 的 `integration/series-and-storage-quota` 接續。v11 產品提交是 `e992044152258c6283d272f1ba09d10e9b65712d`。使用原 v10 核心跑附件重現，原映射、停用映射與一致換 ID 在直接投影、遷移、合併匯入及取代匯入都是 1／2／2 組。v11 重跑同一程式，四條路徑均為 2／2／2 組；完整 16 組缺欄組合也通過換 ID 對照。[產品差異](https://github.com/Easonlin1018/Anime/compare/4a094324be9332377a46f77ee14a7a936133dbe8...e992044152258c6283d272f1ba09d10e9b65712d)

單向備援須由已有可信身分的前後作發出，目標也須有相符的 AniList ID 聲明。關聯要能辨識為動畫，節點原始片名須與目標保存的 `anilistTitles` 吻合，並通過格式、日期和公開關聯衝突檢查。證據不足的作品維持獨立，舊片名仍供顯示和手動建議使用。保留可信雙向關聯、手動分組與拆組、重複 ID 防護和刪除標記。

v11 已部署至獨立的私有驗收站。部署紀錄指向已核對 `e992044` 與資源雜湊的包。使用 ChatGPT 帳號登入後即可進行實機驗收。v10 保有原驗收入口供對照。[v11 私有隔離站](https://anime-series-storage-v11-qa.belovedquail1.chatgpt.site/)

- v11 本機驗收通過 Node 628／628、Playwright 20／20、Service Worker 升級 19／19，包含 v10 升至 v11 的中斷安裝。獨立審查通過。Native 共用核心相容性測試為 4／4，並通過 Chromium 與 WebKit 的模擬橋接驗收。
- 真實備份唯讀稽核保留 144 部完整卡片、22 筆刪除標記、11 張直接可見的等待開播卡片、指定 10 組共 30 部。原備份與受保護資料的雜湊一致，重新整理和離線重開通過。相較 v7 的兩對缺證據拆分、另有五對公開雙向關聯支持的新增配對，均與 v10 驗收一致。個別紀錄與報告留在持有人本機。
- `e992044` 的兩個 Web CI 工作均已通過。iPhone 17 Simulator 的 MobileSafari 26.5 候選通過 8／8，包含舊備份、原始欄位、等待開播、400 部作品與 4,000 筆歷史，以及停止來源後的離線重開。[Web](https://github.com/Easonlin1018/Anime/actions/runs/47942747079) · [Safari 候選報告](https://github.com/Easonlin1018/Anime/actions/runs/47942746866/artifacts/16117190174) · [機器可讀驗收狀態](qa/handoff-state.json)
- v11 的 Home Screen 候選已在 iPhone 17 Simulator 開啟 App 並驗證快取和瀏覽器模式。XCTest 在原生分享介面找不到「加入主畫面」，仍未完成安裝、獨立模式及離線重開。[候選診斷](https://github.com/Easonlin1018/Anime/actions/runs/47942746935/artifacts/16117225007)
- 原 iPhone 的 Safari 分頁與主畫面 Web App 均待實機驗收。先確認實際運行的 v11，使用隔離備份副本核對全收藏 DOM 和等待開播，加入主畫面並在線上開啟一次後，再分別用兩個入口在斷網下重開。主畫面 Simulator 及實機的狀態分開記錄。原生遷移和正式發布另行決定。

## 2026-12-08 v10 基準與歷史驗收

從 [Draft PR #11](https://github.com/Easonlin1018/Anime/pull/11) 的 `integration/series-and-storage-quota` 接續。2026-12-08 核對的 v10 CI 版本是 `4a094324be9332377a46f77ee14a7a936133dbe8`。v10 私有隔離站的部署來源為 `69e5b7d5b8fffd8d725dedbb1b9cb4a56976ec3f`。登入後已看到 v10「快取及 JS 已驗證」。匿名請求預期回應 HTTP 401。這兩個 SHA 之間的差異只涉及 Home Screen 驗收工具。正式 GitHub Pages 發布仍待批准。[v10 私有隔離站](https://anime-series-storage-v10-qa.belovedquail1.chatgpt.site/) · [部署來源](https://github.com/Easonlin1018/Anime/commit/69e5b7d5b8fffd8d725dedbb1b9cb4a56976ec3f) · [驗收工具差異](https://github.com/Easonlin1018/Anime/compare/69e5b7d5b8fffd8d725dedbb1b9cb4a56976ec3f...4a094324be9332377a46f77ee14a7a936133dbe8)

| 驗收 | 截至本檢查點的狀態 |
| --- | --- |
| `4a09432` Web | Node 627／627、Playwright 20／20、備份及設定 10／10。既有升級、容量和封面儲存回歸亦通過。Chromium、Firefox、觸控 WebKit、隔離打包及不可變資源雜湊檢查通過。[Web Actions](https://github.com/Easonlin1018/Anime/actions/runs/47845120202) |
| `4a09432` iPhone Simulator Safari | iPhone 17、iOS／MobileSafari 26.5 的候選工作通過 8／8。涵蓋冷啟動、Service Worker、舊備份、跨分類、等待開播、搜尋、資料防護、進度、400 筆有效作品、4,000 筆歷史、3 個 IndexedDB 還原點，以及停止本機來源後的離線重開和恢復連線。測試紀錄保留 WebDriver 真實點擊和 DOM 操作。整體 workflow 顯示失敗，原因是獨立的 hosted v7 參照工作連線 Apple WebDriver 逾時。[候選報告與截圖](https://github.com/Easonlin1018/Anime/actions/runs/47845120224/artifacts/16072925739)、[v7 參照工作](https://github.com/Easonlin1018/Anime/actions/runs/47845120224/job/146719511835) |
| `4a09432` iPhone Simulator Home Screen | 未通過。Intel、Xcode 26.3、iPhone 17／iOS 26.2 的 XCTest 在初始化無障礙服務時逾時（`XCTFuture Code=1000`），未執行 Safari 操作，也未驗證這版的準備按鈕重試、主畫面安裝、獨立模式和離線重開。14 分鐘的步驟上限使結果包未完成。`35cb1a4` 的前一輪才是 Safari 已開啟、準備按鈕點擊後仍停在初始狀態。獨立 v7-loopback 參照工作在本輪通過。[最新候選工作日誌](https://github.com/Easonlin1018/Anime/actions/runs/47845120278/job/146718750283)、[診斷產物](https://github.com/Easonlin1018/Anime/actions/runs/47845120278/artifacts/16071647673)、[前一輪證據](https://github.com/Easonlin1018/Anime/actions/runs/47841516967/artifacts/16070477858) |
| 實體 iPhone Safari 分頁 | 本整合版待驗收。 |
| 實體 iPhone 主畫面 Web App | 本整合版待驗收。 |

v9（`8a99b3fe48dd9413ae4692ec32c0cead50892554`）的 Web、iPhone Simulator Safari 候選及 Home Screen 候選曾通過，保留其獨立模式與離線重開證據。公開隔離入口仍供 v7 參照使用，回應 SHA `6a102a42fb0a4194acba6a6fec389c6490dd86fc`。v7 的公開 HTTPS Safari 和 loopback Home Screen 曾各自通過。這些是各版歷史驗收，原生 App 則另由 Draft PR #12 追蹤。[v9 Web](https://github.com/Easonlin1018/Anime/actions/runs/47641412644)、[v9 Safari](https://github.com/Easonlin1018/Anime/actions/runs/47641412685/artifacts/15984308940)、[v9 Home Screen](https://github.com/Easonlin1018/Anime/actions/runs/47641412623/artifacts/15983554647)、[v7 HTTPS Safari](https://github.com/Easonlin1018/Anime/actions/runs/47639913453/artifacts/15983817305)、[v7 loopback Home Screen](https://github.com/Easonlin1018/Anime/actions/runs/47644127127/artifacts/15985432808)、[Draft PR #12](https://github.com/Easonlin1018/Anime/pull/12)

### v10 缺欄位重現

單向關聯測試只移除目標的 `source` 和 `anilistTitles`，並保留 `sourceId`、`seriesMetadata`。原映射、停用映射及一致換 ID 三組的投影結果為 1／2／2。各組的 direct、migrate、merge、replace 路徑結果一致。三組的 `acceptedEdges` 均為 0，拒絕原因為 `unverified-target-identity`，原映射的投影來源包含 `anilist-media` 與 `legacy-relations`。修復與重測記錄在上面的 v11 候選段落。

## 2026-12-06 原始交接紀錄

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

## v25 漫畫繁中片名

候選 `7a7a2010e9585287813755ebb22e96d138fb34a0`，由正式 v24 接續。[PR #29](https://github.com/Easonlin1018/Anime/pull/29)

- 搜尋、收藏卡、詳情優先顯示來源已有的繁中片名。Wikidata 先核對相同 AniList ID 和漫畫類型。來源缺少中文時，使用公開原名請求翻譯並標示「機器翻譯」。可在搜尋、收藏和詳情核對原名。
- 自動譯名以獨立顯示欄保存，可在離線、備份還原和收藏搜尋中使用。既有手動名稱以及原始來源、章數、筆記和歷史均保留。舊收藏未批次翻譯。
- 初版 `43649fa` 被 Sentinel 暫緩，因語系未指定的日文漢字別名可能被誤認，舊 Safari 缺少的靜態方法也會阻擋搜尋。Palette 另重現超長英文原名截斷。修正後由原工作階段在同一候選複驗。

### Sentinel

`01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 獨立複驗通過。兩組替換 ID、精確語系標籤、兩服務 503、缺少舊 Safari API、同名遲到回應、手動改名和備份來回測試均保留預期身分、歷史及刪除標記。

### Scout

`01a25af0-d43a-74a3-8d40-c074640489ff` 使用 390px 手機畫面，透過即時資料驗證《葬送的芙莉蓮》、《怪獸8號》和「夜光獵犬」（機器翻譯）。三本皆成功收藏並記錄第 1 話。自訂名稱、原名查詢、筆記和閱讀歷史在離線重開後保留。

### Palette

`01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 通過 320px 與 390px 版面複驗。超長原名可完整換行，卡片未出現橫向溢出。

### 自動驗收

Node 695 項、瀏覽器 136 項、Service Worker 升級 33 項及另外的 v24 → v25 斷線升級均通過。共用核心封裝雜湊相符，Native Node 4 項通過。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48974009914)

iPhone 模擬器 Safari 9 項通過，含羅馬字搜尋取得繁中名稱、保存原名及記錄第 1 話。主畫面安裝、獨立開啟及離線重開通過。實體 iPhone 仍待獨立驗收。[Safari 產物](https://github.com/Easonlin1018/Anime/actions/runs/48974009908/artifacts/16616757919) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48974009916)

### 正式發布

v25 已合併至 main 並發布。產品 `7a7a2010e9585287813755ebb22e96d138fb34a0`，發布提交 `ee30d6b556e26a8e512d66385c0f587c528eb134`。正式站十二項資源與 Git 完全相符。以真實 AniList、Wikidata 及 Google 翻譯驗證《葬送的芙莉蓮》和「夜光獵犬」，加入後各記第 1 話，離線重開後仍顯示繁中並保留閱讀紀錄。[正式站](https://easonlin1018.github.io/Anime/) · [GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/48975376487)

## v26 舊漫畫收藏繁中顯示

候選 `4824a5baacae719b81e2d6eb0a8c27862f3be90b`，從正式 v25 接續。[PR #31](https://github.com/Easonlin1018/Anime/pull/31)

- 打開漫畫頁會查核同一來源的原名，在原收藏卡顯示繁中。人工命名、來源不明或原名無法確定的作品採現存名稱。搜尋仍可用原文與繁中。
- 只寫入獨立的展示資料，保留作品 ID、進度、筆記、評分、日期、歷史與刪除標記。來源暫時不可用時先顯示原名再重試。已存的機翻可升級成核對過的繁中。
- 來源與格式綁定於展示欄。刪除後復原會使先前請求失效。同來源、同格式、同原名且同還原狀態的備份合併，依原本規則選擇進度資料並優先保留已核對的展示處理。

### Sentinel

`01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 在兩套改寫來源 ID 上獨立驗證。初版發現來源格式矛盾及復原後的舊回應，後續重現舊備份使新繁中退回機翻。最後版本兩向合併、來源與手動保護均通過。另重播兩階段的 503、逾時、缺漏與恢復，回復後只補上展示欄。

### Scout

`01a25af0-d43a-74a3-8d40-c074640489ff` 用 390px 手機畫面和即時 AniList／Wikidata，確認既有《葬送的芙莉蓮》約 2.9 秒完成來源繁中更新。舊自訂名「週末留給怪獸」和兩本第 23／41 話、筆記、評分、日期及兩段歷史一致。原文與繁中可搜尋，離線重開及手動改名通過。一個早期候選的 Wikidata 實體回應本體逾時曾使舊收藏錯用機翻，已透過區分可重試與確定缺少繁中修復。

### Palette

`01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 在 320px 與 390px WebKit 驗證原卡片、焦點與按鈕保留。超長原名完整換行，增加一話只新增一筆歷史。

### 自動驗收

Node 700 項通過。共用核心封裝與 Git 內容一致，Native Node 4 項通過。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48978782481)

iPhone 模擬器 Safari 驗證已有漫畫的第 23 話及自訂名稱在補繁中後保留。相同產品的主畫面安裝、獨立開啟和離線重開通過。實體 iPhone 另待驗收。[Safari](https://github.com/Easonlin1018/Anime/actions/runs/48978782436) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48978782512)

### 正式發布

v26 已合併至 main 並上線。產品 `4824a5baacae719b81e2d6eb0a8c27862f3be90b`，發布提交 `84c76e02e260d2de0e173d845374f757574fe43a`。正式站十二項資源與 Git 雜湊一致。即時來源實測舊《葬送的芙莉蓮》可直接顯示繁中，另一筆自訂名稱保留。兩筆原有進度第 23／41 話、評分、筆記、日期及兩筆歷史一致，離線重開正常。[正式站](https://easonlin1018.github.io/Anime/) · [GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/48980299491)

## v27 漫畫下一話排程

正式基準 v26 `eb924e54135fc74e27e79e53af7d6e5a94e72139`，候選 `fe4f2596c22ab8bf97d67610ab84a8149825ee9a`。[PR #33](https://github.com/Easonlin1018/Anime/pull/33)

- 漫畫收藏卡、提醒中心及行事曆可直接開啟同一設定。能只填日期、加時間、改期、清空或加入提醒。日期使用裝置本地日曆。計畫時間已過時顯示「更新待確認」，已出版話數仍獨立呈現。
- 排程更新只寫四個排程欄位。較新排程或顯式清空可與另一台裝置較新的進度、冊數和筆記一併保留。來源重綁、刪除或復原後，舊排程表單會失效。
- 過期項目從保持開啟的行事曆移除。離線可讀取與編輯，原有閱讀歷史及自訂名稱保留。

### Sentinel

`01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 對第一版重現晚排程使備份合併選錯舊進度。最終 SHA 在兩組替換 ID 及兩種合併順序中均保留新進度、冊數、筆記與各自的時間戳，排程和顯式清空皆通過。來源重綁、刪除、復原、過期後日曆和跨分頁寫入複驗通過。

### Scout

`01a25af0-d43a-74a3-8d40-c074640489ff` 以 320px 與 390px 觸控瀏覽器確認月曆漫畫點一次即可開啟設定。台北跨午夜落在正確日期，只填日期沒有預設時間。離線重開與改提醒通過，增加一話只新增一筆閱讀歷史。

### Palette

`01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 在 320px 與 390px WebKit 檢查長標題、焦點、日期提示和表單。關閉排程時焦點回到原項目，改期後回到新日期的項目。

### 自動驗收

第二候選驗收在 Linux WebKit 重現原生欄位清空後未送出。最終候選清空會保留操作焦點，保留無法解析的半填日期及時間的錯誤提示。瀏覽器回歸以 v21 舊資料逐欄比對，確認啟動只補上未設定的日期欄，另修正隔離驗收首次啟動對等待中 Service Worker 的暫時誤判。

Node 700 項、跨瀏覽器 164 項、離線升級 36 項均通過。第一次 Web run 的容量測試遇到 Service Worker 首次導頁切換，使用同一候選重跑後通過。原生共用核心雜湊一致，封裝相容 4 項通過。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/48985232676)

iPhone 模擬器 Safari 實際從漫畫卡儲存只填日期的排程及提醒，原有進度、時間戳與閱讀歷史一致。同候選通過主畫面安裝、獨立開啟、離線重開。實體 iPhone 待驗收。[Safari](https://github.com/Easonlin1018/Anime/actions/runs/48985232686) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/48985232688)

### 正式發布

v27 已合併並上線。產品 `fe4f2596c22ab8bf97d67610ab84a8149825ee9a`，發布提交 `4af7fc42e8229e8a5acf4791ab23d0881d924ac5`，正式站十二個資源的內容與 Git 一致。以全新手機瀏覽器環境實際進入正式站，卡片可跨午夜儲存排程，手機點月曆漫畫可立即改為只填日期。離線重開可編輯提醒及增加一話，既有閱讀進度、評分、筆記與歷史保持一致。下一話日期由使用者設定。[正式站](https://easonlin1018.github.io/Anime/) · [GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/48987223209)

## v28 網站外觀與自訂照片

基準 `8500c87cb4945f13b6bd7a62cee66341bffa8fa7`，候選 `2fd0893d8f5641cf839291776e197205d076a007`。[PR #35](https://github.com/Easonlin1018/Anime/pull/35)

首頁「外觀」可直接套用十二套明暗主題，末列為自訂照片。照片可更換、調整遮罩及移除。照片由瀏覽器重編成有大小上限的 JPEG，與主題選擇同存獨立的 IndexedDB，支援離線使用。不進入傳輸、收藏備份或還原點。共用核心與 v27 完全相同。

### Sentinel

`01a24a60-c3b3-7cc2-a5b2-a5e1e7f20923` 獨立重現初版跨分頁慢換圖會讓照片在明示移除後重新出現。候選以儲存版本和原子交易解決，複驗較晚的移除和替換，以及無照片再變回無照片均保留正確結果。偽裝成 PNG 的 SVG 拒絕，寫入中止保留上一張，收藏及兩種歷史相同，實際匯出和同步請求未包含外觀或照片。行動 WebKit、觸控 Chromium 共四項通過。

### Scout

`01a25af0-d43a-74a3-8d40-c074640489ff` 用 320 和 390 px 觸控驗證首頁入口、換色、選檔取消、相片更換與離線清除。早期版 WebKit 在手指放開後沒送出 change，候選觸控結束直接儲存並補上離線重開。既有漫畫進度、評分、筆記、排程及閱讀歷史保留，進度更新新增一筆歷史。

### Palette

`01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` 在 320、390 和 1280 px 驗過主題、相片遮罩、焦點及末張全寬照片預覽。抽測文字及主要按鈕最低對比 5.0:1，無橫向溢出。

### 自動驗收

同候選 Node 700 項，跨瀏覽器 172 項、離線升級 37 項。iPhone 模擬器 Safari 實際更換到相片外觀、重新開啟、移除並保留收藏。主畫面通過安裝、獨立開啟及停站離線重開。Safari 測試在 `8c92dca39ea16e0a74fa6285f529e4c1bb290520` 先等前置舊資料完成別名整理，載入的正是原候選 `2fd0893d8f5641cf839291776e197205d076a007`。實體 iPhone 待驗收。[Web CI](https://github.com/Easonlin1018/Anime/actions/runs/49049451172) · [Safari](https://github.com/Easonlin1018/Anime/actions/runs/49051238065) · [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/49049451225)

### 正式發布

v28 已合併並上線。產品 `2fd0893d8f5641cf839291776e197205d076a007`，發布提交 `c4d25bdc58c9fdc5985a231f5e441b57d62e9f76`。十二項正式資源與 Git 內容一致。新手機瀏覽器實測 12 套預設、套用和移除本機照片、離線重新開啟及調整遮罩；收藏及歷史保持一致。[正式站](https://easonlin1018.github.io/Anime/) · [GitHub Pages](https://github.com/Easonlin1018/Anime/actions/runs/49052168155)

## 活動與使用流程維護

執行 `node .codex/agent-registry.mjs current` 讀取唯一的當前版本及驗收摘要。正式站與未部署候選各有完整產品 SHA。候選缺少同 SHA 工件即標為等待，測試工具提交不同會比對實際工作器、入口與版號資源。工作紀錄在 `qa/handoff-state.json` 的 `maintenanceWork`，歷代工件仍留在原有歷史區。

P0 修正、收藏操作、同步、同場活動及原作接續分批驗收。以版本索引記錄實際候選和待辦。正式站尚未配置 Supabase，實際權限與跨裝置驗收仍待完成。 [版本與資料狀態](qa/handoff-state.json)

### T11 原作接續設計

在漫畫媒體紀錄加可選的 `adaptationCoverage` 陣列。每筆有獨立 ID、精確的季度或劇場版 AniList ID、漫畫版本識別、話冊區間、來源 URL、核對日期、資訊性質以及修訂與刪除時間。原本的改編話冊欄位仍可照常讀取和匯出，介面將未指定季別與版本的舊值標為舊紀錄。

漫畫詳細資料以季別或劇場版切換範圍，清楚列出來源與核對日期。跳章、版本差異、互相衝突的來源及人工輸入各自呈現。只有可信來源能核對同一部動畫、同一原作版本及明確接續點時才顯示建議。匯入與同步只對同一漫畫紀錄逐筆合併，未收錄改編資料的舊備份保留現有內容。
