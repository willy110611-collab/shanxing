// 從全台 OSM 路網檔（Geofabrik taiwan-*.osm.pbf，只放主人電腦的 參考資料/地形/osm，不進版控）抽出山附近的步道，給 build-route.js 用
// 用法：node art/terrain/osm-extract.js <pbf> <輸出.json> [半徑公里，預設 12]
// 留下：data.js 每座山山頂半徑內的步道線（highway=path|footway|steps|track|pedestrian|service|unclassified|bridleway），
//       （長路線的山半徑加大，見下面 PK），和山頂、登山口、山屋、避難小屋的點。輸出格式跟 overpass 的 out geom 一樣（elements: way 有 geometry、node 有 lat/lon），build-route.js 照舊讀
// 沒用任何套件：pbf 是 protobuf＋zlib，這裡自己解（Node 內建 zlib）。路線：© OpenStreetMap contributors（ODbL）
'use strict';
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const [PBF, OUT, RK] = process.argv.slice(2); if (!PBF || !OUT) { console.error('用法：node osm-extract.js <pbf> <輸出.json> [半徑公里]'); process.exit(1); }
global.window = global; global.SX = {}; require(path.join(__dirname, '../../js/data.js'));
// 半徑：至少 R 公里；多天的長路線登山口離山頂遠，用 data.js 長度的 0.7 倍再加 3 公里
const R = (+RK || 12) * 1000, PK = SX.MOUNTAINS.map(m => [m.lat, m.lon, Math.max(R, (m.dist || 0) * 0.7 + 3000)]);
const near = (lat, lon) => { for (const p of PK) { const dy = (lat - p[0]) * 110950, dx = (lon - p[1]) * 101500; if (dy * dy + dx * dx < p[2] * p[2]) return true; } return false; };
const HW = /^(path|footway|steps|track|pedestrian|service|unclassified|bridleway)$/;

// ── protobuf 小工具 ──
function rd(buf){ let p = 0; const n = buf.length;
  const vint = () => { let r = 0, m = 1, b; do { b = buf[p++]; r += (b & 0x7f) * m; m *= 128; } while (b & 0x80); return r; };
  return { more:() => p < n, key:() => { const k = vint(); return [Math.floor(k / 8), k & 7]; }, vint,
    sint:() => { const v = vint(); return v % 2 ? -(v + 1) / 2 : v / 2; },
    bytes:() => { const l = vint(), s = buf.subarray(p, p + l); p += l; return s; },
    skip:t => { if (t === 0) vint(); else if (t === 1) p += 8; else if (t === 2) { const l = vint(); p += l; } else if (t === 5) p += 4; else throw new Error('wire ' + t); } }; }
const packed = (b, sig) => { const r = rd(b), o = []; while (r.more()) o.push(sig ? r.sint() : r.vint()); return o; };

