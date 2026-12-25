// 魚の形。体は輪切りの断面を頭から尾へ並べて作り、ひれは薄い帯で足す。
// 頭が +Z、体長 1（z = +0.5 が口先、-0.5 が尾の付け根）。
//
// 頂点には次の値を持たせ、シェーダーで模様と動きに使う。
// - aFin: 0 = 体、1 = 背・尻・尾びれ、2 = 胸びれ
// - aFinT: ひれの根元が 0、先が 1
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { curve } from '../util/curve.js';

export const FIN_BODY = 0;
export const FIN_MEDIAN = 1;
export const FIN_PECTORAL = 2;

function finAttr(geo, kind, tips = null) {
  const n = geo.attributes.position.count;
  geo.setAttribute('aFin', new THREE.Float32BufferAttribute(new Array(n).fill(kind), 1));
  geo.setAttribute('aFinT', new THREE.Float32BufferAttribute(tips ?? new Array(n).fill(0), 1));
  return geo;
}

function bodyGeometry(shape, detail) {
  const N = Math.round(28 * detail);
  const M = Math.max(8, Math.round(18 * detail));
  const hh = curve(shape.height);
  const hw = curve(shape.width);
  const yc = curve(shape.center ?? [[0, 0], [1, 0]]);
  const pos = [];
  const idx = [];
  pos.push(0, yc(0), 0.5 + 0.01);
  for (let i = 0; i < N; i++) {
    const s = 0.015 + (i / (N - 1)) * 0.985;
    const z = 0.5 - s;
    for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const p = 0.85;
      pos.push(
        hw(s) * Math.sign(c) * Math.pow(Math.abs(c), p),
        yc(s) + hh(s) * Math.sign(sn) * Math.pow(Math.abs(sn), p),
        z,
      );
    }
  }
  const tail = pos.length / 3;
  pos.push(0, yc(1), -0.5);
  for (let j = 0; j < M; j++) idx.push(0, 1 + ((j + 1) % M), 1 + j);
  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < M; j++) {
      const j2 = (j + 1) % M;
      const a = 1 + i * M + j;
      const b = 1 + i * M + j2;
      const c = 1 + (i + 1) * M + j;
      const d = 1 + (i + 1) * M + j2;
      idx.push(a, b, c, b, d, c);
    }
  }
  for (let j = 0; j < M; j++) idx.push(tail, 1 + (N - 1) * M + j, 1 + (N - 1) * M + ((j + 1) % M));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo: finAttr(geo.toNonIndexed(), FIN_BODY), hh, hw, yc };
}

/** ひれ。根元の点列と先の点列のあいだを帯でつなぐ。 */
function strip(base, tip, kind) {
  const rows = 3;
  const pos = [];
  const t = [];
  const at = (i, r) => {
    const k = r / rows;
    return [0, 1, 2].map((c) => base[i][c] + (tip[i][c] - base[i][c]) * k);
  };
  for (let i = 0; i < base.length - 1; i++) {
    for (let r = 0; r < rows; r++) {
      const a = at(i, r);
      const b = at(i + 1, r);
      const c = at(i, r + 1);
      const d = at(i + 1, r + 1);
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
      const k0 = r / rows;
      const k1 = (r + 1) / rows;
      t.push(k0, k1, k0, k0, k1, k1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return finAttr(geo, kind, t);
}

/**
 * 種の shape から、体とひれをまとめた1つのジオメトリを作る。
 * @param {object} shape FISH_SPECIES[種].shape と同じ形
 * @param {{ detail?: number }} [o] 細かさ。1 が標準、0.5 で頂点がおよそ 1/4。
 */
export function createFishGeometry(shape, { detail = 1 } = {}) {
  const { geo: body, hh, hw, yc } = bodyGeometry(shape, detail);
  const parts = [body];
  const K = Math.max(6, Math.round(14 * detail));
  // 尾びれ
  const ph = hh(1) * 0.9;
  const cf = shape.caudal;
  const base = [];
  const tip = [];
  for (let k = 0; k <= K; k++) {
    const v = (k / K) * 2 - 1;
    base.push([0, yc(1) + v * ph, -0.49]);
    const len = cf.length * (1 - cf.fork * (1 - Math.abs(v)) * (1 - Math.abs(v)) + cf.round * (1 - v * v));
    tip.push([0, yc(1) + v * cf.spread, -0.49 - len]);
  }
  parts.push(strip(base, tip, FIN_MEDIAN));
  // 背びれと尻びれ
  for (const [fin, sign] of [[shape.dorsal, 1], [shape.anal, -1]]) {
    if (!fin) continue;
    const fh = curve(fin.height);
    const b = [];
    const t = [];
    for (let k = 0; k <= K; k++) {
      const s = fin.from + (fin.to - fin.from) * (k / K);
      const z = 0.5 - s;
      const y = yc(s) + sign * hh(s) * 0.92;
      b.push([0, y, z]);
      t.push([0, y + sign * fh(k / K), z - (fin.sweep ?? 0.04)]);
    }
    parts.push(strip(b, t, FIN_MEDIAN));
  }
  // 胸びれ（左右）。体から斜め後ろ外へ開く。
  const pf = shape.pectoral;
  for (const side of [-1, 1]) {
    const s0 = pf.at;
    const z0 = 0.5 - s0;
    const y0 = yc(s0) - hh(s0) * 0.15;
    const w = hw(s0);
    const b = [[side * w * 0.85, y0 + pf.size * 0.18, z0], [side * w * 0.85, y0 - pf.size * 0.12, z0 - pf.size * 0.05]];
    const t = [[side * (w + pf.size * 0.7), y0 + pf.size * 0.02, z0 - pf.size * 0.95], [side * (w + pf.size * 0.62), y0 - pf.size * 0.22, z0 - pf.size * 0.75]];
    parts.push(strip(b, t, FIN_PECTORAL));
  }
  const geo = mergeGeometries(parts);
  geo.userData.pectoralSize = pf.size;
  return geo;
}
