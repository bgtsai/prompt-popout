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

## 下一步：v1.7.0 同步（設計已定案、已授權開工）

**進度（分支 `feat/sync`）**：第 ① 批同步核心完成（合併、讀寫、`connectSync`／`stopSync`／`syncNow`，測試 `tests/sync.js`）。第 ② 批介面完成（`showSync`，截圖：`node tests/sync.js --shots`）。剩第 ③ 批全套回歸與說明文件。

產生權杖網址（官方文件已查）：`https://github.com/settings/personal-access-tokens/new?name=…&description=…&target_name=帳號&expires_in=none&contents=write`；要選哪個 repo 沒有參數，介面要寫明請使用者自己選。

使用者看過設計與 mockup 後同意「照建議直接改」，並已建好私人 repo。v1.6.0 沒問題之後就做這批。

**資料放哪**
- 使用者自己的 GitHub 私人 repo，一個 JSON 檔，用 contents API 讀寫（更新要帶 sha；409 就重抓、合併、再寫，最多重試幾次）。
- 一律走 `GM_xmlhttpRequest`＋`@connect api.github.com`：網站的 CSP 會擋頁面 fetch（Grok 實測）。
- 權杖：fine-grained、只限那一個 repo 的 Contents 讀寫、不設到期日（使用者定）。由使用者自己產生並貼進介面；只存在該瀏覽器的 GM 儲存，不進匯出檔、不上傳、不寫進 log，介面只顯示頭尾各 4 碼。
- 預設關閉，沒設定就完全不連線（Greasy Fork 有其他使用者）。

**何時同步**
- 打開網頁、切回分頁時抓一次；新增、修改、刪除、還原、調順序後 3 秒上傳，連續修改合併成一次。連不上先存本機，恢復後補傳。

**怎麼合併**
- 逐筆比時間，留較晚的：`updatedAt`（v1.6.0 起寫入，舊資料沒有視為 0）、回收桶的 `deletedAt`、永久刪除的時間。
- 永久刪除要留一筆只有 id 與時間的紀錄，否則會被另一個瀏覽器同步回來。v1.6.0 的永久刪除沒有留，同步開啟前不影響。
- 排列順序是整份清單的性質，要另外記一個時間，晚的那份為準，不在裡面的 id 補在後面。
- 回收桶共用，在一邊刪的可以到另一邊還原。
- 第一次開啟：兩邊合併，內容完全相同的只留一筆（兩個瀏覽器的 id 不同，範例提示詞也會重複）；標籤依名稱合併。
- 上傳前重讀本機資料：使用者可能開好幾個分頁。

**介面**（mockup 第 2、6、7、8 區，使用者已同意；網址在交接的開場白）
- 管理視窗底部加〔同步〕，排在〔回收桶〕後面。
- 還沒設定：三步驟說明（建 repo、產生權杖兩個預先填好的網址）、repo 名稱欄、權杖欄、〔開始同步〕〔關閉〕。
- 正常：狀態與多久前、repo 連結、權杖頭尾 4 碼；左〔停止同步〕，右〔立即同步〕〔關閉〕。停止同步只清掉這個瀏覽器的權杖，不是紅字。
- 失敗：紅字寫出原因、上次成功時間、可直接貼新權杖；〔重新連線〕。跳出選單的〔管理〕亮紅點。失敗不能默默停掉。

**要講清楚的代價**：repo 會保留歷史，「永久刪除」刪不掉歷史裡的內容。

**測試**：用假的 GitHub 伺服器（GM_xmlhttpRequest 替身）模擬兩個瀏覽器：同時改、一邊刪一邊改、409、401、斷網補傳、第一次合併去重。

## 待使用者決定

- 關掉疊在上面的視窗後，下面那個視窗沒有拿回焦點，要先點一下 Esc 才有效（v1.6.0 以前就這樣，同步視窗也一樣）。要不要修還沒問到答案。
- 編輯頁與填空視窗的按鈕目前是「取消」在左、主要按鈕在右，跟使用者定的「主要在左、取消在最右」相反；已告知，還沒回覆。動之前先問。

## 尚未實機確認

- Grok、Gemini 已有對話的頁面與深色主題；多分頁同時操作回收桶。
