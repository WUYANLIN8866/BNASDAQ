# agents 分支：公司專屬 AI Agent 的產出（不觸發網站部署）

- `deep/<代號>.enc.json`：公司深度分析（AI 深度研究）的**加密**報告。全文用一次性 AES-256-GCM 金鑰加密，金鑰用 RSA-OAEP 分別包給會員（登入後在瀏覽器解開）與 Agent（每小時整合時讀回上一版）。這個分支沒有任何明文報告。
- `index.json`：`co`＝已有 AI 深度研究的公司 `{代號: ["A", 版本, 更新日]}`；`queue`＝還沒做的公司的先後順序（規則見 main 分支 `scripts/agents/research_queue.py`）。
- `config.json`：用量開關（暫停、每次整合幾家、每次產出幾份、優先名單）。
- `ack.json`：每家公司已經整合到哪一筆巡檢事件。

網頁（`assets/deep.js`）經 raw.githubusercontent.com 讀這個分支；每小時巡檢的事件在 `agents-live` 分支。說明見 main 分支 README「公司深度分析與公司專屬 AI Agent」。
