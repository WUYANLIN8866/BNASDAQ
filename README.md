# BNASDAQ 研究站

公開網址：https://wuyanlin8866.github.io/BNASDAQ/

以 AI 模型探勘、驗證、回測 QQQ 月線策略（QLD／SHV）的研究站。版面參考聯準會網站結構；所有績效數字為歷史回測。

## 結構
- `*.html`：靜態多分頁（首頁、關於、研究與回測、定期定額與退休、個股對比、目標試算器、估值試算器、風險與代價、最新發布、常見問題、資料口徑、搜尋、登入、會員專區、管理後台）
- `assets/data.js`：公開數字（由回測計算檔產生；不含持倉與買賣規則）
- `assets/charts.js`：內嵌 SVG 圖表；`assets/auth.js`：登入／加密／GitHub 寫入
- `data/market_base.json`、`data/market.json`：公開市場資料（QQQ 還原收盤、月高低），每個交易日由 GitHub Actions 自動更新
- `data/treasury.json`：美國公債各年期殖利率（財政部 par yield curve；備援 Yahoo ^IRX/^FVX/^TNX/^TYX），供估值試算器折現用，同樣每個交易日自動更新
- `data/rules.enc.json`：加密後的策略規則（會員登入後在瀏覽器解密執行）
- `data/accounts.json`：帳號（只有密碼雜湊與包裝後的金鑰）；`data/site.json`：公告
- `data/tw/<代號>.json`、`data/tw/index.json`：個股對比頁與研究與回測頁「加入台股／美股」用的預算結果（Yahoo 還原收盤；台股上市上櫃全部、美股 S&P 500／Nasdaq-100／常見 ETF；每檔含台幣 2013 起與美元 2000 起兩段；FRED 每日匯率），由 `.github/workflows/tw-data.yml` 每月重算（可手動觸發、可指定代號）；`data/tw/latest.json`：台股官方最新收盤＋美股 Yahoo 收盤＋匯率，`.github/workflows/tw-latest.yml` 每個交易日 15:10 更新
- `scripts/fetch_market.py`、`scripts/fetch_treasury.py`、`scripts/fetch_stocks.py`、`scripts/fetch_latest.py`：市場資料更新腳本；`.github/workflows/site.yml`：每日更新＋部署 Pages
- `.github/workflows/tw-latest.yml`（`scripts/fetch_latest.py`）：各市場收盤後更新最新收盤價——`data/tw/latest.json`（台灣上市／上櫃、美股比較清單、匯率）與 `data/lt/us-close.json`（美股總表全部代號），更新完自動重新部署。由熱力圖盤中更新的工作在每個市場收盤後啟動（台股 13:30 後約 2.5 分鐘、美股收盤後 10 分鐘）；GitHub 排程只當備援，因為它在這個 repo 實測會晚 7～10 小時。台股收盤後官方檔案還沒出來時先用 Yahoo奇摩股市的收盤價（檔內 `prelim` 標明），官方檔案出來後換掉
- `scripts/heatmap_live.py`、`.github/workflows/heatmap-live.yml`：每日市場分析頁「市值熱力圖」的盤中更新。開盤期間定時（台股每 30 秒、美股每 60 秒）把成分股最新價寫到 `heatmap-live` 分支（只留最新一筆 commit；不部署網站、不動 main），`daily.html` 用同樣的間隔讀；美股另外在盤前（美東 04:00～09:30）與盤後（16:00～20:00）每分鐘更新盤前／盤後價，網頁在那兩個時段改顯示盤前漲跌（對前一交易日收盤）與盤後漲跌（對當天收盤）（2026-11-23 起）；美股行情主要來源 Yahoo Finance、備援 CNBC 公開報價（2026-11-27 起：盤前盤後兩個來源都抓、同一檔用成交時間較新的；正規時段 Yahoo 過半代號沒有當天報價時用 CNBC 補；兩個來源都沒有當天成交才判成休市）；收盤後的正式資料仍是 `scripts/fetch_heatmap.py` 產生的 `data/heatmap/latest.json`。啟動方式、資料來源與實測紀錄寫在腳本檔頭；模擬測試 `python3 scripts/tests/heatmap_live/test_extended.py`。正規時段收盤那一份的走勢另外留成 `us_day.json`／`tw_day.json`（留到下一個交易日收盤才換；2026-12-22 起）：新的交易日還沒開盤時（美股從前一晚 20:00 夜盤起，最新快照是隔天的盤前、沒有當日走勢），`daily.html` 的「當日資金輪動圖」讀它（或 `us_post.json`）畫上一個交易日整天的回放，開盤第一格有資料就換回當日；瀏覽器測試 `node scripts/tests/rotation/t_prevday.js`。當日走勢（熱力圖方塊內走勢線、動態走勢、資金輪動圖共用的 `pp`／`pv`）每 5 分鐘一格（2026-12-22 起；美股 78 格、台股 54 格，原本 15／10 分鐘一格），格距在 `scripts/heatmap_live.py` 的 `pstep`；交棒時上一棒格距不同會換算後接續

## 管理
管理員登入後台後，貼一次 fine-grained PAT（Contents: Read and write；Actions: Read and write 可手動觸發更新）即可新增／停用／刪除帳號、重設密碼、發布公告。

### 模型權限（2026-11-22）
- 管理後台「模型權限」設定每個帳號可以看到哪些模型：勾選後按「儲存模型權限」一次寫回 `data/accounts.json`；新增會員時也可以勾選。管理員固定可以看全部。
- 資料：每個帳號的 `models`＝可看的模型，存 `data/strategies.json` 的 `role`（fund、sat、sat2、sat3…，不是策略代號，代號改名不影響授權）。沒有 `models` 欄位＝預設只有 `fund`（入門模型）；預設值在 `assets/auth.js` 的 `DEFAULT_MODELS`。
- 範圍：會員登入後才看得到的資訊——會員專區（本月持有、下月持有機率、翻轉價位、策略差額）、每日市場分析的「模型影響」、會員專屬模型的名稱與數字（`BN.canSee`，`assets/site.js`）。公開頁面上對所有訪客公開的回測不受影響。
- 生效：登入時記在 session；會員專區、每日市場分析、管理後台每次開啟都重讀帳號檔（`BN.auth.grants`），權限、身分有變或帳號被停用，重新整理就生效。
- 這是顯示權限；會員規則 `data/rules.enc.json` 仍以全體會員共用的主金鑰加密（每個模型各自加密尚未實作）。
- 新增模型：在 `data/strategies.json` 登記新的 role 後，後台會自動多一欄；沒有勾選的帳號看不到新模型。

