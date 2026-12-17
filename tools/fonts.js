// 山行小日子：自己放字型（不在遊戲執行時連 Google）
// 用法：在專案根目錄執行  node tools/fonts.js
//   1. 掃過玩家看得到的字（index.html、css/style.css、js/*.js、server/src/index.js，註解不算）＋ 英數、全形標點、常用符號
//   2. 用 Google Fonts 官方的「只要這些字」網址（css2?family=…&text=…）各下載芫荽（內文）、霞鶩文楷（標題）的小字型檔
//   3. 存到 fonts/（檔名帶內容指紋，字換了檔名才會變），寫出 css/fonts.css（@font-face，字型名字不變，其他地方都不用改）
// 加了新的文字、新的山、新的對話以後重跑一次就好；tools/check.js 會檢查有沒有字沒收進字型檔。
//   node tools/fonts.js --compare   另外量 Google 完整字型有多大（只是報告用，比較慢）
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// 兩個字型：名字要跟 css/style.css 的 --fontB／--fontT 一樣
const FAMILIES = [
  { family: 'Iansui', query: 'Iansui', slug: 'iansui' },
  { family: 'LXGW WenKai TC', query: 'LXGW+WenKai+TC', slug: 'wenkai' },
];
const FONTS_CSS = 'css/fonts.css';
const FONT_DIR = 'fonts';

// 一定要收的字：英數和半形符號、全形標點和全形英數、常用符號（箭頭、三角形、愛心、圈圈數字…）
const BASE_RANGES = [[0x20, 0x7e], [0xa0, 0xbf], [0xd7, 0xd7], [0xf7, 0xf7], [0x2010, 0x2027], [0x2030, 0x203b],
  [0x2190, 0x2199], [0x2460, 0x2473], [0x25a0, 0x25ff], [0x2600, 0x2606], [0x2640, 0x2642], [0x2660, 0x266f],
  [0x3000, 0x3011], [0x3014, 0x301f], [0xff01, 0xff5e]];

// ---- 掃字 ----
// JS：只拿掉註解（字串、樣板字串、正規表示式都照算），所以宣告在程式碼、資料裡的字都會收到
function stripJsComments(src) {
  let out = '', i = 0, prev = '';          // prev：上一個不是空白的字元，用來分辨 / 是除號還是正規表示式
  const tpl = [];                          // 樣板字串 ${ } 的大括號深度
  const n = src.length;
  const regexOk = () => prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(return|typeof|case|do|else|in|of|void|delete|new|yield|await)$/.test(out.trimEnd());
  const readTpl = () => {                  // 從樣板字串內容開始讀，讀到 ` 結束或 ${ 進入程式碼
    while (i < n) {
      const c = src[i];
      if (c === '\\') { out += c + (src[i + 1] || ''); i += 2; continue; }
      if (c === '`') { out += c; i++; prev = '`'; return; }
      if (c === '$' && src[i + 1] === '{') { out += '${'; i += 2; tpl.push(0); prev = '{'; return; }
      out += c; i++;
    }
  };
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; out += ' '; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1); i = j + 1; prev = c; continue;
    }
    if (c === '`') { out += c; i++; readTpl(); continue; }
    if (c === '/' && regexOk()) {
      let j = i + 1, cls = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break;
        j++;
      }
      out += src.slice(i, j + 1); i = j + 1; prev = '/'; continue;
    }
    if (tpl.length && c === '{') tpl[tpl.length - 1]++;
    if (tpl.length && c === '}') {
      if (tpl[tpl.length - 1] === 0) { tpl.pop(); out += c; i++; readTpl(); continue; }
      tpl[tpl.length - 1]--;
    }
    out += c; i++;
    if (!/\s/.test(c)) prev = c;
  }
  return out;
}
// 跳脫字元（♥、\u{1F43E}、&#9829;）也換回真的字
const unescapes = s => [...s.matchAll(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})|&#x([0-9a-fA-F]+);|&#(\d+);/g)]
  .map(m => String.fromCodePoint(m[1] || m[2] || m[3] ? parseInt(m[1] || m[2] || m[3], 16) : +m[4])).join('');