const fd = fs.openSync(PBF, 'r'), size = fs.fstatSync(fd).size, hb = Buffer.alloc(4);
const NODE = new Map(), TAGN = [], WAYS = []; let pos = 0, nAll = 0, nBlk = 0;
while (pos < size) {
  fs.readSync(fd, hb, 0, 4, pos); const hl = hb.readInt32BE(0); const hbuf = Buffer.alloc(hl); fs.readSync(fd, hbuf, 0, hl, pos + 4);
  let type = '', ds = 0; { const r = rd(hbuf); while (r.more()) { const [f, t] = r.key(); if (f === 1) type = r.bytes().toString(); else if (f === 3) ds = r.vint(); else r.skip(t); } }
  const bb = Buffer.alloc(ds); fs.readSync(fd, bb, 0, ds, pos + 4 + hl); pos += 4 + hl + ds;
  if (type !== 'OSMData') continue;
  let data = null; { const r = rd(bb); while (r.more()) { const [f, t] = r.key(); if (f === 1) data = Buffer.from(r.bytes()); else if (f === 3) data = zlib.inflateSync(r.bytes()); else r.skip(t); } }
  nBlk++;
  // PrimitiveBlock
  let ST = [], groups = [], gran = 100, lato = 0, lono = 0;
  { const r = rd(data); while (r.more()) { const [f, t] = r.key();
    if (f === 1) { const s = rd(r.bytes()); while (s.more()) { const [ff, tt] = s.key(); if (ff === 1) ST.push(s.bytes().toString()); else s.skip(tt); } }
    else if (f === 2) groups.push(r.bytes()); else if (f === 17) gran = r.vint(); else if (f === 19) lato = r.vint(); else if (f === 20) lono = r.vint(); else r.skip(t); } }
  const C = v => 1e-9 * (v * gran);
  for (const g of groups) { const r = rd(g); while (r.more()) { const [f, t] = r.key();
    if (f === 2) {   // DenseNodes
      let ids, lats, lons, kv = []; const d = rd(r.bytes());
      while (d.more()) { const [ff, tt] = d.key(); if (ff === 1) ids = packed(d.bytes(), 1); else if (ff === 8) lats = packed(d.bytes(), 1); else if (ff === 9) lons = packed(d.bytes(), 1); else if (ff === 10) kv = packed(d.bytes()); else d.skip(tt); }
      let id = 0, la = 0, lo = 0, k = 0;
      for (let i = 0; i < ids.length; i++) { id += ids[i]; la += lats[i]; lo += lons[i]; nAll++;
        const lat = 1e-9 * lato + C(la), lon = 1e-9 * lono + C(lo), tags = {};
        while (k < kv.length && kv[k] !== 0) { tags[ST[kv[k]]] = ST[kv[k + 1]]; k += 2; } k++;
        if (!near(lat, lon)) continue;
        NODE.set(id, [lat, lon]);
        if (tags.natural === 'peak' || tags.highway === 'trailhead' || tags.tourism === 'alpine_hut' || tags.amenity === 'shelter' || tags.tourism === 'wilderness_hut') TAGN.push({ type:'node', id, lat:+lat.toFixed(7), lon:+lon.toFixed(7), tags }); }
    } else if (f === 3) {   // Way
      const w = rd(r.bytes()); let id = 0, keys = [], vals = [], refs = [];
      while (w.more()) { const [ff, tt] = w.key(); if (ff === 1) id = w.vint(); else if (ff === 2) keys = packed(w.bytes()); else if (ff === 3) vals = packed(w.bytes()); else if (ff === 8) refs = packed(w.bytes(), 1); else w.skip(tt); }
      const tags = {}; keys.forEach((kk, i) => tags[ST[kk]] = ST[vals[i]]);
      if (!tags.highway || !HW.test(tags.highway)) continue;
      let ref = 0, seg = [];
      const flush = () => { if (seg.length > 1) WAYS.push({ type:'way', id, tags:{ highway:tags.highway, ...(tags.name ? { name:tags.name } : {}), ...(tags.sac_scale ? { sac_scale:tags.sac_scale } : {}) }, geometry:seg }); seg = []; };
      for (const d of refs) { ref += d; const p = NODE.get(ref); if (p) seg.push({ lat:+p[0].toFixed(7), lon:+p[1].toFixed(7) }); else flush(); }
      flush();
    } else if (f === 1) { r.skip(t); } else r.skip(t); } }
  if (nBlk % 500 === 0) process.stderr.write(`區塊 ${nBlk}，${Math.round(pos / size * 100)}%，留下點 ${NODE.size}，步道 ${WAYS.length}\n`);
}
fs.writeFileSync(OUT, JSON.stringify({ src:'© OpenStreetMap contributors (ODbL)，' + path.basename(PBF), radius_km:R / 1000, elements:TAGN.concat(WAYS) }));
console.log(JSON.stringify({ blocks:nBlk, nodesAll:nAll, nodesKept:NODE.size, tagged:TAGN.length, ways:WAYS.length, mb:+(fs.statSync(OUT).size / 1048576).toFixed(1) }));
