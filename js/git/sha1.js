// SHA-1, so commit IDs are computed exactly the way Git computes them.
const enc = new TextEncoder();
export const bytes = (s) => (typeof s === 'string' ? enc.encode(s) : s);
export function concat(parts) {
  const all = parts.map(bytes), out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}
export function sha1(data) {
  const m = bytes(data), n = ((m.length + 8) >> 6) + 1, w = new Uint32Array(n * 16), t = new Uint32Array(80);
  for (let i = 0; i < m.length; i++) w[i >> 2] |= m[i] << (24 - (i % 4) * 8);
  w[m.length >> 2] |= 0x80 << (24 - (m.length % 4) * 8);
  w[n * 16 - 1] = m.length * 8;
  let [h0, h1, h2, h3, h4] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const rol = (x, k) => (x << k) | (x >>> (32 - k));
  for (let b = 0; b < n * 16; b += 16) {
    for (let i = 0; i < 80; i++) t[i] = i < 16 ? w[b + i] : rol(t[i - 3] ^ t[i - 8] ^ t[i - 14] ^ t[i - 16], 1);
    let [a, x, c, d, e] = [h0, h1, h2, h3, h4];
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? ((x & c) | (~x & d)) + 0x5a827999 : i < 40 ? (x ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((x & c) | (x & d) | (c & d)) + 0x8f1bbcdc : (x ^ c ^ d) + 0xca62c1d6;
      const v = (rol(a, 5) + f + e + t[i]) | 0;
      e = d; d = c; c = rol(x, 30); x = a; a = v;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + x) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
const object = (type, body) => { const b = bytes(body); return sha1(concat([`${type} ${b.length}\0`, b])); };
export const hashBlob = (text) => object('blob', text);

/** Hashes a flat { path: { h, m } } snapshot as nested Git trees. */
export function hashTree(files) {
  const build = (entries) => {
    const here = new Map();
    for (const [path, f] of entries) {
      const i = path.indexOf('/');
      if (i < 0) here.set(path, f);
      else { const d = path.slice(0, i); if (!here.has(d)) here.set(d, []); here.get(d).push([path.slice(i + 1), f]); }
    }
    const rows = [...here].map(([name, v]) => (Array.isArray(v) ? { name, key: name + '/', mode: '40000', h: build(v) } : { name, key: name, mode: v.m, h: v.h }));
    rows.sort((a, b) => (a.key < b.key ? -1 : 1));
    return object('tree', concat(rows.flatMap((r) => [`${r.mode} ${r.name}\0`, Uint8Array.from(r.h.match(/../g), (x) => parseInt(x, 16))])));
  };
  return build(Object.entries(files));
}
export function hashCommit(c) {
  const who = `${c.name} <${c.email}> ${Math.floor(c.at / 1000)} ${c.tz}`, by = `${c.name} <${c.email}> ${Math.floor((c.ct ?? c.at) / 1000)} ${c.tz}`;
  return object('commit', `tree ${c.treeHash}\n${c.parents.map((p) => `parent ${p}\n`).join('')}author ${who}\ncommitter ${by}\n\n${c.msg}\n`);
}
