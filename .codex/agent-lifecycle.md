# Sentinel 工作階段與審查交接

Sentinel 是專案角色，Registry 以 `independent_review` 查詢。角色設定放在 [sentinel.toml](agents/sentinel.toml)，觸發條件與交付標準見 [AGENTS.md](../AGENTS.md)，候選和未完成驗收以 [交接狀態](../qa/handoff-state.json) 為準。

1. 讀目前候選和 `sentinel` 交接，再呼叫 `collaboration.list_agents`。用 `node .codex/agent-registry.mjs inspect <父工作階段 UUID>` 核對具體 Agent UUID 與最近紀錄。跨工作樹可用 `inspect --all` 查同一儲存庫的紀錄。
2. 同一候選已有有效結論且證據未變時，沿用結論。在觸發新審查時，把變更範圍、基準、候選完整 SHA、最小重現和實作者的工作階段識別帶給既有 Sentinel。執行中的原 Agent 用 `send_message`，可續接的已結束 Agent 用 `followup_task`。同一父工作階段的 Reviewer 暫時未列出時，也先以已核對的 UUID 嘗試 `followup_task`。
3. 原階段確實無法續接時，依 `sentinel.reviewer`、`sentinel.latestReview`、`sentinel.pendingIssues` 及 Registry 的 `history` 交接。指派新 Agent 前把角色設定、專案規範、當前候選與差異、最後審查紀錄和未解問題納入任務。先記錄原 UUID 和實際失敗原因，新階段取得原生 UUID 後才登錄。桌面協作介面若只接受任務名稱與訊息，就把 TOML 中的職責放進指派訊息。
4. 以 `record` 寫入真實 `parentId`、`sessionId`、`agentPath`、`sessionFile`、`role`、`event`、`status`、`task` 與 `handoff`。`handoff` 保存 `summary`、`next` 和 `refs`，替換時加 `replacesSessionId` 和 `reason`。腳本核對 Codex 工作階段檔的第一筆 metadata。短摘要和證據指標寫入專案交接檔，私人收藏與完整轉錄留在本機。
5. 審查結論連同實際 Reviewer UUID、完整產品 SHA、範圍、重現、結果與阻擋項寫入 `sentinel.latestReview`。保留未解問題、再測及各平台結果。宣告完成、交付最終實機驗收或正式發布前，執行精確 SHA 檢查。文件變更時先核對差異，應用程式候選仍指向實際驗收的提交。

```text
node .codex/agent-registry.mjs current
node .codex/agent-registry.mjs path
node .codex/agent-registry.mjs history <父工作階段 UUID>
node .codex/agent-registry.mjs check-review <候選完整 SHA>
node .codex/agent-registry.mjs check-release <候選完整 SHA>
node --test .codex/agent-registry.test.mjs
```

`check-review` 要求現行產品候選有同 SHA 的 Sentinel 通過紀錄，包括實際工作階段 UUID、證據及空的阻擋項。

`check-release` 另核對 Git 候選提交、`userExperience` 的通過紀錄，以及 `nextProductCandidate.verification` 中 Safari 和主畫面各自的 GitHub Actions 工件。兩份工件須記錄實際執行的 `productSha` 與 `previewRevision`，兩者等於候選 SHA。Safari 所有案例須通過。主畫面紀錄須有安裝、獨立開啟和離線重開。工具核對交接欄位，主控仍須驗證 Agent 工作階段、查閱原始工件並比對合併結果的產品資源。實體 iPhone 驗收另行追蹤。

主控也可以將目前的 `list_agents` 回應以 `live` 傳入 `route`，並提供 `parentId`、`role`、`task` 及 `authorSessionId`。若需比對先前任務，傳入 `previousSessionId` 及 `previousTask`。僅在主機實際確認無法續接後提供 `unavailableReason`，採用腳本回傳的交接內容。調度由主控使用 Codex 原生協作工具完成。