### 語言：預設英文，每個帳號可各自切換中文／英文（2026-12-23）
- 站主：「整個 BNASDAQ 預設語言設成英文，並且每個帳號都要可以個別設定顯示的英文或中文」。
- 使用：頁首多一顆切換鈕（英文畫面顯示「中文」、中文畫面顯示「EN」）。網址加 `?lang=zh`／`?lang=en` 也可以。
- 記在哪裡：登入的帳號記在這台瀏覽器（`localStorage` 的 `bn-lang:<帳號>`）並寫到同步用的私人 repo（`lang1/<檔名>.json`，和會員資產同步共用 `data/sync-key.json`），換裝置登入同一個帳號會跟著換（登入後最多 10 分鐘查一次）；訪客記在 `bn-lang`。帳號沒設定過 → 這台瀏覽器的訪客設定 → 都沒有＝英文。同步沒啟用時，帳號的設定只記在各台瀏覽器。
- 做法：**頁面原始碼維持中文**，中文畫面和改版前相同（只多一顆切換鈕）。英文畫面由 `assets/i18n.js` 在瀏覽器把文字換成英文：每頁一份字典 `assets/i18n/en-<頁面>.js`，由 `scripts/i18n/build.py` 從 `scripts/i18n/en.json`（中文片段 → 英文）與 `scripts/i18n/extra.json`（資料檔裡的名稱、常用字，全站共用）產生。
  文字先整句查字典 → 數字換成 # 再查 → 用字典裡的片段由長到短替換（程式用 + 接起來的句子）→ 日期與單位規則；還有沒翻到的中文而且比例偏高時，整段維持中文（不出現中英夾雜）。「萬／億／兆」換算成 K／M／B／T。
- 不翻的地方：每日市場分析的報告內文、公告內文、公司深度報告與重大訊息（排程或資料來源產生的中文長文；整句翻得完才換，`i18n.js` 的 `STRICT`）、台股公司名稱、管理後台的主內容（`ADMIN`；只有站主使用）、標 `data-i18n-skip` 的元素。編輯者模式以中文原文為準：英文畫面進入編輯者模式會自動改回中文。
- 主選單在英文畫面用短名稱（`i18n.js` 的 `NAV`），一列才放得下。
- 新增或修改中文文字後：`python3 scripts/i18n/build.py --todo 200`（列出還沒翻的片段）→ 把翻譯寫成「編號<TAB>英文」的檔 → `python3 scripts/i18n/build.py --merge 檔` → `python3 scripts/i18n/build.py` → `python3 scripts/stamp_assets.py`。沒補翻譯也不會壞：那一段在英文畫面顯示中文。
- 字典的版本寫在 `<script src="assets/i18n.js" data-dict data-dv>` 的 `data-dv`、網址用 `?h=`（不是 `?v=`）：`site.js`「新版自動重新載入」會比對 HTML 裡所有 `assets/…?v=` 與畫面實際載入的檔案，中文畫面不載入字典，寫成 `?v=` 會被當成舊版而多重新載入一次。
- `assets/site.js` 的「會員專屬」標籤在英文畫面改用字典裡的英文（`LABEL`）；頁面原始碼裡的中文標籤（`ZH`）登入後照樣換回原名。
- 測試：`scripts/tests/i18n/t_i18n.js`（25 項：訪客預設英文、切換與記憶、帳號各自設定、另一台裝置跟著換、管理員、英文全站 120 次開頁 0 錯誤、不會多重新載入）。既有測試比對的是中文畫面，`scripts/tests/pwchange/lib.js` 預設用中文開頁（`BN_LANG=en` 或 `ctx({ lang: 'en' })` 測英文）。

### 訊號明細的白話說明（2026-11-24）
- 管理後台「訊號明細」每個條件在「下次更新」下方多一欄「白話說明」：這一項在看什麼、現在代表什麼（正式訊號、推算、自訂收盤價試算都有）。
- 白話說明屬於策略內容，**明文不放在這個 repo**（放在私人 Artifact「BNASDAQ 會員規則」的 `member/explain_src.json`）；網站只放加密檔 `data/explain.enc.json`。
- 加密：內容用一次性 AES-256-GCM 金鑰加密，該金鑰再用「管理員查看密碼」的公鑰（`data/accounts.json` 的 `view.pub`）包起來，和會員更改密碼的申請同一種包法——
  只有啟用密碼查看的管理員登入後解得開，會員的金鑰解不開。產生加密檔只需要公鑰：`python3 scripts/build_explain.py --src <repo 外面的明文.json>`（明文放在 repo 裡會被拒絕；用法與格式見檔頭）。
- 顯示：`admin.html` 的 `loadExplain` 解開後，用 `BN.sigpie.plainRows`（`assets/sigpie.js`，公開檔、不含策略內容）替每一列挑出對應的說明：先對同一個位置、條件名稱要含有該筆的 `key`，對不上再找名稱含有 `key` 的那一筆。
  成立用 `on`；不成立用 `off`，區間條件會看數值在下限以下還是上限以上（`offLo`／`offHi`）。
- 讀不到、解不開、金鑰換過、某個條件沒有對應的說明時，那一欄照樣顯示並寫明原因，其他功能不受影響；規則的 B 區版本和撰寫時不同，「訊號明細」上方會提醒內容可能需要更新。
- 要重新產生的時機：專案 B 區的條件有改或新增模型（先更新明文）；管理員重新啟用了密碼查看（公鑰換了）。管理員只改密碼不用重跑（金鑰不變，只是重新包裝）。
- 每日市場分析的管理員專區沒有這一欄（那一頁沒有傳 `plain`）。

