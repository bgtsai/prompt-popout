# Prompt Popout — 工作守則

- 主檔：`prompt_popout.user.js`（自寫腳本，版號 major.minor.patch，任何改動都要 bump `@version`）。
- 轉檔工具：`tools/convert.html`（舊格式 JSON → 本腳本匯入格式），介面語言跟腳本一樣依瀏覽器自動選。
- 規格：`docs/SPEC.zh-TW.md`。v1.0.0 是只依這份規格、由沒看過任何既有程式碼的一方實作的；之後改功能時同步更新規格。把手外觀（第 5 節）是使用者逐項定案的，不要任意更動。
- 儲存鍵只有 `pp.prompts`、`pp.tags`、`pp.trash`，加上 v1.7.0 的 `pp.sync`（含權杖）、`pp.syncStatus`、`pp.syncMeta`（排序時間、永久刪除紀錄）；DOM／CSS 一律 `pp-` 前綴。

## 測試（改完必跑）

```
npm i acorn acorn-walk                      # 只有 check.js 需要
npm i lexical @lexical/rich-text esbuild     # regress.js 的 gemini 新版模擬頁用真的 Lexical
node tests/check.js prompt_popout.user.js   # 語法、同作用域重複宣告、作用域鏈上看不到的識別字
PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node tests/regress.js [腳本] [截圖目錄]   # 三引擎 × 四網站模擬頁（Gemini 新舊版各一）
PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node tests/convert_import.js             # 轉檔 → 匯入 → 匯出
node tests/sync.js                          # 同步：假 GitHub＋兩個瀏覽器環境；--mutants 逐條反證
node tests/shot.js                          # 重產 README 截圖 docs/img/（清單、編輯頁、填空視窗、填好的輸入框，中英各一）
```

真實網站的選擇器要實機確認。

## 目前狀態（交接，2026-12-15）

- 最新版本 **v1.6.0**，已在 `main`：支援 Claude、ChatGPT、Gemini、Grok；回收桶（規格第 15 節）；四個網站共用 SVG 圖示；按鈕為浮起來的樣式。使用者在自己的瀏覽器測過 v1.6.0，回報沒什麼問題。舊版本說明在 `docs/開發紀錄.md`。
- 推送 `main` 就等於發布：Greasy Fork（https://greasyfork.org/en/scripts/601742-prompt-popout ）自動同步腳本與 `docs/greasyfork/` 兩份說明。所以流程固定為：先推測試分支 → 使用者實測回報正常 → 才併入 `main`。
- 標頭的 `@name:zh-TW`／`@description:zh-TW` 必須保留。在 Greasy Fork 上操作要用 Chrome。
- 改截圖：`node tests/shot.js`；Greasy Fork 說明檔的圖用 `<img width="原圖寬一半">`。
- 雲端缺 Firefox／WebKit 時：在 playwright 套件的目錄跑 `PLAYWRIGHT_BROWSERS_PATH=/tmp/pw npx playwright install firefox webkit`，Chromium 用 `/opt/pw-browsers` 的連結過去。全套約 6 分鐘，用 `ENGINES=`、`SITES=` 縮小範圍。

## 等使用者實測：v1.7.0 同步（分支 `feat/sync`，2026-12-15）

- 三批都做完：同步核心、同步視窗、說明文件。設計與行為見規格第 16 節。使用者的私人 repo 是 `bgtsai/prompt-popout-data`，權杖由他自己貼進介面，不經過 Claude。
- 使用者兩個瀏覽器都測過、回報正常，才併入 `main`（併入就會發布到 Greasy Fork）。
- 雲端測不到、只能實機確認：Tampermonkey 對 `api.github.com` 的連線授權（Chrome、Firefox）、真的 GitHub 讀寫、權杖預填網址。
- 產生權杖網址的參數照官方文件：name、description、target_name、expires_in=none、contents=write；沒有選 repo 的參數。

## 待使用者決定

- 關掉疊在上面的視窗後，下面那個視窗沒有拿回焦點，要先點一下 Esc 才有效（v1.6.0 以前就這樣，同步視窗也一樣）。要不要修還沒問到答案。
- 編輯頁與填空視窗的按鈕目前是「取消」在左、主要按鈕在右，跟使用者定的「主要在左、取消在最右」相反；已告知，還沒回覆。動之前先問。

## 尚未實機確認

- Grok、Gemini 已有對話的頁面與深色主題；多分頁同時操作回收桶。
