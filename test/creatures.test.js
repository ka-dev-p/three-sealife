import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FishGroup, BaitBall, Manta, JellyField } from '../src/index.js';

const step = (o, seconds, each = () => {}) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    o.update(1 / 60);
    each(t);
  }
};

test('FishGroup: 群れで泳ぎ、ほかの群れともぶつからない', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(-2, 0, -1), new THREE.Vector3(2, 2, 1));
  const a = new FishGroup({ species: 'chromis', count: 20, length: 0.1, bounds, shoal: { radius: 0.5 }, seed: 1 });
  const b = new FishGroup({ species: 'blueTang', count: 3, length: 0.3, bounds, seed: 2 });
  a.avoid(b);
  b.avoid(a);
  step({ update: (dt) => (a.update(dt), b.update(dt)) }, 30);
  assert.equal(a.mesh.count, 20);
  for (const p of [...a.positions(), ...b.positions()]) assert.ok(bounds.containsPoint(p));
  const c = a.shoal.anchor;
  const far = Math.max(...a.positions().map((p) => p.distanceTo(c)));
  assert.ok(far < 1.5, `群れがばらけすぎ: ${far}`);
});

test('FishGroup: どの種も作れて、値が壊れない', async () => {
  const { FISH_SPECIES } = await import('../src/index.js');
  const bounds = new THREE.Box3(new THREE.Vector3(-2, 0, -1), new THREE.Vector3(2, 2, 1));
  for (const species of Object.keys(FISH_SPECIES)) {
    const g = new FishGroup({ species, count: 2, length: 0.3, bounds, seed: 9 });
    step(g, 3);
    for (const p of g.positions()) assert.ok(Number.isFinite(p.x + p.y + p.z), species);
  }
});

test('FishGroup: 知らない種はエラーにする', () => {
  assert.throws(() => new FishGroup({ species: 'nope', count: 1, length: 1, bounds: new THREE.Box3() }));
});

test('BaitBall: 天敵のまわりに穴があき、反転すると向きが変わる', () => {
  const threat = { position: new THREE.Vector3(2, 3, 0), radius: 1 };
  const ball = new BaitBall({ count: 300, center: new THREE.Vector3(), radius: [1.5, 2.5], height: [2, 4], speed: 1, threats: [threat], seed: 3 });
  step(ball, 3);
  const close = ball.fish.filter((f) => f.pos.distanceTo(threat.position) < 0.4).length;
  assert.ok(close < 5, `天敵のすぐそばに ${close} 匹いる`);
  const f = ball.fish[0];
  const dirBefore = f.dir;
  ball.reverse();
  step(ball, 6);
  assert.ok(Math.sign(f.dir) === -Math.sign(dirBefore), '反転していない');
});

test('Manta: 範囲の中を泳ぎ、宙返りして元に戻る', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(-6, 1, -10), new THREE.Vector3(6, 6, -2));
  const m = new Manta({ bounds, size: 2.4, seed: 2 });
  m.position.set(0, 2, -6);
  m.loopTimer = 0.01;
  let looped = false;
  step(m, 30, () => {
    if (m.state === 'loop') looped = true;
    assert.ok(bounds.containsPoint(m.position));
  });
  assert.ok(looped, '宙返りしなかった');
  assert.equal(m.state, 'cruise');
  assert.ok(Math.abs(m.heading.y) < 0.5);
});

test('JellyField: 範囲の中を漂い、ときどき休む', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(-3, 0, -1), new THREE.Vector3(3, 3, 0));
  const field = new JellyField({ bounds, count: 12, size: [0.3, 0.6] });
  let rested = false;
  const pad = new THREE.Box3().copy(bounds).expandByScalar(0.3);
  step(field, 90, () => {
    if (field.jellies.some((j) => j.resting)) rested = true;
    for (const p of field.positions()) assert.ok(pad.containsPoint(p));
  });
  assert.ok(rested);
});

test('FishGroup: ツマグロは範囲の中を泳ぎ、小魚より曲がるのが遅い', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(-6, 0, -2), new THREE.Vector3(6, 4, 2));
  const shark = new FishGroup({ species: 'blacktipShark', count: 2, length: 1.4, bounds, seed: 5 });
  step(shark, 30, () => {
    for (const p of shark.positions()) assert.ok(bounds.containsPoint(p));
  });
  const s = shark.swimmers[0].profile;
  const c = new FishGroup({ species: 'chromis', count: 1, length: 0.1, bounds, seed: 6 }).swimmers[0].profile;
  assert.ok(s.sharpTurnRate < c.sharpTurnRate);
});
