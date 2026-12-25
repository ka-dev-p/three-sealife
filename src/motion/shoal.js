// 小さな群れ（デバスズメダイなど）のまとまり方。描画には触らない。
//
// 群れの中心（アンカー）が範囲の中をゆっくり移動し、1匹ずつは中心からの持ち場を目指す。
// 持ち場までの距離（密度）は、ゆっくり詰まったり広がったりする。
// 1匹が驚くと、近い仲間から順に驚きが伝わり、群れがぱっと広がってから、また集まる。
import * as THREE from 'three';
import { range } from '../util/rng.js';

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();

export class Shoal {
  /**
   * @param {object} o
   * @param {import('./swimmer.js').Swimmer[]} o.swimmers
   * @param {() => number} o.rng
   * @param {THREE.Vector3} o.center 群れが動き回る場所の中心
   * @param {number} o.radius 群れが動き回る範囲の半径
   * @param {number} [o.spacing] 仲間どうしの間隔（体長の何倍か）
   * @param {number} [o.waveSpeed] 驚きが伝わる速さ（体長/秒）
   */
  constructor({ swimmers, rng, center, radius, spacing = 1.6, waveSpeed = 10 }) {
    this.swimmers = swimmers;
    this.r = rng;
    this.center = center.clone();
    this.radius = radius;
    this.spacing = spacing;
    this.waveSpeed = waveSpeed;
    this.size = swimmers.reduce((a, s) => a + s.size, 0) / Math.max(swimmers.length, 1);
    this.anchor = this.center.clone();
    this.anchorVel = new THREE.Vector3();
    this.goal = this.center.clone();
    this.mode = 'move';
    this.timer = range(rng, 4, 8);
    this.spread = 1;
    this.flash = 0;
    this.spin = 0;
    this.time = rng() * 100;
    this.cooldown = 3;
    this.heading = new THREE.Vector3(1, 0, 0);
    // 持ち場は、少し平たい球の中に散らす。
    const span = Math.cbrt(swimmers.length) * this.size * spacing * 0.6;
    this.slots = swimmers.map(() => {
      const a = rng() * Math.PI * 2;
      const u = rng() * 2 - 1;
      const rr = Math.cbrt(rng()) * span;
      const s = Math.sqrt(1 - u * u);
      return new THREE.Vector3(Math.cos(a) * s * rr, u * rr * 0.55, Math.sin(a) * s * rr);
    });
    this.slotPos = swimmers.map(() => new THREE.Vector3());
    this.index = new Map(swimmers.map((s, i) => [s, i]));
    this.flock = (s) => this.slotPos[this.index.get(s)] ?? null;
    this.align = (s) => (this.mode === 'mill' ? null : this.heading);
  }

  /** point の近くにいる仲間から順に、驚きを伝える。 */
  startle(point) {
    for (const s of this.swimmers) {
      const d = s.position.distanceTo(point);
      s.startle(d / (this.waveSpeed * this.size), point);
    }
    this.flash = 1;
    this.cooldown = range(this.r, 4, 8);
  }

  /**
   * @param {number} dt
   * @param {{ threats?: Array<{position: THREE.Vector3, radius: number}> }} [ctx]
   */
  update(dt, ctx = {}) {
    this.time += dt;
    this.cooldown -= dt;
    this.timer -= dt;
    if (this.timer <= 0) {
      // 移動と、その場でぐるぐる回る（ミル）を交互に。
      if (this.mode === 'move' && this.r() < 0.4) {
        this.mode = 'mill';
        this.timer = range(this.r, 4, 9);
        this.spinDir = this.r() < 0.5 ? -1 : 1;
      } else {
        this.mode = 'move';
        this.timer = range(this.r, 5, 11);
        const a = this.r() * Math.PI * 2;
        const d = Math.sqrt(this.r()) * this.radius;
        this.goal.set(Math.cos(a) * d, (this.r() - 0.5) * this.radius * 0.5, Math.sin(a) * d).add(this.center);
      }
    }
    // ときどき、何もなくても1匹が驚く（群れがぴくっと揺れる）。
    if (this.cooldown <= 0 && this.r() < dt / 20) {
      const s = this.swimmers[Math.floor(this.r() * this.swimmers.length)];
      this.startle(_v.copy(s.position).addScaledVector(s.heading, s.size * 2));
    }
    if (ctx.threats && this.cooldown <= 0) {
      for (const t of ctx.threats) {
        if (this.anchor.distanceTo(t.position) < t.radius + this.radius * 0.3) {
          this.startle(t.position);
          break;
        }
      }
    }

    // アンカーを動かす。
    const speed = this.size * (this.mode === 'mill' ? 0.15 : 0.9);
    const to = _v.copy(this.goal).sub(this.anchor);
    if (this.mode === 'mill') to.multiplyScalar(0.1);
    if (to.length() > speed) to.setLength(speed);
    this.anchorVel.lerp(to, 1 - Math.exp(-dt * 0.8));
    this.anchor.addScaledVector(this.anchorVel, dt);
    if (this.anchorVel.lengthSq() > 1e-8) this.heading.lerp(_v.copy(this.anchorVel).normalize(), 1 - Math.exp(-dt * 1.5)).normalize();

    // 密度: ゆっくりした呼吸と、驚いたときの広がり。
    this.flash = Math.max(0, this.flash - dt * 0.35);
    const breathe = 1 + 0.28 * Math.sin(this.time * 0.21) + 0.12 * Math.sin(this.time * 0.57 + 1.3);
    this.spread = breathe * (1 + this.flash * 1.4);
    this.spin += dt * (this.mode === 'mill' ? 0.5 * this.spinDir : 0);
    const turn = Math.atan2(this.heading.x, this.heading.z);
    this.slots.forEach((slot, i) => {
      this.slotPos[i].copy(slot).multiplyScalar(this.spread).applyAxisAngle(UP, turn + this.spin).add(this.anchor);
    });
  }
}
