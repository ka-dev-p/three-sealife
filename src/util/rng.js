/**
 * 種を固定できる小さな乱数生成器（mulberry32）。0 以上 1 未満を返す。
 * 同じ種なら毎回同じ並びになるので、配置や個体差を再現できる。
 * @param {number} [seed]
 * @returns {() => number}
 */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** a 以上 b 未満の一様乱数。 */
export const range = (r, a, b) => a + (b - a) * r();

/** 重み付きで1つ選ぶ。weights は { 名前: 重み }。 */
export function pickWeighted(r, weights) {
  let total = 0;
  for (const k in weights) total += Math.max(0, weights[k]);
  let x = r() * total;
  for (const k in weights) {
    x -= Math.max(0, weights[k]);
    if (x <= 0) return k;
  }
  return Object.keys(weights)[0];
}
