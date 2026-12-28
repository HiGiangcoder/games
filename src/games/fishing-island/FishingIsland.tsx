import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { GameComponentProps } from '../types';
import { createGameStorage } from '@/lib/storage';
import { GameHud } from '@/components/GameHud';
import { playSfx } from '@/lib/audioAssets';
import { getAuthUsername, getDisplayName, subscribeAuth } from '@/lib/auth';
import { backendFetch, publishRealtime, subscribeRealtimeTopic } from '@/lib/backend';
import {
  buyFishingItem,
  fetchFishingProfile,
  fetchIslands,
  heartbeatIsland,
  leaveIsland,
  logCatch,
  saveAppearance,
  saveShowcase,
  sellCatches,
  type FishingProfile,
} from '@/lib/fishingApi';
import {
  buildIsland,
  zoneAt,
  isWaterAt,
  ISLAND_RADIUS,
  type IslandRefs,
  type ShowcaseEntry,
} from './engine/IslandScene';
import {
  buildCharacter,
  DEFAULT_APPEARANCE,
  type Appearance,
  type CharacterRig,
} from './engine/CharacterFactory';
import {
  initialFightState,
  rollCatch,
  stepFight,
  waitSecondsFor,
  type CatchResult,
  type FishingPhase,
} from './engine/FishingSystem';
import {
  CREATURES,
  creatureById,
  RARITY_COLOR,
  RARITY_LABEL,
  ZONE_LABEL,
  type CreatureDef,
  type ZoneId,
} from './data/creatures';
import {
  BAITS,
  EQUIPMENT,
  baitById,
  catchValue,
  effectiveRarityWeights,
  DEFAULT_INVENTORY,
  type EquipmentKind,
  type Inventory,
  type Tier,
} from './data/equipment';
import './FishingIsland.css';

/**
 * Fishing Island — Phase 1 MVP (single player, local save).
 *
 * Controls (FPS style): click the 3D view to lock the mouse, move the mouse
 * to look around. WASD moves the angler relative to where the camera faces;
 * the camera never turns on its own. Hold right mouse (drag) to look without
 * locking. Space / click casts, hooks and reels. Shop and sell stalls only
 * open when the angler walks up to them.
 *
 * Coins, gear, bag, fishdex and look are stored on this device with
 * createGameStorage. Online islands, chat and voice are Phase 2.
 *
 * Phase 2 (LOCAL-FIRST): when signed in and the server profile loads, coins /
 * gear / dex / showcase / look come from the server (fishingApi). When signed
 * out or offline, the Phase 1 local save plays exactly as before and the
 * island realtime topic still works via the shared BroadcastChannel fallback
 * between tabs of this browser. Two independent axes: sign-in decides where
 * the economy lives; standing at a stall (nearRef) decides whether buy/sell
 * is allowed at all — in both modes. Voice is intentionally not in this phase.
 */

const storage = createGameStorage('fishing-island');
const SAVE_KEY = 'save-v1';
const BAG_LIMIT = 20;
const WALK_SPEED = 6.5;
const SHOP_POS = { x: -3.6, z: 25.5 };
const SELL_POS = { x: 3.6, z: 25.5 };
const INTERACT_RADIUS = 3.4;

function clampTier(value: unknown): Tier {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(4, n)) as Tier;
}

/** Rod tier sets how far the bobber can reach (metres). */
function castRange(rodTier: number): number {
  return 4 + rodTier * 1.1;
}

/** Seconds to hook after the bite; a better line widens the window. */
function biteWindowSeconds(lineTier: number): number {
  return 1.2 + lineTier * 0.16;
}

interface BagItem {
  creatureId: string;
  weightKg: number;
}

/**
 * Exclude at most one bag copy per showcased creature id so duplicates can
 * still be sold at the stall.
 */
function partitionSellableBag(bag: BagItem[], showcase: string[]): { sellable: BagItem[]; reservedIndices: Set<number> } {
  const remaining = new Set(showcase);
  const sellable: BagItem[] = [];
  const reservedIndices = new Set<number>();
  bag.forEach((item, index) => {
    if (remaining.has(item.creatureId)) {
      remaining.delete(item.creatureId);
      reservedIndices.add(index);
    } else {
      sellable.push(item);
    }
  });
  return { sellable, reservedIndices };
}

interface SaveShape {
  coins: number;
  inventory: Inventory;
  bag: BagItem[];
  dex: string[];
  showcase: string[];
  appearance: Appearance;
}

const DEFAULT_SAVE: SaveShape = {
  coins: 0,
  inventory: { ...DEFAULT_INVENTORY },
  bag: [],
  dex: [],
  showcase: [],
  appearance: { ...DEFAULT_APPEARANCE },
};

function loadSave(): SaveShape {
  const raw = storage.get<Partial<SaveShape> | null>(SAVE_KEY, null);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SAVE, inventory: { ...DEFAULT_INVENTORY } };
  const rawInv = (raw.inventory ?? {}) as Partial<Inventory>;
  const bag = Array.isArray(raw.bag)
    ? raw.bag.filter(
        (item): item is BagItem =>
          Boolean(item) &&
          typeof item.creatureId === 'string' &&
          Boolean(creatureById(item.creatureId)) &&
          Number.isFinite(item.weightKg),
      )
    : [];
  return {
    coins: Number.isFinite(raw.coins) ? Math.max(0, Math.floor(raw.coins as number)) : 0,
    inventory: {
      rodTier: clampTier(rawInv.rodTier),
      lineTier: clampTier(rawInv.lineTier),
      hookTier: clampTier(rawInv.hookTier),
      baitId: baitById(rawInv.baitId ?? 'lure').id,
      baitStock: Number.isFinite(rawInv.baitStock) ? Math.max(0, Math.floor(rawInv.baitStock as number)) : 0,
    },
    bag: bag.slice(0, BAG_LIMIT),
    dex: Array.isArray(raw.dex) ? raw.dex.filter((id) => Boolean(creatureById(id))) : [],
    showcase: Array.isArray(raw.showcase)
      ? raw.showcase.filter((id) => Boolean(creatureById(id))).slice(0, 6)
      : [],
    appearance: { ...DEFAULT_APPEARANCE, ...(raw.appearance ?? {}) },
  };
}

type Panel = 'none' | 'shop' | 'sell' | 'bag' | 'dex' | 'look';

interface CaughtUi {
  result: CatchResult;
  value: number;
}

interface CastState {
  /** Water spot the bobber lands on. */
  target: THREE.Vector3;
  /** Rod tip at the moment of the cast (bobber flight start). */
  start: THREE.Vector3;
  zone: ZoneId;
  castAt: number;
  waitUntil: number;
  biteUntil: number;
  pending: CatchResult;
  fightCreature: CreatureDef | null;
  /** 3 m grid cell of the bobber — the contested-fight spot id (Phase 2). */
  spotId: string;
}

// ── Phase 2: island realtime payloads ────────────────────────────────────
const COMMON_ISLAND_ID = 'orzy';
const SAFE_ISLAND_RE = /^[a-z0-9_-]{3,80}$/i;
const CHAT_BUBBLE_MS = 6000;
const BUBBLE_RANGE_M = 18;

interface PresencePayload {
  userId: string;
  name: string;
  x: number;
  z: number;
  rotY: number;
  walking: boolean;
  casting: boolean;
  appearance: Appearance;
  showcase: string[];
}

interface ChatPayload {
  id: string;
  userId: string;
  name: string;
  text: string;
}

interface RemotePlayer {
  rig: CharacterRig;
  name: string;
  target: THREE.Vector3;
  rotY: number;
  walking: boolean;
  casting: boolean;
  lastSeen: number;
}

interface Bubble {
  id: string;
  userId: string;
  name: string;
  text: string;
  expiresAt: number;
}

function normalizeAppearance(raw: unknown): Appearance {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Partial<Appearance>;
  const num = (v: unknown, fallback: number) =>
    Number.isFinite(v as number) ? (v as number) : fallback;
  return {
    skin: num(a.skin, DEFAULT_APPEARANCE.skin),
    hair: Math.max(0, Math.min(3, Math.floor(num(a.hair, DEFAULT_APPEARANCE.hair)))),
    hairColor: num(a.hairColor, DEFAULT_APPEARANCE.hairColor),
    shirt: num(a.shirt, DEFAULT_APPEARANCE.shirt),
    pants: num(a.pants, DEFAULT_APPEARANCE.pants),
    hat: Math.max(0, Math.min(3, Math.floor(num(a.hat, DEFAULT_APPEARANCE.hat)))),
  };
}

function spotIdFor(x: number, z: number): string {
  return `spot:${Math.floor(x / 3)}:${Math.floor(z / 3)}`;
}

