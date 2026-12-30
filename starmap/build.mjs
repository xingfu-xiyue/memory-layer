// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 星图构建脚本（memory-layer 公开模板版）
// 读 state/data.json（书 / 胶囊 / 链接）+ 可选 layers.json / mood.json / 当天影子日志，
// 组装成页面数据，注入 template.html 的占位符，输出一份可离线打开的星图 HTML。
// 只读输入数据、不改宿主配置。
//
// 运行：node build.mjs
// 默认读同目录的示例状态（data.json / layers.json / mood.json），输出同目录 starmap.html
// 可用环境变量：STARMAP_STATE=<state 目录>  STARMAP_OUT=<输出 html 路径>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE = process.env.STARMAP_STATE
  ? path.resolve(process.env.STARMAP_STATE)
  : HERE;
const OUT = process.env.STARMAP_OUT
  ? path.resolve(process.env.STARMAP_OUT)
  : path.join(HERE, 'starmap.html');
const TPL = path.join(HERE, 'template.html');
const THREE_BUNDLE = path.join(HERE, 'star3d-bundle.js'); // 可选
const PERSONA_PNG = path.join(HERE, 'persona.png');       // 可选
const PERSONA_GLB = path.join(HERE, 'persona.glb');       // 可选
const TRANSPARENT_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function need(file, what) {
  if (!fs.existsSync(file)) throw new Error(`缺少构建依赖：${what}（${file}）`);
  return file;
}

const data = JSON.parse(fs.readFileSync(need(path.join(STATE, 'data.json'), 'data.json'), 'utf8'));
const layersFile = path.join(STATE, 'layers.json');
const layers = fs.existsSync(layersFile) ? JSON.parse(fs.readFileSync(layersFile, 'utf8')) : { items: {} };
const layerItems = layers.items || {};

const REGION_DEFS = [
  { id: 'pact', name: '心·约定', short: '约定', color: '#ffb86c', center: [-1.9, -0.7, -0.1] },
  { id: 'us', name: '心·我们', short: '我们', color: '#ff7aa8', center: [-0.55, -0.95, 0.3] },
  { id: 'me', name: '心·我', short: '我', color: '#c792ea', center: [-2.05, 0.45, 0.35] },
  { id: 'words', name: '心·小话', short: '小话', color: '#fb7185', center: [-1.45, -0.25, 0.7] },
  { id: 'timeline', name: '心·时间', short: '时间', color: '#d8b4fe', center: [-2.2, 0.05, -0.5] },
  { id: 'heart-other', name: '心·其他', short: '心杂', color: '#e879f9', center: [-1.05, 0.1, 0.85] },
  { id: 'craft', name: '手·做法', short: '做法', color: '#4fd1c5', center: [1.0, -0.25, -0.2] },
  { id: 'lab', name: '手·实验室', short: '实验室', color: '#38bdf8', center: [0.35, 0.45, -1.0] },
  { id: 'memory', name: '手·记忆', short: '记忆', color: '#a78bfa', center: [1.4, 0.2, 0.35] },
  { id: 'lang', name: '手·语言', short: '语言', color: '#60a5fa', center: [0.35, 0.95, 0.55] },
  { id: 'hand-other', name: '手·其他', short: '手杂', color: '#93c5fd', center: [0.85, 0.55, 0.05] },
  { id: 'days', name: '房间·日常', short: '日常', color: '#a3e635', center: [-0.35, 1.3, 0.1] },
  { id: 'wardrobe', name: '房间·衣柜', short: '衣柜', color: '#34d399', center: [-1.35, 1.55, -0.45] },
  { id: 'world', name: '屋外·世界', short: '屋外', color: '#facc15', center: [2.0, 0.75, 0.35] },
];

function regionIdOf(shelf) {
  const s = String(shelf || '');
  if (s.startsWith('心/us/pact')) return 'pact';
  if (s.startsWith('心/us/')) return 'us';
  if (s.startsWith('心/me/')) return 'me';
  if (s.startsWith('心/小话')) return 'words';
  if (s.startsWith('心/time/')) return 'timeline';
  if (s.startsWith('心/')) return 'heart-other';
  if (s.startsWith('手/craft')) return 'craft';
  if (s.startsWith('手/lab')) return 'lab';
  if (s.startsWith('手/记忆插件')) return 'memory';
  if (s.startsWith('手/language/')) return 'lang';
  if (s.startsWith('手/')) return 'hand-other';
  if (s.startsWith('房间/wardrobe')) return 'wardrobe';
  if (s.startsWith('房间/')) return 'days';
  return 'world';
}

