// 同步測試：假的 GitHub（contents API）＋兩個獨立瀏覽器環境，不連真的網路
// 用法：node tests/sync.js [腳本路徑]；ENGINES= 縮小引擎範圍；--mutants 逐條反證
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const PW = require(process.env.PW_MODULE || '/home/claude/.npm-global/lib/node_modules/playwright');

const FILE = process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(__dirname, '..', 'prompt_popout.user.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');
const ENGINES = (process.env.ENGINES || 'chromium,firefox,webkit').split(',');
const REPO = 'me/data';
const TOKEN = 'github_pat_TESTtoken1234';
const CFG = { repo: REPO, token: TOKEN };
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); if (!ok) console.log(`FAIL ${name}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 700)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 假 GitHub：sha 不對回 409、沒帶 sha 回 422、權杖錯回 401、看不到的 repo 回 404
class FakeGitHub {
  constructor() { this.text = null; this.sha = 0; this.log = []; this.mode = ''; this.isPrivate = true; this.beforePut = null; this.big = false; this.readOnly = false; }
  get data() { return this.text && JSON.parse(this.text); }
  set(data) { this.text = typeof data === 'string' ? data : JSON.stringify(Object.assign({ format: 'prompt-popout-sync', version: 1 }, data)); this.sha++; }
  handle(q) {
    this.log.push(q);
    const reply = (status, body, headers = '') => ({ status, responseText: typeof body === 'string' ? body : JSON.stringify(body), responseHeaders: headers });
    if (this.mode === 'offline') return null;
    if (this.mode === 'rate') return reply(403, { message: 'API rate limit exceeded' }, 'x-ratelimit-remaining: 0\r\n');
    if (this.mode === '500') return reply(502, 'bad');
    if (q.headers.Authorization !== `Bearer ${TOKEN}` && q.headers.Authorization !== 'Bearer github_pat_second') return reply(401, { message: 'Bad credentials' });
    const u = new URL(q.url);
    if (u.pathname === `/repos/${REPO}`) return reply(200, { private: this.isPrivate });
    if (u.pathname !== `/repos/${REPO}/contents/prompt-popout.json`) return reply(404, { message: 'Not Found' });
    if (q.method === 'GET') {
      if (this.text === null) return reply(404, { message: 'This repository is empty.' });
      if (/raw/.test(q.headers.Accept)) return reply(200, this.text);
      const sha = `s${this.sha}`;
      return reply(200, this.big ? { sha, encoding: 'none', content: '' } : { sha, encoding: 'base64', content: Buffer.from(this.text).toString('base64').replace(/(.{60})/g, '$1\n') });
    }
    if (this.readOnly) return reply(403, { message: 'Resource not accessible by personal access token' });
    if (this.beforePut) { const f = this.beforePut; this.beforePut = null; f(); }
    const b = JSON.parse(q.data);
    if (this.text !== null && !b.sha) return reply(422, { message: "Invalid request. \"sha\" wasn't supplied." });
    if (this.text !== null && b.sha !== `s${this.sha}`) return reply(409, { message: 'does not match' });
    this.text = Buffer.from(b.content, 'base64').toString('utf8');
    this.sha++;
    return reply(200, {});
  }
}

const HTML = `<!doctype html><meta charset="utf-8"><style>.card{position:relative;margin:200px;border-radius:16px;box-shadow:0 0 0 1px #ccc;padding:12px}</style>
<div class="card"><div class="ProseMirror" contenteditable="true" data-testid="chat-input"><p><br></p></div></div>`;
const SHIM = `
window.GM_getValue = (k, d) => (k in __store && __store[k] !== undefined ? JSON.parse(JSON.stringify(__store[k])) : d);
window.GM_setValue = (k, v) => { __store[k] = JSON.parse(JSON.stringify(v)); };
window.__menu = []; window.GM_registerMenuCommand = (n, f) => { __menu.push(f); };
window.GM_info = { script: { version: 'TEST' } };
window.GM_xmlhttpRequest = (q) => { __gh({ method: q.method, url: q.url, headers: q.headers, data: q.data }).then((r) => (r ? q.onload(r) : q.onerror({ error: 'offline' }))); };`;

async function openBrowser(browser, gh, store, opts = {}) {
  const ctx = await browser.newContext({ locale: 'zh-TW', viewport: { width: 1200, height: 900 }, colorScheme: opts.dark ? 'dark' : 'light' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  const logs = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => logs.push(m.text()));
  await page.exposeFunction('__gh', async (q) => gh.handle(q));
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
  await page.goto('https://claude.ai/new');
  const load = async (s) => {
    await page.evaluate((v) => { window.__store = v; }, s);
    // 只在測試裡把內部函式露出來
    const src = (opts.source || SOURCE).replace(/  init\(\);\n\}\)\(\);\s*$/, '  window.__pp = { connectSync, stopSync, syncNow, trashPrompt, trashTag, restoreEntry, purge, getTrash, getPrompts, setPrompts, getTags, setTags, markOrder, onTabBack };\n  init();\n})();');
    await page.evaluate(SHIM + '\n' + src);
  };
  await load(JSON.parse(JSON.stringify(store)));
  return {
    page, ctx, errors, logs,
    run: (f, a) => page.evaluate(f, a),
    st: () => page.evaluate(() => JSON.parse(JSON.stringify(__store))),
    sync: () => page.evaluate(() => __pp.syncNow()),
    edit: (id, patch) => page.evaluate(([i, x]) => { __pp.setPrompts(__pp.getPrompts().map((p) => (p.id === i ? Object.assign({}, p, x, { updatedAt: Math.max(Date.now(), (p.updatedAt || 0) + 1) }) : p))); }, [id, patch]),
    trash: (id) => page.evaluate((i) => __pp.trashPrompt(i), id),
    restore: (id) => page.evaluate((i) => __pp.restoreEntry(__pp.getTrash().find((e) => e.item.id === i)), id),
    purge: (id) => page.evaluate((i) => __pp.purge(__pp.getTrash().filter((e) => e.item.id === i)), id),
    reload: async () => { const s = await page.evaluate(() => JSON.parse(JSON.stringify(__store))); await page.goto('https://claude.ai/new'); await load(s); },
  };
}

const P = (id, over) => Object.assign({ id, title: id.toUpperCase(), text: `內容 ${id} 🙂`, fill: false, autoSend: false, tagIds: [] }, over);
const G = (id, name, over) => Object.assign({ id, name, bg: '#7071fc', fg: '#ffffff' }, over);
const ids = (a) => (a || []).map((x) => x.id).join();
const trashIds = (a) => (a || []).map((e) => e.item.id).join();
const core = (s) => JSON.stringify([s['pp.prompts'], s['pp.tags'], s['pp.trash'] || [], s['pp.syncMeta']]);
const base = () => ({ 'pp.prompts': [P('a', { tagIds: ['t'] }), P('b'), P('c')], 'pp.tags': [G('t', '翻譯')], 'pp.sync': CFG });

const CASES = {
  async '沒設定就不連線'(open, gh, ck) {
    const s = base(); delete s['pp.sync'];
    const A = await open(s);
    await A.edit('a', { title: 'x' }); await A.run(() => __pp.onTabBack()); await sleep(3400);
    ck('沒有任何請求', gh.log.length === 0, gh.log.length);
    await A.trash('b'); await A.purge('b');
    ck('沒開同步時永久刪除也留紀錄', Object.keys((await A.st())['pp.syncMeta'].gone).join() === 'b');
  },
  async '上傳、下載、3 秒合併'(open, gh, ck) {
    const A = await open(base()); await A.sync();
    ck('第一次上傳整份，中文與表情符號沒壞', ids(gh.data.prompts) === 'a,b,c' && gh.data.prompts[0].text === '內容 a 🙂', gh.data);
    ck('上傳內容與網址都沒有權杖', !gh.log.some((q) => (q.url + (q.data ? Buffer.from(JSON.parse(q.data).content, 'base64') + q.data : '')).includes('TESTtoken')));
    ck('GET 網址每次不同（避開 60 秒快取）', gh.log.filter((q) => q.method === 'GET').every((q) => /\?t=\d+/.test(q.url)));
    const n = gh.log.filter((q) => q.method === 'PUT').length;
    await A.sync();
    ck('沒有變更就不寫入', gh.log.filter((q) => q.method === 'PUT').length === n);
    await A.edit('a', { title: '改1' }); await sleep(1000); await A.edit('a', { title: '改2' }); await sleep(2400);
    ck('最後一次修改後不到 3 秒還沒上傳', gh.log.filter((q) => q.method === 'PUT').length === n);
    await sleep(1300);
    ck('連續修改只上傳一次', gh.log.filter((q) => q.method === 'PUT').length === n + 1 && gh.data.prompts[0].title === '改2', gh.data.prompts[0]);
    const B = await open({ 'pp.prompts': [], 'pp.tags': [], 'pp.sync': CFG }); await B.sync();
    ck('另一個瀏覽器打開就拿到，內容一致', core(await B.st()) === core(await A.st()), [await A.st(), await B.st()]);
    ck('遠端沒有設定與狀態欄位', !/pp\.sync|okAt/.test(gh.text));
  },
  async '兩邊同時改'(open, gh, ck) {
    const A = await open(base()); await A.sync(); const B = await open(await A.st()); await B.sync();
    await A.edit('a', { title: 'A先改' }); await B.edit('b', { title: 'B改別筆' }); await sleep(5); await B.edit('a', { title: 'B後改' });
    await A.sync(); await B.sync(); await A.sync();
    const [x, y] = [await A.st(), await B.st()];
    ck('同一筆留較晚的、不同筆都留', x['pp.prompts'][0].title === 'B後改' && x['pp.prompts'][1].title === 'B改別筆', x['pp.prompts']);
    ck('兩邊一致', core(x) === core(y), [x, y]);
  },
  async '刪除、還原、永久刪除'(open, gh, ck) {
    const A = await open(base()); await A.sync(); const B = await open(await A.st()); await B.sync();
    await A.trash('a'); await A.sync(); await B.sync();
    let y = await B.st();
    ck('刪除同步到另一邊的回收桶', ids(y['pp.prompts']) === 'b,c' && trashIds(y['pp.trash']) === 'a', y);
    await B.restore('a'); await B.sync(); await A.sync();
    let x = await A.st();
    ck('在另一邊還原，位置也一樣', ids(x['pp.prompts']) === 'a,b,c' && trashIds(x['pp.trash']) === '', x);
    await A.trash('a'); await B.edit('a', { title: '刪了之後又改' }); await A.sync(); await B.sync(); await A.sync();
    ck('一邊刪、另一邊更晚改：留下來', (await A.st())['pp.prompts'].some((p) => p.title === '刪了之後又改') && trashIds((await A.st())['pp.trash']) === '');
    await B.edit('a', { title: '先改' }); await sleep(5); await A.trash('a'); await A.sync(); await B.sync();
    ck('一邊改、另一邊更晚刪：刪除', !(await B.st())['pp.prompts'].some((p) => p.id === 'a') && trashIds((await B.st())['pp.trash']) === 'a');
    await A.purge('a'); await A.sync(); await B.sync(); await A.sync();
    x = await A.st(); y = await B.st();
    ck('永久刪除不會被同步回來', [x, y].every((s) => trashIds(s['pp.trash']) === '' && ids(s['pp.prompts']) === 'b,c'), [x, y]);
    ck('紀錄只有 id 與時間', typeof gh.data.gone.a === 'number' && !/內容 a/.test(gh.text));
  },
  async '同一毫秒刪除再還原'(open, gh, ck) {
    const A = await open(base()); await A.sync(); const B = await open(await A.st());
    const t = await A.run(() => { const now = Date.now(); const real = Date.now; Date.now = () => now; __pp.trashPrompt('b'); const at = __pp.getTrash()[0].deletedAt; __pp.restoreEntry(__pp.getTrash()[0]); Date.now = real; return at; });
    // 另一邊帶著「已刪除」的狀態先上傳
    await B.run((at) => { const b = __pp.getPrompts().find((p) => p.id === 'b'); GM_setValue('pp.prompts', __pp.getPrompts().filter((p) => p.id !== 'b')); GM_setValue('pp.trash', [{ kind: 'prompt', item: b, deletedAt: at, index: 1, afterId: 'a' }]); }, t);
    await B.sync(); await A.sync(); await B.sync();
    ck('還原算比較晚', ids((await B.st())['pp.prompts']).includes('b') && trashIds((await B.st())['pp.trash']) === '', await B.st());
  },
  async '排列順序'(open, gh, ck) {
    const A = await open(base()); await A.sync(); const B = await open(await A.st()); await B.sync();
    await B.run(() => __pp.setPrompts([...__pp.getPrompts(), { id: 'new', title: 'N', text: 'n', tagIds: [], updatedAt: Date.now() }]));
    await A.run(() => __menu[0]());
    await A.page.locator('.pp-mrow', { hasText: 'C' }).getByRole('button', { name: '上移' }).click();
    ck('上移有效', ids((await A.st())['pp.prompts']) === 'a,c,b', ids((await A.st())['pp.prompts']));
    await A.sync(); await B.sync(); await A.sync();
    ck('晚調的順序為準，新的補在後面', ids((await A.st())['pp.prompts']) === 'a,c,b,new' && ids((await B.st())['pp.prompts']) === 'a,c,b,new', [await A.st(), await B.st()]);
    ck('開著的管理視窗跟著更新', await A.page.locator('.pp-mrow').count() === 4);
    // 別的分頁同步後清單換了順序，這一頁的視窗還沒重畫
    await A.run(() => GM_setValue('pp.prompts', GM_getValue('pp.prompts').reverse()));
    await A.page.locator('.pp-mrow', { hasText: 'C' }).getByRole('button', { name: '下移' }).click();
    ck('移動的是點的那一筆，不是那個位置', ids((await A.st())['pp.prompts']) === 'new,b,a,c', ids((await A.st())['pp.prompts']));
  },
  async '標籤'(open, gh, ck) {
    const A = await open(base()); await A.sync(); const B = await open(await A.st()); await B.sync();
    await A.run(() => { __pp.setTags([...__pp.getTags(), { id: 'wa', name: 'Work', bg: '#111111', fg: '#ffffff', updatedAt: Date.now() }]); });
    await A.edit('b', { tagIds: ['wa'] });
    await B.run(() => { __pp.setTags([...__pp.getTags(), { id: 'wb', name: 'work', bg: '#222222', fg: '#ffffff', updatedAt: Date.now() }]); });
    await B.edit('c', { tagIds: ['wb'] });
    await A.sync(); await B.sync(); await A.sync(); await B.sync();
    const [x, y] = [await A.st(), await B.st()];
    ck('兩邊各建同名標籤併成一個', ids(x['pp.tags']) === 't,wa' && core(x) === core(y), [x, y]);
    ck('提示詞改掛留下來的標籤', x['pp.prompts'].filter((p) => p.tagIds.join() === 'wa').length === 2, x['pp.prompts']);
    await A.run(() => __pp.trashTag('wa')); await A.sync(); await B.sync();
    ck('標籤刪除同步', ids((await B.st())['pp.tags']) === 't' && (await B.st())['pp.prompts'].every((p) => !p.tagIds.includes('wa')));
    await B.restore('wa'); await B.sync(); await A.sync();
    ck('標籤還原並貼回', (await A.st())['pp.prompts'].filter((p) => p.tagIds.includes('wa')).length === 2, await A.st());
  },
  async '第一次連上去重'(open, gh, ck) {
    const s = base(); delete s['pp.sync'];
    const A = await open(s);
    ck('連線成功', (await A.run((c) => __pp.connectSync(c.repo, c.token), CFG)) === '');
    const B = await open({ 'pp.prompts': [P('x1', { title: 'A', text: '內容 a 🙂', tagIds: ['t9'] }), P('x2', { title: 'B', text: '內容 b 🙂' }), P('x3', { title: 'C', text: '不一樣' })], 'pp.tags': [G('t9', '翻譯'), G('t8', '只有這邊')] });
    ck('第二個連線成功', (await B.run((c) => __pp.connectSync(c.repo, c.token), CFG)) === '');
    await A.sync();
    const [x, y] = [await A.st(), await B.st()];
    ck('完全相同的只留一筆，不同的都留', ids(y['pp.prompts']) === 'a,b,c,x3', y['pp.prompts']);
    ck('標籤依名稱合併', ids(y['pp.tags']) === 't,t8', y['pp.tags']);
    ck('兩邊一致', core(x) === core(y), [x, y]);
    ck('設定存下來', y['pp.sync'].token === TOKEN && y['pp.syncStatus'].okAt > 0);
  },
  async '寫入撞到別人'(open, gh, ck) {
    const A = await open(base()); await A.sync();
    await A.edit('a', { title: '我的' });
    gh.beforePut = () => { const d = gh.data; d.prompts.push(P('other', { updatedAt: Date.now() })); gh.set(d); };
    await A.sync();
    ck('409 重抓合併，兩邊修改都在', gh.data.prompts[0].title === '我的' && ids(gh.data.prompts) === 'a,b,c,other' && ids((await A.st())['pp.prompts']) === 'a,b,c,other', gh.data);
    ck('狀態正常', (await A.st())['pp.syncStatus'].error === '');
  },
  async '上傳途中又修改'(open, gh, ck) {
    const A = await open(base()); await A.sync();
    await A.edit('a', { title: '一' });
    await A.run(() => { const real = GM_xmlhttpRequest; let n = 0; window.GM_xmlhttpRequest = (q) => { if (q.method === 'PUT' && !n++) { __pp.setPrompts(__pp.getPrompts().map((p) => (p.id === 'b' ? Object.assign({}, p, { title: '途中', updatedAt: Date.now() }) : p))); } real(q); }; return __pp.syncNow(); });
    ck('途中的修改還在本機', (await A.st())['pp.prompts'][1].title === '途中');
    await sleep(3500);
    ck('之後補傳', gh.data.prompts[1].title === '途中');
  },
  async '斷網補傳'(open, gh, ck) {
    const A = await open(base()); await A.sync(); const okAt = (await A.st())['pp.syncStatus'].okAt;
    gh.mode = 'offline'; await A.edit('a', { title: '離線改的' }); await A.sync();
    let s = await A.st();
    ck('記下錯誤、保留上次成功時間、本機沒丟', s['pp.syncStatus'].error === 'network' && s['pp.syncStatus'].okAt === okAt && s['pp.prompts'][0].title === '離線改的', s['pp.syncStatus']);
    gh.mode = ''; await A.run(() => window.dispatchEvent(new Event('online'))); await sleep(400);
    ck('恢復連線後補傳', gh.data.prompts[0].title === '離線改的' && (await A.st())['pp.syncStatus'].error === '');
    gh.mode = 'offline'; await A.edit('a', { title: '再離線' }); await A.sync(); gh.mode = ''; await A.reload(); await sleep(500);
    ck('關掉再打開也會補傳', gh.data.prompts[0].title === '再離線');
  },
  async '要使用者處理的錯誤'(open, gh, ck) {
    const A = await open(Object.assign(base(), { 'pp.sync': { repo: REPO, token: 'github_pat_dead' } })); await A.sync();
    ck('401 記成權杖失效', (await A.st())['pp.syncStatus'].error === 'auth');
    const n = gh.log.length; await A.run(() => __pp.onTabBack()); await sleep(100);
    ck('切回分頁不重打', gh.log.length === n);
    const conn = (r, t) => A.run((c) => __pp.connectSync(c[0], c[1]), [r, t]);
    ck('新權杖也不對就不存', (await conn(REPO, 'nope')) === 'auth' && (await A.st())['pp.sync'].token === 'github_pat_dead');
    ck('換成有效的權杖就恢復並補傳', (await conn(REPO, 'github_pat_second')) === '' && (await A.st())['pp.syncStatus'].error === '' && ids(gh.data && gh.data.prompts) === 'a,b,c', gh.data);
    ck('看不到的 repo', (await conn('me/none', TOKEN)) === 'noRepo');
    gh.isPrivate = false; ck('公開的 repo 擋下', (await conn(REPO, TOKEN)) === 'publicRepo'); gh.isPrivate = true;
    gh.readOnly = true; await A.edit('a', { title: 'z' }); ck('權杖只能讀', (await conn(REPO, TOKEN)) === 'forbidden'); gh.readOnly = false;
    gh.mode = 'rate'; await A.sync(); ck('超過次數限制', (await A.st())['pp.syncStatus'].error === 'rate');
    gh.mode = '500'; await A.sync(); ck('GitHub 故障', (await A.st())['pp.syncStatus'].error === 'server'); gh.mode = '';
    const keep = '{"not":"ours"}'; gh.set(keep); await A.sync();
    ck('看不懂的檔案不覆寫', gh.text === keep && (await A.st())['pp.syncStatus'].error === 'badFile');
    gh.set({ version: 2, prompts: [] }); const t = gh.text; await A.sync();
    ck('新版格式不覆寫', gh.text === t && (await A.st())['pp.syncStatus'].error === 'newerFile');
    ck('log 沒有權杖', !A.logs.some((l) => /github_pat|TESTtoken/.test(l)), A.logs);
  },
  async '大檔與停止同步'(open, gh, ck) {
    const A = await open(base()); await A.sync(); gh.big = true;
    const B = await open({ 'pp.prompts': [], 'pp.tags': [], 'pp.sync': CFG }); await B.sync();
    ck('超過 1 MB 改抓原文', ids((await B.st())['pp.prompts']) === 'a,b,c');
    await B.edit('a', { title: 'k' }); await B.run(() => __pp.stopSync()); const n = gh.log.length; await sleep(3300);
    const s = await B.st();
    ck('停止後不再連線、權杖清掉、提示詞留著', gh.log.length === n && !s['pp.sync'] && ids(s['pp.prompts']) === 'a,b,c');
    // 本機資料讀不到時，不能把遠端清空
    const C = await open({ 'pp.prompts': 'broken', 'pp.tags': null, 'pp.sync': CFG }); await C.sync();
    ck('本機資料壞掉不會清空遠端', ids(gh.data.prompts) === 'a,b,c' && ids((await C.st())['pp.prompts']) === 'a,b,c');
  },
};

// 每個反證只改壞一條，並寫明應該失敗的情境
const MUTANTS = [
  ['永久刪除不留紀錄', '    markGone(entries);\n', '', '刪除、還原、永久刪除'],
  ['本機一律贏', '!r || rec.t > r.t', '!r || true', '兩邊同時改'],
  ['還原時間不保證較晚', "updatedAt: stampAfter(entryTime(entry))", 'updatedAt: Date.now()', '同一毫秒刪除再還原'],
  ['順序不比時間', 'const localFirst = local.orderAt[which] > remote.orderAt[which];', 'const localFirst = false;', '排列順序'],
  ['同名標籤不併', 'return remapIds(merged, alias, new Map());', 'return merged;', '標籤'],
  ['第一次不去重', 'firstTime ? dropDuplicates(localIn, remote) : localIn', 'localIn', '第一次連上去重'],
  ['409 當成錯誤', 'if (res.status === 409 ||', 'if (', '寫入撞到別人'],
  ['不擋看不懂的檔案', "if (!parsed || parsed.format !== SYNC_FORMAT) throw new SyncError('badFile');", '', '要使用者處理的錯誤'],
  ['移動用畫面位置', 'const at = arr.findIndex((x) => x.id === p.id);', 'const at = i;', '排列順序'],
  ['沒設定也連線', 'return c && c.repo && c.token ? c : null;', "return c || { repo: 'me/data', token: 'x' };", '沒設定就不連線'],
];

(async () => {
  if (process.argv.includes('--mutants')) {
    let bad = 0;
    for (const [name, from, to, only] of MUTANTS) {
      if (SOURCE.split(from).length !== 2) { console.log(`反證原文對不上：${name}`); bad++; continue; }
      const f = path.join(require('os').tmpdir(), `pp-mutant-${process.pid}.user.js`);
      fs.writeFileSync(f, SOURCE.replace(from, () => to));
      const out = await new Promise((r) => execFile(process.execPath, [__filename, f], { env: Object.assign({}, process.env, { ENGINES: 'chromium', ONLY: only }) }, (e, so, se) => r(so + se)));
      const hit = /^FAIL /m.test(out) && !/測試中斷/.test(out);
      if (!hit) bad++;
      console.log(`${hit ? '抓到' : '沒抓到'}：${name}${hit ? '　' + /^FAIL (.*?)( [[{"]|$)/m.exec(out)[1] : '\n' + out}`);
    }
    process.exit(bad ? 1 : 0);
  }
  await Promise.all(ENGINES.map(async (engine) => {
    const browser = await PW[engine].launch();
    for (const [name, fn] of Object.entries(CASES)) {
      if (process.env.ONLY && process.env.ONLY !== name) continue;
      const gh = new FakeGitHub();
      const opened = [];
      const ck = (n, ok, d) => check(`[${engine}] ${name}：${n}`, ok, d);
      try {
        await fn(async (s, o) => { const b = await openBrowser(browser, gh, s, o); opened.push(b); return b; }, gh, ck);
        ck('無頁面錯誤', opened.every((b) => !b.errors.length), opened.flatMap((b) => b.errors));
      } catch (e) { ck('測試中斷', false, String(e.stack).slice(0, 500)); }
      for (const b of opened) await b.ctx.close();
    }
    await browser.close();
  }));
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} 通過`);
  process.exit(fail ? 1 : 0);
})();
