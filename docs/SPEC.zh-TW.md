# Prompt Popout — 功能規格書 v1.0

本文件只描述「行為與外觀」，不含任何既有程式碼。實作者請完全依本規格從零撰寫。

## 0. 交付物

1. `prompt_popout.user.js` — Tampermonkey userscript（單一檔案、純 JavaScript、無外部依賴、無 @require／@resource）。
2. `tools/convert.html` — 一次性轉檔工具（單一 HTML 檔，離線開啟即可用），見第 9 節。

## 1. 標頭

- `@name Prompt Popout`
- `@namespace https://github.com/bgtsai`
- `@version 1.0.0`
- `@author bgtsai`
- `@description` 英文一句、`@description:zh-TW` 繁中一句（內容自擬：在 AI 聊天輸入框左側加一個把手，滑過即彈出已存的提示詞清單，點選填入）
- `@license MIT`
- `@homepageURL https://github.com/bgtsai/prompt-popout`
- `@supportURL https://github.com/bgtsai/prompt-popout/issues`
- `@updateURL` 與 `@downloadURL`：`https://raw.githubusercontent.com/bgtsai/prompt-popout/main/prompt_popout.user.js`
- `@match`：`*://claude.ai/*`、`*://chatgpt.com/*`、`*://gemini.google.com/*`、`*://grok.com/*`（v1.5.0；不含 x.com 裡的 Grok）
- `@grant`：只用到的 GM 函式（值的讀寫、註冊選單指令、GM_info 可直接用；v1.7.0 起加 `GM_xmlhttpRequest` 與 `@connect api.github.com`，只給同步用）
- `@run-at document-end`、`@noframes`

## 2. 命名與程式慣例（必守）

- 所有自己加到網站 DOM 的 class、id、data 屬性、CSS 變數一律用前綴 `pp-`（CSS 變數 `--pp-…`），不可用通用名稱。
- 依賴網站 DOM 的選擇器集中在一個常數物件（例如 `SITE_SELECTORS`），每個項目是「依序嘗試的選擇器陣列」。
- 數值常數用功能語意命名，時間常數名稱或註解註明單位 ms。
- 註解寫「為什麼」。
- console 記錄統一前綴 `[PromptPopout]`；載入時印一行「v{版本} 已載入」，版本從 `GM_info.script.version` 讀，不寫死。
- 容錯分支（catch）不可靜默吞錯，至少印一行 log。
- 每影格執行的迴圈本身要 try/catch，單次失敗不能讓迴圈停掉。
- 頁面可能啟用 Trusted Types（Gemini 有）：任何 innerHTML 寫入都要經過自建的 trustedTypes policy（policy 名稱用 `pp-…` 前綴；建立失敗則退回直接寫入）。或者完全不用 innerHTML、改用 DOM API 建元素，亦可。
- 所有使用者資料插入 HTML 時必須跳脫。

## 3. 介面語言

- `navigator.language` 以 `zh` 開頭 → 繁體中文；其餘 → 英文。
- 所有介面字串集中在一個字典物件（兩種語言各一份），不散落在程式各處。

## 4. 支援網站與網站相關事實

| 網站 | 輸入框選擇器（依序嘗試） | 送出鈕選擇器（依序嘗試） |
|---|---|---|
| claude.ai | `div[data-testid="chat-input"]`、`div.ProseMirror[contenteditable="true"]` | `button[data-testid="chat-input-send"]`、`button[aria-label="Send message"]`、`button[aria-label="傳送訊息"]` |
| chatgpt.com | `[data-composer-input] div.ProseMirror[contenteditable="true"]`（v1.4.2，ChatGPT 已拿掉 `#prompt-textarea`）、`#prompt-textarea`、`form div.ProseMirror[contenteditable="true"]`、`div.ProseMirror[contenteditable="true"]`、`textarea[name="prompt-textarea"]` | `[data-testid="send-button"]`、`#composer-submit-button` |
| gemini.google.com | `[data-test-id="prompt-input"][contenteditable="true"]`、`form [data-lexical-editor="true"][contenteditable="true"]`（v1.5.2，2026-12 改版後）、`rich-textarea div.ql-editor[contenteditable="true"]`、`div.ql-editor[contenteditable="true"]` | `button[data-test-id="send-button"]`（v1.5.2）、`button.send-button.submit`、`button:has(mat-icon[data-mat-icon-name="send"])`、`.send-button-container button` |
| grok.com（v1.5.0） | `div[data-query-bar-editor][contenteditable="true"]`、`form div.ProseMirror[contenteditable="true"]` | `button[data-testid="chat-submit"]`（有文字才出現）、`form:has(div[data-query-bar-editor]) button[type="submit"]` |