/** Merge a server fishing profile into the local save (bag stays local-only). */
function applyServerProfile(prev: SaveShape, profile: FishingProfile): SaveShape {
  const inv = profile.inventory ?? ({} as FishingProfile['inventory']);
  return {
    ...prev,
    coins: Number.isFinite(profile.coins) ? Math.max(0, Math.floor(profile.coins)) : prev.coins,
    inventory: {
      rodTier: clampTier(inv.rodTier),
      lineTier: clampTier(inv.lineTier),
      hookTier: clampTier(inv.hookTier),
      baitId: baitById(inv.baitId ?? 'lure').id,
      baitStock: Number.isFinite(inv.baitStock)
        ? Math.max(0, Math.floor(inv.baitStock))
        : prev.inventory.baitStock,
    },
    dex: Array.isArray(profile.dex) ? profile.dex.filter((id) => Boolean(creatureById(id))) : prev.dex,
    showcase: Array.isArray(profile.showcase)
      ? profile.showcase.filter((id) => Boolean(creatureById(id))).slice(0, 6)
      : prev.showcase,
    appearance: normalizeAppearance(profile.appearance),
  };
}

function islandFromUrl(): { code: string; asHost: boolean } {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get('island') ?? '').trim().toLowerCase();
  const code = SAFE_ISLAND_RE.test(raw) ? raw : COMMON_ISLAND_ID;
  return { code, asHost: code !== COMMON_ISLAND_ID && params.get('role') === 'host' };
}

