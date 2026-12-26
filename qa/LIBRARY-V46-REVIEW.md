# PR #49 我的書房與主畫面登入驗收

> 歷史驗收，僅限本頁原有提交。獨立書房入口與書房同步見 [新版書房驗收](LIBRARY-V46-CLOUD.md)。

產品 [`eb8674600f196ac6bed621e721bbec4fdd116590`](https://github.com/Easonlin1018/Anime/commit/eb8674600f196ac6bed621e721bbec4fdd116590)。Sentinel、Scout、Palette 複驗通過。完整 Web、iPhone 模擬器 Safari 與主畫面都通過。 [正式站](https://easonlin1018.github.io/Anime/) 維持 v45。

## 同版驗收

- v44 書房及正式版 v45 都保留了原始版本目錄，正式同步設定、活動檔及漫畫排程與整合時的主分支相同。
- 驗收後 [主分支](https://github.com/Easonlin1018/Anime/commit/658257e9d384ae9aef99028773ea863235cf82c3) 只更新了 `events.json`。[正式部署](https://github.com/Easonlin1018/Anime/actions/runs/51905460083) 仍為 v45，16 份資源逐檔核對相同。模擬合併無衝突，會保留更新後的活動檔。尚未執行合併。
- [Node 和隔離打包](https://github.com/Easonlin1018/Anime/actions/runs/51888656394/artifacts/17888492201) 820/820，核對 294 條預覽路徑。首頁、離線程式、圖示與 15 份發行資源逐一符合產品提交。
- [完整 Web](https://github.com/Easonlin1018/Anime/actions/runs/51888656394/artifacts/17888949946) 628/628，Chromium、觸控 Chromium、Firefox、行動 WebKit 各 157 項，沒有跳過或重試後才通過的項目。Edge 升級 50/50、設定備份 10/10、封面 5 項及儲存配額檢查通過。
- WebKit 升級與回滾 49/49，含 v44、v45、安裝中斷與離線重開。Chromium 與 WebKit 的隔離同步及分級站收件 4/4，保留原登入與綁定，升級不自動上傳。確認同步只寫一次，分級站收到兩部待評分作品，沒有筆記。另一帳號看不到這兩筆。
- [iPhone 模擬器 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51895654060/artifacts/17893082007) 13/13。涵蓋直接開站、匯入、進度、書房、重新載入及離線。原生測試以同一台模擬器的另一個隔離來源重放該輪測試收藏。五次操作都有可信的按下、放開及點擊。取消首次同步後只讀一次，沒有寫入或綁定，400 部有效作品、4,000 筆歷史及三個還原點內容都不變。
- [iPhone 模擬器主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51903380975/artifacts/17894658540) 安裝、獨立開啟、停站後離線重開及進入書房通過。線上和離線各點一次圖示。以本機回應完成驗證碼登入，登入時沒有讀寫雲端收藏。確認首次同步後只讀一次、寫一次，原有進度保留。
- Web 測試提交 [`7ba1dbae50568ece1572b03d92b8f2d8468aab2d`](https://github.com/Easonlin1018/Anime/commit/7ba1dbae50568ece1572b03d92b8f2d8468aab2d)，Safari [`348583672b8bc5fbe8c07731a4a6ca1ce6ada31a`](https://github.com/Easonlin1018/Anime/commit/348583672b8bc5fbe8c07731a4a6ca1ce6ada31a)，主畫面 [`05675af15d8b79a7ad34c2e662eaa7c623791485`](https://github.com/Easonlin1018/Anime/commit/05675af15d8b79a7ad34c2e662eaa7c623791485)。兩項模擬器測試均直接進入 `/Anime/`，未經準備頁，首頁 SHA-256 均為 `c6d59d56067177ce87b6601c6c13aceb01a525059827bd4b407117e5759f41b0`。
- [交接索引](https://github.com/Easonlin1018/Anime/blob/feat/library-studio-v44/qa/handoff-state.json) 的 `nextProductCandidate` 保留 18 份資源的 SHA-256、測試提交、原始報告摘要及各驗收檔的 SHA-256。模擬器原始檔在 GitHub 保留 7 天。執行紀錄可查 [Safari 工作](https://github.com/Easonlin1018/Anime/actions/runs/51895654060/job/160452253667) 和 [主畫面工作](https://github.com/Easonlin1018/Anime/actions/runs/51903380975/job/160471826785)。

本輪使用隔離測試資料，沒有讀取私人備份、寄信或操作正式帳號。原 iPhone 的收信、跨裝置同步、分級站收件、鍵盤、VoiceOver、相機、系統分享和檔案存取尚未驗收。PR #49 保持草稿，尚未授權合併或更新正式站。

## 升級與換機

- 原手機、同一個網站或原主畫面 App 更新後直接開啟。書房讀取原有動畫、漫畫和輕小說，保留原始識別、手動分組、進度、筆記、評分、刪除標記與兩類歷史。升級不需要手動匯回收藏。
- 主畫面 App 可以輸入信件中的驗證碼。登入與首次同步分開，取消首次同步不寫入，正式帳戶及郵件服務這輪均未操作。
- 換機時先移轉主收藏。雲端同步或「資料管理」的主收藏 JSON 都可用。藏書、花費、書籤、想看、手動連結、探索與好友另存於原裝置，在「資料管理 → 書房備份」下載書房檔案，在新環境選檔、核對時間與筆數、確認還原。選檔只會預覽。書房還原會替換現有書房，可切回上一次還原前的內容。兩份備份都可能含私人資料。
- 同機的主畫面 App 和另一個瀏覽器可能各自有本機資料。換機前請在原本有收藏的環境準備備份。

## 首次查詢與小螢幕

1. 在首次作品關聯寫入前擋住儲存，書房仍會顯示原收藏。先前四種瀏覽器都在儲存完成前送出查詢。放行寫入再回覆第一筆請求，可以讓後續核對中止。現在先等寫入成功才讀快照。每次連線前仍會重新確認收藏及設定。
2. [前次候選 `07b1bc3`](https://github.com/Easonlin1018/Anime/commit/07b1bc3e73f6e43bad7b8c0756adcf1d14ed0f8b) 的設定可以先關再開，寫入完成後卻沒有新消息。現在重新啟用會等原工作結束再查一次，最後又按暫停就不查。四種瀏覽器各重跑兩輪，共 16/16。
3. 同一候選在 320px 的儲存失敗通知會遮住入口。現在失敗時會在導覽下方說明，原收藏可讀，重開網站後重新核對。這項提示只處理啟動時的作品關聯，原本的主要資料復原保護仍在。

## 分工與證據

- Sentinel `01a24b97-153e-7322-acae-f1d798c92423`。兩引擎在等待中反覆停用及啟用，最後開啟只發出一次來源對應請求，最後暫停零請求。另一分頁刪除或暫停且通知未送達，仍拒絕後續請求與過期結果。配額拒絕後本機資料與備份仍可讀，保留主收藏、兩類歷史和原有關聯。定向瀏覽器 12/12、Node 73/73。
- Scout `01a25af0-d43a-74a3-8d40-c074640489ff`。320×500、390×844 模擬寫入失敗後直接開啟書房並查看原作品，無須先關浮窗。同一環境重新開啟後可加入一筆想看。動畫與漫畫進度、評分、筆記和兩類歷史保留，320px 另測延遲、備份及同步入口。
- Palette `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d`。320×500、390×844 深淺主題共四組。首頁行內提示完整，書房入口點一次即可進入。短螢幕正常捲動即可點卡片，重開後警告消失，恢復來源核對並可加入想看。

測試寫在 [書房操作與跨頁防護](../tests/browser/library-studio.spec.cjs)。前一候選的 [Safari 12/13](https://github.com/Easonlin1018/Anime/actions/runs/51886022619/artifacts/17888166794) 在進入輕小說時已有原生選字，資料管理未收到點按，離線與重開都通過。其本機 WebKit 整套 46/49，三條舊版升級路徑等不到導覽，分開再跑兩輪 6/6。當時無法確定原因，新的完整結果另列。

## 手機重測紀錄

首輪 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/51888656384/job/160424661038) 和 [主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51888656432/job/160424661480) 未分配到 Mac，沒有執行候選測試。此處只採計有完整報告且核對過產品內容的結果。

[WebDriver 12/13](https://github.com/Easonlin1018/Anime/actions/runs/51888656384/artifacts/17889453130) 的截圖可見「更多頁面」被選取。點「資料管理」有按下、放開，但沒有收到點擊事件。書房重開與離線均通過。同步改由 XCTest 在同一台模擬器的另一個隔離來源操作。從 WebDriver 複製該輪的測試收藏、歷史及三筆還原點，載入後先確認完全相同，再做五次點按和系統取消。

[原生工具第一輪](https://github.com/Easonlin1018/Anime/actions/runs/51892688121/artifacts/17890896456) 在開站前就等不到 Safari。iOS QA 提醒需辨識正確的系統提示。[新版工具](https://github.com/Easonlin1018/Anime/commit/9ea7adb69d216714aa2bf86358ffb2fe819db640) 會核對首次同步提示的文字和測試帳號，限定按提示內的取消按鈕並確認提示已關閉。[該輪 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51893685092/job/160440789450) 沒拿到執行器，[Intel 主畫面測試](https://github.com/Easonlin1018/Anime/actions/runs/51892313610/job/160436371023) 超過整份工作的 26 分鐘時限。

另一批 Mac 仍使用 iPhone 17、Xcode 26.3 和 iOS 26.2。主畫面測試將整份工作的時限調為 40 分鐘，讓工具安裝和開機有足夠時間。實際測試仍限 19 分鐘。另用 WebKit 反向驗證，17 組缺少事件、資料不符或綁定錯誤的報告均被拒絕。

[前一輪主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51895416242/artifacts/17891903316) 已安裝並點按一次圖示。XCTest 在約 38 秒時才開始查詢獨立模式，最終截圖為空白，未通過。原先等待 App 進前景會同時用掉網站載入的時間。現在[分開計時](https://github.com/Easonlin1018/Anime/commit/b2c7065766cadf3d7d8920f891ed2286b1214d19)，前景等待上限仍是 57 秒，接著必須在同一次啟動找到獨立模式、指定版本和操作入口。線上與離線都禁止再點一次圖示。

[分開計時後的重測](https://github.com/Easonlin1018/Anime/actions/runs/51897407045/artifacts/17892513169) 在黑畫面即開始查詢獨立模式。約 19 秒後才收到 v46 的預覽設定，XCTest 讀取介面逾時。v7 對照也在同一步逾時。[等到畫面載入](https://github.com/Easonlin1018/Anime/commit/cffe781dc9981254adf68d9e67e1c753c373b220) 的調整用連續兩幀的預覽列決定何時開始讀取，最多等 75 秒。比對 23 張模擬器截圖，9 張含有預覽列、14 張為安裝或尚未載入，結果符合。辨識畫面只用於安排讀取時間，仍須實際驗證獨立模式、版本、離線與操作。

[首次等畫面再查詢](https://github.com/Easonlin1018/Anime/actions/runs/51899503184/artifacts/17892729514) 在線上等約 18 秒、離線約 7.6 秒後讀到畫面。安裝、一次獨立啟動、驗證碼、停站後一次重開、書房與原進度都已核對。最後另開隔離的 Safari，「立即同步」送出點按後等候逾時。雖然截圖已有首次同步提示，無法證明按取消後的結果。整輪記為失敗。

[同版再測](https://github.com/Easonlin1018/Anime/actions/runs/51899503184/artifacts/17893902476) 通過首次獨立啟動，XCTest 在「資料管理」中央送出一次點按，座標 (353, 312)，動畫頁卻未切換。原紀錄無法區分網頁未收到事件或切頁失敗，沒有沿用上一輪的半套結果。

[最後一輪工具](https://github.com/Easonlin1018/Anime/commit/05675af15d8b79a7ad34c2e662eaa7c623791485) 等按鈕連續兩幀位置穩定且中央可點，核對網頁是否收到可信的「按下、放開、點擊」，並繼續檢查資料管理及登入畫面。這個觸控紀錄只用於主畫面第一次點「資料管理」。額外的 Safari 測試等網頁真的顯示「同步中」和核對狀態才回傳隔離的測試資料，並確認提示關閉及取消結果。Chromium、WebKit 分別檢查觸控登入、忙碌時取消、拒絕程式點擊，6/6 通過。iOS QA 獨立檢查過等待、觸控紀錄及取消驗證。先前兩次逾時或未切頁的確切原因仍未判定。

[同一輪主畫面結果](https://github.com/Easonlin1018/Anime/actions/runs/51903380975/artifacts/17894658540) 在兩次啟動分別等約 35 秒、8 秒才讀取內容。沒有重啟測試或再點圖示。網頁收到了三個觸控事件。切頁、登入、同步確認、離線書房和額外的 Safari 取消都通過。獨立 Safari 套件還要求取消鍵位於指定測試帳號的首次同步提示內。

較早的 `07b1bc3` 通過 [Web 620/620](https://github.com/Easonlin1018/Anime/actions/runs/51886022618/artifacts/17887629385) 及 Edge 50/50。[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51886022644/artifacts/17888672346) 當時尚未識別第一次開啟的視窗。現行測試只在同一次啟動繼續檢查，不會第二次點按圖示。

## 歷史驗收 · dd12a7a 和 153166a

以下為當時的產品及複驗紀錄。後續使用 [`153166aea76455a9dadbbcd9e9046ecb16f2eca9`](https://github.com/Easonlin1018/Anime/commit/153166aea76455a9dadbbcd9e9046ecb16f2eca9) 的測試工具，18 份產品檔一致。[主畫面首次開啟](https://github.com/Easonlin1018/Anime/actions/runs/51882137738/artifacts/17886911466) 通過。[Web 611/612](https://github.com/Easonlin1018/Anime/actions/runs/51882137871/artifacts/17887201405) 選檔前的續作按鈕未出現。[Safari 11/12](https://github.com/Easonlin1018/Anime/actions/runs/51882137725/artifacts/17886259444) 離線返回後未收到同步流程的第一個點按。

## 這輪驗收

[Node 與隔離打包](https://github.com/Easonlin1018/Anime/actions/runs/51879326887/artifacts/17885081631) 已通過 820/820，18 份執行資源與產品逐檔相符。完整 Web、Safari 與主畫面正在複驗。

### 首輪平台驗收與修正

- [網頁報告](https://github.com/Easonlin1018/Anime/actions/runs/51879326887/artifacts/17885434611) 共 611/612。Firefox 在原位換檔時未收到第二次選檔事件。截圖可見錯檔訊息在按鈕下，兩次滑鼠點按相隔約 161 ms，按鈕位置相同。本機原測試連跑六次沒有重現，無法單憑截圖判定根因。改成在整個選檔流程持續監聽，逐次核對按鈕命中、事件次數與檔案入口。四組瀏覽器各兩輪共 16/16。Edge 的升級 50/50、儲存配額、封面 5 項及設定備份 10/10 均已通過。
- [Safari 報告](https://github.com/Easonlin1018/Anime/actions/runs/51879326826/artifacts/17885872488) 共 11/12。從書房進資料管理時，兩個滑鼠座標指令都未送達網頁，當時尚未按同步。改用原生元素點按，導覽及同步都核對可信事件，禁止以網頁腳本替代。原本的一次讀取、一次可信點按、一次確認後取消、未綁定與還原點前後比對均保留。
- [主畫面首次測試](https://github.com/Easonlin1018/Anime/actions/runs/51879326978/artifacts/17885326753) 的 iPhone 17、iOS 26.2 已通過原生安裝、驗證碼登入與離線重開。首次視窗截圖已顯示獨立模式的 v46，但查詢無障礙元素超出等待期限，工具曾在線上重開一次。改為只檢查同一個視窗，候選線上與離線各限一次啟動。舊版 v7 仍採原流程。
- 這一輪只修測試與交接。產品仍是 `dd12a7a583d87daa49ce467da70daa99b3722ebd`。

## 獨立複驗與保留資料

| 角色及原工作階段 | 確認範圍 | 結果 |
| --- | --- | --- |
| Sentinel · `01a24b97-153e-7322-acae-f1d798c92423` | 在 Chromium 與 WebKit 重選同名檔案，先輸入驗證碼再放行前頁慢檔，先顯示新預覽再放行舊錯檔。 | 通過。沒有舊預覽、覆寫或清空驗證碼。驗證後收藏零讀寫，取消首次同步一讀零寫，主收藏四段原文與私人書房未變。另有 8/8 定向瀏覽器、42/42 Node。 |
| Scout · `01a25af0-d43a-74a3-8d40-c074640489ff` | 320×500 與 390×844，分別空收藏與有收藏。選錯主收藏後立即換檔，再從右側狀態進同步及書房。 | 4/4。預覽可見、提示留在原頁，進度、筆記及歷史不變。320px 從匯入區返回同步仍可能需向上捲動。 |
| Palette · `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` | 同兩種手機尺寸，以深色和淺色主題實際點按。 | 4/4。錯誤顯示在匯入按鈕下，窄螢幕可完整讀到，沒有橫向溢出，兩個狀態欄可直接點按。 |

- **選錯檔與切頁**。在 [c71ca54](https://github.com/Easonlin1018/Anime/commit/c71ca548b6eebfa525f010a5ccea82fc6c1d6bdd) 的資料管理匯入書房備份，浮動通知在 320px 擋住匯入、390px 擋住同步。點擊右側狀態未切頁。手機 Chromium 和 WebKit 各失敗兩例。[修正](https://github.com/Easonlin1018/Anime/compare/c71ca548b6eebfa525f010a5ccea82fc6c1d6bdd...dd12a7a583d87daa49ce467da70daa99b3722ebd) 後以實際點按座標立即重選，核對讀取延後、跨頁、錯誤與預覽。四個瀏覽器設定 20/20，含首次匯入、書房缺欄及復原、400 部作品、4,000 筆歷史、三份還原點。
- **跨版本與離線**。本機 WebKit 27.2 升級 49/49。從 v44、v45 各自只寫一次起始資料，模擬安裝中斷、離線重開、退回舊版再升級。兩組原始儲存內容相符，書籤各保留 2 筆、1 筆。手動分組、個人欄位、刪除標記、歷史及設定保留。驗證碼入口可用，沒有自動登入請求。首頁、worker 與 15 個發行資源的雜湊吻合，Windows 本機圖示換行正規化後相同。
- **主站與獨立分級站**。Chromium 及 WebKit 用隔離帳號和本機資料庫做 v45 已登入升級與 v46 驗證碼登入，共 4/4。升級保留登入與綁定，不會自動上傳。每條路徑取消零寫入，確認後寫入一次，重試零重複，分級站收到兩筆，另一帳號零筆，筆記未送進分級站。使用本機驗證回應，未寄出信件。
- **實體裝置**。未動正式帳號及資料。原 iPhone 收信與首次同步、實際跨裝置、系統選檔、相機、分享、鍵盤與 VoiceOver 仍待實機驗收。沒有部署或合併 v46。

## 首次安裝與重測紀錄

[較早的模擬器主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51874235963/artifacts/17883928188) 曾在收到 15 個必要檔案後顯示「網站下載逾時」。阻擋一份必要檔案 16.5 秒，舊產品在 Chromium 與 WebKit 都停在重試。首次安裝沒有控制程式，且同一個範圍有正確版本安裝時，才延長到 32 秒。既有控制程式維持 15 秒。所有寫入完成再驗證，失敗不留下完成標記。原流程與延遲首開 8/8。Sentinel 在硬期限後才放行必要檔案，確認須按一次重試，原資料及離線重開一致。故障與配額另測 Edge 4/4、WebKit 3/3。

[早期 Safari 重測](https://github.com/Easonlin1018/Anime/actions/runs/51875917587/artifacts/17884312024) 的原生選字仍會擋住連續點按。只限制導覽和同步按鈕的文字選取。保留一般說明文字選取和對實際事件、確認次數、資料寫入的檢查。

[c71ca54 的主畫面候選](https://github.com/Easonlin1018/Anime/actions/runs/51877805765/artifacts/17885441390) 已通過安裝、原生點按、獨立開啟與離線重開。歷史參照工作沒有取得主機，整體工作流程未通過。[同輪 Web](https://github.com/Easonlin1018/Anime/actions/runs/51877805761) 和 [Safari](https://github.com/Easonlin1018/Anime/actions/runs/51877805723) 由下一候選接替。此處的結果僅屬該輪。

## 本機重現

1. 取得上方產品提交，執行 `node scripts/update-shell-hashes.cjs --check` 及 `node --test tests/*.test.js`。
2. 安裝專案鎖定的測試依賴與瀏覽器後，執行 `npx playwright test library-studio.spec.cjs collection-start.spec.cjs integration-acceptance.spec.cjs --grep "first import and file|legacy 400-title|data status rows|rejected main import|a partial library archive"`，逐一核對四組瀏覽器及未寫入的斷言。
3. 用 `npx playwright test integration-acceptance.spec.cjs --grep "fresh isolated launch|slow first install"` 核對冷啟動。比對各工作產物的產品提交、預覽版本、首航路徑及執行紀錄，再執行 `node .codex/agent-registry.mjs current` 查看目前部署與各平台。

## 歷史驗收 · bb90cdc 及更早版本

以下至文末為先前候選的證據與當時的待辦，僅供回查。

### 可核對的版本

| 階段 | 版本與核對內容 |
| --- | --- |
| 原書房 | v44 產品 `2ac0e2ef9862b3642e6b3808c662b481a1dfb3dc`，原草稿 `10ce7392a472a028db242fa83b6f16a7112e5e13`。見 [26 項功能](LIBRARY-V44.md)與[舊版證據](LIBRARY-V44-REVIEW.md)。 |
| 共同基準 | v45 產品 `cf33a6c66b925273c3026507c72e5969e7b5f390`，PR #50 合併 `607fe532100b961c27539867ae141a07730f6f65`。整合所用 main `bb4a0252e23b184e0465b8f084f2296c99d12b30` 在該合併後僅更新活動資料。 |
| 整合 | `3491c68494f435b365f87815e58436c0d3b7779e` 在原 PR 分支接入 main。18 處衝突已處理，新建 v46 鎖定資源，保留舊發行版本。主收藏登入、同步、備份及書房並存。 |
| 操作修正 | `e9b015dc21a12340b7249991a33097a184cd1b4b` 修正搜尋、首次收藏後的下一步、通知遮擋與書房備份入口。 |
| 選檔修正 | `bb90cdc8282a4cecb800a29d60ad78702d534935` 調整書房預覽、狀態與捲動。相較上一輪只有書房介面、發行頁及 worker 的資源摘要、對應測試變動。這輪的產品版本以此提交為準。 |

### 獨立走查與修復

所有使用者走查採隔離資料及本機回放。下列操作數來自指定環境的測試，不用來推估實際使用率。Scout 與 Palette 先各自操作，再比對反例。資料審查與實作使用不同工作階段。

| 角色 | 沿用的工作階段 | 責任 |
| --- | --- | --- |
| 主控 | `01a24a60-9aeb-77d1-a43b-b7d10a00ef66` | 整合兩版、手機操作修正、驗收與交接 |
| iOS QA | `01a24a60-e1bb-71b0-a872-4cd4be398902` | 整合 Safari 與主畫面測項，來源 `7905f833ce0b2470cd042740ccabdf8642b52088` |
| Web QA | `01a24a60-d284-7710-ac8b-762e427aea4c` | 驗證 v44、v45 升級、離線回退與再次升級，來源 `42b3b59fe01fc3c8b6243906157bcd7beb045d21` |
| Sentinel | `01a24b97-153e-7322-acae-f1d798c92423` | 資料完整性與錯誤路徑，通過 |
| Scout | `01a25af0-d43a-74a3-8d40-c074640489ff` | 第一次使用及兩份備份換機，通過 |
| Palette | `01a25aef-0c85-7ec2-95d9-4e4eaa887e9d` | 從使用者視角核對可見性、點擊目標與回復，通過 |

#### 首次加入與進度

1. 原整合版在 320 × 500 查無結果時，同一段訊息同時出現在欄位和浮窗。浮窗蓋到搜尋欄與按鈕。加入後與記進度後的通知會影響下一步。Scout 在包含一次拼錯的完整流程需 11 次點擊、4 段捲動和 3 次關閉通知。
2. `e9b015d` 改用欄下文字，結果放在第一次使用的說明之前。第一次成功加入後原位置可選「已加入 · 前往作品」，點兩次都不會寫進度。只有按「看了 1 集」後才有一筆觀看歷史。切頁會收起該頁成功提示，保留儲存警告。320 與 390 寬度均用 9 次點擊完成，分別只需 1 段和 0 段手動捲動。320 的新增按鈕從畫面外的 y552–597 移至 y408–453。
3. Sentinel 在 Chromium 與 WebKit 確認，刪除後點舊入口不會復活作品。明確重加沿用原 ID，已收藏不能再加一份，舊媒體補資料保留進度、評分與筆記。最終版未修改新手指導、搜尋及進度邏輯，沿用這部分的實際操作紀錄。

可重現測試在 [collection-start.spec.cjs](../tests/browser/collection-start.spec.cjs) 和 [library-privacy.spec.cjs](../tests/browser/library-privacy.spec.cjs)。量首屏時僅排除隔離預覽額外注入的版本橫幅。曾測得半個像素以內的按鈕裁切，已讓整張結果卡捲入可視範圍，保留完整可見與實際點擊命中檢查。

#### 備份、切頁與換機

1. 整合初版把同步範圍說明放在操作後方，320 × 500 滑到底時狀態被導覽列擋住。調整後觸控 Chromium 和 WebKit 均能讀到同步狀態。資料管理摘要現在能分別前往雲端同步與書房備份。
2. `e9b015d` 把選檔欄留在視窗底部，正確選檔後欄位顯示未選，320 × 500 的預覽可以完全落在畫面外。新測試在兩個觸控環境都量到可見比例 0。最終版保留有效檔名，清楚說明已讀取，選錯主收藏檔時提示資料管理入口。失敗後可重選同名檔。
3. Scout 與 Palette 在 320 × 500、390 × 844 各走直接選對、先選錯再修正。兩人各通過四條路徑。還原鈕上緣分別由 y588 和 y839 移至 y373 和 y679，不需再向下找。取消不寫入且預覽仍在，第二次確認只恢復私人藏書。320 的正確預覽在 y193–417，選錯時也能看見重選欄。
4. Sentinel 在最終版獨立驗證無檔、截斷／缺段、遲到的成功和失敗、使用者移開焦點、取消、確認與撤銷。四段主收藏原始儲存逐一相同。兩個瀏覽器的定向流程 6/6 通過。主控以四種瀏覽器驗證 16/16，涵蓋跨分頁草稿、還原與晚到的讀取。參見 [library-studio.spec.cjs](../tests/browser/library-studio.spec.cjs)、[library-book-draft.spec.cjs](../tests/browser/library-book-draft.spec.cjs)。

#### 帳號、離線及復原

- `3491c68` 的 Sentinel 以本機攔截認證及同步端點，在兩個隔離環境測試。登入時主收藏零讀寫，首次同步取消零寫入，確認後一次寫入。接收端已有私人書房仍僅下載，沒有上傳。兩端藏書和金額都未送出。缺觀看歷史的較新雲端快照被拒絕，原內容保留，離線重開資料一致。其後兩輪均逐段核對未改動的身分、主收藏同步、書房儲存與還原核心。
- 舊版備份的未列區段保留原值，明列的空陣列只清除指定區段。主收藏與書房檔交叉選擇均被拒。參見 [home-email-login.spec.cjs](../tests/browser/home-email-login.spec.cjs)、[backup-sections.spec.cjs](../tests/browser/backup-sections.spec.cjs)。
- 最終版用隔離測試信箱及本機資料庫驗證 v45 已登入升級、新登入後同步至獨立評分站的待評分清單。WebKit 和 Chromium 共 4/4。取消零寫入、確認一次、重試沒有新增重複寫入，兩部符合條件的作品可接收，無跨帳戶資料及私人筆記。評分站與正式資料庫均未變更。
- 最終版 WebKit 27.2 升級 49/49。包括 v44、v45 安裝中斷、離線繼續使用舊版、成功更新、離線回退和再次升級。原書籤與更新後新增書籤均可接續。延遲 2500 毫秒的正常快取回覆及漏失重試在 [startup-worker-audit.test.js](../tests/startup-worker-audit.test.js) 驗證，歷史主畫面逾時的原因仍未確認。

#### 保留的執行紀錄

- 首輪隔離 WebKit 的兩次持久設定檔冷啟動逾時，改用兩個各自獨立的 WebKit 環境完成同組備份測試。第二輪 Chromium 先有一次在自動查詢前置步驟等不到加入想看，候選重跑 2/2、基準 2/2。此紀錄不計入新版通過數。
- 初版 GitHub [Safari](https://github.com/Easonlin1018/Anime/actions/runs/51866543392) 與[主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51866543393) 的候選工作未取得 macOS 執行主機，工作未開始。[初版網頁](https://github.com/Easonlin1018/Anime/actions/runs/51866543513)、[第二版網頁](https://github.com/Easonlin1018/Anime/actions/runs/51868231066) 與[第二版 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51868231071) 因新版接替已取消，不算入最終產品驗收。
- 第二版[主畫面候選](https://github.com/Easonlin1018/Anime/actions/runs/51868231125/artifacts/17881890814) 在 iPhone 17 完成安裝、驗證碼、同步、離線與書房。該次的[獨立 v7 對照](https://github.com/Easonlin1018/Anime/actions/runs/51868231125/artifacts/17881456457) 在 `HomeScreenTests.swift` 讀取獨立模式時失去 XCTest 輔助程序連線。兩者都不能代替最終版測試。
- 最終候選[首輪 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51868921826/artifacts/17881408052) 的 WebDriver 建立工作階段花了 297.171 秒，首次查詢啟動狀態時逾時，尚未操作漫畫。截圖可見首頁與書房入口。模擬器紀錄 `simulator-safari.log` 顯示 00:22:45 UTC 的 WebKit GPU 程序因無回應退出，沒有證據把原因歸於漫畫搜尋。該輪 v7 網站對照未取得主機。沿用原提交、裝置條件及測試門檻重新執行。
- 最終候選[首輪主畫面](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17881539962) 等待首頁標題 40 秒後停止。XCTest 的 `HomeScreenTests.swift` 第 33 行未通過。首次請求是 `/Anime/`，未呼叫準備頁，15 份發行資源均回應 200。截圖 `65397ECD-D752-4F5A-A9D3-CB70E8D6328A.jpeg` 可見 Safari 的「Start Page」卡片與載入中狀態，當下沒有可讀取的作品頁面。卡片在導覽前已存在，僅憑這輪不能確定造成停頓的原因。未進入安裝步驟。
- 最終候選[第一輪瀏覽器](https://github.com/Easonlin1018/Anime/actions/runs/51868921777/artifacts/17882070591) 通過 598/600。Firefox 兩項失敗分別是離線重新載入時的 `NS_ERROR_OFFLINE` 及第二次開啟檔案選擇器逾時。前者在本機以原版重現 2 次。後者的追蹤檔顯示連續兩次點擊的位置相同，第二次沒有收到選檔事件。本機未重現後者，無法僅憑間隔推論瀏覽器成因。

### 瀏覽器重測範圍

[測試調整 `7d47c19cd8be2b31fee4b62830797c51c4fc13fe`](https://github.com/Easonlin1018/Anime/compare/bb90cdc8282a4cecb800a29d60ad78702d534935...7d47c19cd8be2b31fee4b62830797c51c4fc13fe) 僅變更兩個測試檔。原有產品審查保持有效。原 Sentinel 獨立核對差異並在 Firefox 複驗兩項均通過。主控在桌面 Chromium、觸控 Chromium、Firefox 與行動 WebKit 各執行這兩項兩次，16/16 通過。

- [離線重新開啟](../tests/browser/home-email-login.spec.cjs) 先斷線，再移除測試用請求攔截，讓瀏覽器以自己的 Service Worker 接管導覽。核對離線狀態、接管路徑、快取版本、主收藏與書房資料。
- [書房備份](../tests/browser/library-studio.spec.cjs) 桌面首次以滑鼠開啟選檔器，再用鍵盤重選。觸控裝置兩次都點按。每次均等待真正的選檔事件，驗證錯檔被拒、同檔名可重選、預覽可見、還原及撤銷。檔案選擇器等待上限改為 15 秒。
- [產品打包](https://github.com/Easonlin1018/Anime/actions/runs/51868921777/artifacts/17879634634) 與[重測打包](https://github.com/Easonlin1018/Anime/actions/runs/51871603204/artifacts/17881723901) 各通過 816/816 項 Node 測試。從兩個工件分別解析隔離預覽的 294 個路徑，以 Git 原始內容逐一檢查首頁、Service Worker、圖示與 15 份發行資源。兩包共同比對的 18 個檔案 SHA-256 完全相同。首頁為 `cb96dc6e39029b5918faf3b688cfce7cbc956277e24ae29958dd2a472c18a607`。隔離設定及回放資料不作為正式服務已驗收的證據。

### iPhone 模擬器的同步切頁

[第二輪 Safari](https://github.com/Easonlin1018/Anime/actions/runs/51868921826/artifacts/17882421189) 在同一產品通過前 11 項，包含離線重開。最後一項在第二次從「資料管理」前往「雲端同步」時失敗。WebDriver 首次回報未收到點擊，重試時按鈕無法操作。失敗截圖為「外觀」對話框。這次尚未點到「立即同步」，因此無同步驗收結果。

本機以 402 × 874、390 × 688、320 × 500 的 WebKit 與 Chromium 逐幀讀取命中位置。320 寬的部分場景從 309 移到 439，沿用舊座標會點到別處。這可重現過期座標，無法單憑畫面確定雲端的錯誤由同一原因造成。

[Safari 同步操作](../tests/browser/ios-simulator-safari.cjs) 在兩次連續讀到穩定位置及命中目標後才送出點擊，確認事件送達。若點到其他按鈕、出現其他對話框或操作結果不明就停止。同步流程要求可信點擊一次、讀取一次、取消後零寫入、未綁定、原有收藏與書房不變。兩種瀏覽器均測了正常操作和延後送達，隔離測試共 12/12 通過。這組本機結果與 Apple 模擬器結果分開計算。

兩份模擬器工作流程允許額外兩個瀏覽器測試檔及此驗收文件的差異。仍須確認產品為祖先提交，從原提交另建工作樹、檢查版本資源雜湊，並核對模擬器實際執行的產品與首個路徑。

### 完整重測

- [四組瀏覽器完整重測](https://github.com/Easonlin1018/Anime/actions/runs/51871603204/artifacts/17882563842) 在工具 `7d47c19cd8be2b31fee4b62830797c51c4fc13fe` 通過 600/600。Chromium 桌面、Chromium 觸控、Firefox 及行動 WebKit 各 150 項。報告沒有略過、不穩定或失敗的案例。Edge 50/50 升級、五項封面儲存、十項設定與備份均通過。配額不足後回復原值、大型匯入、過大檔案拒絕、離線重開及撤銷後的作品和歷史均已核對。
- 在行動 WebKit 另測六個點擊時序情境。若阻擋、誤中其他按鈕、收到非可信事件或傳輸錯誤，檢查會停止。事件延後送達時只送出一次。模擬原生提示吃掉第一次點擊時，只有在網頁尚未收到事件的情況下再試。
- [主畫面第二輪](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17882671714) 在全新模擬器依舊沒有取得首頁標題。這次本機服務只記錄了首頁，XCTest 顯示 Safari 仍在載入且原生起始頁卡片尚在，該輪截圖未成功輸出。
- [Safari 更換主機](https://github.com/Easonlin1018/Anime/actions/runs/51873457893/artifacts/17882284167) 鎖定產品與工具 `73c5b16f14ff213935e0308ff0fadb156a718471`。Intel 模擬器在作業系統資料遷移階段啟動逾時，未操作網站。
- [驗收調整 `bd87d1be9bd2e08e96df8176f6fa78986282fd42`](https://github.com/Easonlin1018/Anime/commit/bd87d1be9bd2e08e96df8176f6fa78986282fd42) 只在首次導覽前處理原生 Safari 自訂起始頁卡片，限制在該卡片內的關閉按鈕，沿用 40 秒標題門檻。新增伺服器回應完成或中斷紀錄，可另選 Intel 主機。仍驗證首頁雜湊、第一次路徑、快取、原生安裝、獨立開啟與關站後重開。
- [Safari 送出點擊但進入文字選取](https://github.com/Easonlin1018/Anime/actions/runs/51874368073/artifacts/17883801093) 的 11 項已通過，最後從「我的書房」進入資料管理時，兩次座標一致，網頁都未收到點擊。截圖顯示「資料」反白及複製選單。未進入同步前就失敗。此後改在按鈕內避開字形的位置使用明確的短按手勢，並核對「資料管理」的作用中狀態和同步入口。仍要求可信點擊，加驗 3 個還原點在取消前後的內容摘要。兩種引擎的本機觸控驗證 12/12，含模擬延遲送達。另以完整同步檢查測試 402 與 320 寬，4/4 通過。

#### 歷史對照

- v7 固定為 `6a102a42fb0a4194acba6a6fec389c6490dd86fc`。[Safari 準備離線資源逾時](https://github.com/Easonlin1018/Anime/actions/runs/51868921826/artifacts/17880743934)，再由[另一台主機](https://github.com/Easonlin1018/Anime/actions/runs/51873457893/artifacts/17883002225)通過 HTTPS、版本與資源檢查。v7 主畫面[第一輪](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17882537139)在獨立模式未取得驗證標籤，[第二輪](https://github.com/Easonlin1018/Anime/actions/runs/51868921748/artifacts/17881479957)完成安裝、獨立開啟及停止服務後重開。這些結果單獨保留，均不計入 v46。