### 更改密碼（2026-11-23）
- 入口：會員專區「登出」旁的「更改密碼」（`member.html`）；流程、加密與驗證規則都在 `assets/pwchange.js`（檔頭有完整說明）。
- 管理員：在自己的瀏覽器直接寫入帳號檔（步驟同後台「更改管理員密碼」：查看密碼的私鑰與寫入權杖改用新的個人金鑰重新加密，寫入前逐項核對），立即生效並登出。
- 會員：本站沒有伺服器，會員寫不進帳號檔，所以瀏覽器把「新的驗證資料＋知道目前密碼的證明」加密成一份申請，放到同步用的私人 repo（`pw1/<檔名>.json`，和會員資產跨裝置同步共用 `data/sync-key.json`）。
  管理員以管理員身分開啟管理後台、會員專區或每日市場分析時，瀏覽器自動驗證並寫進 `data/accounts.json`（後台「會員自行更改密碼」區塊有狀態與紀錄）。
- 申請只有管理員解得開（用 `accounts.json` 的 `view.pub` 加密）；套用前檢查：帳號存在、啟用中、不是管理員、沒過期、對得上目前的帳號檔、對方拿得出目前密碼導出的金鑰，並用解出的新密碼重算一次雜湊與主金鑰包裝。只換 `auth`／`wrap`／`pv`，身分與模型權限不動。
- 生效前：送出的那台裝置把新的驗證資料記在 `localStorage`（`bn-pwc:<帳號>`），`assets/auth.js` 的 `pendingCred` 讓那台裝置先用新密碼登入；帳號檔一變（已生效或管理員另外重設）就作廢。
- 帳號檔一律帶版本寫入（`BN.auth.ghPutAt`）：後台存檔時若帳號檔已被別處改過，這次不存、重新載入，不會互相覆蓋。
- 密碼規則（`BN.pwc.policy`）：至少 10 碼、四種字元至少兩種、不含帳號名稱與本站名稱、不含常見字串；管理員端套用前會再檢查一次。
- 前提：已啟用「會員資產跨裝置同步」與「密碼查看」，管理員已設定寫入權杖；缺任何一項時會員會看到「請聯絡管理員」，後台會寫出缺哪一項。
- 測試：`scripts/tests/pwchange/`（本機測試站＋模擬 GitHub API，6 支腳本共 155 項；用法見該資料夾的 README）。改到 `assets/auth.js`、`assets/pwchange.js`、`admin.html` 的帳號存檔或 `member.html` 的對話框時請重跑。

### 管理員編輯者模式（2026-11-30）
- 入口：管理員登入後，每一頁右下角的「✎ 編輯者模式」（`assets/editor.js`，只有管理員登入時才由 `assets/site.js` 載入）。
- 可以做：① 點文字直接改（只限頁面原本就寫在 HTML 裡的靜態文字；程式算出來的數字、圖表、表單不能改）② 拖曳或按 ↑ ↓ 調整區塊順序（區塊＝同一層的 h2 段落，或並排的 `<section>`）
  ③ 在區塊上方／下方插入新區塊（標題、內文、圖片）④ 拖曳主選單項目調整順序（登入連結固定在最後）。頁首、頁尾、主選單的修改全站共用，其餘只影響那一頁。
- 存檔：「儲存並發布」用管理後台設定的 PAT 寫回 `data/edits.json`（圖片放 `assets/uploads/`）；網站部署完（約 3 分鐘）全站生效，管理員這台瀏覽器立刻看得到。「還原這一頁」＝移除那一頁的全部修改。
- 套用：每一頁載入時由 `assets/site.js` 最後一段（`BN.edits`）讀 `data/edits.json` 套上去。文字的鍵＝標籤＋原文雜湊＋第幾個——之後有人改了 HTML 原文，那一筆就自動不套用（不會蓋錯地方）。
- 安全：`data/edits.json` 的內容套用前一律過白名單（`BN.edits.clean`）：只留文字排版標籤、一般連結與 `assets/uploads/` 的圖片；script、事件屬性、iframe、`javascript:` 連結、站外圖片都會被濾掉。能寫這個檔的只有持有 PAT 的管理員。
- 限制：站內搜尋的索引與精簡字型不會跟著改（缺的字由 `site.js` 自動補）；頁面右側的「本頁內容」目錄順序不跟著區塊順序變。
- 測試：`scripts/tests/editor/t_editor.js`（37 項，用法同 `scripts/tests/pwchange`）。改到 `assets/editor.js` 請同時改 `site.js` 裡 `BN.edits.v`。

### 會員持有資產：拖曳排序、圓餅顏色與文字（2026-11-30）
- 輸入表每一列最左邊的把手可以拖曳（滑鼠、觸控；鍵盤 ↑ ↓）調整順序；排過之後「資產配置」圓餅與持有明細照輸入表的順序，沒排過＝預設依市值由大到小；「恢復預設順序（依市值）」可以改回來。
- 每一列可以自訂圓餅上的顏色（色票；「自動」＝改回自動配色）與顯示文字（最多 30 字）。只影響「資產配置」圓餅。圓餅圖上直接用引線標出每一塊的文字（`BN.charts.pie3d` 的 `names: true`），不用等滑鼠靠近。
- 資料：每一列多三個選填欄位 `color`、`label`、`m`（排過順序），和原本的欄位一起加密保存與跨裝置同步（`assets/mh-core.js` 的 `canon`）；`BN.charts.pie3d.cat` 多了項目自帶 `color` 與 `keepOrder`。
- 測試：`scripts/tests/holdings_order/t_order.js`（22 項，用法同 `scripts/tests/pwchange`）。

