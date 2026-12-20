# Supabase 同步設定

## 從手機同步

從「資料管理」點「雲端同步」，或走「更多頁面 → 設定／同步」。直達網址可用 [主站同步](https://easonlin1018.github.io/Anime/#v11-sync-controls)。請先確認原本的收藏都在。若平常使用主畫面 App，請回原 App 操作。

1. 尚未登入時，用原收藏帳號寄送登入連結。在原瀏覽器完成驗證。如在其他分頁完成，可回原頁點「重新核對登入」。
2. 核對帳號後按「立即同步」。第一次同步會先說明方向，取消不會上傳。空裝置無法代替有收藏的裝置進行首次上傳。
3. 請以「同步完成」和方向為準。「已登入」只表示帳號已核實。逾時可重試，不必清除網站資料。若進入沒有原收藏的瀏覽器或帳號，請先回原裝置確認。

本版將 npm 套件 `@supabase/supabase-js@2.120.1` 的 `dist/umd/supabase.js` 和 MIT 授權保存在版本目錄的 `vendor/`。原始檔 SHA-256 為 `cd6b2c20154d569a06b18f3e73493db0e2d59b2ae44dd8317a046a8613ca5246`。離線快取只新增這份靜態程式。驗證與收藏請求仍須連線，後端設定沿用既有部署。

## 建立隔離測試專案

1. 在 Supabase 建立獨立測試專案。先確認資料庫可以使用 Data API，且沒有同名同步資料表或函式。
2. 在測試專案的 **SQL Editor** 依序執行 `supabase-schema.sql`、`supabase-sync-revisions.sql`。第一份只在新專案執行一次。第二份提供版本比對和衝突保護，須成功執行後才啟用同步。
3. 在專案的 **Connect** 取得 **Project URL** 和 **Publishable key**。將它們填入隔離測試站的同步設定。設定欄位仍沿用 `supabaseUrl` 和 `anonKey`，後者可填 publishable key。資料庫密碼、secret key 與 `service_role` 由管理者保管。 [Supabase API 金鑰](https://supabase.com/docs/guides/getting-started/api-keys)
4. 在 **Authentication → Sign In / Providers** 確認 Email 登入已開啟。使用預設 Magic Link 範本，再到 **Authentication → URL Configuration** 加入隔離站的完整回呼網址，包含 `/Anime/`。Supabase 內建寄信只支援專案團隊成員。 [回呼設定](https://supabase.com/docs/guides/auth/redirect-urls) · [寄信設定](https://supabase.com/docs/guides/auth/auth-smtp)

## 驗收同步

- 從隔離站的「設定／同步」寄送 Magic Link，開信後應回到同一測試站。確認顯示正確的登入及同步狀態。
- 同一帳號在兩個獨立瀏覽器或裝置驗證首次綁定和收藏下載。離線分別修改不同資料，再恢復網路，確認兩邊變更、下修進度、歷史及刪除標記都保留。
- 修改同一資料並核對取消及選擇版本的結果。增加獨立帳號查驗資料隔離，登出後原裝置仍可讀取與匯出收藏。

收藏先保存在使用者瀏覽器。同步未設定或無網路時，既有本機資料仍可查看。雲端資料表啟用資料列存取權限，登入帳號只能讀取自己的收藏，寫入時會檢查帳號和雲端版本。