- 選擇器若含 `:has` 而瀏覽器不支援會丟例外，嘗試時要個別 try/catch 後續試下一個。
- 輸入框都是 contenteditable 富文字編輯器（Claude／ChatGPT 是 ProseMirror，Gemini 是 Quill），也可能是 textarea。**直接改 DOM 會被編輯器還原或送出空字串**，必須走瀏覽器的編輯指令（`document.execCommand`）讓編輯器自己的輸入管線處理；失敗時備援為派送一個帶 `text/plain` 的 paste 事件；最後派送 input 事件。textarea 則用原生 value setter 設值後派送 input 事件。
- 已知事實：在 Claude 用 `insertText` 插入多行文字時，換行會被併成同一段。Claude 上要讓每一行成為獨立段落、空行保留為空段落（實作方式自行決定，例如插入 HTML 段落）。插入前游標移到內容最後。
- Gemini 2026-12 改版後是 Lexical 編輯器：`insertText` 會吃掉換行，要逐行輸入、行間派送 `beforeinput`（`insertLineBreak`）；游標要放進最後一段文字裡（停在根節點尾端時 Firefox 會丟掉輸入），再等 60 ms 讓 Lexical 同步選取。不可用 paste 事件：Firefox 會清空腳本建立的剪貼簿內容（v1.5.2）。
- 送出鈕在文字填入之後才變成可按（Claude 會從麥克風鈕換成送出鈕），所以「自動送出」要每 100 ms 輪詢一次，送出鈕存在且未 disabled、`aria-disabled` 不是 `"true"` 時點擊；最多等 4000 ms，逾時記 log 放棄。
- Claude 有自家圖示字型：任何 `<span data-cds="Icon">` 都會套用該字型，其中私用區字元 U+E00F 是 Enter（↵）圖示。注意 Claude 首頁送出鈕是 U+E013（↑），不要拿錯。

## 5. 把手（輸入卡片左側）— 外觀已由使用者逐項定案，必須精確照做

### 5.1 找卡片

- 每影格（requestAnimationFrame 迴圈）找輸入框；從輸入框往上最多 12 層，找第一個「右下角圓角 ≥ 8px 且寬度 ≥ 輸入框寬度」的祖先，即使用者眼睛看到的卡片。若某祖先已帶我們的卡片 class，直接採用（因為我們會改它的外觀）。找不到則用輸入框本身。
- 輸入框消失：移除卡片上的 class、關閉清單。
- 換了卡片：舊卡片移除 class。
- 網站（React）重繪可能把 className 整個覆蓋，所以每影格檢查，class 不見就補回。只加 class 與 inline CSS 變數，**不搬動、不包裝、不改網站元素的內容**。

### 5.2 內容讓位（卡片不撐大，v1.4.0 起）

令 R＝卡片左上角圓角（`getComputedStyle` 讀，四捨五入取整；讀不到用 14；超過卡片高度一半時取高度一半，v1.5.2，因 Gemini 單行時寫 9999px）。區塊寬 W＝2R。

