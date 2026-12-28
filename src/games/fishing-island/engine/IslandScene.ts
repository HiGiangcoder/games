import * as THREE from 'three';
import type { ZoneId } from '../data/creatures';

/**
 * Procedural low-poly island built from primitives (no external models):
 * sand rim, grass island, lake, rocks, trees, market row, showcase shelves,
 * a wooden pier, and a fishing bobber + line for the local player.
 *
 * Coordinate system: 1 unit = 1 metre. Island centre at origin; the lake is
 * offset north (-Z). Zone detection follows the same shapes.
 */

export const ISLAND_RADIUS = 46;
export const LAKE_CENTER = { x: 0, z: -14 };
export const LAKE_RADIUS = 15;
export const DEEP_CENTER = { x: 10, z: -16 };
export const DEEP_RADIUS = 9;

const WATER_Y = 0.32;
/** Grass surface height; decor sits on a subgroup lifted by this much. */
const GROUND_Y = 0.5;
/** Lake surface height (raised pond disc above the grass). */
const LAKE_WATER_Y = 0.62;

export function zoneAt(x: number, z: number): ZoneId {
  const dLake = Math.hypot(x - LAKE_CENTER.x, z - LAKE_CENTER.z);
  const dDeep = Math.hypot(x - DEEP_CENTER.x, z - DEEP_CENTER.z);
  if (dLake <= LAKE_RADIUS || dDeep <= DEEP_RADIUS + 2) {
    return dDeep <= DEEP_RADIUS || dLake <= LAKE_RADIUS - 6 ? 'deep' : 'lake';
  }
  return 'beach';
}

export function isOnPier(x: number, z: number): boolean {
  const minX = LAKE_CENTER.x - 3.1;
  const maxX = LAKE_CENTER.x - 0.9;
  const minZ = LAKE_CENTER.z + 1.45;
  const maxZ = LAKE_CENTER.z + 15.6;
  return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
}

export function isWaterAt(x: number, z: number): boolean {
  if (isOnPier(x, z)) return false;
  const dLake = Math.hypot(x - LAKE_CENTER.x, z - LAKE_CENTER.z);
  if (dLake <= LAKE_RADIUS) return true;
  const r = Math.hypot(x, z);
  return r > ISLAND_RADIUS - 3 && r < ISLAND_RADIUS + 26;
}

export interface ShowcaseEntry {
  id: string;
  color: number;
  kind: 'fish' | 'crab' | 'shrimp' | 'relic';
}

export interface IslandRefs {
  group: THREE.Group;
  water: THREE.Mesh;
  /** Main bobber mesh (local player), or null when idle. */
  bobber: THREE.Mesh | null;
  line: THREE.Line | null;
  setCasting: (active: boolean) => void;
  setBobber: (pos: THREE.Vector3 | null) => void;
  /** Rebuild the shelf relics shown at the market row. */
  setShowcase: (entries: ShowcaseEntry[], owner: string | null) => void;
  update: (t: number) => void;
  dispose: () => void;
}

function mat(color: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...opts });
}

function box(w: number, h: number, d: number, color: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function cyl(rt: number, rb: number, h: number, color: number, seg = 10): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function tree(x: number, z: number, s = 1): THREE.Group {
  const g = new THREE.Group();
  const trunk = cyl(0.14 * s, 0.22 * s, 1.6 * s, 0x7c5a3a);
  trunk.position.y = 0.8 * s;
  g.add(trunk);
  const greens = [0x2f9e44, 0x37b24d, 0x2b8a3e];
  for (let i = 0; i < 3; i++) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry((1.5 - i * 0.35) * s, 1.5 * s, 8),
      mat(greens[i % greens.length]),
    );
    cone.position.y = (1.9 + i * 0.95) * s;
    cone.castShadow = true;
    g.add(cone);
  }
  g.position.set(x, 0, z);
  return g;
}