export default function FishingIsland(_props: GameComponentProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<CharacterRig | null>(null);
  const islandRef = useRef<IslandRefs | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const castRef = useRef<CastState | null>(null);
  const fightRef = useRef(initialFightState());
  const phaseRef = useRef<FishingPhase>('idle');
  const nearRef = useRef({ shop: false, sell: false });
  /** Camera yaw/pitch (radians). Yaw 0 looks toward +Z (the market row). */
  const camYawRef = useRef(0);
  /** Camera height angle in radians (0 = level, larger = higher above). */
  const camPitchRef = useRef(0.42);
  const panelRef = useRef<Panel>('none');
  const dragRef = useRef<{ x: number; y: number; touch: boolean } | null>(null);
  const touchMovedRef = useRef(false);

  // ── Phase 2: online state ──────────────────────────────────────────────
  const [authName, setAuthName] = useState<string | null>(() => getAuthUsername());
  const [online, setOnline] = useState(false);
  const onlineRef = useRef(false);
  const [islandId, setIslandId] = useState<string>(() => islandFromUrl().code);
  const [islandRole, setIslandRole] = useState<'host' | 'guest'>(
    () => (islandFromUrl().asHost ? 'host' : 'guest'),
  );
  const islandRefId = useRef(islandId);
  const islandRoleRef = useRef<'host' | 'guest'>(islandRole);
  const [islandCount, setIslandCount] = useState(1);
  const [chatText, setChatText] = useState('');
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const bubblesRef = useRef<Bubble[]>([]);
  const bubbleElsRef = useRef(new Map<string, HTMLDivElement>());
  const chatInputRef = useRef<HTMLInputElement>(null);
  const econBusyRef = useRef(false);
  const [remoteShowcases, setRemoteShowcases] = useState<
    Record<string, { name: string; ids: string[] }>
  >({});
  const [joinCode, setJoinCode] = useState('');
  const playerStateRef = useRef({ x: 0, z: 20, rotY: 0, walking: false, faceY: 0 });
  const remoteRef = useRef(new Map<string, RemotePlayer>());
  const sessionRef = useRef(
    `s-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`,
  );
  const [contested, setContested] = useState(false);
  const fightClaimRef = useRef<{ spotId: string; accepted: boolean | null } | null>(null);
  const bubbleTimers = useRef(new Map<string, number>());
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  const [save, setSave] = useState<SaveShape>(loadSave);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
    storage.set(SAVE_KEY, save);
  }, [save]);

  useEffect(() => {
    bubblesRef.current = bubbles;
  }, [bubbles]);

  const [phase, setPhase] = useState<FishingPhase>('idle');
  const [panel, setPanel] = useState<Panel>('none');
  const [zone, setZone] = useState<ZoneId>('beach');
  const [tension, setTension] = useState(20);
  const [progress, setProgress] = useState(0);
  const [surging, setSurging] = useState(false);
  const [lastCatch, setLastCatch] = useState<CaughtUi | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nearShop, setNearShop] = useState(false);
  const [nearSell, setNearSell] = useState(false);
  const [locked, setLocked] = useState(false);

  const noticeTimer = useRef(0);
  // Opening any panel frees the mouse so buttons can be clicked.
  useEffect(() => {
    panelRef.current = panel;
    if (panel !== 'none' && document.pointerLockElement) document.exitPointerLock();
  }, [panel]);

  // Track mouse lock on the viewport (FPS look).
  useEffect(() => {
    const onChange = () => setLocked(document.pointerLockElement === mountRef.current);
    document.addEventListener('pointerlockchange', onChange);
    return () => document.removeEventListener('pointerlockchange', onChange);
  }, []);

  // ── Phase 2: auth changes (sign in/out) ────────────────────────────────
  useEffect(() => {
    const sync = (name: string | null) => {
      setAuthName(name);
      onlineRef.current = false;
      setOnline(false);
    };
    const unsub = subscribeAuth(sync);
    return unsub;
  }, []);

  // LOCAL-FIRST: when signed in, the server profile becomes the economy;
  // when signed out (or the fetch fails), the local save above stays king.
  useEffect(() => {
    if (!authName) return;
    let cancelled = false;
    (async () => {
      try {
        const profile = await fetchFishingProfile();
        if (cancelled) return;
        setSave((prev) => applyServerProfile(prev, profile));
        setOnline(true);
        onlineRef.current = true;
      } catch {
        // Server unreachable / session expired: stay on the local save.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authName]);
  const showNotice = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3400);
  }, []);
  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  const setPhaseBoth = useCallback((next: FishingPhase) => {
    phaseRef.current = next;
    setPhase(next);
    rigRef.current?.setCasting(next !== 'idle');
    islandRef.current?.setCasting(next !== 'idle');
  }, []);

  // ── Scene bootstrap + main loop ────────────────────────────────────────
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);
    renderer.domElement.className = 'fishing-island-canvas';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fd8ef);
    scene.fog = new THREE.Fog(0x9fd8ef, 70, 160);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);

    const island = buildIsland(scene);
    islandRef.current = island;

    const rig = buildCharacter(saveRef.current.appearance);
    rig.group.position.set(0, 0.5, 20);
    scene.add(rig.group);
    rigRef.current = rig;

    const playerPos = new THREE.Vector3(0, 0, 20);
    const camLook = new THREE.Vector3(0, 2.4, 20);
    const camGoal = new THREE.Vector3();
    const tipPos = new THREE.Vector3();
    const bubbleVec = new THREE.Vector3();
    const clock = new THREE.Clock();
    let lastProbe = 0;
    let raf = 0;
    let disposed = false;

    const resize = () => {
      const w = mount.clientWidth || 960;
      const h = mount.clientHeight || 540;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    const isTyping = (target: EventTarget | null): boolean => {
      const tag = (target as HTMLElement | null)?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      keysRef.current.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'KeyB' && !e.repeat) {
        setPanel((p) => (p === 'bag' ? 'none' : 'bag'));
      }
      if (e.code === 'Enter' && !e.repeat) {
        e.preventDefault();
        if (document.pointerLockElement) document.exitPointerLock();
        chatInputRef.current?.focus();
      }
      if (e.code === 'Escape') setPanel('none');
    };
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    const onBlur = () => keysRef.current.clear();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // FPS look: while the mouse is locked (or while right-dragging), mouse
    // movement turns the camera. WASD never rotates the camera.
    const SENS = 0.0024;
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== mount) return;
      camYawRef.current -= e.movementX * SENS;
      camPitchRef.current = Math.max(0.06, Math.min(1.25, camPitchRef.current + e.movementY * SENS));
    };
    const onContextMenu = (e: Event) => e.preventDefault();
    document.addEventListener('mousemove', onMouseMove);
    mount.addEventListener('contextmenu', onContextMenu);

    const probe = () => {
      let z = zoneAt(playerPos.x, playerPos.z);
      if (z === 'beach') {
        const range = castRange(saveRef.current.inventory.rodTier);
        const heading = camYawRef.current;
        const ahead = zoneAt(
          playerPos.x + Math.sin(heading) * range,
          playerPos.z + Math.cos(heading) * range,
        );
        if (ahead !== 'beach') z = ahead;
      }
      setZone((prev) => (prev === z ? prev : z));
      const shop = Math.hypot(playerPos.x - SHOP_POS.x, playerPos.z - SHOP_POS.z) < INTERACT_RADIUS;
      const sell = Math.hypot(playerPos.x - SELL_POS.x, playerPos.z - SELL_POS.z) < INTERACT_RADIUS;
      setNearShop((prev) => (prev === shop ? prev : shop));
      setNearSell((prev) => (prev === sell ? prev : sell));
      if (nearRef.current.shop !== shop) {
        nearRef.current.shop = shop;
        if (shop) setPanel('shop');
        else setPanel((p) => (p === 'shop' ? 'none' : p));
      }
      if (nearRef.current.sell !== sell) {
        nearRef.current.sell = sell;
        if (sell) setPanel('sell');
        else setPanel((p) => (p === 'sell' ? 'none' : p));
      }
    };

    const loop = () => {
      if (disposed) return;
      raf = window.requestAnimationFrame(loop);
      const currentRig = rigRef.current;
      if (!currentRig) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      const now = performance.now();
      const keys = keysRef.current;

      // Walk (blocked while a line is out).
      const fishing =
        phaseRef.current === 'waiting' || phaseRef.current === 'fight' || phaseRef.current === 'bite';
      let moving = false;
      let speedNorm = 0;
      if (!fishing) {
        // Move relative to where the camera faces (FPS style). The camera
        // itself is only turned by the mouse, never by these keys.
        const fwdIn =
          (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
          (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
        const rightIn =
          (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
          (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
        if (fwdIn !== 0 || rightIn !== 0) {
          moving = true;
          const yaw = camYawRef.current;
          // Camera forward on the ground: (sin yaw, cos yaw). Right of it:
          // (-cos yaw, sin yaw). At yaw 0 the view faces +Z toward the stalls.
          const mx = Math.sin(yaw) * fwdIn - Math.cos(yaw) * rightIn;
          const mz = Math.cos(yaw) * fwdIn + Math.sin(yaw) * rightIn;
          const len = Math.hypot(mx, mz) || 1;
          const nx = playerPos.x + (mx / len) * WALK_SPEED * dt;
          const nz = playerPos.z + (mz / len) * WALK_SPEED * dt;
          const blockedByProp =
            Math.hypot(nx - SHOP_POS.x, nz - 26) < 2.2 ||
            Math.hypot(nx - SELL_POS.x, nz - 26) < 2.2 ||
            (Math.abs(nx) < 3.8 && nz > 30.4 && nz < 32.2);
          if (!isWaterAt(nx, nz) && Math.hypot(nx, nz) < ISLAND_RADIUS + 1.5 && !blockedByProp) {
            playerPos.x = nx;
            playerPos.z = nz;
          }
          currentRig.group.rotation.y = Math.atan2(mx, mz);
          speedNorm = 1;
        }
      }
      currentRig.setWalking(moving);
      currentRig.update(t, speedNorm);
      currentRig.group.position.set(playerPos.x, 0.5, playerPos.z);
      playerStateRef.current = {
        x: playerPos.x,
        z: playerPos.z,
        rotY: currentRig.group.rotation.y,
        walking: moving,
        faceY: currentRig.group.rotation.y,
      };
      cameraRef.current = camera;

      // Phase 2: slide remote anglers toward their last reported spot.
      const nowEpoch = Date.now();
      for (const [uid, remote] of remoteRef.current) {
        if (nowEpoch - remote.lastSeen > 30000) {
          scene.remove(remote.rig.group);
          remote.rig.dispose();
          remoteRef.current.delete(uid);
          setRemoteShowcases((prev) => {
            if (!(uid in prev)) return prev;
            const next = { ...prev };
            delete next[uid];
            return next;
          });
          continue;
        }
        const pos = remote.rig.group.position;
        const dx = remote.target.x - pos.x;
        const dz = remote.target.z - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.02) {
          const step = Math.min(dist, dist * (1 - Math.exp(-8 * dt)) + 0.001);
          pos.x += (dx / dist) * step;
          pos.z += (dz / dist) * step;
          remote.rig.group.rotation.y = Math.atan2(dx, dz);
        } else {
          remote.rig.group.rotation.y = remote.rotY;
        }
        remote.rig.setWalking(remote.walking);
        remote.rig.setCasting(remote.casting);
        remote.rig.update(t, remote.walking ? 1 : 0);
      }

      // Zone + market proximity (4× a second is plenty).
      if (now - lastProbe > 250) {
        lastProbe = now;
        probe();
      }

      // Fishing state machine.
      const cast = castRef.current;
      if (cast && phaseRef.current === 'waiting' && now >= cast.waitUntil) {
        phaseRef.current = 'bite';
        cast.biteUntil = now + biteWindowSeconds(saveRef.current.inventory.lineTier) * 1000;
        setPhase('bite');
        playSfx('bong');
      } else if (cast && phaseRef.current === 'bite' && now >= cast.biteUntil) {
        // Missed the window: the fish takes the bait, the line stays out.
        playSfx('error');
        phaseRef.current = 'waiting';
        setPhase('waiting');
        cast.biteUntil = 0;
        cast.waitUntil =
          now + waitSecondsFor(cast.zone, saveRef.current.inventory) * 1000;
        showNotice('Too slow — the fish stole the bait. Wait for another bite.');
      }

      // Bobber: fly from the rod tip to the water, then bob in place.
      const bobber = island.bobber;
      if (cast && bobber && bobber.visible) {
        currentRig.rodTip.getWorldPosition(tipPos);
        const flight = Math.min(1, (now - cast.castAt) / 450);
        if (flight < 1) {
          bobber.position.lerpVectors(cast.start, cast.target, flight);
          bobber.position.y += Math.sin(flight * Math.PI) * 1.4;
        } else {
          bobber.position.copy(cast.target);
          bobber.position.y += Math.sin(t * 2.4) * 0.05;
          if (phaseRef.current === 'bite') bobber.position.y -= 0.14;
        }
        const posAttr = island.line?.geometry.attributes.position;
        if (posAttr) {
          posAttr.setXYZ(0, tipPos.x, tipPos.y, tipPos.z);
          posAttr.setXYZ(1, bobber.position.x, bobber.position.y, bobber.position.z);
          posAttr.needsUpdate = true;
        }
      }

      island.update(t);

      // Camera orbits the angler by yaw/pitch (mouse only), like an FPS.
      const CAM_DIST = 11;
      const yaw = camYawRef.current;
      const pitch = camPitchRef.current;
      const horiz = CAM_DIST * Math.cos(pitch);
      camGoal.set(
        playerPos.x - Math.sin(yaw) * horiz,
        1.7 + CAM_DIST * Math.sin(pitch),
        playerPos.z - Math.cos(yaw) * horiz,
      );
      camera.position.lerp(camGoal, 1 - Math.exp(-22 * dt));
      camLook.lerp(
        new THREE.Vector3(
          playerPos.x + Math.sin(yaw) * 2,
          2.3,
          playerPos.z + Math.cos(yaw) * 2,
        ),
        1 - Math.exp(-22 * dt),
      );
      camera.lookAt(camLook);

      renderer.render(scene, camera);

      // Keep 3D chat bubbles glued smoothly to character heads each frame.
      const currentBubbles = bubblesRef.current;
      if (currentBubbles.length > 0) {
        const w = mount.clientWidth;
        const h = mount.clientHeight;
        for (const b of currentBubbles) {
          const el = bubbleElsRef.current.get(b.id);
          if (!el) continue;
          const isMe = b.userId === sessionRef.current;
          const remote = isMe ? undefined : remoteRef.current.get(b.userId);
          const anchor = isMe ? rigRef.current?.headAnchor : remote?.rig.headAnchor;
          if (!anchor || b.expiresAt <= nowEpoch) {
            el.dataset.off = '1';
            continue;
          }
          const dist = isMe
            ? 0
            : remote
              ? Math.hypot(remote.rig.group.position.x - playerPos.x, remote.rig.group.position.z - playerPos.z)
              : 9999;
          anchor.getWorldPosition(bubbleVec);
          bubbleVec.project(camera);
          const off =
            bubbleVec.z > 1 ||
            dist > BUBBLE_RANGE_M ||
            bubbleVec.x < -1.1 ||
            bubbleVec.x > 1.1 ||
            bubbleVec.y < -1.1 ||
            bubbleVec.y > 1.1;
          el.dataset.off = off ? '1' : '0';
          if (!off) {
            const sx = (bubbleVec.x * 0.5 + 0.5) * w;
            const sy = (-bubbleVec.y * 0.5 + 0.5) * h;
            el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -130%)`;
          }
        }
      }
    };
    raf = window.requestAnimationFrame(loop);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove);
      mount.removeEventListener('contextmenu', onContextMenu);
      rigRef.current?.dispose();
      island.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      rigRef.current = null;
      islandRef.current = null;
      sceneRef.current = null;
      for (const remote of remoteRef.current.values()) remote.rig.dispose();
      remoteRef.current.clear();
    };
  }, [showNotice, setPhaseBoth]);

  // Keep the showcase shelf in sync with the local save.
  useEffect(() => {
    const entries = save.showcase.flatMap((id): ShowcaseEntry[] => {
      const c = creatureById(id);
      return c ? [{ id: c.id, color: c.color, kind: c.kind }] : [];
    });
    islandRef.current?.setShowcase(entries, null);
  }, [save.showcase]);

  // Rebuild the angler when the look changes.
  const lookKey = JSON.stringify(save.appearance);
  const lastLookRef = useRef(lookKey);
  useEffect(() => {
    if (lastLookRef.current === lookKey) return;
    lastLookRef.current = lookKey;
    const scene = sceneRef.current;
    const oldRig = rigRef.current;
    if (!scene || !oldRig) return;
    const rig = buildCharacter(save.appearance);
    rig.group.position.copy(oldRig.group.position);
    rig.group.rotation.copy(oldRig.group.rotation);
    rig.setCasting(phaseRef.current !== 'idle');
    scene.remove(oldRig.group);
    oldRig.dispose();
    scene.add(rig.group);
    rigRef.current = rig;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookKey]);

  const castLine = useCallback(() => {
    if (phaseRef.current !== 'idle' || !rigRef.current) return;
    const inv = saveRef.current.inventory;
    const bait = baitById(inv.baitId);
    if (bait.id !== 'lure' && inv.baitStock <= 0) {
      showNotice('Out of bait — buy more at the tackle shop.');
      playSfx('error');
      return;
    }
    const rig = rigRef.current;
    const pos = rig.group.position;
    const range = castRange(inv.rodTier);
    // Cast toward where the camera faces (FPS style).
    let heading = camYawRef.current;
    rig.group.rotation.y = heading;
    let bx = pos.x + Math.sin(heading) * range;
    let bz = pos.z + Math.cos(heading) * range;
    // If the cast misses the water, sweep around the angler for the nearest
    // water at that range (and a little closer), so shores never dead-end.
    if (!isWaterAt(bx, bz)) {
      let found = false;
      for (const d of [range, range * 0.75, range * 0.5]) {
        for (let i = 1; i < 16 && !found; i++) {
          for (const sign of [1, -1]) {
            const h = heading + (sign * i * Math.PI) / 8;
            const tx = pos.x + Math.sin(h) * d;
            const tz = pos.z + Math.cos(h) * d;
            if (isWaterAt(tx, tz)) {
              heading = h;
              bx = tx;
              bz = tz;
              found = true;
              break;
            }
          }
        }
        if (found) break;
      }
      if (found) rig.group.rotation.y = heading;
    }
    if (!isWaterAt(bx, bz)) {
      showNotice('Walk closer to the water and cast again.');
      playSfx('error');
      return;
    }
    if (bait.id !== 'lure') {
      setSave((prev) => ({
        ...prev,
        inventory: { ...prev.inventory, baitStock: Math.max(0, prev.inventory.baitStock - 1) },
      }));
    }
    const z = zoneAt(bx, bz);
    const target = new THREE.Vector3(bx, z === 'beach' ? 0.4 : 0.74, bz);
    const start = new THREE.Vector3();
    rig.rodTip.getWorldPosition(start);
    castRef.current = {
      target,
      start,
      zone: z,
      castAt: performance.now(),
      waitUntil: performance.now() + waitSecondsFor(z, inv) * 1000,
      biteUntil: 0,
      pending: rollCatch(z, inv),
      fightCreature: null,
      spotId: spotIdFor(bx, bz),
    };
    fightClaimRef.current = null;
    setContested(false);
    islandRef.current?.setBobber(target);
    setPhaseBoth('waiting');
    playSfx('drop');
    void publishRealtime(`island:${islandRefId.current}`, 'presence', {
      userId: sessionRef.current,
      name: getDisplayName(),
      x: pos.x,
      z: pos.z,
      rotY: heading,
      walking: false,
      casting: true,
      appearance: { ...saveRef.current.appearance },
      showcase: [...saveRef.current.showcase],
    } satisfies PresencePayload);
  }, [setPhaseBoth, showNotice]);

  const hookNow = useCallback(() => {
    if (phaseRef.current !== 'bite') return;
    const cast = castRef.current;
    if (!cast) return;
    cast.biteUntil = 0;
    cast.fightCreature = cast.pending.creature;
    const st = initialFightState();
    fightRef.current = st;
    setTension(st.tension);
    setProgress(st.progress);
    setSurging(false);
    setPhaseBoth('fight');
    playSfx('tick');
    // Phase 2 contested catch: claim the spot on the island. The server is
    // first-claim-wins; fight-result decides who may land this fish.
    fightClaimRef.current = { spotId: cast.spotId, accepted: null };
    void backendFetch<{ ok: boolean; accepted: boolean }>('/realtime/publish', {
      method: 'POST',
      body: JSON.stringify({
        topic: `island:${islandRefId.current}`,
        eventName: 'fight-start',
        payload: { fishId: cast.spotId },
      }),
    })
      .then((res) => {
        const claim = fightClaimRef.current;
        if (claim && claim.spotId === cast.spotId) {
          claim.accepted = res.accepted !== false;
          setContested(!claim.accepted);
        }
      })
      .catch(() => {
        // Offline / no server: keep fishing locally (LOCAL-FIRST).
        const claim = fightClaimRef.current;
        if (claim && claim.spotId === cast.spotId) claim.accepted = true;
      });
  }, [setPhaseBoth]);

  const reelIn = useCallback(() => {
    if (phaseRef.current !== 'waiting') return;
    castRef.current = null;
    setPhaseBoth('idle');
    islandRef.current?.setBobber(null);
    showNotice('Line reeled in.');
  }, [setPhaseBoth, showNotice]);

  const finishCatch = useCallback(() => {
    const cast = castRef.current;
    const result = cast?.pending;
    // Phase 2: another angler claimed this spot first — no catch, no bait loss.
    const claim = fightClaimRef.current;
    const lostClaim =
      Boolean(claim && cast && claim.spotId === cast.spotId && claim.accepted === false);
    fightClaimRef.current = null;
    setContested(false);
    castRef.current = null;
    setPhaseBoth('idle');
    islandRef.current?.setBobber(null);
    if (!result) return;
    if (lostClaim) {
      playSfx('error');
      showNotice('Too slow — another angler hooked that fish first.');
      return;
    }
    const { creature, weightKg } = result;
    const value = catchValue(creature.value, weightKg, creature.weight[0], creature.weight[1]);
    const bagFull = saveRef.current.bag.length >= BAG_LIMIT;
    playSfx(creature.rarity === 'legendary' || creature.rarity === 'epic' ? 'win' : 'collect');
    setLastCatch({ result, value });
    setSave((prev) => {
      const dex = prev.dex.includes(creature.id) ? prev.dex : [...prev.dex, creature.id];
      if (prev.bag.length >= BAG_LIMIT) {
        return onlineRef.current ? { ...prev, dex } : { ...prev, coins: prev.coins + value, dex };
      }
      return { ...prev, bag: [...prev.bag, { creatureId: creature.id, weightKg }], dex };
    });
    if (bagFull && onlineRef.current) {
      void sellCatches([{ creatureId: creature.id, weightKg }])
        .then((profile) => {
          setSave((prev) => applyServerProfile(prev, profile));
        })
        .catch(() => {
          setSave((prev) => ({ ...prev, coins: prev.coins + value }));
        });
    }
    showNotice(
      bagFull
        ? `Bag full — sold the ${creature.name.en} for ${value} coins.`
        : `Caught ${creature.name.en} · ${weightKg.toFixed(2)} kg`,
    );
    // Phase 2: server fishdex (signed-in only; local dex above already updated).
    if (onlineRef.current) {
      void logCatch(creature.id)
        .then((profile) => {
          setSave((prev) => ({
            ...prev,
            dex: Array.isArray(profile.dex) && profile.dex.length > 0 ? profile.dex.filter((id) => Boolean(creatureById(id))) : prev.dex,
          }));
        })
        .catch(() => undefined);
    }
  }, [setPhaseBoth, showNotice]);

  // Fight loop (separate effect so tension state drives the bars).
  useEffect(() => {
    if (phase !== 'fight') return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const cast = castRef.current;
      const creature = cast?.fightCreature;
      if (!cast || !creature) return;
      const reeling =
        keysRef.current.has('Space') ||
        keysRef.current.has('MouseLeft') ||
        keysRef.current.has('TouchReel');
      const { state, outcome } = stepFight(
        fightRef.current,
        creature,
        saveRef.current.inventory,
        reeling,
        dt,
      );
      fightRef.current = state;
      setTension(state.tension);
      setProgress(state.progress);
      setSurging(state.surging);
      if (outcome === 'landed') {
        finishCatch();
        return;
      }
      if (outcome === 'snapped' || outcome === 'escaped') {
        castRef.current = null;
        setPhaseBoth('idle');
        islandRef.current?.setBobber(null);
        playSfx(outcome === 'snapped' ? 'boom' : 'error');
        showNotice(outcome === 'snapped' ? 'Snap! The line broke.' : 'It wriggled free…');
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [phase, finishCatch, setPhaseBoth, showNotice]);

  // Keyboard: Space = cast / hook / reel. Shift = reel back in.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        if (phaseRef.current === 'idle') castLine();
        else if (phaseRef.current === 'bite') hookNow();
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        reelIn();
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [castLine, hookNow, reelIn]);

  // Mouse: click the view to lock the mouse (FPS look) and cast / hook.
  // Right-drag (or touch drag) also turns the camera without locking.
  const SHOP_BUTTON = (
    <button
      type="button"
      className="btn"
      onClick={() => {
        if (!nearRef.current.shop) {
          showNotice('Walk to the orange tackle shop stall first, then it opens.');
          playSfx('error');
          return;
        }
        setPanel(panel === 'shop' ? 'none' : 'shop');
      }}
    >
      🏪 Tackle Shop{nearShop ? ' · here' : ''}
    </button>
  );
  const SELL_BUTTON = (
    <button
      type="button"
      className="btn"
      onClick={() => {
        if (!nearRef.current.sell) {
          showNotice('Walk to the teal fish stall first, then it opens.');
          playSfx('error');
          return;
        }
        setPanel(panel === 'sell' ? 'none' : 'sell');
      }}
    >
      🐟 Fish Stall{nearSell ? ' · here' : ''}
    </button>
  );

  const requestLock = useCallback(() => {
    const el = mountRef.current;
    if (!el || panelRef.current !== 'none') return;
    if (document.pointerLockElement === el) return;
    try {
      const p = el.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(() => undefined);
      }
    } catch {
      // Pointer lock unavailable — right-drag still turns the camera.
    }
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button === 2) {
        // Right button: start a camera drag.
        dragRef.current = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
        return;
      }
      if (e.button === 0) {
        touchMovedRef.current = false;
        if (e.pointerType === 'touch') {
          dragRef.current = { x: e.clientX, y: e.clientY, touch: true };
          if (phaseRef.current === 'fight') {
            keysRef.current.add('TouchReel');
          }
          return;
        }
        keysRef.current.add('MouseLeft');
        requestLock();
        if (phaseRef.current === 'idle') castLine();
        else if (phaseRef.current === 'bite') hookNow();
      }
    },
    [castLine, hookNow, requestLock],
  );
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    if (dragRef.current.touch && Math.hypot(dx, dy) > 6) touchMovedRef.current = true;
    camYawRef.current -= dx * 0.006;
    camPitchRef.current = Math.max(0.06, Math.min(1.25, camPitchRef.current + dy * 0.004));
    dragRef.current = { x: e.clientX, y: e.clientY, touch: dragRef.current.touch };
  }, []);
  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      keysRef.current.delete('MouseLeft');
      keysRef.current.delete('TouchReel');
      if (dragRef.current?.touch && !touchMovedRef.current && e.pointerType === 'touch') {
        if (phaseRef.current === 'idle') castLine();
        else if (phaseRef.current === 'bite') hookNow();
      }
      dragRef.current = null;
    },
    [castLine, hookNow],
  );
  useEffect(() => {
    const up = () => {
      keysRef.current.delete('MouseLeft');
      keysRef.current.delete('TouchReel');
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  // ── Economy (local save) ───────────────────────────────────────────────
  const sellAll = useCallback(() => {
    if (econBusyRef.current) return;
    if (!nearRef.current.sell) {
      showNotice('Walk to the teal fish stall first — selling happens at the stall.');
      playSfx('error');
      return;
    }
    const cur = saveRef.current;
    const { sellable, reservedIndices } = partitionSellableBag(cur.bag, cur.showcase);
    if (sellable.length === 0) {
      showNotice('Nothing to sell — showcased relics stay on the shelf.');
      return;
    }
    let total = 0;
    for (const item of sellable) {
      const c = creatureById(item.creatureId);
      if (c) total += catchValue(c.value, item.weightKg, c.weight[0], c.weight[1]);
    }
    const clearBag = (prev: SaveShape): SaveShape => ({
      ...prev,
      bag: cur.bag.filter((_, idx) => reservedIndices.has(idx)),
    });
    if (onlineRef.current) {
      econBusyRef.current = true;
      void sellCatches(sellable.map((i) => ({ creatureId: i.creatureId, weightKg: i.weightKg })))
        .then((profile) => {
          setSave((prev) => clearBag(applyServerProfile(prev, profile)));
          playSfx('confirmation');
          showNotice(`Sold ${profile.sold ?? sellable.length} catch${sellable.length === 1 ? '' : 'es'} for ${profile.earned ?? total} coins!`);
        })
        .catch(() => {
          playSfx('error');
          showNotice('Could not reach the market server — your bag is safe, try again.');
        })
        .finally(() => {
          econBusyRef.current = false;
        });
      return;
    }
    setSave((prev) => ({ ...clearBag(prev), coins: prev.coins + total }));
    playSfx('confirmation');
    showNotice(`Sold ${sellable.length} catch${sellable.length === 1 ? '' : 'es'} for ${total} coins!`);
  }, [showNotice]);

  const buyUpgrade = useCallback(
    (kind: EquipmentKind) => {
      if (econBusyRef.current) return;
      if (!nearRef.current.shop) {
        showNotice('Walk to the orange tackle shop stall first — buying happens at the stall.');
        playSfx('error');
        return;
      }
      const cur = saveRef.current;
      const tier = cur.inventory[`${kind}Tier` as keyof Inventory] as Tier;
      if (tier >= 4) return;
      const next = EQUIPMENT[kind][tier + 1];
      if (cur.coins < next.price) {
        showNotice(`Need ${next.price} coins — sell more catch first.`);
        playSfx('error');
        return;
      }
      if (onlineRef.current) {
        econBusyRef.current = true;
        void buyFishingItem(kind)
          .then((profile) => {
            setSave((prev) => applyServerProfile(prev, profile));
            playSfx('confirmation');
            showNotice(`Upgraded to ${next.name.en}!`);
          })
          .catch(() => {
            playSfx('error');
            showNotice('Could not complete upgrade right now — please try again.');
          })
          .finally(() => {
            econBusyRef.current = false;
          });
        return;
      }
      setSave((prev) => ({
        ...prev,
        coins: prev.coins - next.price,
        inventory: { ...prev.inventory, [`${kind}Tier`]: next.tier },
      }));
      playSfx('confirmation');
      showNotice(`Upgraded to ${next.name.en}!`);
    },
    [showNotice],
  );

  const buyBait = useCallback(
    (baitId: string) => {
      if (econBusyRef.current) return;
      if (!nearRef.current.shop) {
        showNotice('Walk to the orange tackle shop stall first — buying happens at the stall.');
        playSfx('error');
        return;
      }
      const bait = baitById(baitId);
      if (bait.price <= 0) {
        setSave((prev) => ({ ...prev, inventory: { ...prev.inventory, baitId: 'lure' } }));
        showNotice('Lure equipped — free casts forever.');
        return;
      }
      const cur = saveRef.current;
      if (cur.coins < bait.price) {
        showNotice(`Need ${bait.price} coins for ${bait.name.en}.`);
        playSfx('error');
        return;
      }
      if (onlineRef.current) {
        econBusyRef.current = true;
        void buyFishingItem('bait', bait.id)
          .then((profile) => {
            setSave((prev) => applyServerProfile(prev, profile));
            playSfx('confirmation');
            showNotice(`${bait.name.en} ready — ${bait.castsPerPack} casts.`);
          })
          .catch(() => {
            playSfx('error');
            showNotice('Could not buy bait right now — please try again.');
          })
          .finally(() => {
            econBusyRef.current = false;
          });
        return;
      }
      setSave((prev) => ({
        ...prev,
        coins: prev.coins - bait.price,
        inventory: {
          ...prev.inventory,
          baitId: bait.id,
          baitStock:
            prev.inventory.baitId === bait.id
              ? prev.inventory.baitStock + bait.castsPerPack
              : bait.castsPerPack,
        },
      }));
      playSfx('confirmation');
      showNotice(`${bait.name.en} ready — ${bait.castsPerPack} casts.`);
    },
    [showNotice],
  );

  const toggleShowcase = useCallback(
    (creatureId: string) => {
      if (!nearRef.current.sell) {
        showNotice('Walk to the teal fish stall first — the showcase shelf is at the market.');
        playSfx('error');
        return;
      }
      const cur = saveRef.current.showcase;
      const has = cur.includes(creatureId);
      const next = has ? cur.filter((id) => id !== creatureId) : [...cur, creatureId].slice(-6);
      setSave((prev) => ({ ...prev, showcase: next }));
      playSfx('select');
      showNotice(
        next.includes(creatureId)
          ? 'Relic placed on your shelf at the market.'
          : 'Relic taken off the shelf.',
      );
      if (onlineRef.current) {
        void saveShowcase(next).catch(() => undefined);
      }
    },
    [showNotice],
  );

  const changeLook = useCallback((patch: Partial<Appearance>) => {
    setSave((prev) => ({ ...prev, appearance: { ...prev.appearance, ...patch } }));
    if (onlineRef.current) {
      const next = { ...saveRef.current.appearance, ...patch };
      void saveAppearance(next as unknown as Record<string, number>).catch(() => undefined);
    }
  }, []);

  const pushBubble = useCallback((b: Bubble) => {
    setBubbles((prev) => [...prev.filter((x) => x.id !== b.id), b].slice(-6));
    const old = bubbleTimers.current.get(b.id);
    if (old) window.clearTimeout(old);
    const t = window.setTimeout(() => {
      bubbleTimers.current.delete(b.id);
      setBubbles((prev) => prev.filter((x) => x.id !== b.id));
    }, CHAT_BUBBLE_MS);
    bubbleTimers.current.set(b.id, t);
  }, []);

  // ── Phase 2 netcode: subscribe to the island topic ─────────────────────
  useEffect(() => {
    const topic = `island:${islandId}`;
    islandRefId.current = islandId;
    const unPresence = subscribeRealtimeTopic<PresencePayload>(topic, 'presence', (p) => {
      if (!p || typeof p.userId !== 'string' || p.userId === sessionRef.current) return;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
      const scene = sceneRef.current;
      if (!scene) return;
      const map = remoteRef.current;
      let remote = map.get(p.userId);
      if (!remote) {
        const rig = buildCharacter(normalizeAppearance(p.appearance));
        rig.group.position.set(p.x, 0.5, p.z);
        rig.setName(typeof p.name === 'string' && p.name ? p.name : 'angler');
        scene.add(rig.group);
        remote = {
          rig,
          name: p.name ?? '',
          target: new THREE.Vector3(p.x, 0.5, p.z),
          rotY: typeof p.rotY === 'number' ? p.rotY : 0,
          walking: Boolean(p.walking),
          casting: Boolean(p.casting),
          lastSeen: Date.now(),
        };
        map.set(p.userId, remote);
      } else {
        remote.target.set(p.x, 0.5, p.z);
        remote.rotY = typeof p.rotY === 'number' ? p.rotY : remote.rotY;
        remote.walking = Boolean(p.walking);
        remote.casting = Boolean(p.casting);
        remote.lastSeen = Date.now();
        if (p.name && p.name !== remote.name) {
          remote.name = p.name;
          remote.rig.setName(p.name);
        }
      }
      if (Array.isArray(p.showcase)) {
        const nextIds = p.showcase.slice(0, 6);
        const nextName = p.name ?? 'angler';
        setRemoteShowcases((prev) => {
          const existing = prev[p.userId];
          if (nextIds.length === 0) {
            if (!existing) return prev;
            const copy = { ...prev };
            delete copy[p.userId];
            return copy;
          }
          if (
            existing &&
            existing.name === nextName &&
            existing.ids.length === nextIds.length &&
            existing.ids.every((id, i) => id === nextIds[i])
          ) {
            return prev;
          }
          return { ...prev, [p.userId]: { name: nextName, ids: nextIds } };
        });
      }
    });
    const unChat = subscribeRealtimeTopic<ChatPayload>(topic, 'chat', (p) => {
      if (!p || typeof p.text !== 'string' || !p.text.trim() || p.userId === sessionRef.current) return;
      pushBubble({
        id: p.id,
        userId: p.userId,
        name: p.name || 'angler',
        text: p.text.slice(0, 200),
        expiresAt: Date.now() + CHAT_BUBBLE_MS,
      });
    });
    const unFight = subscribeRealtimeTopic<{
      fishId?: string;
      winner?: string;
      claimer?: string;
      accepted?: boolean;
    }>(topic, 'fight-result', (p) => {
      const claim = fightClaimRef.current;
      if (!claim || !p || typeof p.fishId !== 'string' || claim.spotId !== p.fishId) return;
      // Ignore another angler's failed claim broadcast so it never strips the winner's catch.
      if (p.accepted === false && claim.accepted === true) return;
      if (p.claimer && p.winner && p.claimer !== p.winner) return;
      if (typeof p.accepted === 'boolean' && claim.accepted === null) {
        claim.accepted = p.accepted;
        setContested(!p.accepted);
      }
    });
    const unClosed = subscribeRealtimeTopic<{ reason?: string; message?: string }>(topic, 'island-closed', (p) => {
      showNotice(`Island closed: ${p?.reason ?? p?.message ?? 'returned to the common island.'}`);
      setIslandId(COMMON_ISLAND_ID);
      setIslandRole('guest');
      islandRefId.current = COMMON_ISLAND_ID;
      islandRoleRef.current = 'guest';
      const url = new URL(window.location.href);
      url.searchParams.delete('island');
      url.searchParams.delete('role');
      window.history.replaceState(null, '', url.toString());
    });
    return () => {
      unPresence();
      unChat();
      unFight();
      unClosed();
      const scene = sceneRef.current;
      for (const remote of remoteRef.current.values()) {
        scene?.remove(remote.rig.group);
        remote.rig.dispose();
      }
      remoteRef.current.clear();
      setRemoteShowcases({});
    };
  }, [islandId, pushBubble, showNotice]);

  // Publish presence ~10x/s (throttled server-side by fan-out) + heartbeat.
  useEffect(() => {
    const myIsland = islandId;
    let stopped = false;
    const sendPresence = () => {
      const s = playerStateRef.current;
      void publishRealtime(`island:${islandRefId.current}`, 'presence', {
        userId: sessionRef.current,
        name: getDisplayName(),
        x: s.x,
        z: s.z,
        rotY: s.rotY,
        walking: s.walking,
        casting: phaseRef.current !== 'idle',
        appearance: { ...saveRef.current.appearance },
        showcase: [...saveRef.current.showcase],
      } satisfies PresencePayload);
    };
    sendPresence();
    const presTimer = window.setInterval(sendPresence, 100);
    const beat = () => {
      if (!onlineRef.current) return;
      heartbeatIsland(islandRefId.current, islandRoleRef.current).catch(() => undefined);
    };
    beat();
    const beatTimer = window.setInterval(beat, 10000);
    const poll = async () => {
      if (!onlineRef.current || stopped) return;
      try {
        const data = await fetchIslands();
        const me = data.islands.find((i) => i.id === islandRefId.current);
        if (me) setIslandCount(Math.max(1, me.count));
      } catch {
        // offline: keep last count
      }
    };
    poll();
    const countTimer = window.setInterval(poll, 15000);
    return () => {
      stopped = true;
      window.clearInterval(presTimer);
      window.clearInterval(beatTimer);
      window.clearInterval(countTimer);
      if (onlineRef.current && myIsland !== COMMON_ISLAND_ID) {
        void leaveIsland(myIsland).catch(() => undefined);
      }
    };
  }, [islandId, islandRole, online]);

  useEffect(() => {
    return () => {
      for (const timer of bubbleTimers.current.values()) window.clearTimeout(timer);
      bubbleTimers.current.clear();
    };
  }, []);

  const sendChat = useCallback(() => {
    const text = chatText.trim().slice(0, 200);
    if (!text) return;
    const id = `${sessionRef.current}-${Date.now()}`;
    pushBubble({ id, userId: sessionRef.current, name: getDisplayName(), text, expiresAt: Date.now() + CHAT_BUBBLE_MS });
    void publishRealtime(`island:${islandRefId.current}`, 'chat', {
      id,
      userId: sessionRef.current,
      name: getDisplayName(),
      text,
    } satisfies ChatPayload);
    setChatText('');
  }, [chatText, pushBubble]);

  const goToIsland = useCallback((codeRaw: string, asHost: boolean) => {
    const code = codeRaw.trim().toLowerCase();
    if (!SAFE_ISLAND_RE.test(code)) {
      showNotice('Island code must be 3-80 letters, numbers, _ or -.');
      playSfx('error');
      return;
    }
    islandRefId.current = code;
    islandRoleRef.current = asHost ? 'host' : 'guest';
    setIslandId(code);
    setIslandRole(asHost ? 'host' : 'guest');
    setIslandCount(1);
    const url = new URL(window.location.href);
    if (code === COMMON_ISLAND_ID) {
      url.searchParams.delete('island');
      url.searchParams.delete('role');
    } else {
      url.searchParams.set('island', code);
      if (asHost) url.searchParams.set('role', 'host');
      else url.searchParams.delete('role');
    }
    window.history.replaceState(null, '', url.toString());
    showNotice(asHost ? `Hosting island ${code} — share the link with friends.` : `Joined island ${code}.`);
    playSfx('confirmation');
  }, [showNotice]);

  const makeHostCode = useCallback(() => {
    const alphabet = 'abcdefgh23456789';
    let code = 'my';
    for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    goToIsland(code, true);
  }, [goToIsland]);

  // Nearest remote angler's shelf takes over the single market shelf.
  useEffect(() => {
    const entries = Object.entries(remoteShowcases);
    if (entries.length === 0) {
      const localShelf = saveRef.current.showcase.flatMap((id): ShowcaseEntry[] => {
        const c = creatureById(id);
        return c ? [{ id: c.id, color: c.color, kind: c.kind }] : [];
      });
      islandRef.current?.setShowcase(localShelf, null);
      return;
    }
    const me = playerStateRef.current;
    let best: { name: string; ids: string[] } | null = null;
    let bestD = Infinity;
    for (const [uid, info] of entries) {
      const remote = remoteRef.current.get(uid);
      const d = remote ? Math.hypot(remote.rig.group.position.x - me.x, remote.rig.group.position.z - me.z) : 9999;
      if (d < bestD) { bestD = d; best = info; }
    }
    if (!best) return;
    const shelf = best.ids.flatMap((id): ShowcaseEntry[] => {
      const c = creatureById(id);
      return c ? [{ id: c.id, color: c.color, kind: c.kind }] : [];
    });
    islandRef.current?.setShowcase(shelf, best.name);
  }, [remoteShowcases]);

  const inv: Inventory = save.inventory;
  const bait = baitById(inv.baitId);
  const weights = useMemo(() => effectiveRarityWeights(zone, inv, bait), [zone, inv, bait]);
  const zoneLabel = ZONE_LABEL[zone].en;

  return (
    <div className="fishing-island-root">
      <div className="fishing-island-layout">
        <div className="fishing-island-main">
          <div className="fishing-island-topbar">
            <GameHud
              score={save.coins}
              scoreLabel="Coins"
              stats={[
                { label: 'Zone', value: zoneLabel },
                { label: 'Bag', value: `${save.bag.length}/${BAG_LIMIT}` },
                { label: 'Bait', value: bait.id === 'lure' ? 'Lure ∞' : `${inv.baitStock}` },
                { label: 'Rod', value: `${inv.rodTier + 1}/5` },
              ]}
            />
            <div className="fishing-island-top-actions">
              {SHOP_BUTTON}
              {SELL_BUTTON}
              <button
                type="button"
                className="btn"
                onClick={() => setPanel(panel === 'bag' ? 'none' : 'bag')}
              >
                🎒 Bag
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setPanel(panel === 'dex' ? 'none' : 'dex')}
              >
                📖 Fishdex
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setPanel(panel === 'look' ? 'none' : 'look')}
              >
                🧑 Look
              </button>
              <span className="fishing-island-muted" title={islandRole === 'host' ? 'You host this island' : 'Guest island'}>
                🏝️ {islandId} · {online ? islandCount : 1} here{online ? '' : ' (offline)'}
              </span>
            </div>
          </div>

          <div
            ref={mountRef}
            className="fishing-island-viewport"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            role="application"
            aria-label="Fishing island 3D view. Click to cast. Move the mouse to look around."
          >
            {locked && (
              <div className="fishing-island-lock-hint" role="status">
                Mouse controls the camera · WASD moves · Esc releases the mouse
              </div>
            )}
            {!locked && panel === 'none' && phase === 'idle' && (
              <div className="fishing-island-lock-hint" role="status">
                Click the view to look with the mouse, or hold right mouse and drag
              </div>
            )}
            {(nearShop || nearSell) && (
              <div className="fishing-island-stall-hint" role="status">
                {nearShop ? '🏪 Tackle shop — panel is open' : '🐟 Fish stall — panel is open'}
              </div>
            )}
            {notice && (
              <div className="fishing-island-notice" role="status">
                {notice}
              </div>
            )}

            {bubbles.length > 0 && (
              <div className="fishing-island-bubbles">
                {bubbles.map((b) => (
                  <div
                    key={b.id}
                    ref={(el) => {
                      if (el) bubbleElsRef.current.set(b.id, el);
                      else bubbleElsRef.current.delete(b.id);
                    }}
                    className="fishing-island-bubble"
                    data-off="1"
                  >
                    <strong>{b.name}</strong>
                    {b.text}
                  </div>
                ))}
              </div>
            )}
            {contested && (
              <div className="fishing-island-stall-hint" role="alert">
                Claimed by another angler!
              </div>
            )}
            {phase === 'bite' && (
              <div className="fishing-island-bite" role="alert">
                <strong>!</strong> Hook it — SPACE / click
              </div>
            )}

            {phase === 'fight' && (
              <div className="fishing-island-fight" role="status" aria-live="off">
                <div className="fishing-island-fight-bar">
                  <div
                    className={`fishing-island-tension-fill ${tension > 80 ? 'is-danger' : ''}`}
                    style={{ width: `${tension}%` }}
                  />
                  <span className="fishing-island-fight-label">Line {Math.round(tension)}%</span>
                </div>
                <div className="fishing-island-fight-bar">
                  <div className="fishing-island-progress-fill" style={{ width: `${progress}%` }} />
                  <span className="fishing-island-fight-label">
                    {surging ? 'It surges — let go!' : 'Hold to reel in'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="fishing-island-action-bar">
            {phase === 'idle' && (
              <button type="button" className="btn btn-primary fishing-island-cast" onClick={castLine}>
                🎣 Cast (Space / click)
              </button>
            )}
            {phase === 'waiting' && (
              <>
                <span className="fishing-island-waiting">Waiting for a bite…</span>
                <button type="button" className="btn" onClick={reelIn}>
                  Reel in (Shift)
                </button>
              </>
            )}
            {phase === 'bite' && (
              <button type="button" className="btn btn-primary fishing-island-cast" onClick={hookNow}>
                🪝 Hook it! (Space / click)
              </button>
            )}
            {phase === 'fight' && (
              <span className="fishing-island-waiting">
                Hold SPACE (or the mouse) to reel — let go when it surges.
              </span>
            )}
            <span className="fishing-island-muted">
              Range {castRange(inv.rodTier).toFixed(1)} m · {ZONE_LABEL[zone].en}
            </span>
          </div>

          <div className="fishing-island-chatbar">
            <form
              className="fishing-island-chat"
              onSubmit={(e) => {
                e.preventDefault();
                sendChat();
              }}
            >
              <input
                ref={chatInputRef}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Chat on this island…"
                maxLength={200}
                aria-label="Chat message"
              />
              <button type="submit" className="btn btn-primary" disabled={!chatText.trim()}>
                Send
              </button>
            </form>
          </div>

          {lastCatch && phase === 'idle' && (
            <div className="fishing-island-catch" role="status">
              <span
                className="fishing-island-catch-dot"
                style={{ background: RARITY_COLOR[lastCatch.result.rarity] }}
              />
              <div>
                <strong>{lastCatch.result.creature.name.en}</strong>
                <span className="fishing-island-catch-sub">
                  {lastCatch.result.weightKg.toFixed(2)} kg ·{' '}
                  {RARITY_LABEL[lastCatch.result.rarity].en} · worth ~{lastCatch.value} coins
                </span>
                <span className="fishing-island-catch-lore">{lastCatch.result.creature.lore.en}</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setLastCatch(null)}
                aria-label="Dismiss"
              >
                ✕
              </button>
            </div>
          )}
        </div>

        <aside className="fishing-island-side">
          {panel === 'shop' && (
            <ShopPanel
              coins={save.coins}
              inventory={inv}
              weights={weights}
              zoneLabel={zoneLabel}
              onBuyUpgrade={buyUpgrade}
              onBuyBait={buyBait}
            />
          )}
          {panel === 'sell' && (
            <SellPanel
              bag={save.bag}
              coins={save.coins}
              showcase={save.showcase}
              canSell={nearSell}
              onSellAll={sellAll}
              onToggleShowcase={toggleShowcase}
            />
          )}
          {panel === 'bag' && (
            <SellPanel
              bag={save.bag}
              coins={save.coins}
              showcase={save.showcase}
              canSell={nearSell}
              onSellAll={sellAll}
              onToggleShowcase={toggleShowcase}
            />
          )}
          {panel === 'dex' && <DexPanel dex={save.dex} showcase={save.showcase} />}
          {panel === 'look' && <LookPanel appearance={save.appearance} onChange={changeLook} />}
          {panel === 'none' && (
            <div className="fishing-island-side-card">
              <h3>🏝️ Island {islandId}</h3>
              <p className="fishing-island-muted">
                {islandId === COMMON_ISLAND_ID
                  ? 'Common island — everyone shares it.'
                  : islandRole === 'host'
                    ? 'You host this island. Share ?island=' + islandId + ' with friends.'
                    : 'Private island. The host keeps it open.'}{' '}
                {online
                  ? `${islandCount} online here.`
                  : 'Sign in to save coins to the server; guests play on this device. Chat works between tabs offline.'}
              </p>
              <div className="fishing-island-join">
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="Island code e.g. myabc123"
                  maxLength={80}
                  aria-label="Island code"
                />
                <button
                  type="button"
                  className="btn"
                  disabled={!joinCode.trim()}
                  onClick={() => goToIsland(joinCode, false)}
                >
                  Join
                </button>
              </div>
              <div className="fishing-island-island-actions">
                <button type="button" className="btn" onClick={makeHostCode}>
                  Create private island
                </button>
                {islandId !== COMMON_ISLAND_ID && (
                  <button type="button" className="btn btn-ghost" onClick={() => goToIsland(COMMON_ISLAND_ID, false)}>
                    Leave to common island
                  </button>
                )}
              </div>
              {!online && (
                <p className="fishing-island-guest-note">
                  You are playing as a guest — progress is saved on this device only.
                </p>
              )}
              <h3>How to fish</h3>
              <p>
                <strong>Mouse</strong> turns the camera: click the view to lock it, hold right mouse
                and drag, or drag on touch. <strong>WASD</strong> moves the angler the way you face.
                Press <strong>Space</strong> or click to cast.
              </p>
              <p>
                Market is south of spawn: buy gear at the orange stall (left), sell fish at the teal
                stall (right). You must walk to a stall to use it.
              </p>
              <h4>Odds here ({zoneLabel})</h4>
              <RarityOdds weights={weights} />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function RarityOdds({ weights }: { weights: ReturnType<typeof effectiveRarityWeights> }) {
  const rows: Array<[string, number, string]> = [
    ['Common', weights.common, '#94a3b8'],
    ['Rare', weights.rare, '#38bdf8'],
    ['Epic', weights.epic, '#c084fc'],
    ['Legendary', weights.legendary, '#fbbf24'],
  ];
  return (
    <ul className="fishing-island-odds">
      {rows.map(([label, value, color]) => (
        <li key={label}>
          <span className="fishing-island-odds-dot" style={{ background: color }} />
          <span>{label}</span>
          <strong>{value.toFixed(value % 1 === 0 ? 0 : 1)}%</strong>
        </li>
      ))}
    </ul>
  );
}

function ShopPanel({
  coins,
  inventory,
  weights,
  zoneLabel,
  onBuyUpgrade,
  onBuyBait,
}: {
  coins: number;
  inventory: Inventory;
  weights: ReturnType<typeof effectiveRarityWeights>;
  zoneLabel: string;
  onBuyUpgrade: (kind: EquipmentKind) => void;
  onBuyBait: (baitId: string) => void;
}) {
  return (
    <div className="fishing-island-side-card">
      <h3>🏪 Tackle Shop · {coins} coins</h3>
      <p className="fishing-island-muted">
        Coins and gear are saved on this device. Odds below are for the water you stand next to.
      </p>
      <h4>Odds here ({zoneLabel})</h4>
      <RarityOdds weights={weights} />
      {(Object.keys(EQUIPMENT) as EquipmentKind[]).map((kind) => {
        const tier = inventory[`${kind}Tier` as keyof Inventory] as Tier;
        const next = EQUIPMENT[kind][tier + 1];
        const current = EQUIPMENT[kind][tier];
        return (
          <div key={kind} className="fishing-island-shop-row">
            <div>
              <strong>{kind === 'rod' ? '🎣 Rod' : kind === 'line' ? '🧵 Line' : '🪝 Hook'}</strong>
              <span className="fishing-island-muted">
                {current.name.en}
                {next ? ` → ${next.name.en}` : ' (max)'}
              </span>
            </div>
            {next ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={coins < next.price}
                onClick={() => onBuyUpgrade(kind)}
              >
                {next.price} 🪙
              </button>
            ) : (
              <span className="fishing-island-max">MAX</span>
            )}
          </div>
        );
      })}
      <h4>Bait</h4>
      {BAITS.map((b) => {
        const equipped = inventory.baitId === b.id;
        return (
          <div key={b.id} className="fishing-island-shop-row">
            <div>
              <strong>
                {b.name.en} {equipped ? '· equipped' : ''}
              </strong>
              <span className="fishing-island-muted">{b.blurb.en}</span>
            </div>
            {b.price > 0 ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={coins < b.price}
                onClick={() => onBuyBait(b.id)}
              >
                {b.price} 🪙
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                disabled={equipped}
                onClick={() => onBuyBait(b.id)}
              >
                {equipped ? 'In use' : 'Use'}
              </button>
            )}
          </div>
        );
      })}
      <p className="fishing-island-muted">
        Bait left: {inventory.baitId === 'lure' ? '∞ (lure)' : inventory.baitStock}
      </p>
    </div>
  );
}

function SellPanel({
  bag,
  coins,
  showcase,
  canSell,
  onSellAll,
  onToggleShowcase,
}: {
  bag: BagItem[];
  coins: number;
  showcase: string[];
  canSell: boolean;
  onSellAll: () => void;
  onToggleShowcase: (creatureId: string) => void;
}) {
  const { sellable, reservedIndices } = partitionSellableBag(bag, showcase);
  const total = sellable.reduce((sum, item) => {
    const c = creatureById(item.creatureId);
    return c ? sum + catchValue(c.value, item.weightKg, c.weight[0], c.weight[1]) : sum;
  }, 0);
  return (
    <div className="fishing-island-side-card">
      <h3>🐟 {canSell ? 'Fish Stall' : 'Bag'} · {coins} coins</h3>
      {bag.length === 0 ? (
        <p className="fishing-island-muted">Your bag is empty. Go catch something!</p>
      ) : (
        <>
          <ul className="fishing-island-bag-list">
            {bag.map((item, i) => {
              const c = creatureById(item.creatureId);
              if (!c) return null;
              const value = catchValue(c.value, item.weightKg, c.weight[0], c.weight[1]);
              const isRelic = c.kind === 'relic';
              const shown = reservedIndices.has(i);
              const showcasedId = showcase.includes(c.id);
              return (
                <li key={`${c.id}-${i}`}>
                  <span
                    className="fishing-island-odds-dot"
                    style={{ background: RARITY_COLOR[c.rarity] }}
                  />
                  <span className="fishing-island-bag-name">
                    {c.name.en}{' '}
                    <small>
                      {item.weightKg.toFixed(2)} kg ·{' '}
                      {shown ? 'on display (not for sale)' : `${value} 🪙`}
                    </small>
                  </span>
                  {isRelic && (
                    <button
                      type="button"
                      className="btn btn-ghost fishing-island-mini"
                      disabled={!canSell}
                      onClick={() => onToggleShowcase(c.id)}
                      title={
                        !canSell
                          ? 'Walk to the teal fish stall to manage showcase'
                          : showcasedId
                            ? 'Remove from showcase'
                            : 'Put on showcase'
                      }
                    >
                      {showcasedId ? '🖼️ Shown' : '🖼️ Show'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className="btn btn-primary fishing-island-sell-all"
            disabled={!canSell || sellable.length === 0}
            onClick={onSellAll}
          >
            {canSell ? `Sell all · +${total} 🪙` : `Walk to fish stall to sell (+${total} 🪙)`}
          </button>
          {showcase.length > 0 && (
            <p className="fishing-island-muted">
              On display at camp: {showcase.map((id) => creatureById(id)?.name.en ?? id).join(', ')}
            </p>
          )}
        </>
      )}
    </div>
  );
}

const SKIN_TONES = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0xf5d0b0, 0xd9a066, 0x6b4423];
const HAIR_COLORS = [0x1f2937, 0x4a2f1d, 0x92400e, 0xd97706, 0xe5e7eb, 0xb91c1c, 0x7c3aed, 0x0ea5e9];
const SHIRT_COLORS = [0x38bdf8, 0x34d399, 0xfbbf24, 0xfb7185, 0xa78bfa, 0xf8fafc, 0x475569, 0xef4444];
const PANTS_COLORS = [0x475569, 0x1e293b, 0x78716c, 0x334155, 0x0369a1, 0x854d0e];

function ColorRow({
  label,
  colors,
  value,
  onPick,
}: {
  label: string;
  colors: number[];
  value: number;
  onPick: (color: number) => void;
}) {
  return (
    <div className="fishing-island-look-row">
      <span className="fishing-island-muted">{label}</span>
      <div className="fishing-island-swatches">
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            className={`fishing-island-swatch ${value === color ? 'is-active' : ''}`}
            style={{ background: `#${color.toString(16).padStart(6, '0')}` }}
            aria-label={`${label} ${color.toString(16)}`}
            onClick={() => onPick(color)}
          />
        ))}
      </div>
    </div>
  );
}

function LookPanel({
  appearance,
  onChange,
}: {
  appearance: Appearance;
  onChange: (patch: Partial<Appearance>) => void;
}) {
  return (
    <div className="fishing-island-side-card">
      <h3>🧑 Your angler</h3>
      <p className="fishing-island-muted">Looks are free and saved on this device.</p>
      <ColorRow label="Skin" colors={SKIN_TONES} value={appearance.skin} onPick={(skin) => onChange({ skin })} />
      <ColorRow
        label="Hair"
        colors={HAIR_COLORS}
        value={appearance.hairColor}
        onPick={(hairColor) => onChange({ hairColor })}
      />
      <div className="fishing-island-look-row">
        <span className="fishing-island-muted">Hair style</span>
        <div className="fishing-island-segmented">
          {['Bald', 'Short', 'Bun', 'Spiky'].map((label, style) => (
            <button
              key={label}
              type="button"
              className={`btn fishing-island-mini ${appearance.hair === style ? 'btn-primary' : ''}`}
              onClick={() => onChange({ hair: style })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ColorRow label="Shirt" colors={SHIRT_COLORS} value={appearance.shirt} onPick={(shirt) => onChange({ shirt })} />
      <ColorRow label="Pants" colors={PANTS_COLORS} value={appearance.pants} onPick={(pants) => onChange({ pants })} />
      <div className="fishing-island-look-row">
        <span className="fishing-island-muted">Hat</span>
        <div className="fishing-island-segmented">
          {['None', 'Cap', 'Straw', 'Beanie'].map((label, hat) => (
            <button
              key={label}
              type="button"
              className={`btn fishing-island-mini ${appearance.hat === hat ? 'btn-primary' : ''}`}
              onClick={() => onChange({ hat })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function DexPanel({ dex, showcase }: { dex: string[]; showcase: string[] }) {
  const caught = new Set(dex);
  return (
    <div className="fishing-island-side-card">
      <h3>
        📖 Fishdex · {caught.size}/{CREATURES.length} found
      </h3>
      <ul className="fishing-island-dex-list">
        {CREATURES.map((c) => {
          const found = caught.has(c.id);
          return (
            <li key={c.id}>
              <span
                className="fishing-island-odds-dot"
                style={{ background: found ? RARITY_COLOR[c.rarity] : '#475569' }}
              />
              <span>
                {found ? c.name.en : '???'}{' '}
                {showcase.includes(c.id) ? '🖼️' : ''}
                <small>
                  {found ? c.lore.en : `${RARITY_LABEL[c.rarity].en} · not caught yet`}
                </small>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
