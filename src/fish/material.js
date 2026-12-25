// 魚のマテリアル。MeshStandardMaterial に、模様と泳ぎの動きを足す。
//
// インスタンスごとの値（InstancedBufferAttribute）:
// - aSwim: x = 尾の位相, y = 尾の振り幅, z = 胸びれの位相, w = 胸びれの振り幅
// - aBend: 曲がるときの体のしなり（左が正）
import * as THREE from 'three';
import { EYE_GLSL } from './species.js';

/**
 * @param {object} species FISH_SPECIES の1種（glsl を持つ）
 * @param {object} [o]
 * @param {string} [o.key] シェーダーを使い回すための名前
 * @param {(m: THREE.MeshStandardMaterial) => void} [o.decorate]
 *   先にマテリアルへ手を入れたいとき（水中の光の揺らぎなど）。onBeforeCompile を設定してよい。
 * @param {object} [o.params] MeshStandardMaterial に渡す値
 */
export function createFishMaterial(species, { key = 'fish', decorate, params = {} } = {}) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.08, side: THREE.DoubleSide, ...params });
  decorate?.(mat);
  const base = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    base?.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aFin;
        attribute float aFinT;
        attribute vec4 aSwim;
        attribute float aBend;
        varying vec3 vLocal;
        varying float vFin;
        varying float vFinT;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vLocal = position;
          vFin = min(aFin, 1.0);
          vFinT = aFinT;
          // 胸びれ: 前後に漕ぎながら、体に寄せたり開いたりする。
          if (aFin > 1.5) {
            float side = sign(position.x);
            float reach = aFinT * 0.12;
            float w = sin(aSwim.z);
            transformed.z += w * aSwim.w * reach;
            transformed.y += cos(aSwim.z) * aSwim.w * reach * 0.35;
            transformed.x -= side * (0.5 + 0.5 * cos(aSwim.z)) * aSwim.w * reach * 0.6;
          }
          // 体のくねり: 頭はほとんど動かさず、尾に向かって大きく。
          float k = smoothstep(0.25, -0.7, position.z);
          transformed.x += sin(aSwim.x - position.z * 5.0) * aSwim.y * k;
          // 曲がるときのしなり: 胴の後ろ半分を、曲がる側へ弓なりに。
          float bz = max(0.0, 0.15 - position.z);
          transformed.x += aBend * bz * bz * 1.6;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLocal;
        varying float vFin;
        varying float vFinT;
        ${EYE_GLSL}
        // ひれ: 細いすじ（鰭条）を入れ、先に向かって薄く透けた色にする。
        vec3 finLook(vec3 col, vec3 p) {
          float rays = 0.93 + 0.07 * sin((p.y * 3.0 + p.z * 2.0) * 55.0);
          return mix(col, mix(col, vec3(0.7, 0.85, 0.9), 0.45), vFinT * 0.8) * rays;
        }
        ${species.glsl}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = speciesColor(vLocal, vFin);
        if (vFin > 0.5) diffuseColor.rgb = finLook(diffuseColor.rgb, vLocal);
        // お腹側は少し明るく、背中側は少し暗く。
        diffuseColor.rgb *= 0.85 + 0.25 * smoothstep(0.2, -0.2, vLocal.y);`,
      );
  };
  mat.customProgramCacheKey = () => `sealife-fish-${key}-${baseKey}`;
  return mat;
}
