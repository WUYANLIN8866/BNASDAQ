# agents 分支：公司專屬 AI Agent 的產出（不觸發網站部署）

- `deep/<代號>.enc.json`：公司深度分析（AI 深度研究）的**加密**報告。全文用一次性 AES-256-GCM 金鑰加密，金鑰用 RSA-OAEP 分別包給會員（登入後在瀏覽器解開）與 Agent（每小時整合時讀回上一版）。這個分支沒有任何明文報告。
- `index.json`：`co`＝已有 AI 深度研究的公司 `{代號: ["A", 版本, 更新日]}`；`queue`＝還沒做的公司的先後順序（規則見 main 分支 `scripts/agents/research_queue.py`）。
- 範圍（2026-12-07）：只分析市值一兆以上的公司（美股 ≥ 一兆美元、台股 ≥ 一兆新台幣）。`index.json` 的 `elig`＝達門檻的代號，網頁只顯示名單內公司的深度分析；`deep/` 裡沒達門檻的舊報告檔留著不刪、不再更新。
- `config.json`：用量開關，直接改這個檔就生效——`paused`（true＝全部暫停）、`integrate_per_run`（每小時值班最多整合幾家公司的新事件）、`news_cooldown_hours`（只有一般新聞時，同一家公司隔幾小時才再整合）、`new_per_run`（深度報告產線每 3 小時產出幾份新的 AI 深度研究）、`pin`（要最優先做的代號）。
- `ack.json`：每家公司已經整合到哪一筆巡檢事件。

網頁（`assets/deep.js`）經 raw.githubusercontent.com 讀這個分支；每小時巡檢的事件在 `agents-live` 分支。說明見 main 分支 README「公司深度分析與公司專屬 AI Agent」。