### 會員持有資產：分析區塊沒有內容時（2026-11-30）
- 起因：站主回報「壞掉了」——列入計算的持有裡沒有可以拆到公司的部位、也沒有策略商品時，透視只寫「沒有可拆解的股票部位」、產業分布只有「—」、策略比較只寫「沒有策略使用的商品…不計算差額」，看起來像壞掉。
- 透視：改成逐類說明原因（還沒有成分股資料的 ETF／債券、短期票券或商品型 ETF／現金／反向 ETF）；有圓餅但有 ETF 沒拆進去時，在圓餅下面寫明是哪幾檔、占多少。
- 產業分布：沒有股票曝險時整塊不顯示，那一排整個給策略比較（`.mh-two.mh-solo`）。
- 策略比較：沒有策略商品（QLD／00670L／SHV）時，列出各模型本月目標，並用「試算金額」（預設＝總市值，可以改；只留在這一頁、不儲存）算出多方／避險應有的金額與約略股數。有策略商品時照舊顯示差額表。
- 資料：`009800 中信NASDAQ`（和 QQQ 追蹤同一指數）、`BOXX`（短期票券型，不持有股票）補上拆解資料——`scripts/fetch_lookthrough.py` 的 `SAME_INDEX`、`CASH_LIKE`；`assets/lt-engine.js` 的 `LT.kindOf` 把「短期票券型」歸在債券。「資產全貌」圖例不再顯示內部代碼 `_bond`，改列 ETF 代號與占比。
- 手機：`.mh-two>div{min-width:0}`——欄內的寬表格在自己的 `.tblwrap` 左右捲動，不再把整頁撐寬（原本有策略差額表時，手機整頁會被縮小）。
- 輸入表（2026-12-18）：隱藏單一列（`h`，只是不顯示、照樣計算）、群組（`g`＝群組名稱；可改名、收合、整組移動、「本群不列入計算」、「解除群組」）、焦點列下方新增／複製、每一筆選「資產配置」畫在主圖或副圖（`sub`）。欄位都在 `mh-core.js` 的 `canon`，跟著加密保存與同步；群組收合狀態只記在瀏覽器。測試：`scripts/tests/holdings_group/t_group.js`（35 項，用法同 `scripts/tests/pwchange`）。
- 測試：`scripts/tests/holdings_empty/t_empty.js`（22 項，用法同 `scripts/tests/pwchange`）。改到 `assets/mh.js` 的 `render`、`strategy`、`noLook`、`noStrat` 時請重跑，並同時跑 `scripts/tests/holdings_order/t_order.js`。

### 換月：每月 1 日 00:00（台北）自動更新本月持有與下月預測（2026-12-01）
- 起因：站主「為何跨月沒有更新本月持有及下月預測，我要每個月的第一天的 00:00 自動更新跟模型持有資產有關的所有網站顯示」。`data/market.json` 的進行中月份（current）要等**下個月第一個交易日**的資料進來才換（`scripts/fetch_market.py`：完整月＝已出現下一個月的交易日），所以月底收盤後到下個月第一個交易日收盤前，所有頁面都還把上個月當「本月」。
- 做法：`assets/mroll.js`（公開檔、不含策略內容）在瀏覽器裡看**台北時間**，每月 1 日 00:00 起就換月，不靠排程；開著的頁面在換月那一刻、每 60 秒、回到頁面時檢查，並每 5 分鐘重讀 `data/market.json`（抓到月底收盤或新的一天才整頁重畫）。
  - `final`：上個月最後一個交易日已收盤、網站資料是收盤後抓的 → 本月持有＝上個月底正式判斷，下個月機率＝從上個月底收盤模擬新月份每一個交易日。
  - `closed`：即時報價顯示已收盤、網站資料還沒抓到 → 用**正規時段收盤價**算（盤後成交不算進月底判斷），資料到了自動變 `final`。
  - `pending`：月底最後一天是交易日時，台北 1 日 00:00 到美股收盤（夏令 04:00、冬令 05:00）還沒收盤 → 照樣換月，本月持有標「待定案」，用最新價格推算，收盤後自動定案。
  - `stale`：網站資料停在兩個月以前 → 不換月，提醒資料停更。
- 換月後給會員規則用的 market 是複本：ext 多接上個月、current＝新月份而且還沒有交易日（`days 0`；`H＝0`、`L＝Number.MAX_VALUE`＝還沒有高低點，規則一律取 max／min，結果和無限大相同；`daily` 保留上個月逐日收盤，模擬的起始波動才接得上）。
- 用到的地方：會員專區（本月持有、下月機率、操作欄、和上月不同時多一行「較上月 … → …；台北 幾月幾日 22:30 開盤換倉」、策略比較的本月目標、歷史機率走勢多一格「今天」）、管理後台（正式訊號、推算、自訂收盤、最近 24 個月）、每日市場分析的管理員專區。
- 月底收盤是否已定案：`fetch_market.py` 在 current 寫 `final`（K 棒是不是美東 16:10 之後抓的；盤中執行時 Yahoo 會給當天到目前為止的 K 棒）；舊檔沒有這個欄位時看 `updated`。`scripts/fetch_macro.py` 的月底凍結也改成要 `final`（盤中資料不再提早凍結，符合 B.5 第 23.2 點「收盤前最後一次抓到的資料」）。
- B.5 的金融環境資料：換月後上個月是完整月，會員規則用該月的**月底定案檔**（`data/macro2/asof-YYYY-MM.enc.json`）；舊做法在換月前把上個月當進行中月份，會用「最新檔」。
- 每年重新訓練月（3 月）過完：換月後新月份超過 `validUntil`，會員專區顯示「模型需要依排程重新訓練」，直到同步排程重新發布規則（排程要等 4 月第一個交易日資料進來才會判定 3 月是完整月）。
- 網站重新部署後，開著的頁面自動換成新版（2026-12-01 站主回報「管理後台沒更新」：那一頁是 20:22 部署前開的，還在跑舊程式）：`mroll.js` 的 `fresh()`（由 `watch()` 啟動，會員專區、管理後台、每日分析都有）每 10 分鐘讀一次這一頁的 HTML，比對這一頁實際載入的程式——帶版本號（`?v=`）的 script／樣式表、每段內嵌 script 的內容，HTML 其他部分和開啟後第一次讀到的不同也算；1 分鐘後再讀一次一樣才算更新（每次讀都不同的內容，例如中間伺服器塞的請求編號，不算）→ 左下角提示「網站已更新到新版」，提示出現後至少 2 分鐘、而且 2 分鐘沒有操作才自動重新整理（頁面在背景時回到頁面就重新整理）；編輯者模式（`ed-on`）或對話框開著時只提示；同一版重新整理過一次還是舊的就不再重整（`sessionStorage` 的 `bn-fresh`）。
- 測試：`scripts/tests/monthroll/t_roll.js`（40 項；Playwright 假時鐘跨過 00:00、待定案→收盤價→正式判斷、管理後台、每日分析、部署後自動換新版；需要真實規則的本機測試站，見該資料夾 README）。其他測試想固定「現在」：環境變數 `BN_CLOCK=2026-11-30T12:00:00+08:00`（`scripts/tests/pwchange/lib.js`）。

