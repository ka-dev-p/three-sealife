// 1匹の魚の動き。描画には触らず、位置・向き・ひれの動かし方だけを計算する。
//
// 速さを直接いじらず、「向き」と「速さ」を別々に持つ。
// 向きは1秒あたりに曲がれる角度まで、速さは加速と水の抵抗で変わる。
// こうすると、ダッシュのあと尾を止めてすーっと滑る、急に向きを変えるときに体が曲がる、
// といった魚らしい動きが、特別な処理なしで出てくる。
import * as THREE from 'three';
import { pickWeighted, range } from '../util/rng.js';

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/**
 * 泳ぎ方の設定。速さは体長あたり（体長/秒）で書くので、大きさを変えても同じ泳ぎに見える。
 * @typedef {object} SwimProfile
 * @property {'caudal'|'labriform'} style  caudal は尾で進む魚、labriform は胸びれで漕ぐ魚。
 * @property {number} cruise       ふだんの速さ（体長/秒）
 * @property {number} dart         ダッシュのときの、ふだんに対する倍率
 * @property {number} hover        ホバリング中の速さ（体長/秒）
 * @property {number} turnRate     ふだん曲がれる速さ（ラジアン/秒）
 * @property {number} sharpTurnRate 急旋回やダッシュのときに曲がれる速さ
 * @property {number} accel        加速の強さ（体長/秒²）
 * @property {number} drag         水の抵抗。小さいほど長く滑る
 * @property {number} beat         尾の振りの基本の速さ（ラジアン/秒）
 * @property {number} maxPitch     上下に向ける角度の上限（ラジアン）
 * @property {number} bank         曲がるときに体を傾ける強さ
 * @property {number} [hoverPitch] ホバリング中に頭を下げる角度（サンゴをつつく魚など）
 * @property {Record<string, number>} weights つぎの行動の選ばれやすさ（cruise, hover, dart, turn）
 * @property {Record<string, [number, number]>} durations 行動ごとの長さ（秒）
 */

/** 尾で進む魚の、ほどよい初期値。 */
export const DEFAULT_PROFILE = {
  style: 'caudal',
  cruise: 0.8,
  dart: 3.2,
  hover: 0.05,
  turnRate: 1.6,
  sharpTurnRate: 6,
  accel: 4,
  drag: 1.2,
  beat: 9,
  maxPitch: 0.45,
  bank: 0.5,
  hoverPitch: 0,
  weights: { cruise: 1, hover: 0.3, dart: 0.15, turn: 0.2 },
  durations: { cruise: [3, 9], hover: [1.5, 4], dart: [0.35, 0.9], turn: [0.5, 0.9] },
};

/**
 * 個体差。同じ種でも、せっかちな個体やのんびりした個体ができる。
 * @param {() => number} r 乱数
 * @param {number} [spread] 個体差の大きさ。0 で全員同じ。
 */
export function makePersonality(r, spread = 1) {
  const v = (a) => 1 + (r() * 2 - 1) * a * spread;
  return {
    pace: v(0.15), // 速さ
    restless: v(0.45), // 行動を切り替える早さ
    burst: v(0.5), // ダッシュしやすさ
    calm: v(0.4), // ホバリングしやすさ
    beat: v(0.12), // 尾の振りの速さ
  };
}

/**
 * まわりの状況。群れ全体で1つ作って、毎フレーム Swimmer.update に渡す。
 * @typedef {object} SwimContext
 * @property {THREE.Box3} bounds  泳げる範囲
 * @property {Array<{center: THREE.Vector3, radius: number}>} [obstacles] 避ける球
 * @property {Array<{position: THREE.Vector3, radius: number}>} [threats] 逃げる相手（大きな魚、手など）
 * @property {Swimmer[]} [neighbors] ぶつからないようにする相手
 * @property {THREE.Vector3|null} [home] なわばりの中心
 * @property {number} [homeRadius]
 * @property {number} [homeWeight] 0〜1。目的地をなわばりの中から選ぶ割合
 * @property {(s: Swimmer) => THREE.Vector3|null} [flock] 群れで泳ぐときの「行きたい位置」
 * @property {(s: Swimmer) => THREE.Vector3|null} [align] 群れで泳ぐときの「そろえたい向き」
 */

