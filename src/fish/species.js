// 魚の種の定義。形・模様・泳ぎ方をデータで持つ。

/** 目。黒い瞳と、そのまわりの細い輪。 */
export const EYE_GLSL = /* glsl */ `
float eyeMask(vec3 p, vec2 at, float r) {
  float d = length(vec2(p.z - at.x, p.y - at.y));
  return smoothstep(r, r * 0.85, d) * step(0.001, abs(p.x));
}
vec3 withEye(vec3 col, vec3 p, vec2 at, float r, vec3 ring) {
  float outer = eyeMask(p, at, r);
  float pupil = eyeMask(p, at, r * 0.62);
  float glint = eyeMask(p, at + vec2(0.012, 0.012), r * 0.18);
  col = mix(col, ring, outer);
  col = mix(col, vec3(0.01), pupil);
  return mix(col, vec3(0.9), glint * 0.8);
}
`;

/**
 * 種ごとの形・模様・泳ぎ方。
 * - shape: 体の輪郭（頭から尾への高さと幅）とひれ。体長 1 のときの値。
 * - glsl: 模様。p は体の中の位置（z が前後、y が上下、x が左右）、fin はひれなら 1。
 * - profile: 泳ぎ方（motion/swimmer.js の SwimProfile）。
 * 同じ形で新しい種を足すときは、この形のオブジェクトを FishGroup の species に直接渡せる。
 */
