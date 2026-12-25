// マンタ。翼のような胸びれを、付け根から先へ波が伝わるように羽ばたかせる。
//
// 決まった輪を回るのではなく、範囲の中で行き先を選んで大きく弧を描いて向かう。
// 上るときは力強く羽ばたき、下るときは翼を少し上げたまま滑空する。
// 曲がるときは大きく傾き、ごくたまに、その場で宙返りをする。
import * as THREE from 'three';
import { rng as makeRng, range } from '../util/rng.js';

const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _x = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

function mantaGeometry() {
  // 上から見た輪郭を格子で作る。頭が +Z、左右が X、翼の端が x = ±1。
  const segX = 28;
  const segZ = 14;
  const pos = [];
  const idx = [];
  for (let j = 0; j <= segZ; j++) {
    const v = j / segZ; // 0 = 尾側, 1 = 頭側
    for (let i = 0; i <= segX; i++) {
      const u = (i / segX) * 2 - 1;
      const ax = Math.abs(u);
      const front = 0.42 - 0.55 * Math.pow(ax, 1.4);
      const back = -0.38 + 0.25 * Math.pow(ax, 0.8) - 0.12 * ax * ax;
      const z = THREE.MathUtils.lerp(back, front, v);
      const thick = (1 - ax * ax) * 0.07 * Math.sin(Math.PI * v);
      pos.push(u, thick, z);
    }
  }
  for (let j = 0; j < segZ; j++) {
    for (let i = 0; i < segX; i++) {
      const a = j * (segX + 1) + i;
      const b = a + 1;
      const c = a + segX + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function mantaMaterial(uniforms, decorate, color) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide });
  decorate?.(mat);
  const base = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    base?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFlap;\nuniform float uAmp;\nuniform float uGlide;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float ax = abs(position.x);
          // 付け根から翼の先へ遅れて伝わる波。滑空中は翼の先を少し上げて止める。
          transformed.y += sin(uFlap - ax * 1.6) * pow(ax, 1.5) * 0.32 * uAmp;
          transformed.y += uGlide * pow(ax, 2.0) * 0.12;
          // 翼の後ろのふちが、少し遅れてしなる。
          transformed.y += sin(uFlap - ax * 1.6 - 0.9) * pow(ax, 1.5) * max(0.0, -position.z) * 0.25 * uAmp;
          transformed.y += sin(uFlap * 0.5 + position.z * 3.0) * 0.015;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.82, 0.85, 0.86);`,
    );
  };
  mat.customProgramCacheKey = () => `sealife-manta-${baseKey}`;
  return mat;
}

export class Manta {
  /**
   * @param {object} o
   * @param {THREE.Box3} o.bounds 泳げる範囲（体の中心が動く範囲）
   * @param {number} [o.size] 翼を広げた幅
   * @param {number} [o.pace] 速さの倍率
   * @param {number} [o.seed]
   * @param {boolean} [o.loops] ときどき宙返りするか（上下の余裕があるときだけ）
   * @param {(m: THREE.MeshStandardMaterial) => void} [o.decorate]
   * @param {number} [o.color]
   * @param {string} [o.speciesId]
   */
  constructor({ bounds, size = 2.6, pace = 1, seed = 1, loops = true, decorate, color = 0x1b2229, speciesId = 'manta' }) {
    this.r = makeRng(seed);
    const r = this.r;
    this.bounds = bounds;
    this.size = size;
    this.cruise = size * 0.3 * pace * (0.9 + r() * 0.2);
    this.speed = this.cruise;
    this.loops = loops;
    this.position = new THREE.Vector3(
      THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, 0.2 + r() * 0.6),
      THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, 0.3 + r() * 0.4),
      THREE.MathUtils.lerp(bounds.min.z, bounds.max.z, 0.2 + r() * 0.6),
    );
    this.heading = new THREE.Vector3(r() - 0.5, 0, r() - 0.5).normalize();
    this.target = this.pickTarget();
    this.targetTimer = range(r, 10, 20);
    this.state = 'cruise';
    this.loopTimer = range(r, 40, 90);
    this.loopT = 0;
    this.roll = 0;
    this.yawRate = 0;
    this.flap = r() * 10;
    this.amp = 1;
    this.glide = 0;
    this.others = [];
    /** ほかの生き物に渡すための、逃げる相手としての情報。 */
    this.threat = { position: this.position, radius: size * 1.1 };

    this.uniforms = { uFlap: { value: 0 }, uAmp: { value: 1 }, uGlide: { value: 0 } };
    this.material = mantaMaterial(this.uniforms, decorate, color);
    const body = new THREE.Mesh(mantaGeometry(), this.material);
    body.userData.speciesId = speciesId;
    const tail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.018, 0.9, 5).rotateX(Math.PI / 2).translate(0, 0, -0.75),
      new THREE.MeshStandardMaterial({ color, roughness: 0.7 }),
    );
    // 頭びれ（頭の前の一対のひれ）
    const fins = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.16).translate(0, 0, 0.5), this.material);
    for (const s of [-1, 1]) {
      const f = fins.clone();
      f.position.x = 0.12 * s;
      f.rotation.y = -0.25 * s;
      body.add(f);
    }
    this.object = new THREE.Group();
    this.inner = new THREE.Group();
    this.inner.add(body, tail);
    this.inner.scale.setScalar(size / 2);
    this.object.add(this.inner);
    this.object.userData.speciesId = speciesId;
    this.update(0.016);
  }

  get group() {
    return this.object;
  }

  /** ほかのマンタとぶつからないようにする。 */
  avoid(...others) {
    for (const o of others) if (o !== this && !this.others.includes(o)) this.others.push(o);
    return this;
  }

  pickTarget() {
    const b = this.bounds;
    const r = this.r;
    return new THREE.Vector3(
      THREE.MathUtils.lerp(b.min.x, b.max.x, 0.1 + r() * 0.8),
      THREE.MathUtils.lerp(b.min.y, b.max.y, 0.15 + r() * 0.7),
      THREE.MathUtils.lerp(b.min.z, b.max.z, 0.1 + r() * 0.8),
    );
  }

  canLoop() {
    const b = this.bounds;
    const rad = (this.cruise * 7) / (Math.PI * 2);
    return this.loops && this.position.y - b.min.y > rad * 0.6 && b.max.y - this.position.y > rad * 2.2;
  }

  update(dt) {
    const b = this.bounds;
    if (this.state === 'loop') {
      this.updateLoop(dt);
    } else {
      this.targetTimer -= dt;
      this.loopTimer -= dt;
      if (this.targetTimer <= 0 || this.position.distanceTo(this.target) < this.size) {
        this.target = this.pickTarget();
        this.targetTimer = range(this.r, 10, 22);
      }
      if (this.loopTimer <= 0) {
        this.loopTimer = range(this.r, 45, 100);
        if (this.canLoop()) {
          this.state = 'loop';
          this.loopT = 0;
          this.loopDur = range(this.r, 6.5, 8);
        }
      }
      const want = _a.copy(this.target).sub(this.position).normalize();
      // 壁の手前で曲がり始める。マンタは大きく回るので早めに。
      const look = this.size * 2.5;
      const ahead = _b.copy(this.position).addScaledVector(this.heading, look);
      for (const axis of ['x', 'y', 'z']) {
        const m = this.size * 0.6;
        if (ahead[axis] < b.min[axis] + m) want[axis] += 2.5;
        if (ahead[axis] > b.max[axis] - m) want[axis] -= 2.5;
      }
      for (const o of this.others) {
        const d = this.position.distanceTo(o.position);
        const minD = (this.size + o.size) * 0.8;
        if (d < minD && d > 1e-4) want.addScaledVector(_b.copy(this.position).sub(o.position).normalize(), ((minD - d) / minD) * 2);
      }
      want.normalize();
      want.y = THREE.MathUtils.clamp(want.y, -0.3, 0.3);
      want.normalize();
      const prevYaw = Math.atan2(this.heading.x, this.heading.z);
      const ang = this.heading.angleTo(want);
      if (ang > 1e-5) {
        const axis = _x.crossVectors(this.heading, want);
        if (axis.lengthSq() < 1e-10) axis.copy(UP);
        this.heading.applyQuaternion(_q.setFromAxisAngle(axis.normalize(), Math.min(ang, 0.35 * dt))).normalize();
      }
      let dYaw = Math.atan2(this.heading.x, this.heading.z) - prevYaw;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.yawRate += (dYaw / Math.max(dt, 1e-4) - this.yawRate) * (1 - Math.exp(-dt * 2));

      // 上るときは羽ばたき、下るときは滑空。速さもそれに合わせて少し変わる。
      const climb = this.heading.y;
      const effort = THREE.MathUtils.clamp(0.75 + climb * 2.5, 0.12, 1.4);
      this.amp += (effort - this.amp) * (1 - Math.exp(-dt * 0.8));
      this.glide += ((effort < 0.4 ? 1 : 0) - this.glide) * (1 - Math.exp(-dt * 0.8));
      const want_speed = this.cruise * (1 - climb * 0.6) * (0.9 + 0.1 * Math.sin(this.flap * 0.3));
      this.speed += (want_speed - this.speed) * (1 - Math.exp(-dt * 0.5));
      this.position.addScaledVector(this.heading, this.speed * dt);
      this.position.clamp(b.min, b.max);

      const targetRoll = THREE.MathUtils.clamp(-this.yawRate * 2.2, -0.65, 0.65);
      this.roll += (targetRoll - this.roll) * (1 - Math.exp(-dt * 1.2));
      const z = this.heading;
      const x = _x.crossVectors(UP, z).normalize();
      const y = _b.crossVectors(z, x).normalize();
      this.object.quaternion.setFromRotationMatrix(_m.makeBasis(x, y, z)).multiply(_q.setFromAxisAngle(Z, this.roll));
    }
    this.object.position.copy(this.position);
    this.flap += dt * (0.9 + 0.6 * Math.min(this.amp, 1.2));
    this.uniforms.uFlap.value = this.flap;
    this.uniforms.uAmp.value = this.amp;
    this.uniforms.uGlide.value = this.glide;
    // 羽ばたきに合わせて、胴が少し上下する。
    this.inner.position.y = -Math.sin(this.flap - 0.8) * 0.03 * this.size * this.amp;
  }

  /** 宙返り。頭を上げながら進み、ぐるっと一回りして元の向きに戻る。 */
  updateLoop(dt) {
    this.loopT += dt;
    const k = Math.min(this.loopT / this.loopDur, 1);
    // 始めと終わりはゆっくり、真ん中は速く回る。
    const angle = (k - Math.sin(k * Math.PI * 2) / (Math.PI * 2)) * Math.PI * 2;
    const flat = _a.copy(this.heading).setY(0).normalize();
    const side = _x.crossVectors(UP, flat).normalize();
    const fwd = _b.copy(flat).applyAxisAngle(side, -angle);
    this.position.addScaledVector(fwd, this.speed * dt);
    this.position.clamp(this.bounds.min, this.bounds.max);
    const up = UP.clone().applyAxisAngle(side, -angle);
    const x = side.clone();
    this.object.quaternion.setFromRotationMatrix(_m.makeBasis(x, up, fwd));
    this.amp += (1.3 - this.amp) * (1 - Math.exp(-dt * 2));
    this.glide += (0 - this.glide) * (1 - Math.exp(-dt * 2));
    this.roll *= Math.exp(-dt * 2);
    if (k >= 1) {
      this.state = 'cruise';
      this.heading.copy(flat);
    }
  }

  dispose() {
    this.object.traverse((o) => {
      o.geometry?.dispose();
    });
    this.material.dispose();
  }
}
