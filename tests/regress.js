// Prompt Popout 回歸測試：三引擎 × 四個網站的模擬頁（不需要真實網站）
// 用法：node tests/regress.js [腳本路徑，預設 repo 根目錄的腳本] [截圖輸出目錄]
'use strict';
const fs = require('fs');
const path = require('path');
const PW = require(process.env.PW_MODULE || '/home/claude/.npm-global/lib/node_modules/playwright');

const SCRIPT = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'prompt_popout.user.js'), 'utf8');
const SHOT_DIR = process.argv[3] || '';
const ENGINES = (process.env.ENGINES || 'chromium,firefox,webkit').split(',');
const SITES = (process.env.SITES || 'claude,chatgpt,gemini,gemininew,grok').split(',');

// GM API 模擬：同步與 Promise 兩種介面都給
const SHIM = `
window.__store = window.__store || {};
window.__menu = [];
window.GM_getValue = (k, d) => (k in __store ? JSON.parse(JSON.stringify(__store[k])) : d);
window.GM_setValue = (k, v) => { __store[k] = JSON.parse(JSON.stringify(v)); };
window.GM_deleteValue = (k) => { delete __store[k]; };
window.GM_registerMenuCommand = (n, f) => { __menu.push([n, f]); };
window.GM_info = { script: { version: 'TEST' } };
window.GM = { getValue: async (k, d) => GM_getValue(k, d), setValue: async (k, v) => GM_setValue(k, v), registerMenuCommand: GM_registerMenuCommand, info: GM_info };
window.unsafeWindow = window;
`;

// 模擬 Claude 卡片：圓角小數、box-shadow 環前面有透明項、hover 時外框加深且有轉場
const PAGES = {
  claude: {
    url: 'https://claude.ai/new',
    html: `<!doctype html><html><head><style>
      body{margin:0;background:rgb(250,249,245);font:16px sans-serif}
      .wrap{padding:200px 120px}
      .card{position:relative;border-radius:15.75px;background:#fff;padding:12px 16px;
        box-shadow:0 0 0 0 transparent,0 0 0 0 transparent,0 0 0 1px rgba(31,30,29,.15),0 4px 20px rgba(0,0,0,.035);transition:box-shadow .2s}
      .card:hover{box-shadow:0 0 0 0 transparent,0 0 0 0 transparent,0 0 0 2px rgba(31,30,29,.45),0 4px 20px rgba(0,0,0,.07)}
      [data-testid=chat-input]{min-height:48px;outline:none}
      [data-testid=chat-input] p{margin:0}
    </style></head><body><div class="wrap"><div class="card"><div class="ProseMirror" contenteditable="true" data-testid="chat-input"><p><br></p></div>
      <div style="display:flex;justify-content:flex-end"><button data-testid="chat-input-send" disabled>Send</button></div></div></div>
    <script>
      window.__sent=[];const ed=document.querySelector('[data-testid=chat-input]'),b=document.querySelector('[data-testid=chat-input-send]');
      ed.addEventListener('input',()=>{b.disabled=!ed.innerText.trim();});
      b.addEventListener('click',()=>__sent.push(ed.innerText));
    </script></body></html>`,
  },
  chatgpt: {
    url: 'https://chatgpt.com/',
    html: `<!doctype html><html><head><style>body{margin:0;background:#fff;font:16px sans-serif}.wrap{padding:200px 120px}
      .card{position:relative;border-radius:28px;background:#fff;padding:12px 16px;box-shadow:0 0 0 1px rgba(0,0,0,.1)}
      #prompt-textarea{min-height:48px;outline:none}#prompt-textarea p{margin:0}</style></head>
      <body><div class="wrap"><div class="card"><div id="prompt-textarea" class="ProseMirror" contenteditable="true"><p><br></p></div>
      <button data-testid="send-button" disabled>Send</button></div></div>
      <script>window.__sent=[];const ed=document.getElementById('prompt-textarea'),b=document.querySelector('[data-testid=send-button]');
      ed.addEventListener('input',()=>{b.disabled=!ed.innerText.trim();});b.addEventListener('click',()=>__sent.push(ed.innerText));</script></body></html>`,
  },
  gemini: {
    url: 'https://gemini.google.com/app',
    // Gemini 啟用 Trusted Types：沒經 policy 的 innerHTML 會丟例外
    csp: "require-trusted-types-for 'script'; trusted-types *",
    html: `<!doctype html><html><head><style>body{margin:0;background:#fff;font:16px sans-serif}.wrap{padding:200px 120px}
      .card{position:relative;border-radius:24px;background:#f0f4f9;padding:12px 16px;border:1px solid #c4c7c5}
      .ql-editor{min-height:48px;outline:none}.ql-editor p{margin:0}</style></head>
      <body><div class="wrap"><div class="card"><rich-textarea><div class="ql-editor" contenteditable="true"><p><br></p></div></rich-textarea>
      <div class="send-button-container"><button class="send-button submit" aria-disabled="true">Send</button></div></div></div>
      <script>window.__sent=[];const ed=document.querySelector('.ql-editor'),b=document.querySelector('.send-button');
      ed.addEventListener('input',()=>{b.setAttribute('aria-disabled',ed.innerText.trim()?'false':'true');});
      b.addEventListener('click',()=>{if(b.getAttribute('aria-disabled')!=='true')__sent.push(ed.innerText);});</script></body></html>`,
  },
  grok: {
    url: 'https://grok.com/',
    // 照 2026-12 實機量到的結構：卡片是 form、單行高 58px 圓角 29px、送出鈕有文字才出現（實機另有一個 aria-hidden 的 textarea，這裡沒放，因為填空測試會數 textarea）
    html: `<!doctype html><html><head><style>body{margin:0;background:rgb(249,248,246);font:16px sans-serif}.wrap{padding:200px 120px}
      .card{position:relative;box-sizing:border-box;min-height:58px;border-radius:29px;background:#fff;padding:12px 16px;border:1px solid rgba(0,0,0,.08);overflow:clip;display:flex;align-items:center;isolation:isolate;overflow-clip-margin:24px}
      .card::before{content:"";position:absolute;inset:-1px;z-index:-1;border-radius:29px;box-shadow:0 2px 6px rgba(60,40,10,.03),0 8px 12px rgba(60,40,10,.03);transition:opacity .2s}
      .ProseMirror{flex:1;outline:none;line-height:24px}.ProseMirror p{margin:0}</style></head>
      <body><div class="wrap"><form class="card"><div class="tiptap ProseMirror" contenteditable="true" data-query-bar-editor="true" role="textbox"><p><br></p></div>
      <span id="slot"><button type="button" aria-label="語音模式">v</button></span></form></div>
      <script>window.__sent=[];const ed=document.querySelector('[data-query-bar-editor]'),slot=document.getElementById('slot');
      ed.addEventListener('input',()=>{slot.innerHTML=ed.innerText.trim()?'<button type="submit" data-testid="chat-submit">s</button>':'<button type="button">v</button>';});
      document.querySelector('form').addEventListener('submit',(e)=>{e.preventDefault();__sent.push(ed.innerText);});</script></body></html>`,
  },
};

