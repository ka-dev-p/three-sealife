// ミズクラゲ。傘の脈打ち、ふちの細い触手、ひらひらした4本の口腕を、すべてシェーダーで動かす。
// 傘の中には、ミズクラゲの目印である4つの輪（生殖腺）と、放射状の細い管を描く。
//
// 動き: 1匹ずつ脈のリズムが違い、傘を縮めたときにだけ傘の向きへ少し進む。
// ときどき脈を止めて休み、ゆっくり沈む。傘の向きは少しずつ変わり、
// 底に近づくと上を、天井に近づくと横を向いて、壁の手前で折り返す。
import * as THREE from 'three';
import { rng as makeRng, range } from '../util/rng.js';

// どのパーツでも使う、脈打ちと高さによる消え方。
const COMMON = /* glsl */ `
  uniform float uTime;
  attribute vec4 aJelly; // xyz = 位置, w = 脈の位相（ラジアン）
  attribute vec3 aAxis;  // 傘の向き（上が (0,1,0)）
  attribute float aPulse; // 脈の強さ。休んでいると 0
  attribute vec3 aTint;
  attribute float aSize;
  varying vec3 vTint;
  // 傘の縮み具合（0 = 開いている, 1 = いちばん縮んだ）。lag だけ遅れて伝わる。
  float pulseAt(float lag) { return (sin(aJelly.w - lag) * 0.5 + 0.5) * aPulse; }
  // 上向き (0,1,0) を傘の向き aAxis へ回す。
  vec3 tiltP(vec3 p) {
    vec3 k = vec3(aAxis.z, 0.0, -aAxis.x);
    float s2 = dot(k, k);
    float c = aAxis.y;
    if (s2 < 1e-8) return c < 0.0 ? vec3(p.x, -p.y, -p.z) : p;
    return p * c + cross(k, p) + k * dot(k, p) * (1.0 - c) / s2;
  }
  void setCommon() {
    vTint = aTint;
  }
`;

const bellVertex = /* glsl */ `
  ${COMMON}
  varying vec3 vN; varying vec3 vV; varying vec3 vLocal;
  void main() {
    setCommon();
    float pulse = pulseAt(0.0);
    vec3 p = position;
    // ふちほど大きく縮む。縮むと少し背が高くなる。
    float rim = 1.0 - clamp(p.y / 0.28, 0.0, 1.0);
    float ang = atan(p.z, p.x);
    p.xz *= 1.0 - 0.14 * pulse * rim;
    p.y *= 1.0 + 0.12 * pulse;
    // ふちの細かな波打ち
    p.y -= 0.012 * rim * rim * (0.5 + 0.5 * sin(ang * 16.0));
    vLocal = position;
    vec3 wp = aJelly.xyz + tiltP(p) * aSize;
    vN = normalize(tiltP(normal));
    vV = normalize(cameraPosition - wp);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }`;

const bellFragment = /* glsl */ `
  varying vec3 vN; varying vec3 vV; varying vec3 vLocal; varying vec3 vTint;
  uniform vec3 uLight;
  void main() {
    float f = pow(1.0 - abs(dot(normalize(vN), vV)), 2.5);
    vec2 q = vLocal.xz;
    float r = length(q);
    float ang = atan(q.y, q.x);
    // 4つの輪（馬てい形の生殖腺）
    float lobe = 0.0;
    for (int i = 0; i < 4; i++) {
      float a = float(i) * 1.5708 + 0.785;
      vec2 c = vec2(cos(a), sin(a)) * 0.16;
      float d = abs(length(q - c) - 0.075);
      lobe += smoothstep(0.03, 0.005, d);
    }
    lobe = clamp(lobe, 0.0, 1.0);
    // 放射状の管
    float canal = smoothstep(0.92, 1.0, cos(ang * 8.0)) * smoothstep(0.1, 0.4, r) * 0.25;
    // ふちの環
    float rimGlow = smoothstep(0.42, 0.5, r) * 0.35;
    vec3 c = vTint * (0.025 + f * 0.32 + canal * 0.6 + rimGlow * 0.6) + vec3(0.95, 0.7, 0.85) * lobe * 0.22;
    gl_FragColor = vec4(c * uLight, 1.0);
  }`;