// 玩家看得到的文字來源（一個地方定義，fonts.js 和 check.js 都用這個）
function textSources() {
  const list = [['index.html', read('index.html').replace(/<!--[\s\S]*?-->/g, ' ')],
    ['css/style.css', read('css/style.css').replace(/\/\*[\s\S]*?\*\//g, ' ')]];
  for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).sort()) list.push(['js/' + f, stripJsComments(read('js/' + f))]);
  if (fs.existsSync(path.join(ROOT, 'server/src/index.js'))) list.push(['server/src/index.js', stripJsComments(read('server/src/index.js'))]);   // 伺服器回傳給玩家的訊息
  return list;
}
// 要放進字型檔的字（排序好、不重複的陣列）
function scanChars() {
  const set = new Set();
  for (const [a, b] of BASE_RANGES) for (let c = a; c <= b; c++) set.add(c);
  for (const [, txt] of textSources()) {
    for (const ch of txt + unescapes(txt)) {
      const c = ch.codePointAt(0);
      if (c < 0x20 || (c >= 0x7f && c < 0xa0) || (c >= 0xd800 && c < 0xe000) || c === 0xfeff) continue;   // 控制字元、BOM 不用
      if (c >= 0x1f000 || (c >= 0xfe00 && c <= 0xfe0f) || c === 0x200d) continue;                     // 彩色表情符號一律用系統字（手寫字型沒有）
      set.add(c);
    }
  }
  return [...set].sort((a, b) => a - b).map(c => String.fromCodePoint(c));
}

// ---- 讀現在的 css/fonts.css：每個字型收了哪些字 ----
function parseRange(r) {
  const out = new Set();
  for (const part of r.split(',')) {
    const m = part.trim().match(/^U\+([0-9a-fA-F]+)(?:-([0-9a-fA-F]+))?$/);
    if (!m) continue;
    const a = parseInt(m[1], 16), b = m[2] ? parseInt(m[2], 16) : a;
    for (let c = a; c <= b; c++) out.add(c);
  }
  return out;
}
function coveredChars() {
  const res = {};
  for (const f of FAMILIES) res[f.family] = new Set();
  if (!fs.existsSync(path.join(ROOT, FONTS_CSS))) return res;
  for (const m of read(FONTS_CSS).matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const fam = (m[1].match(/font-family:\s*['"]([^'"]+)['"]/) || [])[1], rg = (m[1].match(/unicode-range:\s*([^;}]+)/) || [])[1];
    if (fam && rg && res[fam]) for (const c of parseRange(rg)) res[fam].add(c);
  }
  return res;
}
// 掃到但字型檔沒收的字：{ 'Iansui': ['字', …], … }
function missingChars() {
  const cov = coveredChars(), chars = scanChars(), out = {};
  for (const f of FAMILIES) out[f.family] = chars.filter(ch => !cov[f.family].has(ch.codePointAt(0)));
  return out;
}
// 連續的字碼合併成範圍：U+4e00-4e05, U+4e10
function toRange(chars) {
  const cs = chars.map(c => c.codePointAt(0)).sort((a, b) => a - b), out = [];
  for (let i = 0; i < cs.length;) {
    let j = i; while (j + 1 < cs.length && cs[j + 1] === cs[j] + 1) j++;
    const h = c => c.toString(16);
    out.push(j > i ? `U+${h(cs[i])}-${h(cs[j])}` : `U+${h(cs[i])}`);
    i = j + 1;
  }
  return out.join(', ');
}

