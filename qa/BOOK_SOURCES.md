# v44 藏書資料來源

## 已出版書目

- 從收藏中有已核對 Wikidata 身分的漫畫、輕小說取得 `zhwiki` 站點連結。只向 Wikidata 傳送 `Q` 編號，向中文維基百科傳送該站點正式頁名。查詢回應的 `wikibase_item` 必須等於原 `Q` 編號。這個流程不對外傳送私人改名、筆記、閱讀進度或買書資料。
- 台版發售與日本原作連載狀態分開核對。已完結的漫畫仍可有台版新書；已刪除、來源不一致或有重複身分的紀錄不參與查詢。來源暫時失敗時顯示連線狀態並保留上次核對資料，與成功查詢後缺少可用書目分開。個別查詢失敗時，同批其他作品已取得的資料仍可使用。
- 從中文維基資訊的指定媒體出版表讀取版本地區、明確的發售日及可校驗 ISBN。保留來源修訂與查核日。表格文字及外部標籤不會插入頁面。來源中斷時保留上次成功核對的版本供離線查看；可讀的新修訂若撤下某冊，會停止自動提醒。
- 查核實例為《藥師少女的獨語》[Wikidata Q48751907](https://www.wikidata.org/wiki/Q48751907) 與 [中文維基修訂 96107315](https://zh.wikipedia.org/w/index.php?oldid=96107315)。同一輕小說出版表中，台灣角川紙本第 16 冊 `9786264453592` 記載 2026-04-07，日本版 `9784074618767` 記載 2025-05-30。台灣版電子書另有 `9786264454353`。台版特裝品的 `4711289629771` 是商品條碼，另有官網首賣／預購紀錄，不可當成一般版 ISBN 或發售日。[台灣角川公告](https://www.kadokawa.com.tw/blog/posts/20260320) [特裝版來源](https://www.kadokawa.com.tw/products/4711289629771) [Hero 文庫第 16 冊](https://herobunko.com/news/15040/)
- 使用 [Wikidata Action API](https://www.wikidata.org/w/api.php) `wbgetentities` 及 [MediaWiki Parse API](https://www.mediawiki.org/wiki/API:Parsing_wikitext) 取得公開事實資料。以正式站 Origin 抽查，`zh.wikipedia.org/w/api.php` HTTP 200、CORS `*`。每次背景最多選三個已收藏且到期的作品，一天更新一次成功快照。資料格式與編輯時間依來源，未涵蓋所有書系。維基百科內容由各頁編者依 CC BY-SA 公開，畫面連到實際固定修訂作為來源。

## ISBN 和購買連結

- 台版優先使用已確認的出版快照精確匹配 ISBN。一筆紙本／電子版 ISBN 不會套給另一種版本。缺資料時提供國家圖書館、出版社及書店的查詢入口，使用者自行核對後可記錄。
- 日本 ISBN 可在螢幕上明確發起 [日本國立國會圖書館 OpenSearch](https://ndlsearch.ndl.go.jp/en/help/api)。只查 `iss-ndl-opac-national`，固定最多三筆，核對 `dcndl:ISBN` 及出版國 JP，再顯示書名、冊數與館藏來源。ISBN `9784074618767` 測得 HTTP 200、CORS `*`，命中 [國會圖書館書目](https://ndlsearch.ndl.go.jp/books/R100000002-I034093533)。館藏登記時間與出版社發售日用途不同，API 回傳的年月或 RSS 時戳不會變成發售日。使用方式依 [NDL API 條件](https://ndlsearch.ndl.go.jp/en/help/api) 與 [JNB 資料集代號](https://www.ndl.go.jp/en/data/data_service/jnb)。
- 台灣 [NBINet 聯合目錄](https://data.gov.tw/dataset/7502) 有可重用的批次檔案，更新不定期。以正式站 Origin 抽查台灣角川及 NBINet 網頁未提供跨來源讀取。Open Library 對 `9786264453592` 回 200 但沒有資料，Google Books 對同一台、日版 ISBN 回 429。本次沒有把這些來源當成自動發售依據。[國家圖書館 ISBN 說明](https://www.ncl.edu.tw/tw/system-faqs?page=2)指出部分 ISBN／CIP 書目是出版預告。

## 提醒、支出、照片

- 「出版社新書與預購」把已核對的台版近期書目與出版社公告入口放在一起。未來 90 天的書目按版別與格式分列，每卷可把冊數、版別、出版社、書目日期及原始修訂帶入發售提醒草稿。改選預購開始時會清空書目日期與連結。也能新增日期空白的預購提醒，按官網公告填寫預購開始，另在官網查看截止日。可直接開啟 [台灣角川最新預購](https://www.kadokawa.com.tw/categories/%E7%89%B9%E8%A3%9D%E7%89%88%E9%99%90%E5%AE%9A%E7%89%88-3)、[東立預定出書](https://www.tongli.com.tw/Search1.aspx?Page=1)、[青文報](https://www.ching-win.com.tw/aohuminews/) 或 [尖端網路書店最新商品](https://www.spp.com.tw/v2/Official/NewestSalePage/41817)。
- 以正式站 Origin 低頻查核。青文和尖端的公開 HTML 響應 HTTP 200，東立有 HTTP 200 和逾時兩種觀察，三者皆未提供允許來源讀取的 CORS 標頭。台灣角川的預購分類及試探的 Atom 路徑在直連測試回 HTTP 403。沒有找到這四家已公開說明且可由靜態站直接查詢的 RSS／JSON。系統就可讀的書目提醒發售，出版社頁只在使用者點擊時開啟。真實對照中，同一 ISBN `9786264453592` 的書目記載 4 月 7 日，角川官網自營通路標上市 4 月 3 日，特裝商品另有出貨說明。以一個日期推定三種活動會有誤差。[一般版商品頁](https://www.kadokawa.com.tw/zh-hant/products/9786264453592) [特裝版商品頁](https://www.kadokawa.com.tw/products/4711289629771)
- 「新動態」分別顯示兩類資訊。第一類是附出版社連結且由使用者勾選核對的發售／預購提醒，以手動核對標示。第二類是自動來源的台灣繁中版書目，包含過去 30 天記載的最新發售和未來 90 日內有明確書目日期的最近出版；各版別、格式分列。書目只表示來源記載的出版資訊，未核對店家現貨或預購狀態。使用者自訂日期留在藏書。普通版與特裝版公告可能不同。
- 自動動態僅使用原站 IndexedDB 的公開出版來源快取，最近七天內核對且有 ISBN、日期、版別的記錄才出現。藏書匯入可用 `LibraryBooks.withoutCatalog(state)` 移除可重建的 `catalog` 欄位。即使匯入舊快取，它也不會讓原站把這些資料當成自動核對來源。離線先讀取原站快取，關閉自動查詢也能讀取；手動查原始來源仍可使用。新版來源撤下某冊後，舊維基頁面修訂不會蓋回。已不在書架、已刪除或有身分衝突的作品不會出現在自動出版動態。
- 作品中心可使用 `LibraryBooks.publicationSummaries(items,works,nowMs)`，以台北日期分開顯示台、日各版別最近已出的可核對書目卷數。同日取冊數較大的一筆。當地日期尚未到的卷、同區域重複 ISBN 或衝突／已刪除的書架來源皆不納入。離線可顯示可驗證的舊快取，核對時間超過七天時標為較舊。
- 提醒留在網站內，沒有向商家下單，也沒有代登入或向商家轉送資料。
- 藏書、缺冊目標、支出與頁碼／章節書籤是書房獨立資料。支出來自手動填寫的台幣實付金額及購買日。缺冊以指定地區、版別與實體藏書比較，電子書和其他版別各自保留。
- [BarcodeDetector](https://developer.mozilla.org/en-US/docs/Web/API/Barcode_Detection_API) 有支援時用來辨識 EAN-13。其他瀏覽器以本機影像逐線讀取 ISBN 條碼，支援照片選擇與拍照，完成後釋放暫存影像網址。也可手輸 ISBN-10／13。照片不上傳，非 ISBN 商品碼、校驗失敗、讀不到的照片均不會自動建立藏書。

執行 `node --test tests/library-books.test.js` 可重跑資料驗證、真實 ISBN 對照、版本隔離、月支出、來源提醒與本機相片條碼掃描的核心檢查。

隔離的 390px WebKit 額外在無 `BarcodeDetector`、已離線的環境，以包含上述台版真實 ISBN 的標準 EAN-13 PNG 檔完成選檔、掃碼和離線書目命中。另在 WebKit 與 Chromium 驗證台／日分列、儲存失敗保留輸入、月支出及章節書籤。測試照片是條碼規格回歸用的圖，並未在實體 iPhone 驗證拍照。

續測以 WebKit 回放同一部作品的公開來源欄位，確認關閉自動查詢時開啟書房只讀可信快取。手動重新核對能取得較新的修訂，離線後仍能從本機快取用 ISBN 查到原書目。

Sentinel 的兩組漫畫身分置換案例可用 `node --test tests/library-books.test.js` 重現。Chromium 與行動 WebKit 另外回放已完結原作、中文維基 HTTP 503、查無可核對書目和離線情境，確認各自顯示正確狀態，原台版出版資料仍在。

以 320px WebKit、390px Chromium 回放上述真實 ISBN 書目和台北測試日期。核對官網入口、提示版別、發售提醒帶入、轉成預購時清空日期、離線／來源中斷、逾期後停止推薦及寫入失敗保留草稿。兩個寬度皆可完成操作，頁面沒有水平溢出。