export class Swimmer {
  /**
   * @param {object} o
   * @param {THREE.Vector3} o.position
   * @param {number} o.size 体長
   * @param {() => number} o.rng
   * @param {Partial<SwimProfile>} [o.profile]
   * @param {ReturnType<typeof makePersonality>} [o.personality]
   */
  constructor({ position, size, rng, profile = {}, personality }) {
    this.profile = { ...DEFAULT_PROFILE, ...profile, weights: { ...DEFAULT_PROFILE.weights, ...profile.weights }, durations: { ...DEFAULT_PROFILE.durations, ...profile.durations } };
    this.r = rng;
    this.me = personality ?? makePersonality(rng);
    this.size = size;
    this.position = position.clone();
    this.heading = new THREE.Vector3(rng() - 0.5, (rng() - 0.5) * 0.2, rng() - 0.5).normalize();
    this.speed = this.cruiseSpeed() * 0.6;
    this.desiredSpeed = this.speed;
    this.target = this.position.clone();
    /** いまの行動。cruise（巡航）、hover（その場で休む）、dart（ダッシュ）、turn（急旋回） */
    this.state = 'cruise';
    this.timer = range(rng, 0.5, 4);
    this.quaternion = new THREE.Quaternion();
    this.yawRate = 0;
    this.roll = 0;
    this.pitchBias = 0;
    /** ひれと体の動き。描画側がシェーダーに渡す。 */
    this.anim = { tailPhase: rng() * 10, tailAmp: 0, finPhase: rng() * 10, finAmp: 0, bend: 0, effort: 0 };
    this.pendingDart = -1;
    /** pursue で決めた行き先。null のあいだは自分で行き先を選ぶ。 */
    this.pursuit = null;
    this.age = 0;
    this.prevHeading = this.heading.clone();
  }

  cruiseSpeed() {
    return this.profile.cruise * this.me.pace * this.size;
  }

  /** delay 秒後にダッシュさせる。群れの中で驚きが伝わっていくときに使う。 */
  startle(delay = 0, away = null) {
    if (this.state === 'dart') return;
    if (this.pendingDart >= 0 && this.pendingDart <= delay) return;
    this.pendingDart = delay;
    this.startleAway = away ? away.clone() : null;
  }

  /**
   * point に向かってまっすぐ泳がせる。追いかけっこの鬼や、プレイヤーが操る魚に使う。
   * 毎フレーム呼んで行き先を更新してよい。null を渡すと、自分で行き先を選ぶ泳ぎに戻る。
   * 向かっているあいだは、驚きや群れより行き先を優先する。壁・岩・仲間はそのままよける。
   * @param {THREE.Vector3|null} point
   * @param {{ speed?: number, sharp?: boolean }} [o]
   *   speed はふだんの速さに対する倍率。sharp なら急旋回の速さで曲がる。
   */
  pursue(point, { speed = 1, sharp = false } = {}) {
    if (!point) {
      if (this.pursuit) {
        this.pursuit = null;
        this.timer = 0;
      }
      return this;
    }
    this.pursuit ??= { point: new THREE.Vector3(), speed: 1, sharp: false };
    this.pursuit.point.copy(point);
    this.pursuit.speed = speed;
    this.pursuit.sharp = sharp;
    return this;
  }

  /** つぎの行動を選ぶ。 */
  chooseState(ctx) {
    const w = { ...this.profile.weights };
    w.dart *= this.me.burst;
    w.hover *= this.me.calm;
    // 同じ行動が続きすぎないように、いまの行動は少し選ばれにくくする。
    if (w[this.state] !== undefined) w[this.state] *= 0.5;
    this.enter(pickWeighted(this.r, w), ctx);
  }

  enter(state, ctx, away = null) {
    const p = this.profile;
    this.state = state;
    const [a, b] = p.durations[state] ?? [1, 3];
    this.timer = range(this.r, a, b) / (state === 'cruise' || state === 'hover' ? this.me.restless : 1);
    if (state === 'cruise') {
      this.target = this.randomPoint(ctx);
    } else if (state === 'hover') {
      this.target = this.position.clone();
    } else if (state === 'dart' || state === 'turn') {
      // 今の向きから大きく外れた方向へ。逃げる相手がいれば、その反対側へ。
      const dir = _a.copy(this.heading);
      if (away) {
        dir.copy(this.position).sub(away).setY(0);
        if (dir.lengthSq() < 1e-6) dir.copy(this.heading);
        dir.normalize();
      } else {
        const ang = (this.r() < 0.5 ? -1 : 1) * (state === 'turn' ? range(this.r, 1.6, 3.0) : range(this.r, 0.5, 2.2));
        dir.applyAxisAngle(UP, ang);
      }
      dir.y += (this.r() - 0.5) * 0.4;
      dir.normalize();
      const dist = this.size * (state === 'dart' ? range(this.r, 4, 9) : range(this.r, 2, 4));
      this.target = this.clampInside(this.position.clone().addScaledVector(dir, dist), ctx);
    }
  }

