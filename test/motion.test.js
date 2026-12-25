import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Swimmer, Shoal } from '../src/motion/index.js';
import { rng } from '../src/util/rng.js';

// 胸びれで漕ぐ魚と、ホバリングの多い魚の泳ぎ方。
const LABRIFORM = { style: 'labriform', cruise: 0.9, dart: 3.5, weights: { cruise: 1.2, hover: 0.15, dart: 0.2, turn: 0.2 } };
const HOVERING = { style: 'labriform', cruise: 0.9, dart: 3.0, weights: { cruise: 0.8, hover: 1.0, dart: 0.22, turn: 0.35 }, durations: { cruise: [1.5, 5], hover: [1, 3.5], dart: [0.25, 0.6], turn: [0.4, 0.7] } };

const box = () => new THREE.Box3(new THREE.Vector3(-2, 0, -1), new THREE.Vector3(2, 2, 1));

function simulate(swimmers, ctx, seconds, each = () => {}) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    for (const s of swimmers) s.update(dt, ctx);
    each(t);
  }
}

test('泳いでいても範囲の外へ出ず、値が壊れない', () => {
  const r = rng(3);
  const ctx = { bounds: box() };
  const s = Array.from({ length: 6 }, () => new Swimmer({ position: new THREE.Vector3(0, 1, 0), size: 0.2, rng: r, profile: LABRIFORM }));
  ctx.neighbors = s;
  simulate(s, ctx, 120, () => {
    for (const f of s) {
      assert.ok(ctx.bounds.containsPoint(f.position), 'はみ出した');
      assert.ok(Number.isFinite(f.position.x + f.position.y + f.position.z + f.speed));
    }
  });
});

test('行動が切り替わり、速さに緩急がある', () => {
  const r = rng(5);
  const ctx = { bounds: box() };
  const s = new Swimmer({ position: new THREE.Vector3(0, 1, 0), size: 0.2, rng: r, profile: HOVERING });
  const states = new Set();
  let lo = Infinity;
  let hi = 0;
  simulate([s], ctx, 120, (t) => {
    states.add(s.state);
    if (t > 2) {
      lo = Math.min(lo, s.speed);
      hi = Math.max(hi, s.speed);
    }
  });
  for (const st of ['cruise', 'hover', 'dart', 'turn']) assert.ok(states.has(st), `${st} がなかった`);
  assert.ok(hi > lo * 5, `速さの幅が小さい: ${lo.toFixed(3)}〜${hi.toFixed(3)}`);
});

test('ダッシュのあとは尾を止めて滑る', () => {
  const r = rng(8);
  const ctx = { bounds: new THREE.Box3(new THREE.Vector3(-20, -20, -20), new THREE.Vector3(20, 20, 20)) };
  const s = new Swimmer({ position: new THREE.Vector3(), size: 0.2, rng: r });
  s.enter('dart', ctx);
  s.timer = 0.5;
  simulate([s], ctx, 0.5);
  const dashEffort = s.anim.effort;
  s.enter('hover', ctx);
  simulate([s], ctx, 0.4);
  assert.ok(s.speed > s.cruiseSpeed() * 0.5, 'まだ速さが残っているはず');
  assert.ok(s.anim.effort < dashEffort * 0.5, `滑っているのに尾をよく振っている: ${s.anim.effort} / ${dashEffort}`);
});

test('岩をよけて通る', () => {
  const r = rng(11);
  const rock = { center: new THREE.Vector3(0, 1, 0), radius: 0.4 };
  const ctx = { bounds: box(), obstacles: [rock] };
  const s = Array.from({ length: 5 }, () => new Swimmer({ position: new THREE.Vector3(-1.6, 1, 0), size: 0.15, rng: r }));
  let inside = 0;
  simulate(s, ctx, 60, () => {
    for (const f of s) if (f.position.distanceTo(rock.center) < rock.radius * 0.8) inside++;
  });
  assert.ok(inside < 60, `岩の中にいた回数: ${inside}`);
});

test('群れの驚きは近い魚から順に伝わる', () => {
  const r = rng(2);
  const swimmers = Array.from({ length: 12 }, (_, i) => new Swimmer({ position: new THREE.Vector3(i * 0.1, 1, 0), size: 0.1, rng: r }));
  const shoal = new Shoal({ swimmers, rng: r, center: new THREE.Vector3(0.5, 1, 0), radius: 0.5 });
  const before = shoal.spread;
  shoal.startle(new THREE.Vector3(0, 1, 0));
  const delays = swimmers.map((s) => s.pendingDart);
  for (let i = 1; i < delays.length; i++) assert.ok(delays[i] >= delays[i - 1], '遠い魚が先に驚いた');
  shoal.update(0.1);
  assert.ok(shoal.spread > before, '驚いたのに群れが広がらない');
});

test('天敵が近づくと逃げる', () => {
  const r = rng(4);
  const threat = { position: new THREE.Vector3(0.1, 1, 0), radius: 0.5 };
  const ctx = { bounds: box(), threats: [threat] };
  const s = new Swimmer({ position: new THREE.Vector3(0, 1, 0), size: 0.15, rng: r });
  simulate([s], ctx, 0.2);
  assert.equal(s.state, 'dart');
  simulate([s], ctx, 0.6);
  assert.ok(s.position.distanceTo(threat.position) > 0.3);
});

test('pursue: 決めた点へ向かい、驚いても寄り道せず、やめると自分で泳ぎだす', () => {
  const r = rng(11);
  const ctx = { bounds: box(), threats: [{ position: new THREE.Vector3(1.2, 1, 0), radius: 0.8 }] };
  const s = new Swimmer({ position: new THREE.Vector3(-1.5, 1, 0), size: 0.2, rng: r, profile: LABRIFORM });
  const goal = new THREE.Vector3(1.5, 1, 0);
  let closest = Infinity;
  s.pursue(goal, { speed: 2 });
  simulate([s], ctx, 8, () => {
    s.pursue(goal, { speed: 2 });
    closest = Math.min(closest, s.position.distanceTo(goal));
    assert.equal(s.state, 'cruise');
  });
  assert.ok(closest < 0.3, `行き先に届かない: ${closest}`);
  s.pursue(null);
  assert.equal(s.pursuit, null);
  const before = s.target.clone();
  simulate([s], ctx, 2);
  assert.ok(!s.target.equals(before), '自分で行き先を選んでいない');
});