- 對卡片加 class（例如 `pp-card`），CSS 只有一條：`padding-left:calc(W + 原左內距) !important`。效果：卡片外框維持網站原本的大小與位置，把手佔卡片內最左邊 W 寬，原本的內容（輸入框、按鈕等）往右讓出 W；**卡片的框線、陰影、圓角全由網站自己畫**，我們不畫任何外框。
- 不設 `box-sizing`、`width`、`margin`：沿用網站自己的盒模型，寬度 auto 時加內距不會撐大外框。
- 「原左內距」與 R 必須在第一次加 class **之前**讀（加了以後讀到的是自己改過的值），存成 inline CSS 變數。
- R 之後可每秒重讀（網站介面縮放會改圓角）。
- v1.3.x 的舊做法是 `margin-left:-W; width:calc(100% + W); max-width:none` 讓卡片往左長出 W，把手凸在原輸入框外；使用者 2026-10-23 改為往內縮。

### 5.3 區塊（卡片 `::before`）

- `position:absolute; left:0; top:0; bottom:0`；寬＝W＋分隔線寬（分隔線畫在 W 之外，讓燈條在兩條可見邊界間正中）。
- 網站自己也用 `::before` 時（Grok 拿來畫陰影，v1.5.1）：右側圓角、陰影、透明度要明確蓋掉；它原本的陰影在加 class 之前讀出來，改由卡片自己的 `box-shadow` 補畫。
- 左上、左下圓角 `inherit`（沿用卡片自己的值，不自己算）。
- 背景＝頁面底色（卡片外面那層的不透明底色）。
- 右側一條分隔線：顏色＝卡片外框線顏色、粗細＝卡片外框線粗細。
- 游標 pointer。

### 5.4 燈條（卡片 `::after`）

- 寬 6px（必須是偶數，否則 W 為偶數時無法正中）、`border-radius:999px` 膠囊形、`pointer-events:none`。
- 兩端半圓的圓心＝卡片左側圓角的圓心：`left = R − 3`、`top = R − 3`、`bottom = R − 3`（px，用取整後的 R）。
- 最短 24px（v1.5.0）：照上式算出來不到 24px 時，改為上下置中、長 24px。為 Grok 單行輸入框（高 58px、圓角 29px）而加，其他網站的卡片夠高、不受影響。
- 平常顏色＝頁面底色疊上 20% 黑（深色頁面改疊 25% 白），換算成不透明色。
- 滑過把手或清單開啟時換成該站主色（v1.1.0）：Claude `#d97757`；ChatGPT `#3a83f7`（v1.4.1，取自 ChatGPT 語音鈕的藍）；Gemini 淺色 `#000000`／深色 `#ffffff`（v1.4.1）；Grok `#1084fe`（v1.5.0，取自送出鈕）（深淺依頁面底色亮度判斷）。顏色變化有約 120 ms 過渡。

### 5.5 顏色讀取

- 頁面底色：從卡片的父元素往上找第一個非透明的 `background-color`；都沒有則白色。
- 卡片外框線：若卡片有 `border-left-width > 0` 就用 border 的色與寬（此時分隔線粗細 0，因 border 已在框內）；否則解析 `box-shadow`：它常是一長串、前面有多個透明的 `0px 0px 0px 0px` 項目，要找「非 inset、x/y/blur 皆 0、spread > 0、顏色非透明」的那一項，顏色與 spread 即框線色與寬。都沒有時用 `rgba(0,0,0,0.1)`、寬 0。
- 顏色可能是 `color(srgb … / 0.1)` 等格式或半透明：一律疊在其底色上換算成不透明 `rgb()`，換算交給瀏覽器（例如 1×1 canvas 畫兩層再讀像素），不要自己解析顏色格式。
- **分隔線色與粗細只在卡片靜止時讀一次並鎖定**：靜止＝卡片非 `:hover`、非 `:focus-within`、`getAnimations()` 為空。原因：Claude 卡片在 hover／focus 時外框會加深變粗且有轉場，而我們的區塊在卡片裡，滑鼠到把手就觸發卡片 hover，若持續重讀分隔線會時深時淺。只有頁面底色改變（換主題）時才解鎖重讀。
- 頁面底色、燈條平常色每秒（約 60 影格）重算一次。

