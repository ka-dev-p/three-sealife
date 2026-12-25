// three-sealife のお試しページ。水槽を1つ置いて、全部の生き物を泳がせる。
// 画面のどこかをタップすると、そこにいる魚が驚いて逃げる。
import * as THREE from 'three';
import { FishGroup, BaitBall, Manta, JellyField } from '../src/index.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05283c);
scene.fog = new THREE.FogExp2(0x05283c, 0.045);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 100);
scene.add(new THREE.HemisphereLight(0x9fdcff, 0x0a1a24, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(2, 8, 3);
scene.add(sun);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x8a7d62, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// 岩: 魚はこれを障害物としてよける。
const rocks = [
  { center: new THREE.Vector3(-1.2, 0.2, -0.5), radius: 0.6 },
  { center: new THREE.Vector3(1.4, 0.15, 0.3), radius: 0.5 },
];
for (const r of rocks) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r.radius, 3), new THREE.MeshStandardMaterial({ color: 0x4a4550, roughness: 0.9 }));
  m.position.copy(r.center);
  scene.add(m);
}

const reef = new THREE.Box3(new THREE.Vector3(-3, 0.3, -2), new THREE.Vector3(3, 2.4, 1.5));
const clown = new FishGroup({ species: 'clownfish', count: 3, length: 0.17, bounds: reef, home: new THREE.Vector3(0, 0.7, 0), homeWeight: 0.9, homeRadius: 0.4, obstacles: rocks, seed: 1 });
const tang = new FishGroup({ species: 'blueTang', count: 4, length: 0.32, bounds: reef, obstacles: rocks, seed: 2 });
const butterfly = new FishGroup({ species: 'butterflyfish', count: 4, length: 0.24, bounds: reef, obstacles: rocks, seed: 3 });
const chromis = new FishGroup({ species: 'chromis', count: 24, length: 0.1, bounds: reef, shoal: { center: new THREE.Vector3(0.8, 1.6, -0.8), radius: 0.8 }, obstacles: rocks, seed: 4 });
const groups = [clown, tang, butterfly, chromis];
for (const g of groups) g.avoid(...groups);

const deep = new THREE.Box3(new THREE.Vector3(-9, 2.5, -16), new THREE.Vector3(9, 8, -5));
const mantas = [new Manta({ bounds: deep, size: 2.6, seed: 3 }), new Manta({ bounds: deep, size: 2.1, seed: 4 })];
mantas[0].avoid(mantas[1]);
mantas[1].avoid(mantas[0]);
const sardines = new BaitBall({ count: 700, center: new THREE.Vector3(0, 0, -10), radius: [1.2, 3.2], height: [3, 7], speed: 1.1, size: 0.22, threats: mantas.map((m) => m.threat) });
const jellies = new JellyField({ bounds: new THREE.Box3(new THREE.Vector3(3.5, 0.4, -4), new THREE.Vector3(6.5, 3.4, -2)), count: 8, size: [0.35, 0.6] });

const all = [...groups, ...mantas, sardines, jellies];
for (const c of all) scene.add(c.object);

// タップした先の魚を驚かせる。
const ray = new THREE.Raycaster();
addEventListener('pointerdown', (e) => {
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
  const p = ray.ray.at(camera.position.distanceTo(new THREE.Vector3(0, 1.2, 0)), new THREE.Vector3());
  for (const g of groups) g.startle(p, 0.8);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ?t=秒 で、その時間まで先に進めてから表示する（見た目の確認用）。
const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'reef';
let time = 0;
const step = (dt) => {
  time += dt;
  for (const c of all) c.update(dt);
};
for (let t = 0, end = Number(params.get('t') ?? 0); t < end; t += 1 / 30) step(1 / 30);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  step(Math.min(clock.getDelta(), 0.05));
  if (view === 'deep') {
    camera.position.set(0, 2.5, 4);
    camera.lookAt(0, 4.5, -10);
  } else if (view === 'clown') {
    camera.position.set(0.6, 0.9, 1.4);
    camera.lookAt(0, 0.7, 0);
  } else if (view === 'jelly') {
    camera.position.set(5, 1.8, 1.5);
    camera.lookAt(5, 1.8, -3);
  } else {
    const a = time * 0.05;
    camera.position.set(Math.sin(a) * 1.2, 1.4, 4.2 + Math.cos(a) * 0.3);
    camera.lookAt(0, 1.1, -0.3);
  }
  renderer.render(scene, camera);
});