const tentacleVertex = /* glsl */ `
  ${COMMON}
  attribute float aAngle;
  varying float vT;
  void main() {
    setCommon();
    float t = position.y; // 0 = 付け根, 1 = 先
    float pulse = pulseAt(t * 2.0);
    float r = 0.5 * (1.0 - 0.14 * pulse);
    vec3 p = vec3(cos(aAngle) * r, -0.01 - t * 0.28, sin(aAngle) * r);
    p.x += sin(uTime * 1.1 + t * 5.0 + aAngle * 3.0) * 0.03 * t;
    p.z += cos(uTime * 0.9 + t * 4.0 + aAngle * 2.0) * 0.03 * t;
    p.xz *= 1.0 - t * 0.15;
    vT = t;
    gl_Position = projectionMatrix * viewMatrix * vec4(aJelly.xyz + tiltP(p) * aSize, 1.0);
  }`;

const tentacleFragment = /* glsl */ `
  varying float vT; varying vec3 vTint;
  uniform vec3 uLight;
  void main() {
    gl_FragColor = vec4(vTint * (1.0 - vT) * 0.1 * uLight, 1.0);
  }`;

const armVertex = /* glsl */ `
  ${COMMON}
  attribute float aArm;  // 口腕の向き
  attribute vec2 aUV;    // x = 長さ方向 0〜1, y = 幅方向 -1〜1
  varying vec2 vUV;
  void main() {
    setCommon();
    float t = aUV.x;
    float pulse = pulseAt(t * 3.0);
    // 傘の中心から垂れ下がり、少しずつ外へ広がってゆらめく。
    vec3 dir = vec3(cos(aArm), 0.0, sin(aArm));
    vec3 side = vec3(-dir.z, 0.0, dir.x);
    float hang = t * 0.75;
    vec3 p = vec3(0.0, -0.02 - hang, 0.0) + dir * (0.04 + t * 0.08);
    p += dir * sin(uTime * 0.8 + t * 3.0 + aArm * 2.0) * 0.05 * t;
    p += side * cos(uTime * 0.7 + t * 2.5 + aArm) * 0.04 * t;
    p.y += (pulse - 0.5) * 0.04 * t;
    // 幅とフリル
    float w = 0.05 * (1.0 - t * 0.6);
    p += side * aUV.y * w;
    p += dir * sin(t * 30.0 + aUV.y * 3.0 + uTime) * 0.012 * abs(aUV.y);
    vUV = aUV;
    gl_Position = projectionMatrix * viewMatrix * vec4(aJelly.xyz + tiltP(p) * aSize, 1.0);
  }`;

const armFragment = /* glsl */ `
  varying vec2 vUV; varying vec3 vTint;
  uniform vec3 uLight;
  void main() {
    float edge = smoothstep(0.6, 1.0, abs(vUV.y));
    float a = (0.06 + edge * 0.16) * (1.0 - vUV.x * 0.7);
    gl_FragColor = vec4(mix(vTint, vec3(0.95, 0.75, 0.9), 0.3) * a * uLight, 1.0);
  }`;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * ミズクラゲの群れ。1匹ずつ Mesh を作らず、パーツごとに1つのジオメトリへまとめて描く。
 */