### 5.6 觸發區

- 判定以 document 上的滑鼠座標為準（偽元素無法綁事件）：x 在「卡片左緣 − 外框線寬 − 4px」到「卡片左緣 + W」之間，y 在卡片上下緣（含外框線寬）之間。
- 座標之外，事件目標必須是卡片本身、卡片內的元素或卡片的祖先（v1.4.2）。別的元素（下載連結、選單）蓋在把手位置上時不算觸發區，點擊與滑過都交還給網站。卡片沒有版面（寬或高為 0）時一律不算。

## 6. 彈出清單

### 6.1 開關

- 滑鼠進入觸發區後 250 ms 開清單；離開觸發區或清單 350 ms 後關閉；回到觸發區或清單則取消關閉。
- **競態必處理**：瀏覽器同一次滑鼠移動會先對清單發 `mouseenter`、再對 document 發 `mousemove`。若那一步同時離開觸發區又進入清單，清單會在滑鼠停在上面時被關掉。用「滑鼠在清單上」旗標：排程關閉前先看它；清單被程式隱藏時不會收到 mouseleave，所以關閉函式要自己把旗標歸零。
- 點擊觸發區也能開／關（觸控裝置沒有 hover）；該點擊不可傳給網站（capture 階段攔下）。
- 在清單與觸發區以外按下滑鼠 → 關閉。Esc → 關閉。

- 我們自己的對話框開著、或事件目標在我們自己的介面裡時，觸發區一律不算（點擊、滑過都不攔）。對話框置中於視窗、卡片偏右時對話框會疊在把手上，不排除會吃掉對話框裡的點擊（v1.2.1 修正）。

### 6.2 位置

- `position:fixed`，掛在我們自己的根容器（掛在 body 下），z-index 極高（2147483000 級）。
- 水平：卡片左緣 + W + 4px（開在把手右側，疊在卡片上，不蓋住把手）。
- 垂直：以「開啟當下滑鼠的 y」定位，使滑鼠所在高度落在清單下緣往上約 24px 處；開啟後鎖定不跟隨。上下左右都夾在視窗內留 8px。
- 原因：把手可能很高，清單固定開在卡片上方或下方時，滑鼠還沒移過去就被關閉計時器關掉。

### 6.3 內容

- 寬 320px、最高 60vh 可捲動、圓角 10px、陰影、字級 16px；淺色與深色（`prefers-color-scheme`）各一套配色。
- 頂端：標籤列（有標籤才顯示）。每個標籤是一顆膠囊鈕，用該標籤的底色／字色；未選取時半透明（約 55%），選取時不透明。可多選，篩選邏輯為「提示詞必須同時擁有所有已選標籤」（AND）。篩選狀態只存在記憶體，不存檔。已刪除的標籤自動從篩選中移除。
- 中間：提示詞列，依使用者排序。每列：標題（單行省略號）＋（若啟用填空）一個小字「填空／Fill」標記＋（若啟用自動送出）一個 Enter 圖示。滑過整列底色變淺灰。整列滑鼠提示（title）＝內容前 300 字。
  - Enter 圖示：四個網站都用同一個 SVG（Lucide corner-down-left，ISC 授權）。16×16、灰色。v1.6.0 起；之前 Claude 用它自家的圖示字型。
- 沒有提示詞：顯示「還沒有提示詞」；有提示詞但篩選後為空：顯示「沒有符合標籤的提示詞」。
- 底部：一顆「管理」小按鈕，開管理視窗並關閉清單。
- 點提示詞：關閉清單 → 使用該提示詞（第 7 節）。

## 7. 使用提示詞

1. 若該提示詞啟用「填空」：解析欄位，有欄位就開填空對話框；使用者取消則整個中止。
2. 找輸入框；找不到則訊息框「找不到輸入框」。
3. 依第 4 節方式插入文字（附加在現有內容之後）。
4. 若啟用「自動送出」（確定沒填進去時不送出，v1.5.2）：依第 4 節等送出鈕可按後點擊。

