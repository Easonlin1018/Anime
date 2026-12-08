# iPhone App 技術選型與驗收入口

先從通過 Web 驗收的 PR #11 候選 SHA 建立獨立 iOS branch。Capacitor 8 可封裝現有介面與 JavaScript 核心，Swift 只負責資料庫、文件、分享與平台生命週期。SwiftUI 重寫會重建既有跨分類、批次操作、匯入和系列渲染，並增加共用資料語意的驗證成本。若 Capacitor 的離線啟動、寫入或介面測試出現具體限制，再就受影響功能評估原生替代。 [Capacitor iOS](https://capacitorjs.com/docs/v8/ios) · [Swift 插件介面](https://capacitorjs.com/docs/v8/ios/custom-code)

## 原生儲存邊界

- App 封裝通過驗收的 immutable shell、核心和必要資源。WKWebView 啟動前等待 SQLite 讀取成功再初始化共享資料模型。Web 使用現有 localStorage、IndexedDB、Web Locks 和 Service Worker，App 使用 Swift 序列化寫入及 SQLite transaction。在原生 transaction 成功後才更新介面。App 的啟動不接觸正式站或同步設定。
- SQLite 放在 App 的 Application Support。透過交易一起提交作品、觀看與閱讀歷史、設定、刪除標記和還原點。用 `user_version` 管理遷移。匯入前保留未修改 JSON，故障時從原交易回復，避免用非同步鏡像把尚未提交的資料當成已儲存。 [SQLite atomic commit](https://sqlite.org/atomiccommit.html)
- Safari 的資料和原生 App 位於不同 sandbox。用相容 JSON 檔案從 Safari 匯出，經 iOS Files 選擇器匯入。逐欄核對作品及動作歷史，並給系統分享 Sheet 匯出備份。通知延續可擴充的原生橋接。 [iOS 文件選擇器](https://developer.apple.com/documentation/uikit/uidocumentpickerviewcontroller) · [iOS 分享介面](https://developer.apple.com/documentation/uikit/uiactivityviewcontroller)

## 建置與安裝

使用公開儲存庫的標準 GitHub macOS runner，將 Simulator `.app`、iPhone 裝置未簽署產物及已簽署可裝版分別記錄。Simulator 產物用 XCTest／XCUITest 驗證 App 初啟、重啟、資料操作、離線、升級、異常中斷與 SQLite 備份。實體版需要簽署及實際安裝證據。 [GitHub Actions 計費](https://docs.github.com/en/actions/concepts/billing-and-usage)

| 途徑 | 設備與帳號 | 有效期與費用 |
| --- | --- | --- |
| Windows AltStore Classic | Windows 的 AltServer、可信任的 iPhone、裝置 Developer Mode、使用者在本機登入自己的 Apple 帳號 | 免費簽署通常 7 天，透過 AltServer 續簽。待相容裝置產物完成後實測。 |
| Xcode Personal Team | 能連接 iPhone 的 macOS Xcode、免費 Apple 帳號、開發裝置簽署 | 免費 provisioning profile 7 天。 |
| TestFlight／App Store | Apple Developer Program、App Store Connect、帳號與簽署授權。未達所在地法定成年年齡時，付費加入計畫須由符合資格的成人處理。 | 目前標示每年 US$99，依地區調整。TestFlight 測試版本最長 90 天。 |

來源：[AltStore Windows 安裝](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows) · [AltStore 使用與續簽](https://faq.altstore.io/altstore-classic/your-altstore) · [Apple 開發者帳號](https://developer.apple.com/help/account/basics/about-your-developer-account) · [Apple 計畫登記](https://developer.apple.com/help/account/membership/program-enrollment/) · [TestFlight](https://developer.apple.com/testflight/)
