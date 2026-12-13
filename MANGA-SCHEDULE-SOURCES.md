# 漫畫下一話出版方排程

漫畫頁顯示已核對的出版方下一話排程，詳情中的「出版方公告」可查看證據。自訂日期優先套用。這個公開資料檔與個人收藏、閱讀進度及備份分開，可以獨立更新。網站從同一網域更新資料，離線時只顯示尚未過期的上次有效資料。

## 更新資料

1. 開啟出版方官方公告，確認明確寫的是**下一話發布**。例如「下一次免費開放」可能只是既有章節解鎖。依發行週期推算、社群貼文、讀者上傳紀錄及僅顯示已出話數的資料也不足以填入排程。
2. 從 AniList 漫畫頁及出版方頁交叉核對為同一部漫畫，記錄 AniList 漫畫 ID、公告網址、語言及適用地區。紀錄比對的是收藏的主要 AniList 漫畫來源。英文版日期只適用於該發行版本。若公告只足以確認該平台的日期，使用 market 的 platform 值，畫面會標明來源版本。
3. 更新根目錄的 [manga-next-chapter-schedules.json](manga-next-chapter-schedules.json)，一次只提供 nextChapterDate 或 nextChapterAt。出版方只公布日期時保留 YYYY-MM-DD。明確公布時間時帶上 ISO 8601 時區或偏移。source.checkedOn 是人工核對日，source.expiresOn 不晚於公告日期。只收錄核對後 30 天內的排程。若發現更正或撤回，更新或刪除該筆資料。檔案即使沒有排程也須保留 schemaVersion 1 和空 records。
4. 執行下列指令，再用隔離站核對漫畫卡片、詳情與月曆。如果有相互衝突的證據，保留來源供核對並檢查候選版是否隱藏日期。新增出版方時先確認可公開引用的資料、語言及可信網址，再擴充驗證器。

```powershell
node --test tests/manga-publisher-schedule.test.js
npm run check:shell
```

## 首筆核對案例

[K MANGA 官方章節頁](https://kmanga.kodansha.com/title/10027/episode/369932) 於 2026-12-13 核對。該頁記載第 226 話於 2026-12-08 發布，並公告下一次更新日期為 12/22。與 [AniList 的漫畫頁](https://anilist.co/manga/103255/FAIRY-TAIL-100-YEARS-QUEST) 的官方連結相符。紀錄保存 2026-12-22，適用 K MANGA 英文版。公告未提供可確認的下一話號碼或時刻。

目前來源的發現與核對由維護者執行。AniList、MangaBaka 的已出話數資料沒有這項未來排程。對出版社的網站請求沒有供 GitHub Pages 跨域使用的回應標頭。早期仍未核對到來源的漫畫會顯示「下一話時間未確認」，也可自訂日期或時間。