### 7.1 填空語法

文字中的 `[欄位名稱]` 是一個欄位。可選的附加：

- `[欄位名稱::預設值]` — `::` 之後為預設值（預先填在輸入框）
- `[欄位名稱](說明)` — 緊接的小括號為說明文字（顯示在欄位名稱旁，灰色小字）
- 兩者可併用：`[欄位名稱::預設值](說明)`

規則：
- 中括號內不可含換行、`[`、`]`、`=`、`$`；不符合的保持原樣。欄位名稱與預設值前後空白去除；名稱為空則不算欄位。
- 同名欄位只問一次，填入值替換所有同名出現處（含其說明括號一併替換掉）。
- 沒有勾「使用填空」的提示詞，中括號原樣送出，不詢問。

### 7.2 填空對話框

- 標題「填空」（英文 Fill in the blanks；v1.2.2 起介面英文一律稱 blank、中文稱空格）。每個欄位一個多行輸入框（高約 60px），上方標示欄位名稱與說明。預設值預先填入。
- 按鈕：取消、填入。快捷鍵：Esc＝取消；Ctrl／Cmd＋Enter＝填入。開啟後焦點在第一個欄位。

## 8. 管理視窗

### 8.1 共通對話框

- 半透明黑色遮罩全螢幕、置中白色（深色模式為深灰）面板，寬 min(680px, 100%)，最高 90vh，內容區可捲動；標題列、內容區、底部按鈕列。
- 遮罩上的鍵盤事件不可冒泡到網站（網站快捷鍵會搶輸入）。點遮罩空白處關閉。
- 另有：訊息框（一顆確定）、確認框（取消／確定，確定為紅字危險樣式）。
- 字級（v1.1.0，依知識庫 03 第⑪條）：任何文字最小 16px；對話框標題 22px 粗體、欄位名稱 18px、內文／說明／標籤膠囊／按鈕 16px。
- 新增提示詞時「使用填空」預設勾選，下方灰字說明何時該取消（v1.1.1，使用者要求）。
- 按鈕（v1.6.0 起為浮起來的樣式，邊線與陰影由 `--pp-btn-shadow` 畫；對話框確認鈕在左、取消在最右；名稱不加「…」）（v1.1.0）：全部同一尺寸——高 36px、字 16px、左右內距 14px、圓角 10px；主要（橘底）／一般（框線）／危險（紅字）只靠顏色區分。

### 8.2 提示詞清單（管理首頁）

- 入口：彈出清單的「管理」；以及 Tampermonkey 選單指令「管理提示詞／Manage prompts」。
- 每列：標題、該提示詞的標籤膠囊、上移、下移（第一列不能上移、最後一列不能下移）、編輯、刪除（不確認，移進回收桶，v1.6.0）。
- 底部：匯入、匯出、標籤、回收桶（有東西時顯示數量，寬度固定）、（空白撐開）、新增（主色）、關閉。

### 8.3 新增／編輯提示詞

- 欄位：標題（單行）、內容（多行、等寬字型、高約 180px 可調整）、一行灰字說明填空語法、勾選「使用填空」、勾選「填入後自動送出」、標籤（有標籤時列出所有標籤的勾選框）。
- 儲存：內容為空則訊息框「內容不能是空的」並留在編輯畫面；標題空白則存成「(無標題)」。開啟時焦點在標題。

### 8.4 標籤管理

- 每列：標籤膠囊預覽、底色選色器、字色選色器、刪除（不確認，移進回收桶；所有提示詞移除該標籤，v1.6.0）。
- 最下面：新標籤名稱輸入框＋新增。新標籤預設底色 `#7071fc`、字色 `#ffffff`。名稱重複（不分大小寫）則不新增。

### 8.5 匯入／匯出

