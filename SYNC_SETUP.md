# Supabase 同步設定

## 從手機同步

從「資料管理」點「雲端同步」，或走「更多頁面 → 設定／同步」。直達網址可用 [主站同步](https://easonlin1018.github.io/Anime/#v11-sync-controls)。請先確認原本的收藏都在。若平常使用主畫面 App，請回原 App 操作。

1. 在有原收藏的裝置按「寄送登入信」。主畫面 App 請保留原圖示，回同一個 App 輸入信中的數字，按「驗證並登入」。連結可能會開啟不同的瀏覽器。已用連結登入別處時，請回原 App 重新寄信，改用最新的驗證碼。
2. 若去查信時 App 重新啟動，回到同步頁，按「已有驗證碼」並輸入原信箱和驗證碼即可。請勿提供登入連結或驗證碼給任何人。一般瀏覽器可繼續使用同一瀏覽器的登入連結，其他分頁登入後可按「重新核對登入」。
3. 檢查收藏與帳號後按「立即同步」。第一次同步會先說明方向，取消不會上傳。請勿從空白裝置替有收藏的裝置建立備份。
4. 請以「同步完成」和方向為準。「已登入」只表示帳號已核實。逾時可重新核對，不必清除網站資料。

本版將 npm 套件 `@supabase/supabase-js@2.120.1` 的 `dist/umd/supabase.js` 和 MIT 授權保存在版本目錄的 `vendor/`。原始檔 SHA-256 為 `cd6b2c20154d569a06b18f3e73493db0e2d59b2ae44dd8317a046a8613ca5246`。離線快取只新增這份靜態程式。驗證與收藏請求仍須連線，後端設定沿用既有部署。

## 建立隔離測試專案

1. 在 Supabase 建立獨立測試專案。先確認資料庫可以使用 Data API，且沒有同名同步資料表或函式。
2. 在測試專案的 **SQL Editor** 依序執行 `supabase-schema.sql`、`supabase-sync-revisions.sql`。第一份只在新專案執行一次。第二份提供版本比對和衝突保護，須成功執行後才啟用同步。
3. 在專案的 **Connect** 取得 **Project URL** 和 **Publishable key**。將它們填入隔離測試站的同步設定。設定欄位仍沿用 `supabaseUrl` 和 `anonKey`，後者可填 publishable key。資料庫密碼、secret key 與 `service_role` 由管理者保管。 [Supabase API 金鑰](https://supabase.com/docs/guides/getting-started/api-keys)
4. 在 **Authentication → Sign In / Providers** 確認 Email 登入已開啟。依下方範本保留連結並加入數字驗證碼，再到 **Authentication → URL Configuration** 加入隔離站的完整回呼網址，包含 `/Anime/`。Supabase 內建寄信只支援專案團隊成員。 [回呼設定](https://supabase.com/docs/guides/auth/redirect-urls) · [寄信設定](https://supabase.com/docs/guides/auth/auth-smtp)

## 讓登入信同時支援主畫面與一般瀏覽器

產品升級不會自動修改 Supabase 後台。先保留原始主旨與內文。在 Authentication → Emails 分別核對「Magic link or OTP」與「Confirm sign up」兩份範本。保留原登入連結，加入 Supabase 產生的驗證碼。首次註冊與既有帳號要各驗一次。不要在主旨、網址、應用程式儲存空間或紀錄中另存數字。驗證完成後由 SDK 保存原本的登入工作階段。

**Magic link or OTP**

```html
<h2>登入驗證碼</h2>
<p>如果你從手機主畫面開啟 Anime Tracker，請回原本的 App 輸入以下驗證碼，不用點連結。</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:3px">{{ .Token }}</p>
<p>使用 AniRank 或瀏覽器時，也可在原瀏覽器開啟下方連結。</p>
<p><a href="{{ .ConfirmationURL }}">登入</a></p>
<p>驗證碼與連結擇一使用。請勿轉傳。若非本人操作，請忽略這封信。</p>
```

**Confirm sign up**

```html
<h2>確認信箱驗證碼</h2>
<p>如果你從手機主畫面開啟 Anime Tracker，請回原本的 App 輸入以下驗證碼，不用點連結。</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:3px">{{ .Token }}</p>
<p>使用 AniRank 或瀏覽器時，也可在原瀏覽器開啟下方連結。</p>
<p><a href="{{ .ConfirmationURL }}">確認信箱並完成註冊</a></p>
<p>驗證碼與連結擇一使用。請勿轉傳。若非本人操作，請忽略這封信。</p>
```

同封信只能選一個方式登入。若要回滾，先還原原信件，再切回保留的舊版網站。不要刪除主畫面 App。範本、重新導向與驗證方式請參閱 [Supabase 郵件範本](https://supabase.com/docs/guides/auth/auth-email-templates) 與 [電子郵件免密碼登入](https://supabase.com/docs/guides/auth/auth-email-passwordless)。主畫面與一般瀏覽器資料分開的說明見 [WebKit 文件](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/)。

## 驗收同步

- 在隔離站分開測試主畫面驗證碼、瀏覽器登入連結、錯誤及逾時。登入後應等待首次手動同步，確認前不得上傳。
- 同一帳號在兩個獨立瀏覽器或裝置驗證首次綁定和收藏下載。離線分別修改不同資料，再恢復網路，確認兩邊變更、下修進度、歷史及刪除標記都保留。
- 修改同一資料並核對取消及選擇版本的結果。增加獨立帳號查驗資料隔離，登出後原裝置仍可讀取與匯出收藏。

收藏先保存在使用者瀏覽器。同步未設定或無網路時，既有本機資料仍可查看。雲端資料表啟用資料列存取權限，登入帳號只能讀取自己的收藏，寫入時會檢查帳號和雲端版本。