export class JellyField {
  /**
   * @param {object} o
   * @param {THREE.Box3} o.bounds 漂う範囲
   * @param {number} [o.count]
   * @param {[number, number]} [o.size] 傘の直径の範囲
   * @param {number} [o.seed]
   * @param {number[]} [o.tints] 色の候補
   * @param {string} [o.speciesId]
   */
  constructor({ bounds, count = 24, size = [0.25, 0.5], seed = 21, tints = [0xa8d8ff, 0xcfc0ff, 0xffd0e6], speciesId = 'moonJelly' }) {
    this.bounds = bounds;
    this.count = count;
    const r = makeRng(seed);
    this.r = r;
    this.uTime = { value: 0 };
    this.uLight = { value: new THREE.Color(1, 1, 1) };
    this.jellies = Array.from({ length: count }, () => {
      const axis = new THREE.Vector3((r() - 0.5) * 0.8, 1, (r() - 0.5) * 0.8).normalize();
      return {
        pos: new THREE.Vector3(
          THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, r()),
          THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, r()),
          THREE.MathUtils.lerp(bounds.min.z, bounds.max.z, r()),
        ),
        vel: new THREE.Vector3(),
        axis,
        goal: axis.clone(),
        goalTimer: range(r, 2, 10),
        phase: r() * Math.PI * 2,
        rate: 1.5 * (0.75 + r() * 0.5),
        pulse: 1,
        resting: false,
        restTimer: range(r, 8, 30),
        size: THREE.MathUtils.lerp(size[0], size[1], r()),
        drift: r() * 100,
        tint: new THREE.Color(tints[Math.floor(r() * tints.length)]),
      };
    });

    this.aJelly = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aAxis = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aPulse = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
    const tint = new Float32Array(count * 3);
    const sizeA = new Float32Array(count);
    this.jellies.forEach((j, i) => {
      j.tint.toArray(tint, i * 3);
      sizeA[i] = j.size;
    });
    const aTint = new THREE.InstancedBufferAttribute(tint, 3);
    const aSize = new THREE.InstancedBufferAttribute(sizeA, 1);
    const instanced = (geo) => {
      const ig = new THREE.InstancedBufferGeometry();
      for (const [k, v] of Object.entries(geo.attributes)) ig.setAttribute(k, v);
      if (geo.index) ig.setIndex(geo.index);
      ig.setAttribute('aJelly', this.aJelly);
      ig.setAttribute('aAxis', this.aAxis);
      ig.setAttribute('aPulse', this.aPulse);
      ig.setAttribute('aTint', aTint);
      ig.setAttribute('aSize', aSize);
      ig.instanceCount = count;
      return ig;
    };
    const material = (vertexShader, fragmentShader) => new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.uTime, uLight: this.uLight },
      vertexShader,
      fragmentShader,
    });

    // 傘: 平たいお椀形
    const bell = new THREE.SphereGeometry(0.5, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2);
    bell.scale(1, 0.56, 1);
    this.bells = new THREE.Mesh(instanced(bell), material(bellVertex, bellFragment));

    // ふちの細い触手
    const perJelly = 72;
    const segs = 6;
    const linePos = [];
    const angle = [];
    for (let k = 0; k < perJelly; k++) {
      const a = (k / perJelly) * Math.PI * 2;
      for (let s = 0; s < segs; s++) {
        linePos.push(0, s / segs, 0, 0, (s + 1) / segs, 0);
        angle.push(a, a);
      }
    }
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    tGeo.setAttribute('aAngle', new THREE.Float32BufferAttribute(angle, 1));
    this.tentacles = new THREE.LineSegments(instanced(tGeo), material(tentacleVertex, tentacleFragment));

    // 4本の口腕（帯）
    const armSegs = 20;
    const armPos = [];
    const armA = [];
    const armUV = [];
    const idx = [];
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const start = armPos.length / 3;
      for (let s = 0; s <= armSegs; s++) {
        for (const side of [-1, 1]) {
          armPos.push(0, 0, 0);
          armA.push(a);
          armUV.push(s / armSegs, side);
        }
        if (s < armSegs) {
          const v = start + s * 2;
          idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
        }
      }
    }
    const aGeo = new THREE.BufferGeometry();
    aGeo.setAttribute('position', new THREE.Float32BufferAttribute(armPos, 3));
    aGeo.setAttribute('aArm', new THREE.Float32BufferAttribute(armA, 1));
    aGeo.setAttribute('aUV', new THREE.Float32BufferAttribute(armUV, 2));
    aGeo.setIndex(idx);
    this.arms = new THREE.Mesh(instanced(aGeo), material(armVertex, armFragment));

    this.object = new THREE.Group();
    for (const m of [this.arms, this.tentacles, this.bells]) {
      m.frustumCulled = false;
      m.userData.speciesId = speciesId;
      this.object.add(m);
    }
    this.time = 0;
    this.update(0);
  }

  get group() {
    return this.object;
  }

  /** 光の色。暗い部屋の照明に合わせて変えられる。 */
  get light() {
    return this.uLight.value;
  }

  /** タップの当たり判定用に、位置の一覧を返す。 */
  positions() {
    return this.jellies.map((j) => j.pos);
  }

  /** 傘の向きの目標を選ぶ。壁や底や天井が近ければ、そこから離れる向きにする。 */
  chooseGoal(j) {
    const b = this.bounds;
    const r = this.r;
    const m = j.size * 1.5;
    const g = j.goal.set((r() - 0.5) * 1.2, 0.6 + r() * 0.8, (r() - 0.5) * 1.2);
    if (j.pos.y < b.min.y + m * 1.5) g.y += 2;
    if (j.pos.y > b.max.y - m * 1.5) g.y = -0.3 - r() * 0.4;
    for (const axis of ['x', 'z']) {
      if (j.pos[axis] < b.min[axis] + m) g[axis] += 1.2;
      if (j.pos[axis] > b.max[axis] - m) g[axis] -= 1.2;
    }
    g.normalize();
    j.goalTimer = range(r, 5, 14);
  }

  update(dt) {
    this.time += dt;
    this.uTime.value = this.time;
    const b = this.bounds;
    const r = this.r;
    this.jellies.forEach((j, i) => {
      // 休む / 泳ぐ
      j.restTimer -= dt;
      if (j.restTimer <= 0) {
        j.resting = !j.resting;
        j.restTimer = j.resting ? range(r, 3, 7) : range(r, 12, 35);
      }
      if (j.pos.y < b.min.y + j.size) j.resting = false;
      j.pulse += ((j.resting ? 0 : 1) - j.pulse) * (1 - Math.exp(-dt * 1.2));
      j.phase += dt * j.rate * (0.35 + 0.65 * j.pulse);

      // 傘の向き
      j.goalTimer -= dt;
      const m = j.size;
      const nearWall = j.pos.y < b.min.y + m || j.pos.y > b.max.y - m
        || j.pos.x < b.min.x + m || j.pos.x > b.max.x - m || j.pos.z < b.min.z + m || j.pos.z > b.max.z - m;
      if (j.goalTimer <= 0 || (nearWall && j.goalTimer > 1.5)) this.chooseGoal(j);
      const ang = j.axis.angleTo(j.goal);
      if (ang > 1e-4) {
        const ax = _v.crossVectors(j.axis, j.goal);
        if (ax.lengthSq() > 1e-10) j.axis.applyQuaternion(_q.setFromAxisAngle(ax.normalize(), Math.min(ang, 0.3 * dt))).normalize();
      }

      // 傘を縮めたときに、傘の向きへすっと進む。
      const push = Math.max(0, Math.sin(j.phase + 0.6));
      j.vel.addScaledVector(j.axis, push * push * j.pulse * j.size * 0.55 * dt);
      j.vel.y -= j.size * (j.resting ? 0.02 : 0.008) * dt;
      j.vel.x += Math.sin(this.time * 0.1 + j.drift) * j.size * 0.01 * dt;
      j.vel.z += Math.cos(this.time * 0.08 + j.drift) * j.size * 0.01 * dt;
      // 仲間と重ならないように、ゆるく押し合う。
      for (let k = 0; k < this.count; k++) {
        if (k === i) continue;
        const o = this.jellies[k];
        const minD = (j.size + o.size) * 0.6;
        const d = _w.copy(j.pos).sub(o.pos);
        const len = d.length();
        if (len < minD && len > 1e-4) j.vel.addScaledVector(d, ((minD - len) / minD / len) * j.size * 0.3 * dt);
      }
      j.vel.multiplyScalar(Math.exp(-dt * 0.9));
      j.pos.addScaledVector(j.vel, dt);
      // 範囲の外に出かけたら、やわらかく戻す。
      for (const axis of ['x', 'y', 'z']) {
        const lo = b.min[axis] + j.size * 0.5;
        const hi = b.max[axis] - j.size * 0.5;
        if (j.pos[axis] < lo) {
          j.pos[axis] += (lo - j.pos[axis]) * (1 - Math.exp(-dt * 2));
          j.vel[axis] = Math.max(j.vel[axis], 0);
        } else if (j.pos[axis] > hi) {
          j.pos[axis] += (hi - j.pos[axis]) * (1 - Math.exp(-dt * 2));
          j.vel[axis] = Math.min(j.vel[axis], 0);
        }
      }
      this.aJelly.setXYZW(i, j.pos.x, j.pos.y, j.pos.z, j.phase);
      this.aAxis.setXYZ(i, j.axis.x, j.axis.y, j.axis.z);
      this.aPulse.setX(i, j.pulse);
    });
    this.aJelly.needsUpdate = true;
    this.aAxis.needsUpdate = true;
    this.aPulse.needsUpdate = true;
  }

  dispose() {
    for (const m of [this.arms, this.tentacles, this.bells]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
