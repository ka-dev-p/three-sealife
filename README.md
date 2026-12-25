# three-sealife

three.js で泳ぐ海の生き物です。サンゴ礁の魚4種、イワシの大きな群れ、マンタ、ミズクラゲを、モデルファイルを使わずにコードだけで作ります。
形と模様はシェーダー、泳ぎは小さな計算の組み合わせなので、ファイルを読み込む待ち時間がなく、数百匹でもスマホで動きます。

もとは水族館アプリ「くるくる水族館」の館内シーンのために書いたものを、ほかのアプリやゲームでも使えるように切り出しました。

## できること

- **魚**（`FishGroup`）: カクレクマノミ、ナンヨウハギ、チョウチョウウオ、デバスズメダイ、ツマグロ（サメ）、フグ。種ごとに泳ぎ方が違います。ハギやチョウチョウウオは胸びれで漕ぎ、急ぐときだけ尾を使います。ツマグロは尾をゆっくり振って長く滑り、大きな弧を描いて曲がります。
- **イワシの群れ**（`BaitBall`）: 千匹ほどを一度に描きます。縦長の渦、丸い玉、横に流れる帯のあいだをゆっくり行き来し、ときどき下の魚から順に向きを反転します。マンタなどが近づくと群れに穴があきます。
- **マンタ**（`Manta`）: 上るときは羽ばたき、下るときは翼を少し上げて滑空します。曲がるときは大きく傾き、ごくたまに宙返りします。
- **ミズクラゲ**（`JellyField`）: 1匹ずつ脈のリズムが違い、傘を縮めたときだけ傘の向きへ進みます。ときどき休んでゆっくり沈みます。

魚は1匹ずつ「巡航・ホバリング・ダッシュ・急旋回」を切り替えます。速さを変えるときは加速と水の抵抗で変わるので、ダッシュのあとに尾を止めてすーっと滑る動きが自然に出ます。壁や岩は少し手前から避け、仲間とはぶつからず、群れでは1匹の驚きが近い魚から順に伝わります。同じ種でも、せっかちな個体やのんびりした個体がいます。

## 使い方

npm にはまだ公開していません。公開後は次のように入れます。

```sh
npm install three three-sealife
```

```js
import * as THREE from 'three';
import { FishGroup, BaitBall, Manta, JellyField } from 'three-sealife';

const bounds = new THREE.Box3(new THREE.Vector3(-3, 0.3, -2), new THREE.Vector3(3, 2.4, 1.5));
const rocks = [{ center: new THREE.Vector3(-1, 0.2, -0.5), radius: 0.6 }];

const tang = new FishGroup({ species: 'blueTang', count: 4, length: 0.3, bounds, obstacles: rocks });
const chromis = new FishGroup({ species: 'chromis', count: 24, length: 0.1, bounds, shoal: { radius: 0.8 } });
tang.avoid(chromis);
chromis.avoid(tang);

const deep = new THREE.Box3(new THREE.Vector3(-9, 2.5, -16), new THREE.Vector3(9, 8, -5));
const manta = new Manta({ bounds: deep, size: 2.6 });
const sardines = new BaitBall({ count: 700, center: new THREE.Vector3(0, 0, -10), height: [3, 7], threats: [manta.threat] });

for (const c of [tang, chromis, manta, sardines]) scene.add(c.object);

// 毎フレーム
for (const c of [tang, chromis, manta, sardines]) c.update(dt);
```

タップした場所の魚を驚かせるときは `group.startle(point, radius)` を呼びます。

### よく使う設定

| 設定 | 対象 | 内容 |
| --- | --- | --- |
| `bounds` | 魚、マンタ、クラゲ | 泳げる範囲（`THREE.Box3`） |
| `obstacles` | 魚 | 避ける球の配列 `{ center, radius }` |
| `threats` | 魚、イワシ | 逃げる相手 `{ position, radius }`。`manta.threat` をそのまま渡せる |
| `home`, `homeRadius`, `homeWeight` | 魚 | なわばり。クマノミとイソギンチャクのように、そばを離れない動きになる |
| `shoal` | 魚 | 群れで泳ぐ。`{ center, radius, spacing }` |
| `pace`, `individuality` | 魚 | 速さの倍率と、個体差の大きさ |
| `profile` | 魚 | 泳ぎ方の上書き（`src/motion/swimmer.js` の `SwimProfile`） |
| `decorate` | 魚、イワシ、マンタ | マテリアルに先に手を入れる関数。水中の光の揺らぎなどを足せる |
| `seed` | すべて | 乱数の種。同じ種なら毎回同じ動きになる |

### 動きだけを使う

自分のモデルを泳がせたいときや、ゲームの当たり判定に使いたいときは、描画を含まない動きの部品だけを読み込めます。

```js
import { Swimmer, Shoal } from 'three-sealife/motion';

const fish = new Swimmer({ position, size: 0.3, rng: Math.random, profile: { style: 'caudal', cruise: 1 } });
fish.update(dt, { bounds, obstacles, neighbors });
myModel.position.copy(fish.position);
myModel.quaternion.copy(fish.quaternion);
// fish.anim に尾と胸びれの位相・振り幅、曲がるときのしなりが入る
```

### 追いかける・操作する

`swimmer.pursue(point, { speed, sharp })` で、決めた点へまっすぐ向かわせられます。毎フレーム呼んで行き先を更新してかまいません。サメに小魚を追わせたり、プレイヤーの入力で魚を泳がせたりするときに使います。向かっているあいだも壁・岩・仲間はよけます。`pursue(null)` で自分で泳ぐ動きに戻ります。

```js
const shark = new FishGroup({ species: 'blacktipShark', count: 1, length: 1.4, bounds });
shark.swimmers[0].pursue(player.position, { speed: 1.5 });
```

### 新しい魚を足す

`FISH_SPECIES` の1種と同じ形のオブジェクト（体の輪郭 `shape`、模様の GLSL `glsl`、泳ぎ方 `profile`）を `species` に直接渡せます。

## お試しページ

```sh
npm install
npm run example   # examples/dist/index.html を書き出す
```

できた HTML をブラウザで開くと、全部の生き物が泳ぎます。`?view=deep`（マンタとイワシ）、`?view=jelly`、`?view=clown` で見る場所を変えられます。

## テスト

```sh
npm test
```

範囲からはみ出さないこと、行動と速さに変化があること、ダッシュのあとに滑ること、岩を避けること、群れの驚きが近い魚から伝わること、イワシの群れに天敵の穴があくこと、マンタが宙返りして戻ることなどを確かめます。

## 対応環境

three.js r160 以降。ES モジュールのまま配っているので、Vite や esbuild などのバンドラーで読み込んでください。

## English

Procedural sea creatures for three.js: five reef fish and a blacktip reef shark, a bait ball of sardines, manta rays and moon jellies, built entirely in code (no model files). Fish switch between cruising, hovering, darting and sharp turns, glide after bursts, avoid walls, rocks and each other, and pass startles through a shoal. The bait ball morphs between a tornado, a ball and a stream, reverses direction in a wave and opens a hole around predators. Mantas flap when climbing and glide when descending; jellies pulse at their own rhythm and rest. `Swimmer.pursue()` steers a fish toward a point, for chase games or player control. The motion classes (`three-sealife/motion`) can drive your own models.

## License

MIT