// 標頭的啟動範圍：雲端是直接注入腳本，測不到 @match，所以另外比對
function headerCheck() {
  const pats = [...SCRIPT.matchAll(/^\/\/ @match\s+(\S+)/gm)].map((m) => new RegExp('^' + m[1].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/^\*:/, 'https?:').replace(/\*/g, '.*') + '$'));
  const hit = (u) => pats.some((r) => r.test(u));
  for (const u of ['https://grok.com/', 'https://grok.com/c/abc', 'https://claude.ai/new', 'https://chatgpt.com/', 'https://gemini.google.com/app']) check(`[標頭] 啟動 ${u}`, hit(u));
  for (const u of ['https://x.com/i/grok', 'https://notgrok.com/', 'https://grok.com.evil.test/']) check(`[標頭] 不啟動 ${u}`, !hit(u));
}

// Gemini 2026-12 新版：用真的 Lexical 編輯器，才驗得到換行與選取同步
const LEXICAL = !SITES.includes('gemininew') ? '' : require('esbuild').buildSync({
  stdin: { resolveDir: path.join(__dirname, '..'), contents: `
    import { createEditor, $getRoot, INSERT_LINE_BREAK_COMMAND, INSERT_PARAGRAPH_COMMAND, COMMAND_PRIORITY_HIGH } from 'lexical'; import { registerRichText } from '@lexical/rich-text';
    const ed = document.querySelector('[data-test-id=prompt-input]'), card = document.querySelector('.card'), slot = document.getElementById('slot');
    const editor = createEditor({ onError: (e) => console.error(String(e)) }); editor.setRootElement(ed); registerRichText(editor);
    // 實機的 Gemini 會把軟換行變成新段落
    editor.registerCommand(INSERT_LINE_BREAK_COMMAND, () => editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined), COMMAND_PRIORITY_HIGH);
    window.__sent = []; window.__text = () => editor.getEditorState().read(() => $getRoot().getChildren().map((n) => n.getTextContent()));
    editor.registerUpdateListener(() => { const t = __text();
      card.style.borderRadius = t.length > 1 ? '32px' : '9999px';
      slot.replaceChildren(); if (t.join('').trim()) { const b = document.createElement('button'); b.type = 'submit'; b.dataset.testId = 'send-button'; b.textContent = 's'; slot.append(b); } });
    document.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); __sent.push(__text().join('\\n')); });` },
  bundle: true, write: false, format: 'iife', minify: true, define: { 'process.env.NODE_ENV': '"production"' } }).outputFiles[0].text.replace(/<\/script/g, '<\\/script');
PAGES.gemininew = {
  url: 'https://gemini.google.com/app', csp: "require-trusted-types-for 'script'; trusted-types *",
  html: `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:rgb(250,249,249);font:16px sans-serif}.wrap{padding:200px 120px}
    .card{position:relative;box-sizing:border-box;min-height:64px;border-radius:9999px;background:#fff;padding:12px 16px;box-shadow:rgba(0,0,0,.04) 0 0 20px;display:flex;align-items:center}
    [data-test-id=prompt-input]{flex:1;outline:none;line-height:24px}[data-test-id=prompt-input] p{margin:0}</style></head>
    <body><div class="wrap"><form><div class="card"><div contenteditable="true" role="textbox" data-test-id="prompt-input"></div><span id="slot"></span></div></form></div><script>${LEXICAL}</script></body></html>`,
};

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup(browser, site, store, locale) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 }, locale: locale || 'zh-TW', deviceScaleFactor: 2, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const P = PAGES[site];
  await page.route('**/*', (route) => route.fulfill({
    status: 200, contentType: 'text/html; charset=utf-8',
    headers: P.csp ? { 'content-security-policy': P.csp } : {}, body: P.html,
  }));
  await page.goto(P.url);
  // 先放資料，再注入腳本（模擬 document-end）；用 eval 不經 innerHTML，避開頁面自己的 Trusted Types
  await page.evaluate(([shim, st]) => { (0, eval)(shim); window.__store = st; }, [SHIM, store || {}]);
  await page.evaluate((src) => { (0, eval)(src); }, SCRIPT);
  await sleep(1300); // 讓每秒一次的顏色重讀至少跑一輪
  return { ctx, page, errors };
}