### 最新策略探索進度：Server Status（2026-12-02）
- 位置：`explore.html` 的「初步達標候選的驗證進度」上方（`#servers`）；程式在 `assets/explore.js` 的 Server Status 段（`renderSrv`）。
- 內容：總覽圓餅（各狀態台數：運算中／暫停（暫時沒有回報）／等待開始／待命，分法同頂部那一行）、本輪進度圓餅（已完成／各台本段還沒算／還沒分配到任何一台，三塊加起來＝本輪那一列的種數）、每台一個進度環（狀態、進度、已算／分到、已回測組數、本段最佳、最後回報）。
- 資料：和「各階段進度」表**同一份列**（`shownStages` 的結果，含補上的「待命」與「已算完的其他分段／尚未算到的分段」），不另外算、不估計；同一台有兩列時種數與組數相加、狀態取最活躍。
- 更新：整頁每 60 秒重讀一次 live 分支的 `explore-live.json`（原本 2 分鐘）。GitHub API 未登入每小時 60 次、同一網路位址的分頁共用：剩下超過 3 次就每分鐘讀 API，3 次以下或被拒（403／429）就改讀 raw（最多約 5 分鐘舊）到額度重置；讀到比畫面上舊的副本時不換（數字不倒退）。副標寫「資料時間」與「上次重讀」。
- 限制：各台數字是第 1 台寫進快照的副本，網頁多久變一次取決於第 1 台多久寫一次快照。
- 測試：`node scripts/tests/explore/t_srvstatus.js`（44 項：逐台對表、台數對頂部、逆向驗算本輪種數、收合記憶、動態走勢、假時鐘下 60 秒換數字、額度調節、不倒退、播放中延後換數字）；改到 `assets/explore.js` 時連同 `t_servers.js` 一起跑。
- 同日站主「最新策略探索進度的所有區塊都改成可以收合」：整體進度、Server Status、初步達標候選、最佳候選的變化、各階段進度、5 關全過、門檻，每一塊都是一個 `<details class="xp-box">`，收合狀態記在這台瀏覽器（localStorage 鍵＝框的 id）；頁首「全部區塊收合／展開」一次切換。測試：`node scripts/tests/explore/t_fold.js`。
- 同日站主「每個功能的 本頁內容 也要可以收合」：`assets/site.js` 替每一頁的 `.side.toc` 加上收合鈕（點標題列也可以；編輯者模式時點標題是改字），每頁各自記住（`bn-toc:<頁面檔名>`）。
- 同日站主「本頁內容 可收合 也要可以寬度的收合」：桌機兩欄版面（寬度 > 980px）目錄標題列多一顆「收起側欄」，整個右側欄縮成 40px 的直條「本頁內容」、主內容變寬（`.cols.cols-railed`），點直條展開；每頁各自記住（`bn-tocw:<頁面檔名>`）。手機單欄不顯示、也不會縮。測試：`t_fold.js` 22 項。

### 推算與機率「不一樣」：價位帶與對照表（2026-12-01）
- 起因：站主 22:33 截圖「不一樣，請修復」——同一個模型，管理後台的推算持有和會員專區的「最可能」持有不同。
- 兩個都對（問的問題不同）：推算＝「如果現在價格就是月底收盤（本月高低點照現在）」；機率＝把剩下的交易日模擬到月底。過關票數剛好在邊緣的模型，月底價格在很窄的一段才是某個持有，兩邊又是另一個、再往外還會翻轉；剩下的交易日一多，模擬的月底價大多會離開現在這一段，所以兩者常常不同。
- 驗算（私人資料夾，結果不放進 repo）：用私人 Artifact「BNASDAQ 回測產生器」的 b5ref.py（B.5 參考實作）重算同一個價格的 20 個條件、翻轉價位兩側，並把網站模擬出的月線逐條交給 b5ref.py 判斷；另外換一組亂數重新模擬。注意：月初上個月的 TB3MS 還沒公布時，推算依會員規則暫用再前一個月的值（b5ref.py 嚴格版會得到 NaN，驗算時比照網站補上）。
- 改了什麼：`assets/sigpie.js` 新增 `band`（以「分」為單位掃描現在價格 ±10%，二分法找每個翻轉點，每段兩端都算過）、`bandHtml`（色條＋現在價格直線＋每段價格表）、`bandAt`；會員專區卡片的推算改寫成「如果 M 月底收盤＝…」，推算和最可能不同時加「為什麼和上面的『最可能』不同？」，並顯示價位帶，「翻轉價位」改稱「最近的翻轉價位」；管理後台推算上方加對照表（左＝如果現在價格就是月底收盤、右＝模擬到月底的機率，和會員專區同一個算法，同一個起算價結果相同；15 分鐘內價格差不到 1% 沿用上次模擬）與每個模型的價位帶。
- 測試：`scripts/tests/monthroll/t_band.js`（12 項；需要真實規則的本機測試站；預期一律在頁面裡用會員規則現算）。