export const FISH_SPECIES = {
  clownfish: {
    // イソギンチャクのそばで、胸びれをぱたぱたさせてとどまり、ときどき小さく飛び出す。
    profile: {
      style: 'labriform', cruise: 0.9, dart: 3.0, hover: 0.06, turnRate: 2.4, sharpTurnRate: 7, beat: 13, accel: 5, drag: 1.6, bank: 0.4,
      weights: { cruise: 0.8, hover: 1.0, dart: 0.22, turn: 0.35 },
      durations: { cruise: [1.5, 5], hover: [1, 3.5], dart: [0.25, 0.6], turn: [0.4, 0.7] },
    },
    shape: {
      height: [[0, 0.02], [0.08, 0.12], [0.3, 0.19], [0.55, 0.17], [0.85, 0.08], [1, 0.07]],
      width: [[0, 0.02], [0.1, 0.08], [0.35, 0.1], [0.7, 0.06], [1, 0.03]],
      center: [[0, -0.02], [0.3, 0], [1, 0]],
      caudal: { length: 0.22, spread: 0.13, fork: 0, round: 0.25 },
      dorsal: { from: 0.22, to: 0.86, height: [[0, 0.06], [0.25, 0.09], [0.45, 0.05], [0.75, 0.1], [1, 0.03]] },
      anal: { from: 0.58, to: 0.88, height: [[0, 0.04], [0.4, 0.09], [1, 0.03]] },
      pectoral: { at: 0.3, size: 0.12 },
    },
    glsl: /* glsl */ `
      vec3 speciesColor(vec3 p, float fin) {
        vec3 orange = vec3(1.0, 0.36, 0.03);
        vec3 col = orange;
        float b1 = abs(p.z - 0.27 - p.y * 0.25) - 0.045;
        float b2 = abs(p.z - 0.0 + p.y * 0.35) - 0.05;
        float b3 = abs(p.z + 0.42) - 0.035;
        float band = min(min(b1, b2), b3);
        col = mix(col, vec3(0.02), smoothstep(0.022, 0.012, band));
        col = mix(col, vec3(0.96), smoothstep(0.004, -0.004, band));
        if (fin > 0.5) {
          // ひれはオレンジで、ふちだけ黒い。
          col = mix(orange, vec3(0.03), smoothstep(0.72, 0.9, vFinT));
        }
        return withEye(col, p, vec2(0.36, 0.035), 0.04, vec3(0.9, 0.5, 0.1));
      }`,
  },
  blueTang: {
    // 胸びれで漕いで、すいすい長く泳ぐ。急ぐときだけ尾を使う。
    profile: {
      style: 'labriform', cruise: 0.9, dart: 3.5, hover: 0.05, turnRate: 1.5, sharpTurnRate: 6, beat: 9, accel: 4, drag: 0.9, bank: 0.6,
      weights: { cruise: 1.2, hover: 0.15, dart: 0.2, turn: 0.2 },
      durations: { cruise: [4, 10], hover: [1, 2.5], dart: [0.4, 0.9], turn: [0.5, 0.9] },
    },
    shape: {
      height: [[0, 0.03], [0.1, 0.17], [0.35, 0.27], [0.6, 0.24], [0.88, 0.07], [1, 0.05]],
      width: [[0, 0.02], [0.12, 0.06], [0.4, 0.075], [0.75, 0.045], [1, 0.02]],
      center: [[0, 0.02], [0.3, 0], [1, 0]],
      caudal: { length: 0.26, spread: 0.2, fork: 0.0, round: -0.25 },
      dorsal: { from: 0.15, to: 0.88, height: [[0, 0.03], [0.3, 0.07], [0.8, 0.08], [1, 0.02]] },
      anal: { from: 0.45, to: 0.88, height: [[0, 0.03], [0.4, 0.07], [1, 0.02]] },
      pectoral: { at: 0.3, size: 0.13 },
    },
    glsl: /* glsl */ `
      vec3 speciesColor(vec3 p, float fin) {
        vec3 blue = vec3(0.04, 0.2, 0.85);
        vec3 col = blue;
        // 目から尾へのびる黒い帯（パレットのような形）
        float arc = p.y - (0.06 + 0.1 * cos((p.z - 0.05) * 3.6));
        float palette = smoothstep(0.03, 0.0, abs(arc) - 0.035 - 0.05 * smoothstep(0.1, -0.25, p.z) * smoothstep(-0.5, -0.2, p.z));
        palette *= smoothstep(0.45, 0.32, p.z) * smoothstep(-0.48, -0.36, p.z);
        float tri = smoothstep(0.02, 0.0, length(vec2(p.z + 0.12, p.y + 0.02)) - 0.06);
        col = mix(col, vec3(0.01, 0.02, 0.05), max(palette, tri * 0.0));
        // 尾の付け根から尾びれは黄色
        col = mix(col, vec3(1.0, 0.82, 0.05), smoothstep(-0.38, -0.46, p.z));
        if (fin > 0.5 && p.z > -0.49) {
          col = mix(blue * 0.9, vec3(0.01, 0.02, 0.05), smoothstep(0.6, 0.85, vFinT));
        }
        if (fin > 0.5 && p.z <= -0.49) {
          col = mix(vec3(1.0, 0.82, 0.05), vec3(0.02), smoothstep(0.82, 0.95, vFinT) * step(0.7, abs(p.y) / 0.2));
        }
        return withEye(col, p, vec2(0.34, 0.06), 0.045, vec3(0.05, 0.08, 0.15));
      }`,
  },
  butterflyfish: {
    // ゆっくり漂い、ときどき頭を下げて止まる（サンゴをつつく）。
    profile: {
      style: 'labriform', cruise: 0.7, dart: 3.0, hover: 0.03, turnRate: 2.0, sharpTurnRate: 6, beat: 9, accel: 3.5, drag: 1.4, bank: 0.35, hoverPitch: 0.45,
      weights: { cruise: 1, hover: 0.65, dart: 0.08, turn: 0.3 },
      durations: { cruise: [2.5, 7], hover: [1.5, 4], dart: [0.3, 0.7], turn: [0.5, 0.9] },
    },
    shape: {
      height: [[0, 0.025], [0.06, 0.08], [0.2, 0.25], [0.45, 0.3], [0.75, 0.22], [0.92, 0.08], [1, 0.06]],
      width: [[0, 0.015], [0.12, 0.05], [0.4, 0.06], [0.8, 0.035], [1, 0.02]],
      center: [[0, -0.03], [0.2, 0], [1, 0.01]],
      caudal: { length: 0.17, spread: 0.13, fork: 0, round: 0.1 },
      dorsal: { from: 0.18, to: 0.92, height: [[0, 0.04], [0.3, 0.08], [0.85, 0.1], [1, 0.02]], sweep: 0.08 },
      anal: { from: 0.5, to: 0.92, height: [[0, 0.04], [0.5, 0.1], [1, 0.02]], sweep: 0.06 },
      pectoral: { at: 0.32, size: 0.1 },
    },
    glsl: /* glsl */ `
      vec3 speciesColor(vec3 p, float fin) {
        vec3 yellow = vec3(1.0, 0.74, 0.08);
        vec3 col = mix(vec3(0.98, 0.88, 0.55), yellow, smoothstep(-0.15, 0.15, p.y) * 0.5 + smoothstep(0.1, -0.35, p.z) * 0.5);
        // 体の細い縞（うすく、少し斜めに）
        float stripes = smoothstep(0.75, 0.95, abs(fract((p.y - p.z * 0.3) * 16.0) - 0.5) * 2.0);
        col *= 1.0 - stripes * 0.12;
        // 目を通る黒い帯
        float eyeBand = smoothstep(0.03, 0.015, abs(p.z - 0.37 + p.y * 0.18));
        col = mix(col, vec3(0.04, 0.03, 0.02), eyeBand * smoothstep(0.2, 0.12, abs(p.y + 0.0)));
        if (fin > 0.5) {
          col = mix(yellow, vec3(0.05), smoothstep(0.8, 0.92, vFinT) * step(-0.49, p.z));
        }
        return withEye(col, p, vec2(0.38, 0.03), 0.035, vec3(0.04, 0.03, 0.02));
      }`,
  },
  chromis: {
    // 群れで泳ぐ。動き方はほぼ群れ（Shoal）が決める。
    profile: {
      style: 'caudal', cruise: 1.6, dart: 3.5, hover: 0.1, turnRate: 2.6, sharpTurnRate: 8, beat: 14, accel: 6, drag: 1.3, bank: 0.5,
      weights: { cruise: 1, hover: 0.04, dart: 0.04, turn: 0.06 },
      durations: { cruise: [3, 8], hover: [0.5, 1.2], dart: [0.3, 0.7], turn: [0.3, 0.6] },
    },
    shape: {
      height: [[0, 0.03], [0.1, 0.15], [0.35, 0.21], [0.65, 0.16], [0.88, 0.07], [1, 0.05]],
      width: [[0, 0.02], [0.15, 0.07], [0.45, 0.08], [0.8, 0.04], [1, 0.02]],
      center: [[0, 0], [1, 0]],
      caudal: { length: 0.26, spread: 0.2, fork: 0.8, round: 0 },
      dorsal: { from: 0.22, to: 0.85, height: [[0, 0.05], [0.4, 0.08], [1, 0.03]] },
      anal: { from: 0.55, to: 0.86, height: [[0, 0.03], [0.4, 0.07], [1, 0.03]] },
      pectoral: { at: 0.3, size: 0.12 },
    },
    glsl: /* glsl */ `
      vec3 speciesColor(vec3 p, float fin) {
        vec3 col = mix(vec3(0.55, 0.95, 0.9), vec3(0.25, 0.75, 0.95), smoothstep(-0.15, 0.2, p.y));
        if (fin > 0.5) col = vec3(0.45, 0.8, 0.9);
        return withEye(col, p, vec2(0.37, 0.04), 0.04, vec3(0.2, 0.4, 0.45));
      }`,
  },
  blacktipShark: {
    // ツマグロ。尾をゆっくり大きく振って長く滑り、曲がるときは大きな弧を描く。止まらない。
    // 体長 1 前後で使う想定。小魚より曲がるのが遅いので、追いかけっこの鬼に向く。
    profile: {
      style: 'caudal', cruise: 0.55, dart: 2.6, hover: 0.3, turnRate: 0.9, sharpTurnRate: 2.6, beat: 4.5, accel: 1.6, drag: 0.5, maxPitch: 0.35, bank: 0.8,
      weights: { cruise: 1, hover: 0, dart: 0.05, turn: 0.12 },
      durations: { cruise: [5, 12], hover: [1, 2], dart: [0.5, 1.0], turn: [0.8, 1.4] },
    },
    shape: {
      height: [[0, 0.015], [0.06, 0.05], [0.25, 0.1], [0.45, 0.095], [0.7, 0.055], [0.9, 0.028], [1, 0.025]],
      width: [[0, 0.02], [0.08, 0.06], [0.3, 0.085], [0.6, 0.06], [0.9, 0.025], [1, 0.02]],
      center: [[0, -0.012], [0.25, 0], [1, 0.012]],
      caudal: { length: 0.3, spread: 0.2, fork: 0.95, round: 0 },
      dorsal: { from: 0.3, to: 0.48, height: [[0, 0.01], [0.35, 0.13], [0.7, 0.07], [1, 0.0]], sweep: 0.12 },
      anal: { from: 0.76, to: 0.84, height: [[0, 0.01], [0.5, 0.035], [1, 0.0]], sweep: 0.05 },
      pectoral: { at: 0.32, size: 0.2 },
    },
    glsl: /* glsl */ `
      vec3 speciesColor(vec3 p, float fin) {
        // 背は灰色がかった茶、腹は白。境目は横にまっすぐ。
        vec3 back = vec3(0.42, 0.44, 0.45);
        vec3 belly = vec3(0.93, 0.93, 0.9);
        vec3 col = mix(belly, back, smoothstep(-0.03, 0.02, p.y));
        // えらあな。目の後ろに細いすじが5本。
        float gill = smoothstep(0.35, 0.0, abs(fract((p.z - 0.2) * 70.0) - 0.5)) * step(0.17, p.z) * step(p.z, 0.245) * step(abs(p.y), 0.045);
        col *= 1.0 - gill * 0.35;
        if (fin > 0.5) {
          // ひれの先が黒い（ツマグロの名前のもと）。
          col = mix(back, vec3(0.03), smoothstep(0.62, 0.8, vFinT));
        }
        return withEye(col, p, vec2(0.4, 0.015), 0.018, vec3(0.12, 0.12, 0.1));
      }`,
  },
  pufferfish: {
    // フグ。丸い体を胸びれでゆっくり運び、尾はほとんど使わない。急ぐときだけ尾をばたつかせる。
    profile: {
      style: 'labriform', cruise: 0.6, dart: 2.4, hover: 0.04, turnRate: 2.2, sharpTurnRate: 5, beat: 15, accel: 3, drag: 2.0, bank: 0.2,
      weights: { cruise: 0.8, hover: 0.9, dart: 0.08, turn: 0.3 },
      durations: { cruise: [2, 6], hover: [1.5, 4], dart: [0.3, 0.6], turn: [0.5, 0.9] },
    },
    shape: {
      height: [[0, 0.04], [0.08, 0.2], [0.3, 0.33], [0.55, 0.3], [0.8, 0.13], [0.93, 0.06], [1, 0.06]],
      width: [[0, 0.04], [0.1, 0.2], [0.35, 0.3], [0.65, 0.24], [0.9, 0.06], [1, 0.03]],
      center: [[0, -0.03], [0.35, 0], [1, 0.02]],
      caudal: { length: 0.16, spread: 0.11, fork: 0, round: 0.3 },
      dorsal: { from: 0.72, to: 0.86, height: [[0, 0.02], [0.5, 0.08], [1, 0.02]], sweep: 0.06 },
      anal: { from: 0.74, to: 0.88, height: [[0, 0.02], [0.5, 0.07], [1, 0.02]], sweep: 0.05 },
      pectoral: { at: 0.3, size: 0.1 },
    },
    glsl: /* glsl */ `
      vec3 speciesColor(vec3 p, float fin) {
        // 背は黄土色に黒い点、腹は白。
        vec3 back = vec3(0.86, 0.68, 0.32);
        vec3 col = mix(vec3(0.97, 0.95, 0.9), back, smoothstep(-0.12, 0.02, p.y));
        vec2 g = vec2(p.z * 22.0, p.y * 22.0 + p.x * 9.0);
        vec2 c = fract(g) - 0.5;
        float spot = smoothstep(0.2, 0.12, length(c)) * smoothstep(-0.06, 0.06, p.y);
        col = mix(col, vec3(0.12, 0.09, 0.05), spot * 0.85);
        if (fin > 0.5) col = mix(back, vec3(0.9, 0.8, 0.55), vFinT);
        return withEye(col, p, vec2(0.33, 0.09), 0.06, vec3(0.35, 0.75, 0.6));
      }`,
  },
};