const cardBox = (page) => page.evaluate(() => {
  const c = document.querySelector('.card'); const r = c.getBoundingClientRect();
  const a = getComputedStyle(c, '::after'), b = getComputedStyle(c, '::before');
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, cls: c.className,
    afterW: a.width, afterL: a.left, afterT: a.top, afterBg: a.backgroundColor, afterRadius: a.borderRadius,
    beforeW: b.width, beforeBg: b.backgroundColor, beforeBorder: b.borderRightColor + ' ' + b.borderRightWidth };
});
const menuState = (page) => page.evaluate(() => {
  const all = [...document.querySelectorAll('[id^=pp-],[class*=pp-]')].filter((e) => getComputedStyle(e).position === 'fixed' && e.offsetParent !== null || (getComputedStyle(e).position === 'fixed' && getComputedStyle(e).display !== 'none'));
  const m = all.find((e) => /prompt|管理|Manage|還沒有|No prompts/i.test(e.innerText) && e.getBoundingClientRect().width >= 300 && e.getBoundingClientRect().width <= 340);
  if (!m) return null;
  const r = m.getBoundingClientRect();
  return { left: r.left, top: r.top, bottom: r.bottom, width: r.width, text: m.innerText };
});

const SAMPLE = {
  'pp.tags': [{ id: 't1', name: 'work', bg: '#ff0000', fg: '#ffffff' }, { id: 't2', name: 'code', bg: '#0000ff', fg: '#ffffff' }],
  'pp.prompts': [
    { id: 'a', title: 'Plain', text: 'line one\n\nline three', fill: false, autoSend: false, tagIds: ['t1'] },
    { id: 'b', title: 'Fill me', text: 'Hi [name::Bob](who) and [name], topic [topic]', fill: true, autoSend: true, tagIds: ['t1', 't2'] },
    { id: 'c', title: 'Raw brackets', text: 'keep [this]', fill: false, autoSend: false, tagIds: [] },
  ],
};

