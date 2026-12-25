// 1種類の魚を、インスタンス描画でまとめて泳がせる。
import * as THREE from 'three';
import { rng as makeRng } from '../util/rng.js';
import { Swimmer, makePersonality } from '../motion/swimmer.js';
import { Shoal } from '../motion/shoal.js';
import { FISH_SPECIES } from './species.js';
import { createFishGeometry } from './geometry.js';
import { createFishMaterial } from './material.js';

/**
 * @example
 * const fish = new FishGroup({ species: 'blueTang', count: 3, length: 0.3, bounds: new THREE.Box3(min, max) });
 * scene.add(fish.object);
 * // 毎フレーム
 * fish.update(dt);
 */
export class FishGroup {
  /**
   * @param {object} o
   * @param {string|object} o.species FISH_SPECIES の名前か、同じ形の定義
   * @param {number} o.count 匹数
   * @param {number} o.length 体長（ワールド座標）
   * @param {THREE.Box3} o.bounds 泳げる範囲
   * @param {number} [o.seed] 乱数の種
   * @param {number} [o.pace] 速さの倍率
   * @param {number} [o.individuality] 個体差の大きさ（0 で全員同じ）
   * @param {object} [o.profile] 泳ぎ方の上書き（SwimProfile の一部）
   * @param {THREE.Vector3} [o.home] なわばりの中心（クマノミのイソギンチャクなど）
   * @param {number} [o.homeRadius]
   * @param {number} [o.homeWeight] 0〜1。目的地をなわばりの中から選ぶ割合
   * @param {boolean|{center?: THREE.Vector3, radius?: number, spacing?: number}} [o.shoal] 群れで泳ぐ
   * @param {Array<{center: THREE.Vector3, radius: number}>} [o.obstacles] 避ける球
   * @param {Array<{position: THREE.Vector3, radius: number}>} [o.threats] 逃げる相手
   * @param {(m: THREE.MeshStandardMaterial) => void} [o.decorate] マテリアルに先に手を入れる
   * @param {number} [o.detail] 形の細かさ（1 が標準）
   */
  constructor({
    species, count, length, bounds, seed = 1, pace = 1, individuality = 1, profile = {},
    home = null, homeRadius = 0.4, homeWeight = 0, shoal = false, obstacles = [], threats = [], decorate, detail = 1,
  }) {
    const def = typeof species === 'string' ? FISH_SPECIES[species] : species;
    if (!def) throw new Error(`three-sealife: 知らない種です: ${species}`);
    this.speciesId = typeof species === 'string' ? species : def.key ?? 'custom';
    this.count = count;
    this.r = makeRng(seed);
    const prof = { ...def.profile, ...profile };
    prof.cruise = (prof.cruise ?? 0.8) * pace;

    const geo = createFishGeometry(def.shape, { detail });
    this.aSwim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aBend = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSwim', this.aSwim);
    geo.setAttribute('aBend', this.aBend);
    this.material = createFishMaterial(def, { key: this.speciesId, decorate });
    this.mesh = new THREE.InstancedMesh(geo, this.material, count);
    this.mesh.userData.speciesId = this.speciesId;
    this.mesh.frustumCulled = false;
    this.object = new THREE.Group();
    this.object.add(this.mesh);

    this.ctx = { bounds, obstacles, threats, home, homeRadius, homeWeight, neighbors: null };
    this.swimmers = Array.from({ length: count }, () => {
      const s = new Swimmer({
        position: new THREE.Vector3(),
        size: length * (0.85 + this.r() * 0.3),
        rng: this.r,
        profile: prof,
        personality: makePersonality(this.r, individuality),
      });
      s.position.copy(s.randomPoint(this.ctx));
      s.target.copy(s.randomPoint(this.ctx));
      return s;
    });
    this.others = [];
    this.ctx.neighbors = this.swimmers;
    if (shoal) {
      const o = shoal === true ? {} : shoal;
      const center = o.center ?? home ?? bounds.getCenter(new THREE.Vector3());
      this.shoal = new Shoal({ swimmers: this.swimmers, rng: this.r, center, radius: o.radius ?? homeRadius, spacing: o.spacing });
      this.ctx.flock = this.shoal.flock;
      this.ctx.align = this.shoal.align;
      for (const s of this.swimmers) s.position.copy(this.shoal.center).add(new THREE.Vector3(this.r() - 0.5, this.r() - 0.5, this.r() - 0.5).multiplyScalar(length * 3));
    }
    this.tmp = new THREE.Object3D();
    this.update(0.016);
  }

  /** three.js の他の書き方に合わせた別名。 */
  get group() {
    return this.object;
  }

  /** ほかの群れの魚ともぶつからないようにする。 */
  avoid(...groups) {
    for (const g of groups) if (g !== this && !this.others.includes(g)) this.others.push(g);
    this.ctx.neighbors = [...this.swimmers, ...this.others.flatMap((g) => g.swimmers)];
    return this;
  }

  /** point のそばにいる魚を驚かせる。群れなら驚きが伝わっていく。 */
  startle(point, radius = Infinity) {
    if (this.shoal) return this.shoal.startle(point);
    for (const s of this.swimmers) if (s.position.distanceTo(point) < radius) s.startle(0, point);
  }

  /** タップの当たり判定などに使う、1匹ずつの位置。 */
  positions() {
    return this.swimmers.map((s) => s.position);
  }

  update(dt) {
    if (this.shoal) this.shoal.update(dt, this.ctx);
    const t = this.tmp;
    this.swimmers.forEach((s, i) => {
      s.update(dt, this.ctx);
      const a = s.anim;
      this.aSwim.setXYZW(i, a.tailPhase, a.tailAmp, a.finPhase, a.finAmp);
      this.aBend.setX(i, a.bend);
      t.position.copy(s.position);
      t.quaternion.copy(s.quaternion);
      t.scale.setScalar(s.size);
      t.updateMatrix();
      this.mesh.setMatrixAt(i, t.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aSwim.needsUpdate = true;
    this.aBend.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose?.();
  }
}
