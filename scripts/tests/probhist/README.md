# 歷史機率走勢的測試（2026-11-30）

對象：`assets/probhist.js`、`member.html` 的「歷史機率走勢」。

這組測試要用**真實的會員規則**（明文不在這個 repo；在私人 Artifact「BNASDAQ 會員規則」與「BNASDAQ 回測產生器」）：
1. 依會員規則 Artifact 的 `member/README.md` 第 1、4、5 步在 repo 外面建出 `rules.js`（測試用可加 `--with-b5`）。
2. `python3 ../pwchange/make_test_site.py` 建本機測試站，再用測試金鑰把 `rules.js` 與金融環境資料加密放進測試站的 `data/`
   （做法同會員規則 Artifact 的 `member/explain-tools/mk_site.sh.txt`）。
3. `node t_page.js`（43 項：勾選模型、總圖、折線、管理員的條件狀態表、會員看不到條件、位置、一個模型一張、格數＝交易日數、最後一格＝上方卡片、月底＝正式判斷、即時那一格、動態走勢、加密快取、權限、手機）。

核心的數值檢查（每一天還原的月最高最低＝market.json、最後一天逐值等於卡片的算法、只用到當天為止的資料）在私人工作資料夾用 Node 直接對真實規則跑，
腳本隨專案紀錄 `claude/prob-history-20261130.md` 保存。
