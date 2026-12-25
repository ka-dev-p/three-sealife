// イワシなど小魚の大きな群れ。数百〜千匹をインスタンス描画で一度に描く。
//
// 1匹ずつ近くの仲間を探す計算（ボイド）は、千匹だとスマホでは重い。
// そこで、群れの中心のまわりを回る軌道を基本にして、その上に次の変化を重ねる。
// - 形の移り変わり: 縦長の渦（tornado）、丸い玉（ball）、横に流れる帯（stream）を、ゆっくり行き来する
// - 回る向きの反転: 下の魚から順に向きを変え、波のように群れ全体が折り返す
// - 速さの波: ときどき群れ全体がぐっと速くなり、また落ち着く
// - 天敵: threats に入れた相手（マンタなど）が近づくと、群れに穴があいて、離れるとふさがる
import * as THREE from 'three';
import { rng as makeRng, pickWeighted, range } from '../util/rng.js';

function sardineGeometry() {
  // 頭が +Z。細長い紡錘形に、尾びれの三角を足す。
  const body = new THREE.SphereGeometry(0.5, 10, 6).toNonIndexed();
  body.scale(0.16, 0.22, 1);
  const pos = [...body.attributes.position.array, 0, 0, -0.42, 0, 0.16, -0.68, 0, -0.16, -0.68];
  const nor = [...body.attributes.normal.array, 1, 0, 0, 1, 0, 0, 1, 0, 0];
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

function sardineMaterial(decorate) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xb8c9d6, metalness: 0.75, roughness: 0.3, side: THREE.DoubleSide });
  decorate?.(mat);
  const base = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    base?.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSwim;\nvarying float vBack;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float tailK = smoothstep(0.1, -0.7, transformed.z);
          transformed.x += sin(aSwim.x + transformed.z * 6.0) * aSwim.y * tailK;
          vBack = smoothstep(-0.02, 0.08, position.y);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBack;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.22, 0.34), vBack * 0.8);`,
      );
  };
  mat.customProgramCacheKey = () => `sealife-sardine-${baseKey}`;
  return mat;
}

/** 形ごとの、基本の軌道からの変え方。 */
const SHAPES = {
  tornado: { radius: 1, height: 1, stretch: 1, tighten: 0 },
  ball: { radius: 0.72, height: 0.42, stretch: 1, tighten: 0.25 },
  stream: { radius: 1.12, height: 0.55, stretch: 1.6, tighten: -0.1 },
};

export class BaitBall {
  /**
   * @param {object} o
   * @param {THREE.Vector3} o.center 群れの中心（床の高さ）
   * @param {number} [o.count]
   * @param {[number, number]} [o.radius] 回る半径の範囲
   * @param {[number, number]} [o.height] 泳ぐ高さの範囲
   * @param {number} [o.speed] 泳ぐ速さ（ワールド座標/秒）
   * @param {number} [o.size] 1匹の長さ
   * @param {number} [o.stretch] 楕円にする倍率（x 方向）
   * @param {Record<string, number>} [o.shapes] 形の選ばれやすさ。{ tornado, ball, stream }
   * @param {Array<{position: THREE.Vector3, radius: number}>} [o.threats] 逃げる相手
   * @param {number} [o.seed]
   * @param {(m: THREE.MeshStandardMaterial) => void} [o.decorate]
   * @param {string} [o.speciesId]
   */
  constructor({
    count = 600, center, radius = [2, 3.5], height = [1, 5], speed = 0.55, size = 0.22, stretch = 1,
    shapes = { tornado: 1, ball: 0.6, stream: 0.6 }, threats = [], seed = 7, decorate, speciesId = 'sardine',
  }) {
    this.count = count;
    this.center = center.clone();
    this.baseStretch = stretch;
    this.speed = speed;
    this.shapes = shapes;
    this.threats = threats;
    this.heightRange = height;
    this.r = makeRng(seed);
    const r = this.r;
    const geo = sardineGeometry();
    this.aSwim = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSwim', this.aSwim);
    this.material = sardineMaterial(decorate);
    this.mesh = new THREE.InstancedMesh(geo, this.material, count);
    this.mesh.frustumCulled = false;
    this.mesh.userData.speciesId = speciesId;
    this.object = new THREE.Group();
    this.object.add(this.mesh);
    this.fish = Array.from({ length: count }, () => {
      const h = THREE.MathUtils.lerp(height[0], height[1], r());
      return {
        a: r() * Math.PI * 2,
        rad: THREE.MathUtils.lerp(radius[0], radius[1], r()),
        h,
        w: 0.8 + r() * 0.4,
        s: size * (0.8 + r() * 0.4),
        j: r() * 100,
        dir: 1,
        delay: 0,
        phase: r() * 10,
        panic: 0,
        off: new THREE.Vector3(),
        pos: new THREE.Vector3(),
        heading: new THREE.Vector3(1, 0, 0),
      };
    });
    this.shape = { ...SHAPES.tornado };
    this.shapeName = 'tornado';
    this.shapeTimer = range(r, 18, 30);
    this.dir = 1;
    this.reverseTimer = range(r, 20, 45);
    this.reverseAt = -1;
    this.surge = 0;
    this.surgeTimer = range(r, 8, 20);
    this.time = r() * 50;
    this.tmp = new THREE.Object3D();
    this.p = new THREE.Vector3();
    this.v = new THREE.Vector3();
    this.positions = this.fish.map((f) => f.pos);
    for (const f of this.fish) this.place(f, this.p), f.pos.copy(this.p);
    this.update(0.016);
  }

  get group() {
    return this.object;
  }

  /** タップの当たり判定用に、何匹かおきの位置を返す。 */
  samplePositions(step = 5) {
    const out = [];
    for (let i = 0; i < this.count; i += step) out.push(this.fish[i].pos);
    return out;
  }

  /** 形を変える。name は 'tornado' | 'ball' | 'stream'。 */
  setShape(name) {
    if (SHAPES[name]) this.shapeName = name;
  }

  /** 回る向きを反転させる。下の魚から順に折り返す。 */
  reverse() {
    this.dir = -this.dir;
    const [lo, hi] = this.heightRange;
    for (const f of this.fish) f.delay = ((f.h - lo) / Math.max(hi - lo, 1e-3)) * 2.5 + this.r() * 0.6;
    this.reverseAt = this.time;
  }

  place(f, out) {
    const t = this.time;
    const sh = this.shape;
    const [lo, hi] = this.heightRange;
    const mid = (lo + hi) / 2;
    const breathe = 1 + 0.18 * Math.sin(t * 0.13 + f.h * 0.7);
    const rad = (f.rad * sh.radius * breathe + Math.sin(t * 0.7 + f.j) * 0.15) * (1 - sh.tighten * Math.cos(f.a * 2) * 0.3);
    const h = mid + (f.h - mid) * sh.height;
    const y = h + Math.sin(t * 0.5 + f.j * 1.3) * 0.2 + Math.sin(f.a * 2 + t * 0.2) * 0.25 * sh.height;
    return out.set(Math.cos(f.a) * rad * this.baseStretch * sh.stretch, y, Math.sin(f.a) * rad).add(this.center);
  }

  update(dt) {
    this.time += dt;
    const r = this.r;
    // 形をときどき変える。
    this.shapeTimer -= dt;
    if (this.shapeTimer <= 0) {
      const w = { ...this.shapes };
      if (w[this.shapeName] !== undefined) w[this.shapeName] *= 0.3;
      this.shapeName = pickWeighted(r, w);
      this.shapeTimer = range(r, 18, 35);
    }
    const goal = SHAPES[this.shapeName];
    const k = 1 - Math.exp(-dt * 0.18);
    for (const key in goal) this.shape[key] += (goal[key] - this.shape[key]) * k;
    // 向きの反転と、速さの波。
    this.reverseTimer -= dt;
    if (this.reverseTimer <= 0) {
      this.reverse();
      this.reverseTimer = range(r, 25, 60);
    }
    this.surgeTimer -= dt;
    if (this.surgeTimer <= 0) {
      this.surge = 1;
      this.surgeTimer = range(r, 12, 28);
    }
    this.surge = Math.max(0, this.surge - dt * 0.25);
    const surge = 1 + 0.7 * Math.sin(Math.min(this.surge, 1) * Math.PI) * (this.surge > 0 ? 1 : 0);
    const since = this.reverseAt >= 0 ? this.time - this.reverseAt : Infinity;

    for (let i = 0; i < this.count; i++) {
      const f = this.fish[i];
      if (since >= f.delay) f.dir += (this.dir - f.dir) * (1 - Math.exp(-dt * 1.6));
      const pace = this.speed * f.w * surge * (1 + f.panic * 1.2);
      f.a += (pace / Math.max(f.rad, 0.5)) * f.dir * dt;
      const base = this.place(f, this.p);
      // 天敵から離れる。近いほど強く押しのけて、離れたらゆっくり戻る。
      const want = this.v.set(0, 0, 0);
      let near = 0;
      for (const t of this.threats) {
        const dx = base.x - t.position.x;
        const dy = base.y - t.position.y;
        const dz = base.z - t.position.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < t.radius && d > 1e-4) {
          const push = (t.radius - d) / t.radius;
          want.x += (dx / d) * push * t.radius;
          want.y += (dy / d) * push * t.radius * 0.6;
          want.z += (dz / d) * push * t.radius;
          near = Math.max(near, push);
        }
      }
      f.off.lerp(want, 1 - Math.exp(-dt * (near > 0 ? 4 : 0.7)));
      f.panic += (near - f.panic) * (1 - Math.exp(-dt * (near > 0 ? 6 : 1)));
      base.add(f.off);
      // 進んだ向きから体の向きを決める（反転のときは自然に向きを変える）。
      const mv = this.v.copy(base).sub(f.pos);
      if (dt > 0 && mv.lengthSq() > 1e-12) f.heading.lerp(mv.normalize(), 1 - Math.exp(-dt * 7)).normalize();
      f.pos.copy(base);
      const effort = Math.min(1.6, Math.abs(f.dir) * surge * (1 + f.panic * 1.5));
      f.phase += dt * (8 + 10 * effort);
      this.aSwim.setXY(i, f.phase, 0.05 + 0.08 * Math.min(effort, 1.2));
      const tmp = this.tmp;
      tmp.position.copy(f.pos);
      tmp.lookAt(this.v.copy(f.pos).add(f.heading));
      tmp.scale.setScalar(f.s);
      tmp.updateMatrix();
      this.mesh.setMatrixAt(i, tmp.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aSwim.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