function rock(x: number, z: number, s: number, seed: number): THREE.Mesh {
  const geo = new THREE.DodecahedronGeometry(s, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const n = 0.85 + ((Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453) % 1) * 0.3;
    pos.setXYZ(i, pos.getX(i) * n, pos.getY(i) * (0.7 + Math.abs(n - 1)), pos.getZ(i) * n);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat(0x8d99ae, { roughness: 1 }));
  m.position.set(x, s * 0.35, z);
  m.rotation.y = seed;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function stall(x: number, z: number, ry: number, roofColor: number): THREE.Group {
  const g = new THREE.Group();
  const counter = box(3.2, 1.0, 1.2, 0xb08968);
  counter.position.y = 0.5;
  g.add(counter);
  for (const sx of [-1.4, 1.4]) {
    const post = cyl(0.07, 0.07, 2.6, 0x7c5a3a);
    post.position.set(sx, 1.3, 0);
    g.add(post);
  }
  const roof = box(3.8, 0.12, 2.0, roofColor);
  roof.position.y = 2.65;
  roof.rotation.z = 0.08;
  g.add(roof);
  const stripe = box(3.8, 0.3, 0.06, 0xf5f0e6);
  stripe.position.set(0, 2.42, 1.0);
  g.add(stripe);
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  return g;
}

/** Showcase shelf row: N slots where players' relics are displayed. */
function showcaseRow(x: number, z: number, ry: number): THREE.Group {
  const g = new THREE.Group();
  const back = box(7.2, 1.6, 0.25, 0x5b4a68);
  back.position.set(0, 1.1, -0.5);
  g.add(back);
  const shelf = box(7.2, 0.12, 0.9, 0x8a6d4b);
  shelf.position.set(0, 0.55, 0);
  g.add(shelf);
  const shelf2 = box(7.2, 0.12, 0.9, 0x8a6d4b);
  shelf2.position.set(0, 1.35, 0);
  g.add(shelf2);
  for (let i = 0; i < 6; i++) {
    const pedestal = cyl(0.28, 0.34, 0.16, 0xd6ccc2);
    pedestal.position.set(-3 + i * 1.2, 0.7, 0);
    g.add(pedestal);
  }
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  return g;
}

export function buildIsland(scene: THREE.Scene): IslandRefs {
  const group = new THREE.Group();
  scene.add(group);

  // Lights -------------------------------------------------------------
  const sun = new THREE.DirectionalLight(0xfff2d5, 2.6);
  sun.position.set(40, 55, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -60;
  sun.shadow.camera.right = 60;
  sun.shadow.camera.top = 60;
  sun.shadow.camera.bottom = -60;
  sun.shadow.camera.far = 160;
  group.add(sun);
  group.add(new THREE.HemisphereLight(0xbfe3ff, 0x3d6b4f, 1.1));

  // Ground: island disc + sand rim + seabed --------------------------
  const grass = new THREE.Mesh(new THREE.CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS + 2, 1.2, 48), mat(0x57a773));
  grass.position.y = -0.1;
  grass.receiveShadow = true;
  group.add(grass);

  const sand = new THREE.Mesh(new THREE.CylinderGeometry(ISLAND_RADIUS + 3.2, ISLAND_RADIUS + 5, 0.5, 48), mat(0xf2e3b3));
  sand.position.y = 0.05;
  sand.receiveShadow = true;
  group.add(sand);

  const seabed = new THREE.Mesh(new THREE.CircleGeometry(ISLAND_RADIUS + 30, 48), mat(0x2a7f8f, { roughness: 1 }));
  seabed.rotation.x = -Math.PI / 2;
  seabed.position.y = -1.4;
  group.add(seabed);

  // Everything standing on the grass lives on this lifted subgroup.
  const ground = new THREE.Group();
  ground.position.y = GROUND_Y;
  group.add(ground);

  // Lake basin (dark rim under the raised lake surface) -------------------
  const basin = new THREE.Mesh(new THREE.CircleGeometry(LAKE_RADIUS + 1.5, 40), mat(0x35654d));
  basin.rotation.x = -Math.PI / 2;
  basin.position.set(LAKE_CENTER.x, 0.02, LAKE_CENTER.z);
  basin.receiveShadow = true;
  ground.add(basin);

  // Water (one big plane covers sea + lake) ----------------------------
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x3aa7c9,
    transparent: true,
    opacity: 0.78,
    roughness: 0.25,
    metalness: 0.1,
  });
  const water = new THREE.Mesh(new THREE.CircleGeometry(ISLAND_RADIUS + 30, 48), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  group.add(water);

  // Lake surface: its own disc, slightly above the grass like a raised pond.
  const lakeWater = new THREE.Mesh(new THREE.CircleGeometry(LAKE_RADIUS + 0.3, 40), waterMat);
  lakeWater.rotation.x = -Math.PI / 2;
  lakeWater.position.set(LAKE_CENTER.x, LAKE_WATER_Y, LAKE_CENTER.z);
  group.add(lakeWater);

  // Trees, rocks, bushes ----------------------------------------------
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2;
    const r = 12 + rand() * (ISLAND_RADIUS - 16);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x - LAKE_CENTER.x, z - LAKE_CENTER.z) < LAKE_RADIUS + 3) continue;
    if (Math.abs(x) < 9 && z > 14) continue; // keep market row clear
    ground.add(tree(x, z, 0.9 + rand() * 0.7));
  }
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const r = ISLAND_RADIUS - 4 - rand() * 8;
    ground.add(rock(Math.cos(a) * r, Math.sin(a) * r, 0.5 + rand() * 0.9, rand() * 10));
  }
  // Deep-area rock cluster (the "deep" fishing spot dressing)
  ground.add(rock(DEEP_CENTER.x + 3, DEEP_CENTER.z - 2, 1.6, 3.1));
  ground.add(rock(DEEP_CENTER.x - 2, DEEP_CENTER.z + 3, 1.1, 5.7));
  ground.add(rock(LAKE_CENTER.x - 8, LAKE_CENTER.z + 6, 1.3, 8.2));

  // Market row at spawn (south-east of centre, facing the beach) -------
  ground.add(stall(-3.6, 26, Math.PI, 0xe4572e)); // tackle shop (left)
  ground.add(stall(3.6, 26, Math.PI, 0x2a9d8f)); // fish buyers (right)
  const showcase = showcaseRow(0, 31.5, Math.PI); // showcase behind the stalls
  ground.add(showcase);

  // Relics the owner keeps on display (rebuilt when the save changes).
  const showcaseItems = new THREE.Group();
  showcase.add(showcaseItems);
  const showcaseOwner = new THREE.Sprite(
    new THREE.SpriteMaterial({ transparent: true, depthWrite: false }),
  );
  showcaseOwner.position.set(0, 2.4, 0);
  showcaseOwner.scale.set(3.4, 0.85, 1);
  showcaseOwner.visible = false;
  showcase.add(showcaseOwner);

  // Wooden pier into the lake ------------------------------------------
  const pier = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const plank = box(2.2, 0.14, 1.1, 0xa98467);
    plank.position.set(LAKE_CENTER.x - 2, 0.85, LAKE_CENTER.z + 2 + i * 1.15);
    pier.add(plank);
  }
  for (const [px, pz] of [[-2.8, 3], [-1.2, 3], [-2.8, 8.5], [-1.2, 8.5]] as const) {
    const post = cyl(0.12, 0.12, 1.4, 0x6f5138);
    post.position.set(LAKE_CENTER.x + px, 0.3, LAKE_CENTER.z + pz);
    pier.add(post);
  }
  group.add(pier);

  // Spawn sign -----------------------------------------------------------
  const signPost = cyl(0.09, 0.09, 1.8, 0x6f5138);
  signPost.position.set(3.4, 0.9, 22);
  ground.add(signPost);
  const signBoard = box(2.2, 0.8, 0.1, 0xb08968);
  signBoard.position.set(3.4, 1.7, 22);
  signBoard.rotation.y = Math.PI;
  ground.add(signBoard);

  // Local player's bobber + line (created lazily) ----------------------
  const bobberGeo = new THREE.SphereGeometry(0.16, 12, 10);
  const bobberMat = mat(0xef476f, { roughness: 0.4 });
  const tipMat = mat(0xffffff, { roughness: 0.4 });
  const bobber = new THREE.Mesh(bobberGeo, bobberMat);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), tipMat);
  tip.position.y = 0.13;
  bobber.add(tip);
  bobber.visible = false;
  bobber.position.y = WATER_Y;
  group.add(bobber);

  const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.85 }));
  line.visible = false;
  line.frustumCulled = false;
  group.add(line);

  const disposeTree = (root: THREE.Object3D) => {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else m?.dispose();
    });
  };

  const makeRelicMesh = (entry: ShowcaseEntry): THREE.Group => {
    const g = new THREE.Group();
    const material = mat(entry.color, { roughness: 0.45, metalness: 0.35 });
    if (entry.kind === 'relic') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.5, 10), material);
      body.position.y = 0.25;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.18, 10), material);
      neck.position.y = 0.58;
      g.add(body, neck);
    } else if (entry.kind === 'crab') {
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), material);
      shell.scale.set(1.2, 0.5, 1);
      shell.position.y = 0.16;
      g.add(shell);
    } else if (entry.kind === 'shrimp') {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.55, 8), material);
      tail.rotation.z = Math.PI / 2;
      tail.position.y = 0.2;
      g.add(tail);
    } else {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), material);
      body.scale.set(1.5, 0.8, 0.6);
      body.position.y = 0.2;
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 6), material);
      tail.rotation.z = -Math.PI / 2;
      tail.position.set(-0.4, 0.2, 0);
      g.add(body, tail);
    }
    g.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.castShadow = true;
    });
    return g;
  };

  const makeOwnerTexture = (name: string): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(52, 36, 78, 0.82)';
      ctx.beginPath();
      ctx.roundRect(16, 26, 480, 76, 20);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 44px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${name}'s showcase`, 256, 66);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };

  const refs: IslandRefs = {
    group,
    water,
    bobber,
    line,
    setCasting(active: boolean) {
      bobber.visible = active;
      line.visible = active;
    },
    setBobber(pos: THREE.Vector3 | null) {
      if (!pos) {
        bobber.visible = false;
        line.visible = false;
        return;
      }
      // The game loop animates the bobber from the rod tip to this spot.
      bobber.position.copy(pos);
      bobber.visible = true;
      line.visible = true;
    },
    setShowcase(entries: ShowcaseEntry[], owner: string | null) {
      for (const child of [...showcaseItems.children]) {
        showcaseItems.remove(child);
        disposeTree(child);
      }
      entries.slice(0, 6).forEach((entry, i) => {
        const relic = makeRelicMesh(entry);
        relic.position.set(-3 + i * 1.2, 0.82, 0);
        showcaseItems.add(relic);
      });
      if (owner) {
        const texture = showcaseOwner.material.map;
        if (texture) texture.dispose();
        showcaseOwner.material.map = makeOwnerTexture(owner);
        showcaseOwner.material.needsUpdate = true;
        showcaseOwner.visible = true;
      } else {
        showcaseOwner.visible = false;
      }
    },
    update(t: number) {
      water.position.y = WATER_Y + Math.sin(t * 0.9) * 0.035;
    },
    dispose() {
      scene.remove(group);
      showcaseOwner.material.map?.dispose();
      showcaseOwner.material.dispose();
      group.traverse((obj) => {
        if ((obj as THREE.Light).isLight) {
          (obj as THREE.Light).dispose?.();
        }
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const m = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m?.dispose();
      });
    },
  };
  return refs;
}