  randomPoint(ctx) {
    const r = this.r;
    const b = ctx.bounds;
    if (ctx.home && r() < (ctx.homeWeight ?? 0)) {
      const rad = ctx.homeRadius ?? 0.4;
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rad;
      return this.clampInside(new THREE.Vector3(Math.cos(a) * d, (r() - 0.35) * rad * 0.8, Math.sin(a) * d).add(ctx.home), ctx);
    }
    return new THREE.Vector3(
      THREE.MathUtils.lerp(b.min.x, b.max.x, r()),
      THREE.MathUtils.lerp(b.min.y, b.max.y, r()),
      THREE.MathUtils.lerp(b.min.z, b.max.z, r()),
    );
  }

  clampInside(p, ctx) {
    const m = this.size * 0.8;
    const b = ctx.bounds;
    p.x = THREE.MathUtils.clamp(p.x, b.min.x + m, b.max.x - m);
    p.y = THREE.MathUtils.clamp(p.y, b.min.y + m, b.max.y - m);
    p.z = THREE.MathUtils.clamp(p.z, b.min.z + m, b.max.z - m);
    return p;
  }

  /**
   * 1フレーム進める。
   * @param {number} dt 秒
   * @param {SwimContext} ctx
   */
  update(dt, ctx) {
    if (dt <= 0) return;
    const p = this.profile;
    this.age += dt;

    // 行動の切り替え
    const chase = this.pursuit;
    if (chase) {
      this.state = 'cruise';
      this.pendingDart = -1;
      this.target.copy(chase.point);
    } else {
      if (this.pendingDart >= 0) {
        this.pendingDart -= dt;
        if (this.pendingDart < 0) this.enter('dart', ctx, this.startleAway);
      }
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.state === 'dart' || this.state === 'turn') this.enter('cruise', ctx);
        else this.chooseState(ctx);
      }
      if (this.state === 'cruise' && this.position.distanceTo(this.target) < this.size * 1.5) this.chooseState(ctx);
    }

    // 行きたい向き
    const want = _a.set(0, 0, 0);
    const flockPos = chase ? null : ctx.flock?.(this);
    const to = _b.copy(flockPos && this.state !== 'dart' ? flockPos : this.target).sub(this.position);
    const dist = to.length();
    if (this.state === 'hover') {
      // その場にとどまる。大きくずれたときだけ戻り、それ以外はゆっくり見回す。
      if (dist > this.size * 0.8) want.addScaledVector(to, 1 / dist);
      else want.copy(this.heading).applyAxisAngle(UP, Math.sin(this.age * 0.6 + this.me.calm * 7) * 0.4);
    } else if (dist > 1e-6) {
      want.addScaledVector(to, 1 / dist);
    }
    const alignDir = chase ? null : ctx.align?.(this);
    if (alignDir && this.state !== 'dart') want.addScaledVector(alignDir, 0.8);

    let urgency = 0;
    urgency = Math.max(urgency, this.avoidNeighbors(want, ctx));
    urgency = Math.max(urgency, this.avoidBounds(want, ctx));
    urgency = Math.max(urgency, this.avoidObstacles(want, ctx));
    if (!chase) this.fleeThreats(ctx);

    if (want.lengthSq() < 1e-8) want.copy(this.heading);
    want.normalize();
    // 上下に向きすぎない。
    const maxY = Math.sin(this.state === 'hover' ? p.maxPitch * 0.5 : p.maxPitch);
    want.y = THREE.MathUtils.clamp(want.y, -maxY, maxY);
    want.normalize();

    // 速さの目標
    const cruise = this.cruiseSpeed();
    const pace = 0.8 + 0.2 * Math.sin(this.age * 0.5 + this.me.pace * 20) + 0.1 * Math.sin(this.age * 1.7 + this.me.beat * 30);
    if (this.state === 'hover') this.desiredSpeed = p.hover * this.size;
    else if (this.state === 'dart') this.desiredSpeed = cruise * p.dart * (this.timer > 0.15 ? 1 : 0.3);
    else if (this.state === 'turn') this.desiredSpeed = cruise * 0.8;
    else if (chase) this.desiredSpeed = cruise * chase.speed;
    else this.desiredSpeed = cruise * pace * THREE.MathUtils.clamp(dist / (this.size * 3), 0.35, 1);
    this.desiredSpeed *= 1 + urgency * 0.3;

    // 向きを変える。曲がれる角度には上限がある。
    const sharp = this.state === 'dart' || this.state === 'turn' || urgency > 0.6 || !!chase?.sharp;
    const rate = (sharp ? p.sharpTurnRate : p.turnRate) * (this.state === 'hover' ? 0.6 : 1);
    this.prevHeading.copy(this.heading);
    const ang = this.heading.angleTo(want);
    if (ang > 1e-5) {
      const axis = _x.crossVectors(this.heading, want);
      if (axis.lengthSq() < 1e-10) axis.copy(UP);
      axis.normalize();
      this.heading.applyQuaternion(_q.setFromAxisAngle(axis, Math.min(ang, rate * dt))).normalize();
    }
    // 左右に曲がった速さ（左が正）。体の曲がりと傾きに使う。
    const prevYaw = Math.atan2(this.prevHeading.x, this.prevHeading.z);
    const yaw = Math.atan2(this.heading.x, this.heading.z);
    let dYaw = yaw - prevYaw;
    if (dYaw > Math.PI) dYaw -= Math.PI * 2;
    if (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.yawRate += (dYaw / dt - this.yawRate) * (1 - Math.exp(-dt * 10));

    // 速さを変える。速くするときは加速、遅くするときは水の抵抗でゆっくり落ちる（滑る）。
    const before = this.speed;
    if (this.desiredSpeed > this.speed) {
      const acc = p.accel * this.size * (this.state === 'dart' ? 2.5 : 1);
      this.speed = Math.min(this.desiredSpeed, this.speed + acc * dt);
    } else {
      this.speed += (this.desiredSpeed - this.speed) * (1 - Math.exp(-p.drag * dt));
    }
    const gaining = (this.speed - before) / dt / (p.accel * this.size);
    this.position.addScaledVector(this.heading, this.speed * dt);
    if (this.state === 'hover') this.position.y += Math.sin(this.age * 1.3 + this.me.calm * 9) * this.size * 0.04 * dt;
    this.clampInside(this.position, ctx);

    this.animate(dt, gaining);
    this.orient(dt);
  }

  /** 仲間とぶつからないように押し返す。押された強さ（0〜1）を返す。 */
  avoidNeighbors(want, ctx) {
    let worst = 0;
    const list = ctx.neighbors;
    if (!list) return 0;
    for (const o of list) {
      if (o === this) continue;
      const minD = (this.size + o.size) * 0.75;
      const dx = this.position.x - o.position.x;
      const dy = this.position.y - o.position.y;
      const dz = this.position.z - o.position.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= minD * minD || d2 < 1e-10) continue;
      const d = Math.sqrt(d2);
      const k = (minD - d) / minD;
      want.x += (dx / d) * k * 2;
      want.y += (dy / d) * k * 1;
      want.z += (dz / d) * k * 2;
      worst = Math.max(worst, k);
    }
    return worst;
  }

  /** 少し先を見て、壁に近づく前に内側へ曲がる。 */
  avoidBounds(want, ctx) {
    const b = ctx.bounds;
    const look = this.size * 2.5 + this.speed * 0.8;
    const ahead = _y.copy(this.position).addScaledVector(this.heading, look);
    const margin = this.size * 1.2;
    let worst = 0;
    for (const axis of ['x', 'y', 'z']) {
      const lo = b.min[axis] + margin;
      const hi = b.max[axis] - margin;
      const span = Math.max(hi - lo, 1e-3);
      if (ahead[axis] < lo) {
        const k = Math.min(1, (lo - ahead[axis]) / Math.min(look, span));
        want[axis] += k * 3;
        worst = Math.max(worst, k);
      } else if (ahead[axis] > hi) {
        const k = Math.min(1, (ahead[axis] - hi) / Math.min(look, span));
        want[axis] -= k * 3;
        worst = Math.max(worst, k);
      }
    }
    return worst;
  }

  /** 岩やサンゴなど、球で表した障害物をよける。 */
  avoidObstacles(want, ctx) {
    if (!ctx.obstacles) return 0;
    let worst = 0;
    const look = this.size * 2 + this.speed * 0.6;
    for (const o of ctx.obstacles) {
      const reach = o.radius + this.size * 0.8;
      for (const t of [0.5, 1]) {
        const ahead = _y.copy(this.position).addScaledVector(this.heading, look * t);
        const d = ahead.distanceTo(o.center);
        if (d < reach) {
          const k = (reach - d) / reach;
          const away = ahead.sub(o.center).normalize();
          want.addScaledVector(away, k * 3);
          worst = Math.max(worst, k);
          break;
        }
      }
    }
    return worst;
  }

  fleeThreats(ctx) {
    if (!ctx.threats || this.state === 'dart') return;
    for (const t of ctx.threats) {
      if (this.position.distanceTo(t.position) < t.radius) {
        this.startle(0, t.position);
        return;
      }
    }
  }

  /** ひれと体の動きを決める。力を入れているときだけ尾をよく振る。 */
  animate(dt, gaining) {
    const p = this.profile;
    const a = this.anim;
    const rel = this.speed / Math.max(this.cruiseSpeed(), 1e-6);
    const gliding = this.desiredSpeed < this.speed * 0.85;
    let effort = rel * 0.55 + Math.max(0, gaining) * 0.8;
    if (gliding) effort *= 0.25;
    if (this.state === 'turn') effort += 0.3;
    a.effort += (effort - a.effort) * (1 - Math.exp(-dt * 6));
    const e = a.effort;
    const beat = p.beat * this.me.beat;
    if (p.style === 'labriform') {
      // 胸びれで漕ぐ。速いときやダッシュのときだけ尾も使う。
      const tail = THREE.MathUtils.smoothstep(e, 0.9, 1.6);
      a.tailPhase += dt * beat * (0.6 + tail);
      a.tailAmp = 0.006 + 0.055 * tail;
      a.finPhase += dt * beat * (0.55 + 0.4 * Math.min(e, 1.2));
      a.finAmp = this.state === 'hover' ? 0.55 : 0.35 + 0.5 * Math.min(e, 1) * (1 - tail * 0.6);
    } else {
      a.tailPhase += dt * beat * (0.35 + 0.85 * Math.min(e, 1.8));
      a.tailAmp = 0.01 + 0.05 * Math.min(e, 1.3);
      a.finPhase += dt * beat * 0.6;
      // 止まっているときほど胸びれをぱたぱた動かして姿勢を保つ。
      a.finAmp = this.state === 'hover' ? 0.5 : 0.15 + 0.1 * (1 - Math.min(rel, 1));
    }
    // 曲がる向きに体をしならせる。
    a.bend += (THREE.MathUtils.clamp(this.yawRate * 0.05, -0.12, 0.12) - a.bend) * (1 - Math.exp(-dt * 8));
  }

  /** 進む向きから姿勢を作る。曲がるときは内側へ傾く。 */
  orient(dt) {
    const p = this.profile;
    const targetRoll = THREE.MathUtils.clamp(-this.yawRate * p.bank * 0.25, -0.6, 0.6);
    this.roll += (targetRoll - this.roll) * (1 - Math.exp(-dt * 4));
    const wantPitch = this.state === 'hover' ? -(p.hoverPitch ?? 0) : 0;
    this.pitchBias += (wantPitch - this.pitchBias) * (1 - Math.exp(-dt * 1.5));
    const z = _a.copy(this.heading);
    if (this.pitchBias !== 0) {
      const flat = _b.set(z.x, 0, z.z);
      if (flat.lengthSq() > 1e-8) {
        const side = _x.crossVectors(UP, flat.normalize()).normalize();
        z.applyAxisAngle(side, -this.pitchBias).normalize();
      }
    }
    const x = _x.crossVectors(UP, z);
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0);
    x.normalize();
    const y = _y.crossVectors(z, x).normalize();
    _m.makeBasis(x, y, z);
    this.quaternion.setFromRotationMatrix(_m);
    this.quaternion.multiply(_q.setFromAxisAngle(_b.set(0, 0, 1), this.roll));
  }
}