- 匯出：下載一個 JSON 檔，檔名 `prompt-popout_YYYYMMDD.json`，內容即第 10 節的資料格式（含標籤與顏色）。
- 匯入：選擇 JSON 檔，格式同第 10 節。匯入的提示詞**附加**到現有清單尾端（給新 id）；標籤依名稱（不分大小寫）對應到現有標籤，沒有的就新建（沿用檔案中的顏色）。完成後訊息框「已匯入 N 筆提示詞」；格式錯誤則「匯入失敗：原因」。
- 只支援本腳本自己的 JSON 格式，不支援任何其他工具的格式。

## 9. 轉檔工具 `tools/convert.html`

用途：使用者從舊工具匯出的 JSON，轉成本腳本可匯入的 JSON。單一 HTML 檔、無網路、介面繁中＋英文並列即可。

- 選檔 → 轉換 → 下載 `prompt-popout_import.json`，並顯示轉換了幾筆、建立了哪些標籤。
- 舊格式：JSON 陣列，每個元素是物件 `{ title: string, text: string, usePlaceholders: boolean, autoExecute: boolean, tags: string[], usageCount?: number }`；`tags` 裡是標籤名稱字串。缺 `text` 或非字串的元素略過。
- 對應：`title`→標題（空則「(無標題)」）、`text`→內容、`usePlaceholders`→使用填空、`autoExecute`→自動送出、`tags`→依名稱建立標籤（不分大小寫去重，預設顏色 `#7071fc`／`#ffffff`）。其他欄位捨棄。
- 填空語法相同，內容不需改寫。

## 10. 資料模型與儲存

- GM 儲存鍵：`pp.prompts`、`pp.tags`、`pp.trash`（v1.6.0）、`pp.sync`、`pp.syncStatus`、`pp.syncMeta`（v1.7.0，見第 16 節）。
- `pp.trash`：陣列，最近刪的在前。元素：`{ kind: 'prompt'|'tag', item, deletedAt: ms, index, afterId, promptIds? }`；`promptIds` 只有標籤有，記錄用過它的提示詞。不進匯出檔、不自動清理。
- 提示詞與標籤新增、修改、還原時寫入 `updatedAt`（ms，v1.6.0，給之後的同步用；舊資料沒有此欄視為 0）。
- `pp.prompts`：陣列，順序即顯示順序。元素：`{ id: string, title: string, text: string, fill: boolean, autoSend: boolean, tagIds: string[] }`。
- `pp.tags`：陣列，順序即顯示順序。元素：`{ id: string, name: string, bg: string(#rrggbb), fg: string(#rrggbb) }`。
- id 用 `crypto.randomUUID()`（不支援時自行產生足夠隨機的字串）。
- 匯出／匯入檔格式：`{ "format": "prompt-popout", "version": 1, "tags": [...同上], "prompts": [...同上] }`。匯入時以 `format` 欄位驗證。

## 11. 不做的事

- 不支援其他網站、快捷鍵、使用次數統計、進階填空語法（下拉選單、隱藏變數、檔案）。
- 不讀寫任何其他 GM 儲存鍵。

## 12. 交付前自檢

- `node --check` 或 acorn 解析無語法錯誤。
- 無同作用域重複宣告、無未定義識別字。

## 13. 詳細說明（v1.1.0）

- 編輯提示詞頁：「使用填空」「填入後自動送出」兩個勾選框旁各一個藍色底線文字鈕「詳細說明」（標籤沒有，v1.2.1 使用者認為標籤夠單純）（不可放在 label 裡，點它不能切換勾選）。「使用填空」旁另有一行灰字範例。
- 標籤管理頁：頁首一行固定說明「標籤用來分類提示詞，在彈出清單上方點選即可篩選。」，不放「詳細說明」（v1.2.0）。
- 編輯頁「標籤」標題旁有「新增標籤」按鈕（v1.2.0），開標籤管理頁；關閉後編輯頁的標籤勾選區重繪，新標籤直接出現、已勾選與已輸入的內容保留。沒有任何標籤時顯示「要先建立標籤，才能勾選。」
- 說明視窗：中性色；一句話用途＋（填空才有）語法對照表＋範例（等寬字淡底）＋2～3 條注意事項；只有一顆「關閉」。
- 原則：簡短，以範例為主（使用者明確要求）。