function rgbOf(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

const regionIndexOf = new Map(REGION_DEFS.map((r, i) => [r.id, i]));
const capsuleById = new Map(data.capsules.map((c) => [c.id, c]));
const bookIndexById = new Map(data.books.map((b, i) => [b.id, i]));

const regionCounts = REGION_DEFS.map(() => 0);
for (const b of data.books) regionCounts[regionIndexOf.get(regionIdOf(b.shelf))] += 1;

const books = [];
const missingLinks = [];
for (const b of data.books) {
  const r = regionIndexOf.get(regionIdOf(b.shelf));
  const topCap = b.top ? capsuleById.get(b.top) : null;
  const topLayer = b.top && layerItems[b.top] ? layerItems[b.top] : null;
  const st = [];
  const seen = new Set();
  for (const id of [b.top, ...(b.stack || [])]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const c = capsuleById.get(id);
    if (!c) continue;
    const item = { w: String(c.what || ''), f: String(c.feel || ''), a: String(c.at || '') };
    if (Array.isArray(c.tags) && c.tags.length) item.g = c.tags.slice(0, 6);
    st.push(item);
  }
  const ls = [];
  for (const l of b.links || []) {
    const to = bookIndexById.get(l.toBookId);
    if (to === undefined) { missingLinks.push(`${b.id} -> ${l.toBookId}`); continue; }
    ls.push({ to, k: String(l.kind || 'related'), y: String(l.why || ''), w: Number(l.weight) || 0 });
  }
  const isOld = (b.stack || []).some((id) => String(id).startsWith('cap-oldlib-'));
  books.push({
    id: b.id,
    t: String(b.title || ''),
    s: String(b.shelf || ''),
    r,
    p: Number(b.proximity) || 3,
    w: topLayer ? Number(topLayer.weight) || 0 : 0,
    u: topLayer ? Number(topLayer.useCount) || Number(topCap?.useCount) || 0 : Number(topCap?.useCount) || 0,
    // 最近一次被热层触及的时间（可选；仅用于诊断视图显示，不影响记忆数据）
    lt: topLayer?.lastTouchedAt ? String(topLayer.lastTouchedAt) : null,
    c: st.length,
    nw: isOld ? 0 : 1,
    st,
    ls,
  });
}

const links = [];
for (let i = 0; i < books.length; i += 1) {
  for (const l of books[i].ls) links.push({ a: i, b: l.to, k: l.k, y: l.y, w: l.w });
}

const births = [];
for (const c of data.capsules) {
  if (String(c.id).startsWith('cap-oldlib-')) continue;
  const bi = bookIndexById.get(c.bookId);
  if (bi !== undefined) births.push({ b: bi });
}

// 当天影子日志（只含 bookId，不含原话）；没有就跳过
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
const traceFile = path.join(STATE, 'logs', `shadow-${today}.jsonl`);
const traces = [];
let traceRecords = 0;
if (fs.existsSync(traceFile)) {
  for (const line of fs.readFileSync(traceFile, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    traceRecords += 1;
    const hits = [];
    for (const h of (rec.new?.hits || [])) {
      const idx = bookIndexById.get(h?.bookId);
      if (idx !== undefined && !hits.includes(idx)) hits.push(idx);
    }
    if (!hits.length) continue;
    traces.push({ at: String(rec.at || ''), hits, n: Number(rec.step) || 0 });
  }
}

const regions = REGION_DEFS.map((d, i) => ({
  name: d.name,
  short: d.short,
  color: d.color,
  rgb: rgbOf(d.color),
  count: regionCounts[i],
  center: d.center,
}));

const linkBooks = new Set(links.flatMap((l) => [l.a, l.b]));

let mood = null;
try {
  const m = JSON.parse(fs.readFileSync(path.join(STATE, 'mood.json'), 'utf8'));
  mood = {
    warmth: Math.round(Number(m.warmth) || 0),
    sweet: Math.round(Number(m.sweet) || 0),
    irritated: Math.round(Number(m.irritated) || 0),
    energy: Math.round(Number(m.energy) || 0),
    updatedAt: Number(m.updatedAt) || 0,
  };
} catch {}

const out = {
  generatedAt: (() => {
    const t = new Date(Date.now() + 8 * 3600 * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return t.getUTCFullYear() + '-' + p(t.getUTCMonth() + 1) + '-' + p(t.getUTCDate()) + ' ' + p(t.getUTCHours()) + ':' + p(t.getUTCMinutes());
  })(),
  mood,
  counts: {
    books: books.length,
    capsules: data.capsules.length,
    links: links.length,
    regions: regions.length,
    linkBooks: linkBooks.size,
    newBooks: books.filter((b) => b.nw === 1).length,
    newCapsules: births.length,
    traceRecords,
    traceEvents: traces.length,
    traceHits: traces.reduce((s, t) => s + t.hits.length, 0),
  },
  regions,
  books,
  links,
  births,
  traces,
};

const tpl = fs.readFileSync(TPL, 'utf8');
if (!tpl.includes('__DATA__')) throw new Error('模板缺 __DATA__ 占位');
const json = JSON.stringify(out).replace(/</g, '\\u003c');
const personaB64 = fs.existsSync(PERSONA_PNG) ? fs.readFileSync(PERSONA_PNG).toString('base64') : TRANSPARENT_PNG;
const threeJs = fs.existsSync(THREE_BUNDLE) ? fs.readFileSync(THREE_BUNDLE, 'utf8') : '';
const modelB64 = fs.existsSync(PERSONA_GLB) ? fs.readFileSync(PERSONA_GLB).toString('base64') : '';
const html = tpl.replace('__DATA__', () => json)
  .replace('__PERSONA__', () => personaB64)
  .replace('__THREE3D__', () => threeJs)
  .replace('__PERSONA_GLB__', () => modelB64);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
console.log('counts', JSON.stringify(out.counts));
console.log('regions', regions.map((r) => `${r.name} ${r.count}`).join(' | '));
console.log('missing links', missingLinks.length, missingLinks.slice(0, 5));
console.log('json bytes', Buffer.byteLength(json, 'utf8'), 'html bytes', Buffer.byteLength(html, 'utf8'));
console.log('md5', md5(OUT));
console.log(OUT);