### 資料新鮮度看門與備援（2026-12-02）
- 起因：站主「歷史機率走勢沒有更新到最新日期…請檢索所有網站的功能及資料，確認所有在今天應該有最新資料的地方都要有並確保每日更新…徹底根除並且啟動至少兩種的備援解決方案」。
- 歷史機率走勢的兩個根因（`assets/probhist.js`）：
  1. 行情檔（`data/market.json`）與波動檔（`data/qqq_fhs.json`）是兩支程式分開抓的，盤中更新時最新價差幾分鐘 → 舊程式判定「對不上」後把整段歷史全部丟掉（2026-12-02 台北 01:39～05:12 的 4 次盤中更新都是 0 天）。
     現在：波動檔多一個 `sig_asof`（最新一天當天的 σ，和當天價格無關；`scripts/fetch_fhs.py`），最新一天對不上時更早的日子逐值不變；波動檔比行情檔新或舊、兩個檔完全接不上都照樣畫出每一天（近似的日子會標記、不存快取）。
  2. 「今天」那一格只有美股有新報價才出現，台北白天最後一格停在前一個美股交易日。現在固定多一格「今天」（＝上方卡片現在的機率），盤前有報價後自動合成一格；說明列寫明「收盤資料已到最新（美股 M/D）」或紅字「資料落後」。
- 全站四層防線：
  | 層 | 做什麼 | 在哪裡 |
  |---|---|---|
  | 1 原本的更新 | 各流程照原本的方式啟動 | `.github/workflows/*.yml`、Claude 排程 |
  | 2 新鮮度看門 | 28 項檢查「應該到哪一天 vs 實際」，落後就啟動負責的流程補抓，結果寫到 `status` 分支 | `scripts/freshness.py`、`.github/workflows/watchdog.yml`；由盤中報價流程每 20 分鐘、公司巡檢每小時、每次部署後、GitHub 排程各自啟動 |
  | 3 Claude 排程看門 | 不靠 GitHub 排程：定時啟動看門、補不回來時通知站主、每日市場分析缺版時補跑 | Claude 排程「BNASDAQ 資料新鮮度看門」 |
  | 4 瀏覽器 | `BN.freshJSON`：網站那一份與 GitHub main 那一份取比較新的（部署卡住時資料照樣最新）；管理後台「資料新鮮度」看門 40 分鐘沒回報就用 PAT 直接啟動 | `assets/site.js`、`assets/freshui.js`、`admin.html` |
- 狀態：ok＝最新；fixing＝落後、已啟動補抓；stale＝補抓 2 次、超過 45 分鐘仍落後（通知）；warn＝提醒（可能休市、或不是 GitHub 流程負責）。補不回來的越試越慢（20、40、80… 分鐘，最多 6 小時一次）。
- 盤點時另外修掉：美國財政部網站 2026-12-01 改版，舊的 XML／CSV 網址全部 404 → 殖利率默默退到 Yahoo 備援（只有 4 個期別）、殖利率曲線停在 11/30。`scripts/fetch_treasury.py` 改用財政部新 API（`/api/rates/daily_treasury_yield_curve/current.json`），曲線另用當月 CSV 與 FRED 補缺的日子。
- 美股休市日曆寫在 `scripts/freshness.py` 的 `US_HOLIDAYS`（到 2028 年底）；快用完時看門會提醒，要補下一年。
- 測試：`python3 scripts/tests/freshness/test_freshness.py`（34 項）、`node scripts/tests/probhist/t_fresh.js`（37 項；不需要真實的會員規則）。

### 歷史機率走勢（2026-11-30）
- 位置：會員專區「下月持有資產＆機率」下方（`member.html` 的 `#phist`）；程式在 `assets/probhist.js`（公開檔、不含策略內容，檔頭有完整說明）。
- 最上方一張「所有模型的機率走勢」總圖（折線；顏色＝模型、線型＝持有的資產），下面一個模型一張：會員看機率折線圖；**確認是本人的管理員**看「每個條件的每日判斷狀態」表（一列一個條件、一欄一個交易日，藍＝成立、灰＝不成立；判斷條件只給管理員看，核對方式同每日市場分析的管理員專區）。
- 總圖下方可以勾選要顯示的模型與持有資產（全選／全不選；選擇記在這台瀏覽器的 `bn-ph-ui:<帳號>`）。
- 一格一個交易日：那一格＝「回到那一天」用當天為止的逐日收盤（`data/market_daily.json`）與波動（由 `data/qqq_fhs.json` 往回推）重新模擬出的下月持有機率；
  已過完的月份的最後一個交易日＝正式判斷。最後一格＝上方卡片的結果（`BN.probhist.live`，開盤期間跟著 QQQ 即時價更新）。資料每天由既有排程更新，所以每天自動多一格。
- 只畫這個帳號開通的模型；算過的日子用會員主金鑰加密後存在 `localStorage` 的 `bn-ph:<帳號>`，之後每天只補算新的一天。
- 限制：用到金融環境數列的模型，過去月中的格子是用現在已公布的數值重算（網站沒有逐日存檔）。
- 測試：`scripts/tests/probhist/`（`t_page.js` 需要用真實規則建的本機測試站，建法見該資料夾 README）。

### 公司深度分析與公司專屬 AI Agent（2026-11-30）

