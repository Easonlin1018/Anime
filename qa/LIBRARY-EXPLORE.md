# v44 探索

探索紀錄存於書房的備份及還原範圍，以書架作品的 `key` 建立關聯。閱讀章節、攻略、平台、預購、金額、造訪日期和提醒都能編輯。儲存失敗時可在原表單重試。切出探索再返回時，本次開啟頁面的未存草稿仍可繼續編輯。

## 公開來源

- Bangumi 搜尋以條目類別與來源標籤區分漫畫、網路小說、視覺小說和遊戲。使用者選擇條目後才儲存來源 ID。來源書籍條目可能同時收錄網載及出版資料，閱讀網址可依實際入口填寫。 [Bangumi API](https://bangumi.github.io/api/)
- Wikidata 以作品型態及來源國家或語文核對韓國網漫及日本網路小說，用視覺小說型態核對視覺小說。已核對的官方閱讀連結可直接帶入。地點搜尋使用具有地球座標的條目。 [Wikidata 資料存取說明](https://www.wikidata.org/wiki/Wikidata:Data_access)
- 聲優及製作公司以 Bangumi 的人物 ID、人物型態與職業核對。使用 `/v0/persons/:id/subjects` 及聲優的 `/v0/persons/:id/characters` 檢查來源收錄。首次查見日期代表本機發現時間。每批最多檢查三筆，個別來源六小時後可自動再查。暫停追蹤和移除後不再查詢。部分查詢失敗時保留已知作品。 [Bangumi API 規格](https://github.com/bangumi/api/blob/master/open-api/v0.yaml)
- 地圖由使用者按「顯示地圖」才載入 OpenStreetMap，載入前會顯示座標傳送說明。座標可取自公開地點或自行輸入。 [OpenStreetMap 嵌入說明](https://wiki.openstreetmap.org/wiki/Using_Openstreetmap)

## 驗證

- `node --test tests/library-explore.test.js` 覆蓋格式驗證、來源式別、找不到與失敗的差別、追蹤、遲到的回應、提醒和地圖 URL。
- 以公開查詢詞實查 Bangumi 的兩個搜尋端、作品及聲優角色路徑，以及 Wikidata 的搜尋和條目路徑。查詢均使用合成測試或公開資料。
- 390px 觸控 Chromium 與 WebKit 的模組測試走過搜尋、關聯、儲存、重開、離線編輯、寫入失敗、聲優更新、地圖授權及移除。以回放的公開來源格式完成可重現測試。
- 320px 觸控 WebKit 另核對網路小說、視覺小說、動漫遊戲、製作公司及周邊模型的表單與存檔。
