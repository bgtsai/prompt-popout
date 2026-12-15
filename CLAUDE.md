# Prompt Popout — 工作守則

- 主檔：`prompt_popout.user.js`（自寫腳本，版號 major.minor.patch，任何改動都要 bump `@version`）。
- 轉檔工具：`tools/convert.html`（舊格式 JSON → 本腳本匯入格式），介面語言跟腳本一樣依瀏覽器自動選。
- 規格：`docs/SPEC.zh-TW.md`。v1.0.0 是只依這份規格、由沒看過任何既有程式碼的一方實作的；之後改功能時同步更新規格。把手外觀（第 5 節）是使用者逐項定案的，不要任意更動。
- 儲存鍵只有 `pp.prompts`、`pp.tags`、`pp.trash`；DOM／CSS 一律 `pp-` 前綴。

## 測試（改完必跑）

```
npm i acorn acorn-walk                      # 只有 check.js 需要
npm i lexical @lexical/rich-text esbuild     # regress.js 的 gemini 新版模擬頁用真的 Lexical
node tests/check.js prompt_popout.user.js   # 語法、同作用域重複宣告、作用域鏈上看不到的識別字
PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node tests/regress.js [腳本] [截圖目錄]   # 三引擎 × 四網站模擬頁（Gemini 新舊版各一）
PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node tests/convert_import.js             # 轉檔 → 匯入 → 匯出
node tests/shot.js                          # 重產 README 截圖 docs/img/（清單、編輯頁、填空視窗、填好的輸入框，中英各一）
```

真實網站的選擇器要實機確認。

## 目前狀態（交接，2026-10-23）

- 最新版本 **v1.6.0**（回收桶，規格第 15 節；Enter 圖示統一 SVG；按鈕改浮起來）。下一批 v1.7.0：用 GitHub 私人 repo 同步，使用者已同意設計（GM_xmlhttpRequest＋@connect api.github.com、逐筆比 updatedAt、預設關閉），等 v1.6.0 實測沒問題再做。v1.5.2（Gemini 2026-12 改版：編輯器換成 Lexical，選擇器、插入方式、9999px 圓角都已處理；在實機 Chrome 首頁驗過結構與多行插入；paste 在 Firefox 不可行，見規格第 4 節）。v1.5.1（支援 grok.com；燈條最短 24px；Grok 自己用卡片 ::before 畫陰影，已處理衝突。選擇器、送出鈕標記、多行插入已在實機 Chrome 首頁量過；已有對話的頁面、深色主題、Firefox 未確認）。v1.4.2（修正：蓋在把手位置上的連結被攔走、變成開清單；ChatGPT 輸入框選擇器更新。成因是推論，使用者安裝後回報正常）。v1.4.1（燈條主色：ChatGPT 藍 #3a83f7、Gemini 黑／深色頁白）。v1.4.0：把手改為往卡片內縮（卡片維持網站原大小，內容往右讓出 W），v1.3.x 是往外凸出。功能：把手＋彈出清單、填空（新增預設勾選）、自動送出、標籤（編輯頁可直接新增標籤）、匯入匯出、編輯頁「詳細說明」（填空、自動送出）、第一次安裝放入中英文範例、介面依瀏覽器語言中／英。
- 已發表到 Greasy Fork：https://greasyfork.org/en/scripts/601742-prompt-popout ，「管理」頁設定為**自動同步**——腳本與 `docs/greasyfork/additional-info.en.md`／`.zh-TW.md` 都從本 repo 的 raw 網址同步，推送 main 即可，不用回 Greasy Fork 貼。標頭的 `@name:zh-TW`／`@description:zh-TW` 必須保留（有中文說明就必須有中文名稱）。在 Greasy Fork 上操作要用 Chrome（Firefox 上部分按鈕沒反應）。
- 改 README 截圖或說明檔截圖：`node tests/shot.js` 重拍；Greasy Fork 說明檔的圖用 `<img width="原圖寬一半">`。
- 尚未實機確認：ChatGPT、Gemini 的真實選擇器。使用者回報異常時先請他截圖或用 $0 抓元素。