**版面規則（2026-11-30 19:54 站主：報告大量減少文字，文不如表、表不如圖、圖不如影）**：`assets/deep.js` 先顯示一句話結論、四個數字與區間帶，每一章先放一句重點與圖，長段文字與長表格收進「展開」。報告可用的圖有六種：`bars` 橫條、`cols` 分組直條、`stack` 組成、`flow` 流程、`time` 時間軸、`tiles` 重點數字；`scripts/agents/deep_lib.py` 的 `validate()` 規定必填 `headline`、每章 `key`、`advice.act`、`projects[].lv`，五個必要章節各至少一張圖、全篇至少六張圖且至少一張流程圖、內文文字合計不超過 9,000 字。完整寫法見 `scripts/agents/FORMAT.md`；`gate.py` 放行（GO）時會把這條規則印給排程任務看。手機直式（容器寬度不到 640px）時，圖改用 430 寬的直式畫布：橫條的名稱放在橫條上方、流程每列兩步、時間軸改直式、行動矩陣轉成「區間在左、三類投資人在上」、動態導覽用 430×620 的畫布，不必左右滑（只有區間帶維持可左右滑）。 **2026-11-30 21:02 站主再指示「不要影片 圖片 圖表 說明 就好」**：動態導覽（把各章的圖串成自動播放的短片）預設關閉（`assets/deep.js` 的 `TOUR＝false`），程式與測試保留，網址加 `?tour=1`（例：`valuation.html?tour=1#code=NVDA&v=dp`）可以打開來看；每張圖自己的「動態走勢」按鈕照舊（全站慣例）。給站主的回報也不做影片，用圖片、圖表與說明。
- 站主要求：為每一家有資料的美股、台股公司建立專屬 AI Agent——每小時看新聞／申報／財報／專利，整合進公司深度分析；深度分析**僅開放會員瀏覽、不可下載**。
- 範圍（2026-12-11 站主修正：「深度報告的篩選條件是市值一兆台幣以上」，取代 12-07 的「美股一兆美元、台股一兆新台幣」）：只分析市值換成新台幣 ≥ 一兆的公司——台股看 `data/company` 的 `cap_bn`（十億新台幣），美股（含存託憑證）＝`cap_bn`（十億美元）× `data/tw/latest.json` 的美元兌台幣匯率（讀不到改用 `data/tw/_fx.json` 最後一筆；都讀不到時 `gate.py` 會 SKIP，不猜匯率）。規則在 `scripts/agents/research_queue.py` 的 `eligible`，`gate.py` 與網頁 `assets/deep.js` 用同一個檔、同一個算法；門檻可用 `agents` 分支 `config.json` 的 `min_cap_twd`（十億新台幣）改。改門檻或匯率大幅變動後，執行 `python3 scripts/agents/research_queue.py --out <agents 工作目錄>` 更新 `index.json` 的 `elig`、`queue`、`min_cap`、`fx`。沒到門檻的公司不排程、不整合、網頁只顯示門檻說明；已做過的報告檔留著不刪。
- 入口：個股頁（`valuation.html`）標題右邊的「公司深度分析」按鈕（`#code=代號&v=dp`）；會員專區（`member.html`）標題右邊的「深度報告搜尋」（`#deep=代號`）。兩邊都由 `assets/deep.js` 的 `BN.deep.open` 畫出（檔頭有完整說明）。未登入只看到「會員專屬」與登入連結，不會去讀報告檔。
- 兩層內容：**A＝AI 深度研究**（Agent 寫的報告，加密）；**Q＝量化體檢**（還沒輪到 AI 深度研究的公司：用 `data/fund`、`data/company`、`data/treasury.json` 在瀏覽器即時計算，登入後才顯示）。
- 價值區間：和「個股目標價試算」同一個公式，用最新股價與殖利率即時重算；每份報告都有「在試算器套用這組假設」連結可以逆向驗算（`#…&ap=`）。
  A＝報告裡寫明理由的一組假設（買進＝第 5～25 百分位、賣出＝第 75～95 百分位）；Q＝保守假設的第 5～25 百分位當買進區間、樂觀假設（公開試算器的自動參數）的第 75～95 百分位當賣出區間。
- 加密：報告全文用一次性 AES-256-GCM 金鑰加密，金鑰再用 RSA-OAEP 分別包給「會員規則公鑰」（`data/rules-key.json`，登入的會員解得開）與「Agent 公鑰」（`data/agents-key.json`，Agent 每小時整合時讀回自己的上一版；私鑰只在站主帳號的 Claude 排程任務提示詞裡）。
  發布端不需要任何秘密：`python3 scripts/agents/deep_publish.py <報告.json> --out <agents 分支的工作目錄>`（先檢查格式 `deep_lib.validate`，再加密、更新索引）。公開 repo 裡只有密文；報告明文不得放進任何公開分支。
- 資料分支（都不觸發網站部署）：`agents`＝`deep/<代號>.enc.json`（加密報告）、`index.json`（哪些公司已有 AI 深度研究、排程順序）、`ack.json`（每家公司已整合到哪個時間的事件）、`config.json`（用量開關）；`agents-live`＝每小時巡檢的結果（`status.json`、`ev/<代號>.json`，都是公開資訊）。網頁經 raw.githubusercontent.com 讀，讀不到時畫面照常顯示量化體檢。
- 每小時巡檢（不用 AI）：`.github/workflows/agents.yml` 執行 `scripts/agents/sense.py`，看全部公司（名單 `data/agents/universe.json`，由 `scripts/agents/universe.py` 從 `data/company` 產生，每週隨公司資料更新）的新聞（鉅亨網分類新聞、Yahoo Finance 個股 RSS、本站 Google 新聞）、台股重大訊息與月營收、季財報（證交所／櫃買 OpenAPI）、美股財報行事曆與 SEC 申報（Nasdaq）、專利（美國專利商標局每週公報的專利權人索引；台灣專利用 Google Patents 收錄的智慧財產局資料，約落後 1～2 個月）。結果寫到 `agents-live`：`ev/<代號>.json`（事件，新到舊）、`pending.json`（還沒整合的事件）、`status.json`（各來源是否正常、`unmatched`＝件數最多但沒對到公司的專利權人）。GitHub 自己的排程在這個 repo 會延遲，所以由 Claude 排程任務每小時用 `gh workflow run agents.yml` 準時啟動；手動只跑某個來源：`-f only=uspto`。
  常見維護：公司簡稱是常見英文字（Target、Block…）→ 在 `sense.py` 的 `AMBIG` 加比對寫法；專利登記在子公司名下 → 在 `PAT_ALIAS` 加名稱。檔名不要取成 Python 內建模組的名字（曾因 `queue.py` 讓多執行緒的來源全部失敗，已改名 `research_queue.py`）。