async function runSite(engineName, browser, site) {
  const tag = `[${engineName}/${site}]`;
  // ── 1. 空資料：把手外觀與清單空狀態
  let { ctx, page, errors } = await setup(browser, site, { 'pp.prompts': [], 'pp.tags': [] });
  const before = { right: 1100 - 120 };
  const cb = await cardBox(page);
  const radius = site === 'claude' ? 16 : site === 'chatgpt' ? 28 : site === 'grok' ? 29 : site === 'gemininew' ? 32 : 24;
  const W = radius * 2;
  check(`${tag} 卡片加上 pp- class`, /\bpp-/.test(cb.cls), cb.cls);
  check(`${tag} 卡片右緣不動`, Math.abs(cb.right - before.right) < 1.5, { now: cb.right, before: before.right });
  check(`${tag} 卡片左緣不動（不往外撐大）`, Math.abs(cb.left - 120) < 1.5, { now: cb.left, before: 120 });
  check(`${tag} 卡片寬度不變`, Math.abs((cb.right - cb.left) - (1100 - 240)) < 1.5, { width: cb.right - cb.left, expected: 1100 - 240 });
  const { inputLeft, bl } = await page.evaluate(() => ({
    inputLeft: document.querySelector('[contenteditable="true"]').getBoundingClientRect().left,
    bl: parseFloat(getComputedStyle(document.querySelector('.card')).borderLeftWidth) || 0 }));
  check(`${tag} 輸入內容往右讓出 2R=${W}px`, Math.abs(inputLeft - (120 + bl + 16 + W)) < 1.5, { inputLeft, expected: 120 + bl + 16 + W });
  check(`${tag} 燈條寬 6px`, cb.afterW === '6px', cb.afterW);
  check(`${tag} 燈條 left=R-3`, Math.abs(parseFloat(cb.afterL) - (radius - 3)) < 0.6, cb.afterL);
  // Grok 單行只有 58px 高（內距框 56px）：燈條改為置中、最短 24px → top=(56-24)/2
  const pillTop = site === 'grok' ? 16 : site === 'gemininew' ? 20 : radius - 3;
  check(`${tag} 燈條 top=${pillTop}`, Math.abs(parseFloat(cb.afterT) - pillTop) < 0.6, cb.afterT);
  if (site === 'grok') {
    const bf = await page.evaluate(() => { const c = document.querySelector('.card'), s = getComputedStyle(c, '::before'); return { tr: s.borderTopRightRadius, br: s.borderBottomRightRadius, tl: s.borderTopLeftRadius, sh: s.boxShadow, card: getComputedStyle(c).boxShadow }; });
    check(`${tag} 網站自己的 ::before 不影響把手（右側直角、無陰影）`, bf.tr === '0px' && bf.br === '0px' && bf.tl === '29px' && bf.sh === 'none', bf);
    check(`${tag} 網站原本的陰影仍在`, /12px/.test(bf.card), bf.card);
    const pill = await page.evaluate(async () => {
      const c = document.querySelector('.card'); const g = () => { const s = getComputedStyle(c, '::after'); return [parseFloat(s.top), parseFloat(s.height)]; };
      const one = g(); c.style.height = '156px'; await new Promise((r) => setTimeout(r, 50)); const many = g(); c.style.height = ''; return { one, many };
    });
    check(`${tag} 燈條單行 24px、多行恢復對齊圓心`, Math.abs(pill.one[1] - 24) < 0.6 && Math.abs(pill.many[0] - 26) < 0.6, pill);
  }
  check(`${tag} 區塊寬=2R+分隔線`, Math.abs(parseFloat(cb.beforeW) - W) <= 2.01, cb.beforeW);
  if (site === 'claude') {
    check(`${tag} 區塊底色=頁面底色`, cb.beforeBg === 'rgb(250, 249, 245)', cb.beforeBg);
    // 分隔線鎖定：hover 卡片後外框變深，分隔線不能跟著變
    const sep0 = cb.beforeBorder;
    await page.mouse.move(600, cb.top + 20); await sleep(1500);
    const sep1 = (await cardBox(page)).beforeBorder;
    check(`${tag} 分隔線在卡片 hover 時不變`, sep0 === sep1, { sep0, sep1 });
    await page.mouse.move(5, 5); await sleep(400);
  }
  // 滑入把手 → 250ms 後開清單（先確認 150ms 時還沒開）
  const bx = cb.left + radius, by = (cb.top + cb.bottom) / 2;
  await page.mouse.move(bx, by); await sleep(120);
  const early = await menuState(page);
  check(`${tag} 250ms 內尚未開清單`, !early);
  await sleep(350);
  let m = await menuState(page);
  check(`${tag} 滑過把手開清單`, !!m);
  if (m) {
    check(`${tag} 清單寬 320`, Math.abs(m.width - 320) < 1, m.width);
    check(`${tag} 清單在把手右側 (卡片左+W+4)`, Math.abs(m.left - (cb.left + W + 4)) < 1.5, { left: m.left, expected: cb.left + W + 4 });
    check(`${tag} 空狀態文字`, /還沒有提示詞/.test(m.text), m.text);
    const ACTIVE = { claude: 'rgb(217, 119, 87)', chatgpt: 'rgb(58, 131, 247)', gemini: 'rgb(0, 0, 0)', gemininew: 'rgb(0, 0, 0)', grok: 'rgb(16, 132, 254)' }[site];
    check(`${tag} 燈條變該站主色`, (await cardBox(page)).afterBg === ACTIVE, (await cardBox(page)).afterBg);
    if (SHOT_DIR && site === 'claude') await page.screenshot({ path: path.join(SHOT_DIR, `${engineName}_${site}_open_empty.png`), clip: { x: cb.left - 10, y: cb.top - 20, width: 420, height: 200 } });
  }
  // Esc 關閉
  await page.keyboard.press('Escape'); await sleep(100);
  check(`${tag} Esc 關閉`, !(await menuState(page)));
  // 編輯頁：沒有標籤時提示先建立；「新增標籤」建完回來，新標籤出現、已輸入內容不遺失
  const tagFlow = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const btn = (re) => [...document.querySelectorAll('#pp-root button')].filter((x) => x.offsetParent).reverse().find((x) => re.test(x.innerText.trim()));
    __menu.find(([n]) => /管理|Manage/.test(n))[1](); await wait(80);
    btn(/^(新增|Add)$/).click(); await wait(80);
    const ed = [...document.querySelectorAll('#pp-root .pp-dialog')].pop();
    const hint = /還沒有標籤/.test(ed.innerText);
    ed.querySelector('input[type=text]').value = 'keep me';
    btn(/^新增標籤$/).click(); await wait(80);
    const tm = [...document.querySelectorAll('#pp-root .pp-dialog')].pop();
    const noHelpInTagPage = !tm.querySelector('.pp-link');
    const inp = [...tm.querySelectorAll('input[type=text]')].pop(); inp.value = 'NewTag';
    [...tm.querySelectorAll('button')].find((b) => /^(新增|Add)$/.test(b.innerText.trim())).click(); await wait(50);
    [...tm.querySelectorAll('button')].find((b) => /^(關閉|Close)$/.test(b.innerText.trim())).click(); await wait(80);
    const after = ed.innerText;
    const res = { hint, noHelpInTagPage, tagShown: /NewTag/.test(after) && !!ed.querySelector('.pp-taglist input[type=checkbox]'), kept: ed.querySelector('input[type=text]').value, editorHelp: ed.querySelectorAll('.pp-link').length };
    // 用介面上的按鈕依序關掉（直接移除 DOM 會讓腳本以為管理視窗還開著）
    for (let i = 0; i < 4 && document.querySelector('#pp-root .pp-overlay'); i++) {
      const top = [...document.querySelectorAll('#pp-root .pp-dialog')].pop();
      [...top.querySelectorAll('.pp-dialog-foot button')].find((b) => /^(取消|關閉|Cancel|Close)$/.test(b.innerText.trim())).click();
      await wait(50);
    }
    return res;
  });
  check(`${tag} 編輯頁無標籤時提示先建立`, tagFlow.hint);
  check(`${tag} 標籤管理頁沒有詳細說明`, tagFlow.noHelpInTagPage);
  check(`${tag} 編輯頁新增標籤後直接出現且內容保留`, tagFlow.tagShown && tagFlow.kept === 'keep me', tagFlow);
  check(`${tag} 編輯頁有 2 個詳細說明（標籤沒有）`, tagFlow.editorHelp === 2, tagFlow.editorHelp);
  // 對話框蓋在把手上時，對話框裡的點擊不能被把手攔走（v1.2.1 修正）
  const sw = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    __menu.find(([n]) => /管理|Manage/.test(n))[1](); await wait(80);
    [...document.querySelectorAll('#pp-root button')].filter((x) => x.offsetParent).reverse().find((x) => /^(新增|Add)$/.test(x.innerText.trim())).click(); await wait(80);
    const lab = [...document.querySelectorAll('#pp-root label.pp-check')].filter((x) => x.offsetParent)[0];
    const r = lab.getBoundingClientRect();
    // 把卡片移到讓把手正好落在這個勾選框上
    const card = document.querySelector('.card');
    const c = card.getBoundingClientRect();
    card.style.transform = `translate(${r.left + 4 - c.left - (parseFloat(getComputedStyle(card).getPropertyValue('--pp-w')) || 0) / 2}px, ${r.top + r.height / 2 - (c.top + c.height / 2)}px)`;
    await wait(80);
    return { x: r.left + 6, y: r.top + r.height / 2, cb: lab.querySelector('input').checked };
  });
  const zoneHit = await page.evaluate(([x, y]) => { const c = document.querySelector('.card').getBoundingClientRect(); return x >= c.left - 5 && x <= c.left + 40 && y >= c.top && y <= c.bottom; }, [sw.x, sw.y]);
  await page.mouse.click(sw.x, sw.y); await sleep(400);
  const sw2 = await page.evaluate(() => ({ cb: [...document.querySelectorAll('#pp-root label.pp-check input')].filter((x) => x.offsetParent)[0].checked, popup: !!document.querySelector('#pp-root .pp-popup') && getComputedStyle(document.querySelector('#pp-root .pp-popup')).display !== 'none' }));
  check(`${tag} （前提）把手確實在勾選框位置`, zoneHit);
  check(`${tag} 對話框蓋住把手時勾選框照常切換、清單不開`, sw2.cb !== sw.cb && !sw2.popup, { before: sw.cb, after: sw2 });
  await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // 用介面上的按鈕依序關掉（直接移除 DOM 會讓腳本以為管理視窗還開著）
    for (let i = 0; i < 4 && document.querySelector('#pp-root .pp-overlay'); i++) {
      const top = [...document.querySelectorAll('#pp-root .pp-dialog')].pop();
      [...top.querySelectorAll('.pp-dialog-foot button')].find((b) => /^(取消|關閉|Cancel|Close)$/.test(b.innerText.trim())).click();
      await wait(50);
    }
    document.querySelector('.card').style.transform = '';
  });
  await sleep(100);
  check(`${tag} 無頁面錯誤（空資料）`, errors.length === 0, errors.slice(0, 3));
  await ctx.close();

  // ── 2. 有資料
  ({ ctx, page, errors } = await setup(browser, site, JSON.parse(JSON.stringify(SAMPLE))));
  const c2 = await cardBox(page);
  const hx = c2.left + radius, hy = (c2.top + c2.bottom) / 2;
  if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, `${engineName}_${site}_idle.png`), clip: { x: c2.left - 10, y: c2.top - 10, width: 200, height: c2.bottom - c2.top + 20 } });
  await page.mouse.move(hx, hy); await sleep(450);
  m = await menuState(page);
  check(`${tag} 清單列出 3 筆`, m && /Plain/.test(m.text) && /Fill me/.test(m.text) && /Raw brackets/.test(m.text), m && m.text);
  check(`${tag} 填空標記`, m && /填空/.test(m.text));
  // 競態：一步從把手跨進清單
  if (m) {
    await page.mouse.move(m.left + 100, Math.min(m.bottom - 30, hy)); await sleep(700);
    check(`${tag} 一步跨進清單不被關閉`, !!(await menuState(page)));
    if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, `${engineName}_${site}_menu.png`), clip: { x: c2.left - 10, y: Math.max(0, m.top - 10), width: 420, height: m.bottom - m.top + 20 } });
  }
  // 標籤篩選 AND：點 work 與 code → 只剩 Fill me
  const chipClick = async (name) => page.evaluate((n) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === n && x.closest('[class*=pp-],[id^=pp-]')); if (b) { b.click(); return true; } return false;
  }, name);
  const okW = await chipClick('work'); await sleep(150);
  m = await menuState(page);
  check(`${tag} 篩選 work → 2 筆`, okW && m && /Plain/.test(m.text) && /Fill me/.test(m.text) && !/Raw brackets/.test(m.text), m && m.text);
  await chipClick('code'); await sleep(150);
  m = await menuState(page);
  check(`${tag} 篩選 work+code (AND) → 1 筆`, m && !/Plain/.test(m.text) && /Fill me/.test(m.text), m && m.text);
  await chipClick('code'); await chipClick('work'); await sleep(150);
  // 點 Plain → 插入多行
  await page.evaluate(() => { const it = [...document.querySelectorAll('[class*=pp-] *')].find((e) => e.children.length <= 3 && /^Plain/.test(e.innerText.trim()) && e.getBoundingClientRect().height > 20); it && it.click(); });
  await sleep(300);
  const ins = await page.evaluate(() => { const ed = document.querySelector('[contenteditable=true]'); return { text: ed.innerText, ps: ed.querySelectorAll('p').length }; });
  check(`${tag} 插入文字`, /line one/.test(ins.text) && /line three/.test(ins.text), ins);
  if (site === 'gemininew') {
    const tx = await page.evaluate(() => __text());
    check(`${tag} Lexical 內部：換行與空行保留`, JSON.stringify(tx) === '["line one","","line three"]', tx);
    check(`${tag} 填入多行時沒有誤送出`, (await page.evaluate(() => __sent.length)) === 0);
    await sleep(1100);
    const w2 = await page.evaluate(() => getComputedStyle(document.querySelector('.card')).getPropertyValue('--pp-w'));
    check(`${tag} 變多行後把手寬度不變`, w2 === '64px', w2);
  }
  if (SHOT_DIR && /grok|gemininew/.test(site)) await page.screenshot({ path: path.join(SHOT_DIR, `${engineName}_${site}_text.png`) });
  if (site === 'claude') check(`${tag} Claude 多行成獨立段落（≥3 段）`, ins.ps >= 3, ins);
  // 填空 + 自動送出
  await page.mouse.move(5, 5); await sleep(500);
  await page.mouse.move(hx, hy); await sleep(450);
  await page.evaluate(() => { const it = [...document.querySelectorAll('[class*=pp-] *')].find((e) => e.children.length <= 3 && /^Fill me/.test(e.innerText.trim()) && e.getBoundingClientRect().height > 20); it && it.click(); });
  await sleep(300);
  const dlg = await page.evaluate(() => { const ta = [...document.querySelectorAll('textarea')]; return { n: ta.length, vals: ta.map((t) => t.value), text: document.body.innerText.includes('填空') }; });
  check(`${tag} 填空對話框：同名只問一次 → 2 欄`, dlg.n === 2 && dlg.text, dlg);
  check(`${tag} 預設值預填`, dlg.vals[0] === 'Bob', dlg.vals);
  await page.evaluate(() => { const ta = [...document.querySelectorAll('textarea')]; ta[1].value = 'AI'; ta[1].dispatchEvent(new Event('input', { bubbles: true })); });
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  await sleep(800);
  const sent = await page.evaluate(() => window.__sent);
  check(`${tag} 自動送出且欄位已替換`, sent.length === 1 && /Hi Bob and Bob, topic AI/.test(sent[0]) && !/\(who\)/.test(sent[0]), sent);
  // 管理：用選單指令開啟、新增一筆
  await page.evaluate(() => { const c = __menu.find(([n]) => /管理|Manage/.test(n)); c && c[1](); });
  await sleep(200);
  check(`${tag} 管理視窗開啟`, await page.evaluate(() => /管理提示詞|Manage/.test(document.body.innerText)));
  if (SHOT_DIR && site === 'claude') await page.screenshot({ path: path.join(SHOT_DIR, `${engineName}_${site}_manager.png`) });
  // 03 第⑪條：所有可見文字 ≥ 16px；30 第⑲條：所有按鈕同一高度
  const sizes = await page.evaluate(() => {
    const els = [...document.querySelectorAll('#pp-root *')].filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    const small = els.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.className + ':' + getComputedStyle(e).fontSize);
    const hs = [...new Set([...document.querySelectorAll('#pp-root .pp-btn')].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().height)))];
    return { small, hs };
  });
  check(`${tag} 管理視窗文字皆 ≥16px`, sizes.small.length === 0, sizes.small.slice(0, 5));
  check(`${tag} 管理視窗按鈕同高`, sizes.hs.length === 1 && sizes.hs[0] === 36, sizes.hs);
  const before3 = await page.evaluate(() => __store['pp.prompts'].length);
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^(新增|New|Add)$/.test(x.innerText.trim())); b.click(); });
  await sleep(200);
  if (SHOT_DIR && site === 'claude') await page.screenshot({ path: path.join(SHOT_DIR, `${engineName}_${site}_edit.png`) });
  // 編輯頁三個「詳細說明」連結都能開說明視窗，且不會切換勾選框
  const helpRes = await page.evaluate(async () => {
    const out = [];
    const links = [...document.querySelectorAll('#pp-root .pp-link')].filter((x) => x.offsetParent);
    const cbs0 = [...document.querySelectorAll('#pp-root input[type=checkbox]')].map((c) => c.checked).join();
    for (const l of links) {
      l.click(); await new Promise((r) => setTimeout(r, 80));
      const dlgs = [...document.querySelectorAll('#pp-root .pp-dialog')];
      const top = dlgs[dlgs.length - 1];
      out.push({ title: top.querySelector('.pp-dialog-head').innerText, hasCode: !!top.querySelector('.pp-code') });
      [...top.querySelectorAll('button')].find((b) => /關閉|Close/.test(b.innerText)).click();
      await new Promise((r) => setTimeout(r, 50));
    }
    const cbs1 = [...document.querySelectorAll('#pp-root input[type=checkbox]')].map((c) => c.checked).join();
    return { out, same: cbs0 === cbs1 };
  });
  check(`${tag} 編輯頁 2 個詳細說明（填空、自動送出）都能開、含範例`, helpRes.out.length === 2 && helpRes.out.every((x) => x.hasCode), helpRes.out);
  check(`${tag} 點詳細說明不切換勾選`, helpRes.same);
  await page.evaluate(() => {
    const ins = [...document.querySelectorAll('input[type=text]')].filter((x) => x.offsetParent); const tas = [...document.querySelectorAll('textarea')].filter((x) => x.offsetParent);
    ins[ins.length - 1].value = 'New one'; tas[tas.length - 1].value = 'body';
    const b = [...document.querySelectorAll('button')].filter((x) => x.offsetParent).find((x) => /^(儲存|Save)$/.test(x.innerText.trim())); b.click();
  });
  await sleep(300);
  const after = await page.evaluate(() => __store['pp.prompts']);
  check(`${tag} 新增後存進 pp.prompts`, after.length === before3 + 1 && after[after.length - 1].title === 'New one' && typeof after[after.length - 1].id === 'string', after[after.length - 1]);
  check(`${tag} 新增提示詞預設勾選使用填空`, after[after.length - 1].fill === true, after[after.length - 1].fill);
  const keys = await page.evaluate(() => Object.keys(__store).sort());
  check(`${tag} 只用 pp.prompts／pp.tags 兩個鍵`, JSON.stringify(keys) === '["pp.prompts","pp.tags"]', keys);
  // 鍵盤事件不冒泡到網站
  const leaked = await page.evaluate(() => { let n = 0; const h = () => n++; document.addEventListener('keydown', h); const ta = [...document.querySelectorAll('input,textarea')].filter((x) => x.offsetParent).pop(); ta && ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); document.removeEventListener('keydown', h); return n; });
  check(`${tag} 對話框鍵盤事件不冒泡`, leaked === 0, leaked);
  check(`${tag} 無頁面錯誤（有資料）`, errors.length === 0, errors.slice(0, 3));
  await ctx.close();

  // ── 2b. 把手不搶別的元素（v1.4.2：在 ChatGPT 按下載連結卻跳出清單）
  ({ ctx, page, errors } = await setup(browser, site, JSON.parse(JSON.stringify(SAMPLE))));
  const c4 = await cardBox(page);
  const lx = c4.left + radius, ly = (c4.top + c4.bottom) / 2;
  await page.evaluate(([x, y]) => {
    window.__dl = 0;
    const a = document.createElement('a'); a.href = '#f'; a.id = 'dl'; a.textContent = 'dl';
    a.style.cssText = `position:fixed;z-index:99;left:${x - 15}px;top:${y - 10}px;width:30px;height:20px`;
    a.addEventListener('click', (e) => { if (!e.defaultPrevented) window.__dl++; e.preventDefault(); });
    document.body.appendChild(a);
  }, [lx, ly]);
  await page.mouse.move(lx, ly); await sleep(500);
  check(`${tag} 滑過蓋在把手上的連結不開清單`, !(await menuState(page)));
  await page.mouse.click(lx, ly); await sleep(150);
  check(`${tag} 蓋在把手上的連結點得到、不開清單`, (await page.evaluate(() => window.__dl)) === 1 && !(await menuState(page)));
  await page.evaluate(() => { document.getElementById('dl').style.top = '0'; document.querySelector('.card').style.display = 'none'; });
  await page.evaluate(() => { window.__dl = 0; document.getElementById('dl').click(); }); await sleep(150);
  check(`${tag} 卡片隱藏時，程式觸發的 (0,0) 點擊不被攔`, (await page.evaluate(() => window.__dl)) === 1 && !(await menuState(page)));
  await page.evaluate(() => { document.getElementById('dl').remove(); document.querySelector('.card').style.display = ''; });
  await page.mouse.move(5, 5); await sleep(400);
  await page.mouse.move(c4.left - 3, ly); await sleep(450);
  check(`${tag} 把手左邊放寬的 4px 仍可開清單`, !!(await menuState(page)));
  if (site === 'chatgpt') {
    // 2026-12 的結構：沒有 #prompt-textarea，且對話內容裡先出現另一個編輯器
    const pick = await page.evaluate(async () => {
      const ed = document.getElementById('prompt-textarea'); ed.removeAttribute('id'); ed.parentElement.setAttribute('data-composer-input', '');
      const b = document.createElement('div'); b.id = 'block'; b.style.borderRadius = '12px';
      b.innerHTML = '<div class="ProseMirror" contenteditable="true">x</div>';
      document.body.prepend(b);
      await new Promise((r) => setTimeout(r, 300));
      return { card: document.querySelector('.card').classList.contains('pp-card'), block: !!document.querySelector('#block.pp-card, #block .pp-card') };
    });
    check(`${tag} 對話內容裡有別的編輯器時，把手仍在聊天輸入框`, pick.card && !pick.block, pick);
  }
  await ctx.close();

  // ── 2c. 回收桶（v1.6.0）、統一的 Enter 圖示、浮起來的按鈕
  ({ ctx, page, errors } = await setup(browser, site, JSON.parse(JSON.stringify(SAMPLE))));
  await page.mouse.move(c4.left + radius, (c4.top + c4.bottom) / 2); await sleep(450);
  const icon = await page.evaluate(() => { const e = document.querySelector('#pp-root .pp-enter'); return e && { tag: e.tagName.toLowerCase(), paths: e.querySelectorAll('path').length, w: e.getBoundingClientRect().width }; });
  check(`${tag} Enter 圖示是 SVG`, icon && icon.tag === 'svg' && icon.paths === 2 && icon.w === 16, icon);
  await page.keyboard.press('Escape');
  await page.evaluate(() => __menu[0][1]()); await sleep(100);
  const top = () => page.locator('#pp-root .pp-dialog').last();
  const rowBtn = (title, name) => top().locator('.pp-mrow', { hasText: title }).getByRole('button', { name, exact: true });
  const st = () => page.evaluate(() => ({ p: __store['pp.prompts'].map((x) => x.id).join(), t: __store['pp.tags'].map((x) => x.id).join(), tags: Object.fromEntries(__store['pp.prompts'].map((x) => [x.id, x.tagIds.join()])), trash: (__store['pp.trash'] || []).map((e) => e.item.id).join(), dlg: document.querySelectorAll('#pp-root .pp-dialog').length }));
  const trashBtn = () => top().locator('.pp-btn-trash');
  const w0 = (await trashBtn().boundingBox()).width;
  await rowBtn('Fill me', '刪除').click();
  let s1 = await st();
  check(`${tag} 刪除提示詞：不跳確認、進回收桶`, s1.p === 'a,c' && s1.trash === 'b' && s1.dlg === 1, s1);
  check(`${tag} 回收桶按鈕顯示數量、寬度不變`, /1/.test(await trashBtn().innerText()) && (await trashBtn().boundingBox()).width === w0, await trashBtn().innerText());
  // 連標籤一起刪：work 同時被清單裡的 a 與回收桶裡的 b 用到
  await top().getByRole('button', { name: '標籤', exact: true }).click();
  await rowBtn('work', '刪除').click();
  s1 = await st();
  check(`${tag} 刪除標籤：不跳確認、提示詞保留但拿掉標籤`, s1.t === 't2' && s1.tags.a === '' && s1.trash === 't1,b' && s1.dlg === 2, s1);
  await top().getByRole('button', { name: '關閉', exact: true }).click();
  await trashBtn().click();
  if (SHOT_DIR) await top().screenshot({ path: path.join(SHOT_DIR, `${engineName}_${site}_trash.png`) });
  // 先還原提示詞、再還原標籤：順序與標籤都要回來
  await rowBtn('Fill me', '還原').click();
  s1 = await st();
  check(`${tag} 還原提示詞回到原本順序`, s1.p === 'a,b,c' && s1.trash === 't1', s1);
  await rowBtn('work', '還原').click();
  s1 = await st();
  check(`${tag} 還原標籤：原順序、貼回用過它的提示詞`, s1.t === 't1,t2' && s1.tags.a === 't1' && s1.tags.b.split(',').sort().join() === 't1,t2' && s1.tags.c === '' && s1.trash === '', s1);
  check(`${tag} 回收桶空的時候全部刪除停用`, await top().getByRole('button', { name: '全部刪除' }).isDisabled() && /回收桶是空的/.test(await top().innerText()));
  await top().getByRole('button', { name: '關閉', exact: true }).click();
  // 反過來：先還原標籤、再還原提示詞，標籤一樣要在
  await rowBtn('Fill me', '刪除').click();
  await top().getByRole('button', { name: '標籤', exact: true }).click();
  await rowBtn('work', '刪除').click();
  await top().getByRole('button', { name: '關閉', exact: true }).click();
  await trashBtn().click();
  await rowBtn('work', '還原').click(); await rowBtn('Fill me', '還原').click();
  s1 = await st();
  check(`${tag} 先還原標籤再還原提示詞，標籤仍在`, s1.p === 'a,b,c' && s1.tags.b.split(',').sort().join() === 't1,t2' && s1.trash === '', s1);
  await top().getByRole('button', { name: '關閉', exact: true }).click();
  // 還原標籤時已有同名的：併進去
  await page.evaluate(() => { __store['pp.trash'] = [{ kind: 'tag', item: { id: 'old', name: 'WORK', bg: '#000000', fg: '#ffffff' }, deletedAt: Date.now(), index: 0, afterId: null, promptIds: ['c'] }]; });
  await trashBtn().click(); await rowBtn('WORK', '還原').click();
  s1 = await st();
  check(`${tag} 還原同名標籤會合併`, s1.t === 't1,t2' && s1.tags.c === 't1' && s1.trash === '', s1);
  await top().getByRole('button', { name: '關閉', exact: true }).click();
  // 單筆永久刪除不確認；全部刪除要確認、取消不刪
  for (const n of ['Plain', 'Fill me', 'Raw brackets']) await rowBtn(n, '刪除').click();
  await trashBtn().click();
  await rowBtn('Plain', '刪除').click();
  s1 = await st();
  check(`${tag} 回收桶單筆刪除：不確認、最近刪的在前`, s1.trash === 'c,b' && s1.dlg === 2, s1);
  await top().getByRole('button', { name: '全部刪除' }).click();
  const order = await top().locator('.pp-dialog-foot button').allInnerTexts();
  check(`${tag} 全部刪除有確認框、取消在最右`, order.join() === '全部刪除,取消', order);
  await top().getByRole('button', { name: '取消' }).click();
  check(`${tag} 取消就不刪`, (await st()).trash === 'c,b');
  await top().getByRole('button', { name: '全部刪除' }).click();
  await top().getByRole('button', { name: '全部刪除' }).click(); await sleep(50);
  s1 = await st();
  check(`${tag} 全部刪除清空回收桶`, s1.trash === '' && s1.dlg === 2, s1);
  const raised = await page.evaluate(() => { const b = [...document.querySelectorAll('#pp-root .pp-btn')].filter((x) => x.offsetParent); return { all: b.every((x) => getComputedStyle(x).boxShadow !== 'none'), inline: b.filter((x) => x.style.background || x.style.backgroundColor).length }; });
  check(`${tag} 按鈕都是浮起來的樣式、沒有 inline 底色`, raised.all && raised.inline === 0, raised);
  check(`${tag} 無頁面錯誤（回收桶）`, errors.length === 0, errors.slice(0, 3));
  await ctx.close();

  // ── 3. 英文介面
  ({ ctx, page, errors } = await setup(browser, site, {}, 'en-US'));
  const c3 = await cardBox(page);
  await page.mouse.move(c3.left + radius, (c3.top + c3.bottom) / 2); await sleep(450);
  m = await menuState(page);
  check(`${tag} 英文介面`, m && !/還沒有/.test(m.text) && /[A-Za-z]/.test(m.text), m && m.text);
  // 第一次安裝（儲存完全沒寫過）放入範例：英文環境英文範例；標籤有的一個、有的兩個、有的沒有
  const seedEn = await page.evaluate(() => ({ p: __store['pp.prompts'], t: __store['pp.tags'] }));
  const tagCounts = seedEn.p.map((x) => x.tagIds.length);
  check(`${tag} 第一次安裝放入英文範例`, seedEn.p.length === 6 && seedEn.t.length === 3 && /Translate/.test(seedEn.p[0].title), seedEn.p.map((x) => x.title));
  check(`${tag} 範例標籤有 0、1、2 個的提示詞`, tagCounts.includes(0) && tagCounts.includes(1) && tagCounts.includes(2), tagCounts);
  check(`${tag} 範例同時示範填空與自動送出`, seedEn.p.some((x) => x.fill) && seedEn.p.some((x) => x.autoSend) && seedEn.p.some((x) => x.fill && x.autoSend));
  check(`${tag} 範例標籤 id 都對得上`, seedEn.p.every((x) => x.tagIds.every((id) => seedEn.t.some((t) => t.id === id))));
  await ctx.close();

  // 中文環境放中文範例；已有空陣列（使用者刪光過）時不再補回
  ({ ctx, page, errors } = await setup(browser, site, {}));
  const seedZh = await page.evaluate(() => __store['pp.prompts'].map((x) => x.title));
  check(`${tag} 第一次安裝放入中文範例`, seedZh.length === 6 && /翻成/.test(seedZh[0]), seedZh);
  await ctx.close();
  ({ ctx, page, errors } = await setup(browser, site, { 'pp.prompts': [], 'pp.tags': [] }));
  check(`${tag} 刪光後不會再放範例`, await page.evaluate(() => __store['pp.prompts'].length === 0 && __store['pp.tags'].length === 0));
  await ctx.close();
}

(async () => {
  if (SHOT_DIR) fs.mkdirSync(SHOT_DIR, { recursive: true });
  headerCheck();
  for (const e of ENGINES) {
    const browser = await PW[e].launch();
    for (const s of SITES) {
      try { await runSite(e, browser, s); } catch (err) { check(`[${e}/${s}] 測試流程例外`, false, String(err).slice(0, 300)); }
    }
    await browser.close();
  }
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} 通過`);
  process.exit(fail.length ? 1 : 0);
})();