// ---- 下載 ----
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const CSS_API = 'https://fonts.googleapis.com/css2?family=';
const MAX_URL = 6000;   // Google 的「只要這些字」網址大約超過 8000 字元就改回整套切片，所以每次最多送這麼長
async function get(url, bin) {
  for (let t = 0; ; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return bin ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) { if (t >= 2) throw new Error(url.slice(0, 120) + '… 下載失敗：' + e.message); }
  }
}
// 把字分成幾包，每包的網址不超過 MAX_URL
function chunks(fam, chars) {
  const out = [];
  let cur = [], len = CSS_API.length + fam.query.length + 6;
  for (const ch of chars) {
    const l = encodeURIComponent(ch).length;
    if (cur.length && len + l > MAX_URL) { out.push(cur); cur = []; len = CSS_API.length + fam.query.length + 6; }
    cur.push(ch); len += l;
  }
  if (cur.length) out.push(cur);
  return out;
}
async function build() {
  const chars = scanChars();
  fs.mkdirSync(path.join(ROOT, FONT_DIR), { recursive: true });
  const faces = [], keep = new Set(), report = [];
  for (const fam of FAMILIES) {
    const parts = chunks(fam, chars);
    let total = 0;
    const lacks = [];
    for (let k = 0; k < parts.length; k++) {
      const css = await get(CSS_API + fam.query + '&text=' + encodeURIComponent(parts[k].join('')));
      const blocks = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)];
      const src = blocks.length === 1 && (blocks[0][1].match(/url\((https:\/\/fonts\.gstatic\.com\/l\/font\?[^)]+)\)\s*format\('woff2'\)/) || [])[1];
      if (!src) throw new Error(`${fam.family} 第 ${k + 1} 包：Google 沒有回傳「只要這些字」的 woff2（可能網址太長，把 MAX_URL 調小再跑）`);
      const has = parseRange((blocks[0][1].match(/unicode-range:\s*([^;}]+)/) || [, ''])[1]);
      lacks.push(...parts[k].filter(ch => !has.has(ch.codePointAt(0)) && ch !== ' '));
      const buf = await get(src, true);
      if (buf.slice(0, 4).toString('latin1') !== 'wOF2') throw new Error(`${fam.family} 第 ${k + 1} 包下載到的不是 woff2`);
      const name = `${fam.slug}-${k + 1}.${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10)}.woff2`;
      fs.writeFileSync(path.join(ROOT, FONT_DIR, name), buf);
      keep.add(name); total += buf.length;
      // unicode-range 寫「要的字」全部（字型沒有的字瀏覽器會自己換下一個字型），check.js 用這裡判斷有沒有漏字
      faces.push(`@font-face{font-family:'${fam.family}';font-style:normal;font-weight:400;font-display:swap;src:url(../${FONT_DIR}/${name}) format('woff2');unicode-range:${toRange(parts[k])}}`);
      report.push(`  ${name}  ${(buf.length / 1024).toFixed(1)} KB（${parts[k].length} 字）`);
    }
    report.push(`  ${fam.family}：${parts.length} 個檔，共 ${(total / 1024).toFixed(1)} KB` + (lacks.length ? `；字型本身沒有、會用系統字顯示的：${lacks.join('')}` : ''));
  }
  // 舊的字型檔（這次沒用到的）刪掉
  for (const f of fs.readdirSync(path.join(ROOT, FONT_DIR))) if (/\.woff2$/.test(f) && !keep.has(f)) fs.unlinkSync(path.join(ROOT, FONT_DIR, f));
  fs.writeFileSync(path.join(ROOT, FONTS_CSS), '/* 由 tools/fonts.js 產生，不要手改：加了新文字就重跑 node tools/fonts.js */\n' + faces.join('\n') + '\n');
  console.log(`收了 ${chars.length} 個字（含英數、標點、符號）\n` + report.join('\n') + `\n寫好 ${FONTS_CSS}`);
}
// 報告用：Google 完整字型（整套切片）多大、以前瀏覽器實際要下載哪幾片
async function compare() {
  const need = new Set(scanChars().map(c => c.codePointAt(0)));
  for (const fam of FAMILIES) {
    const css = await get(CSS_API + fam.query + '&display=swap');
    let all = 0, used = 0, nAll = 0, nUsed = 0;
    for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const url = (m[1].match(/url\(([^)]+)\)/) || [])[1], rg = parseRange((m[1].match(/unicode-range:\s*([^;}]+)/) || [, 'U+0-10ffff'])[1]);
      const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA } });
      const size = +r.headers.get('content-length') || (await get(url, true)).length;
      all += size; nAll++;
      if ([...rg].some(c => need.has(c))) { used += size; nUsed++; }
    }
    console.log(`${fam.family}：Google 完整字型 ${nAll} 片共 ${(all / 1024).toFixed(0)} KB；遊戲的字會用到其中 ${nUsed} 片共 ${(used / 1024).toFixed(0)} KB`);
  }
}

module.exports = { FAMILIES, FONTS_CSS, FONT_DIR, textSources, scanChars, coveredChars, missingChars, stripJsComments };

if (require.main === module) {
  (process.argv.includes('--compare') ? compare() : build()).catch(e => { console.error('失敗：' + e.message); process.exit(1); });
}