- Agent 的大腦（Claude 排程任務，站主帳號）：「公司 AI Agent 每小時值班」先啟動巡檢，再跑 `scripts/agents/gate.py --mode duty`——最後一行 SKIP 就結束；GO 才把新事件整合進該公司的 AI 深度研究（解開上一版 → 查證 → 改版 → `deep_publish.py --ack`；事件都無關時用 `ack.py` 只推進時間）。「公司深度報告產線」每 3 小時跑 `gate.py --mode line`，為還沒有 AI 深度研究的公司新做一份（順序：`config.json` 的 `pin` → 一份照 `research_queue.py` 的市值順位、一份取前 60 順位裡有重大新事件的公司，輪流）。用量開關在 `agents` 分支的 `config.json`（`paused`、`integrate_per_run`、`news_cooldown_hours`、`new_per_run`、`pin`），直接改檔就生效。
- 不可下載：這一頁沒有任何下載、匯出；閱讀區不能選取、複製、拖曳、右鍵、列印（列印時整塊隱藏），並鋪上會員帳號浮水印。螢幕截圖技術上擋不住。
- 測試：`python3 scripts/tests/agents/make_deep_site.py && node scripts/tests/agents/t_deep.js`（66 項：兩個入口的位置、未登入、解密顯示、與 Python 引擎及試算器逐值相符、不可下載、搜尋、手機、登入後返回）；`node scripts/tests/agents/t_engine.js`（瀏覽器引擎與 Python 引擎隨機 300 組逐值比對）。改到 `assets/deep.js`、`scripts/agents/deep_lib.py` 或 `valuation.html` 的試算公式時請重跑。

## 載入速度（2026-11-06）
- **字型**：不再向 Google Fonts 載入完整 Noto Sans TC／Noto Serif TC（每頁 1.2–1.8MB），改用 `assets/fonts/` 的本站精簡版（整站約 0.4MB，字形相同）。
  改了網頁文字後：開本機伺服器 → `node scripts/fonts/collect_chars.js http://127.0.0.1:8765/` → `python3 scripts/build_fonts.py`（需要 `pip install fonttools brotli`）。
  沒收錄的字會由 `site.js` 自動向 Google Fonts 只補那幾個字，外觀不變，所以忘了重跑也不會壞。
- **版本號**：改完 `assets/*.css`、`*.js` 後執行 `python3 scripts/stamp_assets.py`，`?v=` 會變成檔案內容雜湊，沒改的檔案訪客可繼續用快取。
- **腳本位置**：外部腳本放在 `<main>` 第一個內嵌 `<script>` 之前（不放 `<head>`），畫面先出來；`<head>` 只留極小的深色模式設定。
- **資料讀取**：公開頁的 `fetch` 不加 `cache:'no-store'`（GitHub Pages 本身快取 10 分鐘）；會員、後台頁維持不快取。
- **起點切換**：`period.js` 先更新按鈕，圖表排到下一個畫面後重算，連點只算最後一次；IRR 算法逐位元與舊版相同。

## 圖表名稱（2026-11-24）
- 規則：兩條以上序列的圖一定看得到名稱——圖例，或 `BN.charts.line` 的 `endNames:true`（名稱排在圖右邊留白那一欄，同色圓點＋引線接到線尾，上下錯開不重疊，不限條數；欄寬用 `padR` 留，首頁特色卡用 132）。
- 起因：首頁「定期定額」「個股對比」兩張卡片不放圖例、靠線尾直接標名稱，但直接標名稱只在 6 條以內才畫；加到 7、8 條後名稱整個不見。
- 保底：`noLegend` 的圖如果線尾也標不出名稱（超過 6 條或 `noEndLabels`，又沒用 `endNames`／`endVals`），`charts.js` 會自動把圖例放回來。
- 檢查：`node scripts/tests/chart_names/check.js`（自己開本機伺服器；`BN_PLAYWRIGHT`、`BN_CHROME` 同其他腳本）。新增模型、圖上多一條線，或改到 `assets/charts.js` 的折線圖時請重跑。
- 2026-12-04 站主「把最新策略探索進度改成只有管理員看得到」：(1) `explore.html` 的 `<head>` 先檢查 `sessionStorage` 的 `bn-session`，不是管理員就隱藏整頁並轉到 `login.html?next=explore.html`，另加 `noindex`；(2) 每一頁導覽與頁尾的「最新策略探索進度」連結由 `assets/site.css` 預設隱藏，`assets/site.js` 確認管理員登入後在 `<html>` 加 `bn-admin` 才顯示。限制：這是頁面層的遮蔽；進度資料 `explore-live.json` 仍在公開 repo 的 `live` 分支，知道網址的人讀得到，要完全不公開得改成加密檔。`scripts/tests/explore/` 的 `t_fold.js`、`t_servers.js`、`t_srvstatus.js` 開 `explore.html` 前要先比照 `t_ctlbtn.js` 放入管理員的 `bn-session`。

### 每日市場分析英文版（2026-12-23）
- 每份報告多一個 `data/daily/<日期>.en.json`（結構、數字、`generated` 和中文版相同，文字是英文）；`data/daily/tm.en.json` 是譯文記憶，沒改過的句子下一版直接沿用。
- 由 `scripts/publish_daily_en.py` 產生：`--todo` 列出還沒有英文的句子，`--apply` 驗證（不能留中文、數字要一致）後寫檔。排程在 `publish_daily.py` 之後跑（`scripts/daily_schedule.md`【四】1b；每 3 小時版的排程提示詞也有同一步）。
- `daily.html` 在英文畫面讀 `.en.json`；沒有、或它的 `generated` 和中文版不同（英文還沒跟上最新一版）就顯示中文版並在上方註明。即時新聞標題照原文顯示。

### 只有登入後能改中文（2026-12-23）
- 沒登入的訪客一律英文：頁首沒有語言切換鈕，`?lang=zh` 與瀏覽器裡舊的 `bn-lang` 記錄都不算。
- 登入後頁首出現切換鈕，設定記在帳號名下（`bn-lang:<帳號>`＋同步 repo），登出就回到英文。
- 測試用 `bn-lang-dev`，只有 localhost／127.0.0.1 才讀。

### 會員方案試算：資產以 1 萬元為單位（2026-12-23）
- `plans.html` 的「客戶資產」從 6 個級距的滑桿，改成以 1 萬元為單位：滑桿（每個級距等寬）＋金額輸入框（中文畫面單位萬元、英文畫面是完整的 NT$ 金額，每格 10,000）。
- 月費仍照級距表；年費率改用所選金額算（月費 × 12 ÷ 資產），不再用級距下限。英文畫面不再出現 million。