## 14. 第一次安裝的範例（v1.3.0）

- 只在 `pp.prompts` 與 `pp.tags` 兩個鍵都從來沒寫過時放入；刪光後是空陣列，不再補回；已有資料者不受影響。
- 語言依安裝當下的瀏覽器語言（中文→繁中範例，其他→英文範例）。
- 三個標籤：翻譯、寫作、程式。六筆提示詞涵蓋：只填空、填空＋自動送出、只自動送出、都沒有；標籤有一個、兩個、沒有的都有（使用者要求，讓篩選看得出效果）。

## 15. 回收桶（v1.6.0）

- 刪除提示詞或標籤都不確認，直接移進回收桶。
- 回收桶視窗：每列標題、標籤、刪除時間、還原、刪除；標籤列顯示「標籤」＋膠囊。底部左側「全部刪除」、右側「關閉」。
- 還原提示詞：接回刪除當下的前一筆後面；前一筆也不在了就用原本的位置。
- 還原標籤：貼回所有用過它的提示詞（含還在回收桶裡的）；已有同名標籤就併進去。
- 單筆刪除＝永久刪除、不確認；全部刪除要確認一次（唯一保留的確認）。

## 16. 同步（v1.7.0）

資料與連線
- 使用者自己的 GitHub 私人 repo，檔案 `prompt-popout.json`：`{ format: 'prompt-popout-sync', version: 1, orderAt: {prompts, tags}, prompts, tags, trash, gone }`。`gone` 是永久刪除紀錄 `{ id: ms }`。
- `pp.sync`：`{ repo, token }`，只留在該瀏覽器；不進匯出檔、不上傳、不寫進 log。沒有這個鍵就完全不連線。
- `pp.syncStatus`：`{ okAt, error, errorAt }`。`pp.syncMeta`：`{ orderAt, gone }`，沒開同步時也記。
- 一律走 `GM_xmlhttpRequest`；GET 網址每次加不同參數（GitHub 允許快取 60 秒）。公開的 repo 拒絕。看不懂或較新版的檔案不覆寫。

時機
- 打開網頁、切回分頁或視窗（離上次成功 5 秒內不抓）、恢復連線時抓；修改後 3 秒上傳，連續修改合併成一次。
- 連不上、逾時、5xx、次數限制：30 秒後自動再試。權杖或 repo 的問題不在切換分頁時重打。

合併
- 每個 id 取最新狀態：清單裡（`updatedAt`，沒有視為 0）、回收桶（`deletedAt` 與 `updatedAt` 取大）、永久刪除。時間相同以遠端為準。
- 「本機沒有」不算刪除，一定要有紀錄才算。
- 排列順序看 `orderAt`，晚的為準，不在裡面的補在後面。
- 同名標籤（不分大小寫）併成一個，留遠端那個。
- 第一次連上：內容完全相同的提示詞只留一筆（不比 id 與時間）。
- 寫入時 sha 不符（409）就重抓、合併、再寫，最多 5 次。
- 已知限制：同一筆兩邊都改只留較晚的；刪除標籤也會更新用過它的提示詞的時間。

介面
- 管理視窗底部〔同步〕排在〔回收桶〕後面。視窗三種狀態：還沒設定（三步驟、兩個欄位、〔開始同步〕〔關閉〕）、正常（〔停止同步〕……〔立即同步〕〔關閉〕）、失敗（紅字原因、上次成功、新權杖欄、〔重新連線〕）。
- 權杖只顯示頭尾各 4 碼。先確認能同步才存設定；停止同步只清掉這個瀏覽器的設定。
- 失敗時跳出選單的〔管理〕亮紅點。
