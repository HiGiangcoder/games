import * as THREE from 'three';

/**
 * Procedural low-poly angler built from primitives. Appearance is a small
 * JSON object stored on the server (and locally for guests):
 * { skin, hair, hairColor, shirt, pants, hat }
 */

export interface Appearance {
  skin: number;
  hair: number; // 0 none/bald, 1 cap of hair, 2 bun, 3 spiky
  hairColor: number;
  shirt: number;
  pants: number;
  hat: number; // 0 none, 1 cap, 2 straw hat, 3 beanie
}

export const DEFAULT_APPEARANCE: Appearance = {
  skin: 0xf1c27d,
  hair: 1,
  hairColor: 0x4a2f1d,
  shirt: 0x38bdf8,
  pants: 0x475569,
  hat: 0,
};

export interface CharacterRig {
  group: THREE.Group;
  /** Rod tip anchor (world-space via getWorldPosition). */
  rodTip: THREE.Object3D;
  /** Overhead anchor for nameplates / chat bubbles. */
  headAnchor: THREE.Object3D;
  body: THREE.Group;
  setWalking: (walking: boolean) => void;
  setCasting: (casting: boolean) => void;
  /** Paint the remote player's username tag above the head. */
  setName: (name: string) => void;
  update: (t: number, speed: number) => void;
  dispose: () => void;
}

/** Canvas-drawn username tag used by remote anglers. */
function makeNameTexture(name: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = name.length > 16 ? `${name.slice(0, 15)}…` : name;
    const width = Math.min(480, ctx.measureText(label).width + 48);
    ctx.fillStyle = 'rgba(8, 15, 30, 0.72)';
    ctx.beginPath();
    ctx.roundRect((512 - width) / 2, 24, width, 80, 22);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText(label, 256, 66);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function mat(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 });
}

function part(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export function buildCharacter(appearance: Appearance): CharacterRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const legGeo = new THREE.BoxGeometry(0.16, 0.55, 0.18);
  const legL = part(legGeo, appearance.pants, -0.11, 0.28, 0);
  const legR = part(legGeo, appearance.pants, 0.11, 0.28, 0);
  body.add(legL, legR);

  const torso = part(new THREE.BoxGeometry(0.52, 0.62, 0.3), appearance.shirt, 0, 0.87, 0);
  body.add(torso);

  const armGeo = new THREE.BoxGeometry(0.13, 0.55, 0.15);
  const armL = part(armGeo, appearance.shirt, -0.34, 0.9, 0);
  const armR = part(armGeo, appearance.shirt, 0.34, 0.9, 0);
  armL.rotation.z = 0.12;
  armR.rotation.z = -0.12;
  body.add(armL, armR);

  const head = part(new THREE.BoxGeometry(0.42, 0.44, 0.4), appearance.skin, 0, 1.42, 0);
  body.add(head);

  // Eyes
  const eyeGeo = new THREE.BoxGeometry(0.05, 0.05, 0.02);
  const eyeMat = mat(0x1e293b);
  for (const ex of [-0.09, 0.09]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(ex, 1.46, 0.21);
    body.add(eye);
  }

  // Hair
  const hairMat = mat(appearance.hairColor);
  if (appearance.hair === 1) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.44), hairMat);
    cap.position.set(0, 1.66, -0.02);
    cap.castShadow = true;
    body.add(cap);
  } else if (appearance.hair === 2) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.44), hairMat);
    cap.position.set(0, 1.65, -0.02);
    cap.castShadow = true;
    body.add(cap);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), hairMat);
    bun.position.set(0, 1.78, -0.16);
    bun.castShadow = true;
    body.add(bun);
  } else if (appearance.hair === 3) {
    for (let i = 0; i < 5; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 6), hairMat);
      spike.position.set(-0.16 + i * 0.08, 1.72, 0);
      spike.rotation.z = (i - 2) * 0.16;
      spike.castShadow = true;
      body.add(spike);
    }
  }

  // Hat
  if (appearance.hat === 1) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(appearance.shirt));
    dome.position.y = 1.62;
    dome.castShadow = true;
    body.add(dome);
    const brim = part(new THREE.BoxGeometry(0.34, 0.04, 0.22), appearance.shirt, 0, 1.62, 0.3);
    body.add(brim);
  } else if (appearance.hat === 2) {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.05, 16), mat(0xe7c97a));
    brim.position.y = 1.64;
    brim.castShadow = true;
    body.add(brim);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.18, 12), mat(0xe7c97a));
    top.position.y = 1.74;
    top.castShadow = true;
    body.add(top);
  } else if (appearance.hat === 3) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.7), mat(0xef476f));
    dome.position.y = 1.62;
    dome.castShadow = true;
    body.add(dome);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), mat(0xffffff));
    pom.position.y = 1.9;
    pom.castShadow = true;
    body.add(pom);
  }

  // Fishing rod held in the right hand, angled forward/up.
  const rodGroup = new THREE.Group();
  rodGroup.position.set(0.38, 1.05, 0.1);
  rodGroup.rotation.x = -0.55;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.03, 2.4, 6), mat(0x7c5a3a));
  rod.position.y = 1.2;
  rod.castShadow = true;
  rodGroup.add(rod);
  const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 10), mat(0x334155));
  reel.rotation.z = Math.PI / 2;
  reel.position.set(0, 0.35, 0);
  rodGroup.add(reel);
  const rodTip = new THREE.Object3D();
  rodTip.position.y = 2.4;
  rodGroup.add(rodTip);
  body.add(rodGroup);

  const headAnchor = new THREE.Object3D();
  headAnchor.position.y = 2.05;
  body.add(headAnchor);

  // Nameplate slot above the name anchor (remote anglers only).
  const nameplate = new THREE.Sprite(
    new THREE.SpriteMaterial({ transparent: true, depthWrite: false }),
  );
  nameplate.visible = false;
  nameplate.position.y = 2.55;
  nameplate.scale.set(2.6, 0.65, 1);
  body.add(nameplate);

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).receiveShadow = false;
  });

  let walking = false;
  let casting = false;
  let phase = 0;

  return {
    group,
    rodTip,
    headAnchor,
    body,
    setWalking(w: boolean) {
      walking = w;
    },
    setCasting(c: boolean) {
      casting = c;
      rodGroup.rotation.x = c ? -0.35 : -0.55;
      armR.rotation.x = c ? -0.5 : 0;
    },
    setName(name: string) {
      const texture = nameplate.material.map;
      if (texture) texture.dispose();
      nameplate.material.map = makeNameTexture(name);
      nameplate.material.needsUpdate = true;
      nameplate.visible = true;
    },
    update(t: number, speed: number) {
      if (walking) {
        phase += speed * 0.055;
        const swing = Math.sin(phase) * 0.55;
        legL.rotation.x = swing;
        legR.rotation.x = -swing;
        armL.rotation.x = -swing * 0.7;
        body.position.y = Math.abs(Math.cos(phase)) * 0.05;
      } else {
        legL.rotation.x *= 0.8;
        legR.rotation.x *= 0.8;
        armL.rotation.x *= 0.8;
        body.position.y = Math.sin(t * 1.6) * 0.015;
      }
      if (!casting) armR.rotation.x = walking ? Math.sin(phase) * 0.4 : 0;
    },
    dispose() {
      nameplate.material.map?.dispose();
      nameplate.material.dispose();
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m?.dispose();
      });
    },
  };
}
