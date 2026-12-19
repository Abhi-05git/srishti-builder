"use client";

/* =====================================================================
   SRISHTI — a space to create
   Drop-in replacement for app/page.tsx (no new dependencies needed:
   three, @react-three/fiber, @react-three/drei, lucide-react, Tailwind).
   ===================================================================== */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ElementRef,
  type ReactNode,
} from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  ContactShadows,
  Environment,
  Lightformer,
  OrbitControls,
  Stars,
  TransformControls,
} from "@react-three/drei";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  ArrowDownToLine,
  Armchair,
  BedDouble,
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Cylinder,
  Donut,
  DoorOpen,
  Download,
  Eye,
  EyeOff,
  FilePlus,
  FolderOpen,
  Focus,
  Lamp,
  Layers,
  Library,
  Lightbulb,
  Lock,
  Magnet,
  Move,
  Plus,
  Redo2,
  Rotate3D,
  Save,
  Scaling,
  Search,
  Sofa,
  Square,
  Trash2,
  Triangle,
  Undo2,
  Unlock,
  Upload,
  X,
  Flower2,
  Pill,
  RectangleHorizontal,
  type LucideIcon,
} from "lucide-react";

/* ─────────────────────────────  types  ───────────────────────────── */

type Vec3 = [number, number, number];
type Mode = "translate" | "rotate" | "scale";
type Space = "world" | "local";
type Shape = "box" | "sphere" | "cylinder" | "cone" | "torus" | "capsule";
type NodeKind = "group" | "light" | Shape;
type PaintTex = "wood" | "planks" | "tile" | "brick" | "concrete" | "fabric" | "marble" | "grass" | "sand";
type TexKey = "none" | PaintTex;
type GroundKey = "stone" | "grass" | "sand" | "deck";

type Mat = {
  color: string;
  texture: TexKey;
  roughness: number;
  metalness: number;
  opacity: number;
  glow: number;
};

type SceneNode = {
  id: number;
  name: string;
  kind: NodeKind;
  position: Vec3;
  rotation: Vec3;
  /** Only groups keep a persistent scale. Primitives bake it into `size`. */
  scale: Vec3;
  /** Real-world dimensions (metres) of a primitive. Unused for groups. */
  size: Vec3;
  mat: Mat;
  /** Edge rounding of boxes, in metres. */
  bevel?: number;
  /** Point-light strength (lights only). */
  intensity?: number;
  visible: boolean;
  locked: boolean;
  children?: SceneNode[];
};

type WorldSettings = { time: number; ground: GroundKey; solidGround: boolean };
type WorldData = {
  version: 2;
  name: string;
  objects: SceneNode[];
  world: WorldSettings;
  camera?: { position: Vec3; target: Vec3 };
};
type WorldMeta = { id: string; name: string; updatedAt: number; count: number };
type Live = { id: number; position: Vec3; rotation: Vec3; scale: Vec3 };
type DocState = { present: SceneNode[]; past: SceneNode[][]; future: SceneNode[][] };
type MutableRef<T> = { current: T };

const ACCENT = "#bd6549";
const DEG = 180 / Math.PI;
const DEFAULT_BEVEL = 0.02;
const DEFAULT_WORLD: WorldSettings = { time: 15, ground: "stone", solidGround: true };

/* ───────────────────────────  materials  ─────────────────────────── */

type PresetKey =
  | "pine" | "oak" | "walnut" | "planks" | "plaster" | "concrete" | "brick" | "marble" | "tile"
  | "fabric" | "leather" | "ceramic" | "plastic" | "rubber" | "metal" | "brass" | "glass" | "glow";

const mm = (color: string, texture: TexKey, roughness: number, metalness = 0, opacity = 1, glow = 0): Mat => ({
  color, texture, roughness, metalness, opacity, glow,
});

const PRESETS: Record<PresetKey, { label: string; mat: Mat }> = {
  pine: { label: "Pine", mat: mm("#d3a86f", "wood", 0.6) },
  oak: { label: "Oak", mat: mm("#c08a56", "wood", 0.5) },
  walnut: { label: "Walnut", mat: mm("#7b5236", "wood", 0.45) },
  planks: { label: "Floorboards", mat: mm("#cfa574", "planks", 0.55) },
  plaster: { label: "Plaster", mat: mm("#eee7da", "none", 0.92) },
  concrete: { label: "Concrete", mat: mm("#c4beb5", "concrete", 0.92) },
  brick: { label: "Brick", mat: mm("#ffffff", "brick", 0.9) },
  marble: { label: "Marble", mat: mm("#f4f2ee", "marble", 0.12) },
  tile: { label: "Tile", mat: mm("#ece9e2", "tile", 0.2) },
  fabric: { label: "Fabric", mat: mm("#8fa3b3", "fabric", 0.96) },
  leather: { label: "Leather", mat: mm("#6d3b28", "none", 0.48) },
  ceramic: { label: "Ceramic", mat: mm("#f3f0ea", "none", 0.14) },
  plastic: { label: "Plastic", mat: mm("#d9d6cf", "none", 0.38) },
  rubber: { label: "Rubber", mat: mm("#2b2a29", "none", 0.8) },
  metal: { label: "Steel", mat: mm("#b9bec6", "none", 0.28, 1) },
  brass: { label: "Brass", mat: mm("#d1a54a", "none", 0.26, 1) },
  glass: { label: "Glass", mat: mm("#cfe9f0", "none", 0.04, 0, 0.28) },
  glow: { label: "Light", mat: mm("#fff0c8", "none", 0.6, 0, 1, 2.2) },
};
const P = (key: PresetKey, over: Partial<Mat> = {}): Mat => ({ ...PRESETS[key].mat, ...over });

/** `tile` = how many metres one repeat of the texture covers. */
const TEX: Record<PaintTex, { label: string; tile: number }> = {
  wood: { label: "Wood grain", tile: 1.0 },
  planks: { label: "Floorboards", tile: 1.6 },
  tile: { label: "Ceramic tile", tile: 1.2 },
  brick: { label: "Brick", tile: 1.0 },
  concrete: { label: "Concrete", tile: 2.0 },
  fabric: { label: "Fabric weave", tile: 0.5 },
  marble: { label: "Marble", tile: 1.5 },
  grass: { label: "Grass", tile: 4 },
  sand: { label: "Sand", tile: 3 },
};
const TEX_KEYS: TexKey[] = ["none", ...(Object.keys(TEX) as PaintTex[])];

const GROUNDS: Record<GroundKey, { label: string; color: string; texture: TexKey; roughness: number; tile: number; swatch: string }> = {
  stone: { label: "Stone", color: "#c9bcae", texture: "concrete", roughness: 0.95, tile: 3, swatch: "#c9bcae" },
  grass: { label: "Grass", color: "#ffffff", texture: "grass", roughness: 1, tile: 4, swatch: "#5a8a3a" },
  sand: { label: "Sand", color: "#ffffff", texture: "sand", roughness: 1, tile: 3, swatch: "#d8c398" },
  deck: { label: "Deck", color: "#a97d4c", texture: "planks", roughness: 0.7, tile: 1.6, swatch: "#a97d4c" },
};

/* ───────────────────────  procedural textures  ───────────────────────
   Painted once on a canvas (client only). Everything is seamless so it can
   tile across a wall or a whole floor without visible repeats.           */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TS = 512;

function paintTexture(key: PaintTex): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = TS;
  const g = c.getContext("2d")!;
  const rnd = mulberry32(key.split("").reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  const grey = (v: number, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;

  /** Run `draw` at every wrap-around offset the shape touches so the tile repeats seamlessly. */
  const wrap = (x: number, y: number, r: number, draw: (dx: number, dy: number) => void) => {
    const xs = [0];
    const ys = [0];
    if (x - r < 0) xs.push(TS);
    if (x + r > TS) xs.push(-TS);
    if (y - r < 0) ys.push(TS);
    if (y + r > TS) ys.push(-TS);
    for (const dx of xs) for (const dy of ys) draw(dx, dy);
  };
  const speckle = (n: number, lo: number, hi: number, alpha: number, size = 1.4) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = grey(lo + rnd() * (hi - lo), alpha * (0.4 + rnd() * 0.6));
      g.fillRect(rnd() * TS, rnd() * TS, size, size);
    }
  };

  switch (key) {
    case "wood": {
      g.fillStyle = grey(236);
      g.fillRect(0, 0, TS, TS);
      for (let i = 0; i < 28; i++) {
        const y = rnd() * TS, h = 8 + rnd() * 36, v = rnd() < 0.5 ? 120 : 255, a = 0.05 + rnd() * 0.06;
        wrap(TS / 2, y, h, (_dx, dy) => {
          g.fillStyle = grey(v, a);
          g.fillRect(0, y + dy - h / 2, TS, h);
        });
      }
      for (let i = 0; i < 240; i++) {
        const y = rnd() * TS, amp = 1 + rnd() * 5, k = 1 + Math.floor(rnd() * 3), ph = rnd() * 6.283;
        const a = 0.05 + rnd() * 0.16, lw = 0.6 + rnd() * 1.8, v = 40 + rnd() * 50;
        wrap(TS / 2, y, amp + 4, (_dx, dy) => {
          g.strokeStyle = grey(v, a);
          g.lineWidth = lw;
          g.beginPath();
          for (let x = 0; x <= TS; x += 8) {
            const yy = y + dy + Math.sin((x / TS) * Math.PI * 2 * k + ph) * amp;
            if (x === 0) g.moveTo(x, yy);
            else g.lineTo(x, yy);
          }
          g.stroke();
        });
      }
      break;
    }
    case "planks": {
      const rows = 4, rh = TS / rows;
      for (let r = 0; r < rows; r++) {
        const off = rnd() * TS;
        for (let k = 0; k < 2; k++) {
          const x0 = (off + k * (TS / 2)) % TS, base = 205 + rnd() * 45;
          for (const dx of [0, -TS]) {
            const x = x0 + dx;
            g.fillStyle = grey(base);
            g.fillRect(x, r * rh, TS / 2, rh);
            for (let i = 0; i < 14; i++) {
              const gy = r * rh + 4 + rnd() * (rh - 8);
              g.strokeStyle = grey(60 + rnd() * 60, 0.08 + rnd() * 0.12);
              g.lineWidth = 0.7 + rnd() * 1.5;
              g.beginPath();
              g.moveTo(x, gy);
              g.bezierCurveTo(x + TS / 6, gy + (rnd() - 0.5) * 6, x + TS / 3, gy + (rnd() - 0.5) * 6, x + TS / 2, gy);
              g.stroke();
            }
            g.fillStyle = grey(35, 0.75);
            g.fillRect(x, r * rh, 3, rh);
          }
        }
        g.fillStyle = grey(35, 0.75);
        g.fillRect(0, r * rh, TS, 3);
      }
      break;
    }
    case "tile": {
      g.fillStyle = grey(150);
      g.fillRect(0, 0, TS, TS);
      const n = 2, s = TS / n;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          g.fillStyle = grey(232 + rnd() * 20);
          g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
        }
      speckle(1200, 200, 255, 0.25);
      break;
    }
    case "brick": {
      g.fillStyle = "#b8b1a4";
      g.fillRect(0, 0, TS, TS);
      const rows = 8, rh = TS / rows, bw = TS / 4;
      for (let r = 0; r < rows; r++)
        for (let k = -1; k < 4; k++) {
          const x = k * bw + (r % 2 ? bw / 2 : 0), j = rnd();
          g.fillStyle = `rgb(${Math.round(150 + j * 45)},${Math.round(68 + j * 22)},${Math.round(52 + j * 16)})`;
          g.fillRect(x + 3, r * rh + 3, bw - 6, rh - 6);
        }
      speckle(2500, 60, 220, 0.18);
      break;
    }
    case "concrete": {
      g.fillStyle = grey(218);
      g.fillRect(0, 0, TS, TS);
      for (let i = 0; i < 40; i++) {
        const x = rnd() * TS, y = rnd() * TS, r = 30 + rnd() * 80, v = rnd() < 0.5 ? 150 : 250, a = 0.05 + rnd() * 0.08;
        wrap(x, y, r, (dx, dy) => {
          const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
          gr.addColorStop(0, grey(v, a));
          gr.addColorStop(1, grey(v, 0));
          g.fillStyle = gr;
          g.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r);
        });
      }
      speckle(5000, 120, 255, 0.35, 1.6);
      break;
    }
    case "fabric": {
      const cell = 4;
      for (let y = 0; y < TS; y += cell)
        for (let x = 0; x < TS; x += cell) {
          const alt = (x / cell + y / cell) % 2 === 0;
          g.fillStyle = grey((alt ? 232 : 204) + rnd() * 14);
          g.fillRect(x, y, cell, cell);
        }
      g.strokeStyle = grey(90, 0.12);
      g.lineWidth = 1;
      for (let i = 0; i < TS; i += cell) {
        g.beginPath(); g.moveTo(i + 0.5, 0); g.lineTo(i + 0.5, TS); g.stroke();
        g.beginPath(); g.moveTo(0, i + 0.5); g.lineTo(TS, i + 0.5); g.stroke();
      }
      break;
    }
    case "marble": {
      g.fillStyle = grey(242);
      g.fillRect(0, 0, TS, TS);
      for (let i = 0; i < 12; i++) {
        let x = rnd() * TS, y = rnd() * TS, ang = rnd() * Math.PI;
        const a = 0.12 + rnd() * 0.35, lw = 0.6 + rnd() * 2.2, v = 110 + rnd() * 50;
        const pts: [number, number][] = [[x, y]];
        for (let s = 0; s < 40; s++) {
          ang += (rnd() - 0.5) * 0.9;
          x += Math.cos(ang) * 14;
          y += Math.sin(ang) * 14;
          pts.push([x, y]);
        }
        for (const [ox, oy] of [[0, 0], [TS, 0], [-TS, 0], [0, TS], [0, -TS]]) {
          g.strokeStyle = grey(v, a);
          g.lineWidth = lw;
          g.beginPath();
          pts.forEach(([px, py], idx) => (idx ? g.lineTo(px + ox, py + oy) : g.moveTo(px + ox, py + oy)));
          g.stroke();
        }
      }
      break;
    }
    case "grass": {
      g.fillStyle = "#4f7d32";
      g.fillRect(0, 0, TS, TS);
      for (let i = 0; i < 9000; i++) {
        const x = rnd() * TS, y = rnd() * TS, len = 4 + rnd() * 9, ang = (rnd() - 0.5) * 0.9, l = rnd();
        g.strokeStyle = `rgba(${Math.round(60 + l * 70)},${Math.round(110 + l * 80)},${Math.round(40 + l * 30)},0.75)`;
        g.lineWidth = 1 + rnd();
        wrap(x, y, len, (dx, dy) => {
          g.beginPath();
          g.moveTo(x + dx, y + dy);
          g.lineTo(x + dx + Math.sin(ang) * len, y + dy - Math.cos(ang) * len);
          g.stroke();
        });
      }
      break;
    }
    case "sand": {
      g.fillStyle = "#d8c398";
      g.fillRect(0, 0, TS, TS);
      speckle(9000, 120, 255, 0.28, 1.5);
      break;
    }
  }
  return c;
}

const texCache = new Map<PaintTex, THREE.CanvasTexture>();
function baseTexture(key: PaintTex): THREE.CanvasTexture {
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(paintTexture(key));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;
    texCache.set(key, t);
  }
  return t;
}

/** A private clone of a painted texture with its own tiling (clones share the image data). */
function useSurfaceTexture(key: TexKey, rx: number, ry: number): THREE.Texture | null {
  const map = useMemo(() => {
    if (key === "none" || typeof document === "undefined") return null;
    const t = baseTexture(key).clone();
    t.repeat.set(rx, ry);
    t.needsUpdate = true;
    return t;
  }, [key, rx, ry]);
  useEffect(() => () => { map?.dispose(); }, [map]);
  return map;
}

/* ───────────────────────────  geometry  ──────────────────────────── */

/** Beveled box whose UVs are projected in metres, so textures keep a true-to-life scale at any size.
 *  The wood grain always runs along the longest side of the piece. */
function makeBoxGeometry(size: Vec3, bevel: number): THREE.BufferGeometry {
  const w = Math.max(size[0], 0.002), h = Math.max(size[1], 0.002), d = Math.max(size[2], 0.002);
  const r = Math.min(bevel, Math.min(w, h, d) * 0.45);
  // bevels under ~6 mm are invisible, so those stay plain boxes (books, thin trim) to keep the vertex count down
  const geo: THREE.BufferGeometry = r > 0.006 ? new RoundedBoxGeometry(w, h, d, r >= 0.03 ? 3 : 2, r) : new THREE.BoxGeometry(w, h, d);
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  const longest = w >= h && w >= d ? 0 : h >= d ? 1 : 2;
  const p = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    p[0] = pos.getX(i); p[1] = pos.getY(i); p[2] = pos.getZ(i);
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    const axis = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2;
    let a = (axis + 1) % 3, b = (axis + 2) % 3;
    if (longest === b) [a, b] = [b, a];
    uv.setXY(i, p[a], p[b]);
  }
  uv.needsUpdate = true;
  return geo;
}

const UNIT_FACTORY: Record<Exclude<Shape, "box">, () => THREE.BufferGeometry> = {
  sphere: () => new THREE.SphereGeometry(0.5, 48, 32),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 48),
  cone: () => new THREE.ConeGeometry(0.5, 1, 48),
  capsule: () => new THREE.CapsuleGeometry(0.35, 0.3, 8, 24),
  torus: () => {
    const g = new THREE.TorusGeometry(0.35, 0.15, 24, 64);
    g.rotateX(Math.PI / 2);
    return g;
  },
};
/** Natural bounding size of each unit geometry — the mesh is scaled by size / natural. */
const NATURAL: Record<Shape, Vec3> = {
  box: [1, 1, 1], sphere: [1, 1, 1], cylinder: [1, 1, 1], cone: [1, 1, 1], capsule: [0.7, 1, 0.7], torus: [1, 0.3, 1],
};
const unitCache = new Map<string, THREE.BufferGeometry>();
function unitGeometry(kind: Exclude<Shape, "box">): THREE.BufferGeometry {
  let g = unitCache.get(kind);
  if (!g) {
    g = UNIT_FACTORY[kind]();
    unitCache.set(kind, g);
  }
  return g;
}

/* ─────────────────────────  scene-tree helpers  ───────────────────── */

let idCounter = 1000;
const nextId = () => ++idCounter;

function findNode(items: SceneNode[], id: number): SceneNode | undefined {
  for (const n of items) {
    if (n.id === id) return n;
    const hit = n.children && findNode(n.children, id);
    if (hit) return hit;
  }
  return undefined;
}

/** Root → node chain, or null. */
function findPath(items: SceneNode[], id: number): SceneNode[] | null {
  for (const n of items) {
    if (n.id === id) return [n];
    const sub = n.children && findPath(n.children, id);
    if (sub) return [n, ...sub];
  }
  return null;
}

/** Immutable update that keeps object identity for everything that didn't change. */
function updateNode(items: SceneNode[], id: number, fn: (n: SceneNode) => SceneNode): SceneNode[] {
  let changed = false;
  const walk = (list: SceneNode[]): SceneNode[] =>
    list.map((n) => {
      if (n.id === id) {
        changed = true;
        return fn(n);
      }
      if (n.children) {
        const kids = walk(n.children);
        if (kids.some((k, i) => k !== n.children![i])) return { ...n, children: kids };
      }
      return n;
    });
  const out = walk(items);
  return changed ? out : items;
}

function removeNode(items: SceneNode[], id: number): SceneNode[] {
  return items
    .filter((n) => n.id !== id)
    .map((n) => (n.children ? { ...n, children: removeNode(n.children, id) } : n));
}

function insertAfter(items: SceneNode[], id: number, node: SceneNode): SceneNode[] {
  const out: SceneNode[] = [];
  for (const n of items) {
    out.push(n.children ? { ...n, children: insertAfter(n.children, id, node) } : n);
    if (n.id === id) out.push(node);
  }
  return out;
}

function cloneTree(n: SceneNode): SceneNode {
  return {
    ...n,
    id: nextId(),
    position: [...n.position],
    rotation: [...n.rotation],
    scale: [...n.scale],
    size: [...n.size],
    mat: { ...n.mat },
    children: n.children?.map(cloneTree),
  };
}

const countNodes = (items: SceneNode[]): number =>
  items.reduce((sum, n) => sum + 1 + (n.children ? countNodes(n.children) : 0), 0);

const firstLeaf = (n: SceneNode): SceneNode | undefined => {
  if (n.kind !== "group" && n.kind !== "light") return n;
  for (const c of n.children ?? []) {
    const hit = firstLeaf(c);
    if (hit) return hit;
  }
  return undefined;
};

/** Apply a material patch to a primitive, or to every primitive inside a group. */
function paintNode(n: SceneNode, patch: Partial<Mat>): SceneNode {
  if (n.kind === "group") return { ...n, children: n.children?.map((c) => paintNode(c, patch)) };
  if (n.kind === "light") return n;
  return { ...n, mat: { ...n.mat, ...patch } };
}

function incrementName(name: string): string {
  const m = name.match(/^(.*?)(?:\s+(\d+))?$/);
  const base = (m?.[1] ?? name).replace(/\s+copy$/i, "");
  return `${base} ${m?.[2] ? Number(m[2]) + 1 : "copy"}`;
}

/* ─────────────────────────────  builders  ────────────────────────── */

function mk(name: string, kind: NodeKind, position: Vec3, size: Vec3, mat: Mat, extra: Partial<SceneNode> = {}): SceneNode {
  return {
    id: nextId(), name, kind, position, rotation: [0, 0, 0], scale: [1, 1, 1], size, mat,
    visible: true, locked: false, ...extra,
  };
}
const part = (name: string, kind: Shape, position: Vec3, size: Vec3, mat: Mat, extra: Partial<SceneNode> = {}) =>
  mk(name, kind, position, size, mat, extra);
const group = (name: string, position: Vec3, children: SceneNode[], rotation: Vec3 = [0, 0, 0]) =>
  mk(name, "group", position, [1, 1, 1], P("plastic"), { children, rotation });
const lightNode = (name: string, position: Vec3, color: string, intensity: number) =>
  mk(name, "light", position, [0.18, 0.18, 0.18], P("glow", { color }), { intensity });

/* All prefabs face +Z and rest on y = 0. */

function makeChair(tint = "#bd6549"): SceneNode {
  const wood = P("oak");
  const cushion = P("fabric", { color: tint });
  return group("Chair", [0, 0, 0], [
    part("Seat", "box", [0, 0.45, 0], [0.5, 0.05, 0.5], wood),
    part("Cushion", "box", [0, 0.5, 0.01], [0.44, 0.05, 0.44], cushion),
    part("Front left leg", "box", [-0.2, 0.2125, 0.2], [0.05, 0.425, 0.05], wood),
    part("Front right leg", "box", [0.2, 0.2125, 0.2], [0.05, 0.425, 0.05], wood),
    part("Back left leg", "box", [-0.2, 0.45, -0.2], [0.05, 0.9, 0.05], wood),
    part("Back right leg", "box", [0.2, 0.45, -0.2], [0.05, 0.9, 0.05], wood),
    part("Backrest", "box", [0, 0.72, -0.2], [0.34, 0.3, 0.04], cushion),
    part("Top rail", "box", [0, 0.875, -0.2], [0.4, 0.05, 0.05], wood),
  ]);
}

function makeTable(w = 2.2, d = 1.1, h = 0.75): SceneNode {
  const wood = P("oak");
  const dark = P("walnut");
  const lx = w / 2 - 0.1, lz = d / 2 - 0.1, legH = h - 0.06, apronY = h - 0.1;
  return group("Table", [0, 0, 0], [
    part("Tabletop", "box", [0, h - 0.03, 0], [w, 0.06, d], wood, { bevel: 0.015 }),
    part("Front left leg", "box", [-lx, legH / 2, lz], [0.08, legH, 0.08], dark),
    part("Front right leg", "box", [lx, legH / 2, lz], [0.08, legH, 0.08], dark),
    part("Back left leg", "box", [-lx, legH / 2, -lz], [0.08, legH, 0.08], dark),
    part("Back right leg", "box", [lx, legH / 2, -lz], [0.08, legH, 0.08], dark),
    part("Front apron", "box", [0, apronY, lz], [2 * lx - 0.08, 0.08, 0.03], dark),
    part("Back apron", "box", [0, apronY, -lz], [2 * lx - 0.08, 0.08, 0.03], dark),
    part("Left apron", "box", [-lx, apronY, 0], [0.03, 0.08, 2 * lz - 0.08], dark),
    part("Right apron", "box", [lx, apronY, 0], [0.03, 0.08, 2 * lz - 0.08], dark),
  ]);
}

function makeSofa(): SceneNode {
  const cloth = P("fabric", { color: "#7f9a8f" });
  const soft = P("fabric", { color: "#8fae9f" });
  const foot = P("brass");
  return group("Sofa", [0, 0, 0], [
    part("Base", "box", [0, 0.245, 0], [2.0, 0.25, 0.9], cloth, { bevel: 0.04 }),
    part("Back frame", "box", [0, 0.62, -0.37], [2.0, 0.6, 0.16], cloth, { bevel: 0.04 }),
    part("Left arm", "box", [-0.91, 0.55, 0], [0.18, 0.4, 0.9], cloth, { bevel: 0.05 }),
    part("Right arm", "box", [0.91, 0.55, 0], [0.18, 0.4, 0.9], cloth, { bevel: 0.05 }),
    part("Seat cushion left", "box", [-0.42, 0.45, 0.07], [0.8, 0.16, 0.72], soft, { bevel: 0.05 }),
    part("Seat cushion right", "box", [0.42, 0.45, 0.07], [0.8, 0.16, 0.72], soft, { bevel: 0.05 }),
    part("Back cushion left", "box", [-0.42, 0.72, -0.24], [0.8, 0.4, 0.18], soft, { bevel: 0.06 }),
    part("Back cushion right", "box", [0.42, 0.72, -0.24], [0.8, 0.4, 0.18], soft, { bevel: 0.06 }),
    part("Foot 1", "cylinder", [-0.9, 0.06, 0.35], [0.06, 0.12, 0.06], foot),
    part("Foot 2", "cylinder", [0.9, 0.06, 0.35], [0.06, 0.12, 0.06], foot),
    part("Foot 3", "cylinder", [-0.9, 0.06, -0.35], [0.06, 0.12, 0.06], foot),
    part("Foot 4", "cylinder", [0.9, 0.06, -0.35], [0.06, 0.12, 0.06], foot),
  ]);
}

function makeBed(): SceneNode {
  const wood = P("walnut");
  const sheet = P("fabric", { color: "#eceae4" });
  return group("Bed", [0, 0, 0], [
    part("Frame", "box", [0, 0.25, 0], [1.6, 0.3, 2.1], wood),
    part("Headboard", "box", [0, 0.575, -1.08], [1.7, 0.95, 0.1], wood),
    part("Mattress", "box", [0, 0.51, 0.0], [1.5, 0.22, 2.0], sheet, { bevel: 0.05 }),
    part("Blanket", "box", [0, 0.65, 0.4], [1.54, 0.06, 1.2], P("fabric", { color: "#4f7c86" }), { bevel: 0.025 }),
    part("Pillow left", "box", [-0.38, 0.69, -0.75], [0.6, 0.14, 0.38], sheet, { bevel: 0.06 }),
    part("Pillow right", "box", [0.38, 0.69, -0.75], [0.6, 0.14, 0.38], sheet, { bevel: 0.06 }),
    part("Foot 1", "box", [-0.74, 0.05, 0.98], [0.08, 0.1, 0.08], wood),
    part("Foot 2", "box", [0.74, 0.05, 0.98], [0.08, 0.1, 0.08], wood),
    part("Foot 3", "box", [-0.74, 0.05, -0.98], [0.08, 0.1, 0.08], wood),
    part("Foot 4", "box", [0.74, 0.05, -0.98], [0.08, 0.1, 0.08], wood),
  ]);
}

const BOOK_COLORS = ["#8c3b2f", "#2f5d62", "#d4a84b", "#3a4a7a", "#6b8f5a", "#c26a4a", "#4a3a2f", "#9a7aa0"];

function makeBookshelf(): SceneNode {
  const wood = P("walnut");
  const W = 1.0, H = 1.9, D = 0.32;
  const shelfY = [0.04, 0.52, 1.0, 1.48, H - 0.02];
  const books: SceneNode[] = [];
  [0.0575, 0.5375, 1.0175, 1.4975].forEach((top, si) => {
    let x = -0.42;
    for (let k = 0; k < 8 + si && x < 0.4; k++) {
      const bw = 0.03 + ((si * 7 + k * 3) % 4) * 0.012;
      const bh = 0.22 + ((si * 5 + k * 7) % 4) * 0.04;
      x += bw / 2;
      books.push(
        part("Book", "box", [x, top + bh / 2, 0.02], [bw, bh, 0.22],
          P("leather", { color: BOOK_COLORS[(si * 3 + k) % BOOK_COLORS.length], roughness: 0.7 }), { bevel: 0.004 }),
      );
      x += bw / 2 + 0.004;
    }
  });
  return group("Bookshelf", [0, 0, 0], [
    part("Left side", "box", [-(W / 2 - 0.02), H / 2, 0], [0.04, H, D], wood),
    part("Right side", "box", [W / 2 - 0.02, H / 2, 0], [0.04, H, D], wood),
    part("Back panel", "box", [0, H / 2, -D / 2 + 0.01], [W - 0.08, H - 0.1, 0.02], P("walnut", { color: "#5d3f2a" })),
    ...shelfY.map((y, i) => part(`Shelf ${i + 1}`, "box", [0, y, 0], [W - 0.08, 0.035, D - 0.02], wood)),
    group("Books", [0, 0, 0], books),
  ]);
}

function makeFloorLamp(): SceneNode {
  return group("Floor lamp", [0, 0, 0], [
    part("Base", "cylinder", [0, 0.015, 0], [0.3, 0.03, 0.3], P("brass")),
    part("Pole", "cylinder", [0, 0.76, 0], [0.03, 1.46, 0.03], P("brass")),
    part("Shade", "cylinder", [0, 1.58, 0], [0.38, 0.3, 0.38], P("fabric", { color: "#f3e6cf", roughness: 0.9, glow: 0.35 })),
    lightNode("Bulb", [0, 1.55, 0], "#ffd9a0", 14),
  ]);
}

function makePlant(): SceneNode {
  const leaf = (n: string, pos: Vec3, size: Vec3, c: string) => part(n, "sphere", pos, size, P("plastic", { color: c, roughness: 0.75 }));
  return group("Plant", [0, 0, 0], [
    part("Pot", "cylinder", [0, 0.15, 0], [0.34, 0.3, 0.34], P("ceramic", { color: "#c9734f" })),
    part("Soil", "cylinder", [0, 0.29, 0], [0.3, 0.03, 0.3], P("rubber", { color: "#3a2a20" })),
    part("Stem", "cylinder", [0, 0.55, 0], [0.03, 0.5, 0.03], P("plastic", { color: "#5a7a3a" })),
    leaf("Leaves 1", [0, 0.8, 0], [0.5, 0.4, 0.5], "#4f8a3c"),
    leaf("Leaves 2", [0.16, 0.62, 0.08], [0.34, 0.28, 0.34], "#3f7a34"),
    leaf("Leaves 3", [-0.15, 0.68, -0.1], [0.36, 0.3, 0.36], "#62a04a"),
    leaf("Leaves 4", [0.05, 1.0, -0.05], [0.3, 0.26, 0.3], "#5a9a42"),
  ]);
}

function makeVase(): SceneNode {
  const stem = P("plastic", { color: "#5a7a3a" });
  const bloom = (n: string, pos: Vec3, c: string) => part(n, "sphere", pos, [0.12, 0.12, 0.12], P("plastic", { color: c, roughness: 0.7 }));
  return group("Vase", [0, 0, 0], [
    part("Body", "cylinder", [0, 0.13, 0], [0.15, 0.26, 0.15], P("ceramic", { color: "#3f7f86" })),
    part("Neck", "cylinder", [0, 0.31, 0], [0.07, 0.1, 0.07], P("ceramic", { color: "#3f7f86" })),
    part("Stems", "cylinder", [0, 0.4, 0], [0.012, 0.3, 0.012], stem),
    bloom("Bloom 1", [0, 0.58, 0], "#e6a6b8"),
    bloom("Bloom 2", [0.07, 0.5, 0.03], "#f2d27a"),
    bloom("Bloom 3", [-0.06, 0.52, -0.03], "#e68f6a"),
  ]);
}

function makeRug(w = 2.6, d = 1.8): SceneNode {
  return group("Rug", [0, 0, 0], [
    part("Rug base", "box", [0, 0.01, 0], [w, 0.02, d], P("fabric", { color: "#9a4e3f" }), { bevel: 0.008 }),
    part("Rug inlay", "box", [0, 0.023, 0], [w - 0.3, 0.006, d - 0.3], P("fabric", { color: "#d3a27c" }), { bevel: 0.002 }),
  ]);
}

/* walls with real openings — built from pieces so you can see through windows */

type Opening = { x: number; w: number; bottom: number; top: number };

function wallPieces(width: number, height: number, thick: number, openings: Opening[], mat: Mat): SceneNode[] {
  const out: SceneNode[] = [];
  const seg = (x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return;
    out.push(part("Wall piece", "box", [(x0 + x1) / 2, (y0 + y1) / 2, 0], [x1 - x0, y1 - y0, thick], mat, { bevel: 0 }));
  };
  let cursor = -width / 2;
  for (const o of [...openings].sort((a, b) => a.x - b.x)) {
    const l = o.x - o.w / 2, r = o.x + o.w / 2;
    seg(cursor, l, 0, height);
    seg(l, r, 0, o.bottom);
    seg(l, r, o.top, height);
    cursor = r;
  }
  seg(cursor, width / 2, 0, height);
  return out;
}

function windowParts(o: Opening, thick: number): SceneNode[] {
  const frame = P("plaster", { color: "#f6f3ec", texture: "none", roughness: 0.5 });
  const h = o.top - o.bottom, cy = (o.top + o.bottom) / 2, fd = thick + 0.06, t = 0.06;
  return [
    part("Frame left", "box", [o.x - o.w / 2 + t / 2, cy, 0], [t, h - 2 * t, fd], frame),
    part("Frame right", "box", [o.x + o.w / 2 - t / 2, cy, 0], [t, h - 2 * t, fd], frame),
    part("Frame top", "box", [o.x, o.top - t / 2, 0], [o.w, t, fd], frame),
    part("Frame bottom", "box", [o.x, o.bottom + t / 2, 0], [o.w, t, fd], frame),
    part("Glass", "box", [o.x, cy, 0], [o.w - 2 * t, h - 2 * t, 0.02], P("glass"), { bevel: 0 }),
    part("Mullion vertical", "box", [o.x, cy, 0], [0.035, h - 2 * t, 0.05], frame),
    part("Mullion horizontal", "box", [o.x, cy, 0], [o.w - 2 * t, 0.035, 0.048], frame),
    part("Sill", "box", [o.x, o.bottom - 0.02, 0.05], [o.w + 0.16, 0.04, thick + 0.14], frame),
  ];
}

function doorParts(o: { x: number; w: number; h: number }, thick: number): SceneNode[] {
  const frame = P("walnut", { color: "#5c3d28" });
  const leaf = P("oak", { color: "#a06f48" });
  const inset = P("oak", { color: "#8a5c3a" });
  const t = 0.07, fd = thick + 0.05, lh = o.h - t;
  return [
    part("Jamb left", "box", [o.x - o.w / 2 + t / 2, lh / 2, 0], [t, lh, fd], frame),
    part("Jamb right", "box", [o.x + o.w / 2 - t / 2, lh / 2, 0], [t, lh, fd], frame),
    part("Head", "box", [o.x, o.h - t / 2, 0], [o.w, t, fd], frame),
    part("Door leaf", "box", [o.x, lh / 2, 0], [o.w - 2 * t, lh, 0.04], leaf),
    part("Panel upper", "box", [o.x, lh * 0.72, 0.024], [o.w - 0.3, lh * 0.32, 0.012], inset),
    part("Panel lower", "box", [o.x, lh * 0.27, 0.024], [o.w - 0.3, lh * 0.34, 0.012], inset),
    part("Handle", "sphere", [o.x + o.w / 2 - t - 0.1, 1.0, 0.055], [0.06, 0.06, 0.06], P("brass")),
  ];
}

const WINDOW_OPENING: Opening = { x: 0, w: 1.4, bottom: 0.95, top: 2.25 };

function makeWall(): SceneNode {
  return part("Wall", "box", [0, 1.5, 0], [4, 3, 0.15], P("plaster"), { bevel: 0.01 });
}
function makeWindowWall(): SceneNode {
  return group("Window wall", [0, 0, 0], [
    ...wallPieces(4, 3, 0.15, [WINDOW_OPENING], P("plaster")),
    ...windowParts(WINDOW_OPENING, 0.15),
  ]);
}
function makeDoorWall(): SceneNode {
  return group("Door wall", [0, 0, 0], [
    ...wallPieces(4, 3, 0.15, [{ x: 0, w: 1.0, bottom: 0, top: 2.1 }], P("plaster")),
    ...doorParts({ x: 0, w: 1.0, h: 2.1 }, 0.15),
  ]);
}
function makeFloor(): SceneNode {
  return part("Floor", "box", [0, 0.015, 0], [4, 0.03, 4], P("planks"), { bevel: 0 });
}
function makePillar(): SceneNode {
  const stone = P("marble");
  return group("Pillar", [0, 0, 0], [
    part("Plinth", "box", [0, 0.075, 0], [0.6, 0.15, 0.6], stone, { bevel: 0.01 }),
    part("Shaft", "cylinder", [0, 1.5, 0], [0.4, 2.7, 0.4], stone),
    part("Capital", "box", [0, 2.925, 0], [0.6, 0.15, 0.6], stone, { bevel: 0.01 }),
  ]);
}
function makeStairs(): SceneNode {
  const steps = 6;
  return group("Stairs", [0, 0, 0], Array.from({ length: steps }, (_, i) =>
    part(`Step ${i + 1}`, "box", [0, (0.18 * (i + 1)) / 2, i * 0.3], [1.2, 0.18 * (i + 1), 0.3], P("concrete"), { bevel: 0.01 }),
  ));
}

const shapeNode = (name: string, kind: Shape, size: Vec3): SceneNode =>
  part(name, kind, [0, size[1] / 2, 0], size, P("plastic", { color: "#c76543", roughness: 0.55 }));

/* ───────────────────────────  library  ───────────────────────────── */

type LibGroup = "Basic shapes" | "Furniture" | "Architecture" | "Lighting";
type LibEntry = { key: string; label: string; group: LibGroup; icon: LucideIcon; make: () => SceneNode };

const LIB_GROUPS: LibGroup[] = ["Basic shapes", "Furniture", "Architecture", "Lighting"];
const LIBRARY: LibEntry[] = [
  { key: "cube", label: "Cube", group: "Basic shapes", icon: Box, make: () => shapeNode("Cube", "box", [1, 1, 1]) },
  { key: "sphere", label: "Sphere", group: "Basic shapes", icon: Circle, make: () => shapeNode("Sphere", "sphere", [1, 1, 1]) },
  { key: "cylinder", label: "Cylinder", group: "Basic shapes", icon: Cylinder, make: () => shapeNode("Cylinder", "cylinder", [1, 1, 1]) },
  { key: "cone", label: "Cone", group: "Basic shapes", icon: Triangle, make: () => shapeNode("Cone", "cone", [1, 1, 1]) },
  { key: "torus", label: "Torus", group: "Basic shapes", icon: Donut, make: () => shapeNode("Torus", "torus", [1, 0.3, 1]) },
  { key: "capsule", label: "Capsule", group: "Basic shapes", icon: Pill, make: () => shapeNode("Capsule", "capsule", [0.7, 1, 0.7]) },
  { key: "chair", label: "Chair", group: "Furniture", icon: Armchair, make: () => makeChair() },
  { key: "table", label: "Table", group: "Furniture", icon: RectangleHorizontal, make: () => makeTable() },
  { key: "sofa", label: "Sofa", group: "Furniture", icon: Sofa, make: makeSofa },
  { key: "bed", label: "Bed", group: "Furniture", icon: BedDouble, make: makeBed },
  { key: "bookshelf", label: "Bookshelf", group: "Furniture", icon: Library, make: makeBookshelf },
  { key: "plant", label: "Plant", group: "Furniture", icon: Flower2, make: makePlant },
  { key: "vase", label: "Vase", group: "Furniture", icon: Flower2, make: makeVase },
  { key: "rug", label: "Rug", group: "Furniture", icon: Layers, make: () => makeRug() },
  { key: "wall", label: "Wall", group: "Architecture", icon: RectangleHorizontal, make: makeWall },
  { key: "windowwall", label: "Window wall", group: "Architecture", icon: Square, make: makeWindowWall },
  { key: "doorwall", label: "Door wall", group: "Architecture", icon: DoorOpen, make: makeDoorWall },
  { key: "floor", label: "Floor", group: "Architecture", icon: Layers, make: makeFloor },
  { key: "pillar", label: "Pillar", group: "Architecture", icon: Cylinder, make: makePillar },
  { key: "stairs", label: "Stairs", group: "Architecture", icon: Triangle, make: makeStairs },
  { key: "lamp", label: "Floor lamp", group: "Lighting", icon: Lamp, make: makeFloorLamp },
  { key: "bulb", label: "Point light", group: "Lighting", icon: Lightbulb, make: () => lightNode("Point light", [0, 2, 0], "#ffe2b0", 14) },
];
const LIBRARY_BY_KEY = Object.fromEntries(LIBRARY.map((e) => [e.key, e])) as Record<string, LibEntry>;

/* ──────────────────────────  starter room  ───────────────────────── */

function createStarterScene(): SceneNode[] {
  const FY = 0.03; // floor surface height
  const plaster = P("plaster");
  const door = { x: -3, w: 1.1, h: 2.2 };
  const win: Opening = { x: 1, w: 1.8, bottom: 0.95, top: 2.3 };
  const sideWin: Opening = { x: -1, w: 1.8, bottom: 0.95, top: 2.3 };

  const floor = part("Floor", "box", [0, FY / 2, 0], [9.14, FY, 8.14], P("planks"), { bevel: 0 });
  const back = group("Back Wall", [0, 0, -4], [
    ...wallPieces(9.14, 3, 0.15, [{ x: door.x, w: door.w, bottom: 0, top: door.h }, win], plaster),
    ...doorParts(door, 0.15),
    ...windowParts(win, 0.15),
  ]);
  const left = group("Left Wall", [-4.5, 0, 0], [
    ...wallPieces(8, 3, 0.15, [sideWin], plaster),
    ...windowParts(sideWin, 0.15),
  ], [0, Math.PI / 2, 0]);
  const right = group("Right Wall", [4.5, 0, 0], wallPieces(8, 3, 0.15, [], plaster), [0, -Math.PI / 2, 0]);

  const rug = makeRug(3.4, 2.4);
  rug.position = [0, FY, 0];
  const table = makeTable();
  table.position = [0, FY, 0];
  const chairs = ([[-0.5, 0.85, Math.PI], [0.5, 0.85, Math.PI], [-0.5, -0.85, 0], [0.5, -0.85, 0]] as const).map(
    ([x, z, ry], i) => {
      const c = makeChair();
      c.name = `Chair ${i + 1}`;
      c.position = [x, FY, z];
      c.rotation = [0, ry, 0];
      return c;
    },
  );
  const vase = makeVase();
  vase.position = [0.25, FY + 0.75, 0.05];
  const lamp = makeFloorLamp();
  lamp.position = [-3.8, FY, -3.3];
  const plant = makePlant();
  plant.position = [3.7, FY, 3.3];
  const shelf = makeBookshelf();
  shelf.position = [4.27, FY, -1.2];
  shelf.rotation = [0, -Math.PI / 2, 0];
  const sofa = makeSofa();
  sofa.position = [-3.85, FY, 1.6];
  sofa.rotation = [0, Math.PI / 2, 0];

  return [floor, back, left, right, rug, table, ...chairs, vase, lamp, plant, shelf, sofa];
}

/* ───────────────────────────  sky & light  ───────────────────────── */

const lerpHex = (a: string, b: string, t: number) =>
  "#" + new THREE.Color(a).lerp(new THREE.Color(b), THREE.MathUtils.clamp(t, 0, 1)).getHexString();

function skyState(hour: number) {
  const a = ((hour - 6) / 12) * Math.PI;
  const elev = Math.sin(a);
  const day = THREE.MathUtils.smoothstep(elev, -0.06, 0.32);
  const dusk = Math.max(0, 1 - Math.abs(elev) / 0.4);
  const bg = lerpHex(lerpHex("#0b1127", "#cfe3f2", day), "#eeab7c", dusk * 0.55);
  return {
    bg,
    ambient: 0.16 + 0.34 * day,
    ambientColor: lerpHex("#6e80d0", "#fff0e0", day),
    sun: 2.8 * day * (1 - 0.25 * dusk),
    sunColor: lerpHex("#fff3e0", "#ff9d55", dusk),
    sunPos: [-Math.cos(a) * 18, Math.max(elev, 0.1) * 18, 8] as Vec3,
    moon: 0.55 * (1 - day),
    env: 0.1 + 0.8 * day,
    night: 1 - day,
  };
}

function fmtHour(h: number): string {
  const total = Math.round(h * 4) * 15;
  const hh = Math.floor(total / 60) % 24, mi = total % 60;
  const ap = hh >= 12 ? "PM" : "AM";
  return `${((hh + 11) % 12) + 1}:${String(mi).padStart(2, "0")} ${ap}`;
}

/* ─────────────────────  ground / collision helpers  ───────────────── */

/** Move an object up or down by `dy` in world space, whatever its parent's transform is. */
function shiftWorldY(obj: THREE.Object3D, dy: number) {
  const parent = obj.parent;
  if (!parent) {
    obj.position.y += dy;
    return;
  }
  parent.updateWorldMatrix(true, false);
  const wp = obj.getWorldPosition(new THREE.Vector3());
  wp.y += dy;
  parent.worldToLocal(wp);
  obj.position.copy(wp);
}

function inVisibleTree(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let cur: THREE.Object3D | null = o; cur && cur !== root.parent; cur = cur.parent) {
    if (!cur.visible) return false;
  }
  return true;
}

/** Let an object fall until it rests on the ground or on whatever is under it. */
function dropToSurface(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj, true);
  if (box.isEmpty()) return false;
  const own = new Set<THREE.Object3D>();
  obj.traverse((o) => own.add(o));
  const targets: THREE.Object3D[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || own.has(o) || !inVisibleTree(o, root)) return;
    const material = mesh.material as THREE.Material;
    if (material.transparent || material.type === "MeshBasicMaterial") return;
    targets.push(o);
  });
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();
  let best = 0;
  for (const fx of [0.1, 0.5, 0.9]) {
    for (const fz of [0.1, 0.5, 0.9]) {
      origin.set(
        THREE.MathUtils.lerp(box.min.x, box.max.x, fx),
        box.min.y + 0.04,
        THREE.MathUtils.lerp(box.min.z, box.max.z, fz),
      );
      ray.set(origin, down);
      const hit = ray.intersectObjects(targets, false)[0];
      if (hit) best = Math.max(best, hit.point.y);
    }
  }
  const dy = best - box.min.y;
  if (Math.abs(dy) > 1e-5) shiftWorldY(obj, dy);
  return true;
}

/* ─────────────────────  saving, loading, importing  ───────────────── */

const INDEX_KEY = "srishti.worlds.v2";
const CURRENT_KEY = "srishti.current.v2";
const worldKey = (id: string) => `srishti.world.v2.${id}`;
const newWorldId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function readIndex(): WorldMeta[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(INDEX_KEY) ?? "[]");
    return Array.isArray(v) ? (v.filter((m) => m && typeof m.id === "string") as WorldMeta[]) : [];
  } catch {
    return [];
  }
}
function writeIndex(list: WorldMeta[]) {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}
function saveWorld(id: string, data: WorldData): boolean {
  try {
    localStorage.setItem(worldKey(id), JSON.stringify(data));
    const index = readIndex().filter((m) => m.id !== id);
    index.unshift({ id, name: data.name, updatedAt: Date.now(), count: countNodes(data.objects) });
    writeIndex(index);
    localStorage.setItem(CURRENT_KEY, id);
    return true;
  } catch {
    return false;
  }
}
function readWorld(id: string): WorldData | null {
  try {
    return parseWorldData(JSON.parse(localStorage.getItem(worldKey(id)) ?? "null"));
  } catch {
    return null;
  }
}
function deleteWorld(id: string) {
  try {
    localStorage.removeItem(worldKey(id));
  } catch {
    /* storage unavailable */
  }
  writeIndex(readIndex().filter((m) => m.id !== id));
}

const KINDS: NodeKind[] = ["group", "light", "box", "sphere", "cylinder", "cone", "torus", "capsule"];
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const vec3 = (v: unknown, d: Vec3): Vec3=>
  Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x))
    ? [v[0], v[1], v[2]]
    : [...d];

/** Defensive loader — fills in anything missing so old or hand-edited files still open. */
function normalizeNode(raw: unknown, depth = 0): SceneNode | null {
  if (!isRecord(raw) || depth > 16) return null;
  const kindRaw = raw.kind === "cube" ? "box" : raw.kind;
  if (typeof kindRaw !== "string" || !KINDS.includes(kindRaw as NodeKind)) return null;
  const kind = kindRaw as NodeKind;
  const m = isRecord(raw.mat) ? raw.mat : {};
  const base = PRESETS.plastic.mat;
  const mat: Mat = {
    color: typeof m.color === "string" && /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : base.color,
    texture: TEX_KEYS.includes(m.texture as TexKey) ? (m.texture as TexKey) : "none",
    roughness: num(m.roughness, 0, 1, base.roughness),
    metalness: num(m.metalness, 0, 1, 0),
    opacity: num(m.opacity, 0.02, 1, 1),
    glow: num(m.glow, 0, 10, 0),
  };
  const kids = Array.isArray(raw.children)
    ? raw.children.map((c) => normalizeNode(c, depth + 1)).filter((c): c is SceneNode => c !== null)
    : undefined;
  return {
    id: nextId(),
    name: typeof raw.name === "string" ? raw.name.slice(0, 60) : "Object",
    kind,
    position: vec3(raw.position, [0, 0, 0]),
    rotation: vec3(raw.rotation, [0, 0, 0]),
    scale: vec3(raw.scale, [1, 1, 1]),
    size: vec3(raw.size, [1, 1, 1]).map((v) => Math.max(0.01, Math.abs(v))) as Vec3,
    mat,
    bevel: typeof raw.bevel === "number" ? num(raw.bevel, 0, 0.5, DEFAULT_BEVEL) : undefined,
    intensity: typeof raw.intensity === "number" ? num(raw.intensity, 0, 200, 12) : undefined,
    visible: raw.visible !== false,
    locked: raw.locked === true,
    children: kind === "group" ? kids ?? [] : undefined,
  };
}

function parseWorldData(raw: unknown): WorldData | null {
  if (!isRecord(raw) || !Array.isArray(raw.objects)) return null;
  const objects = raw.objects.map((o) => normalizeNode(o)).filter((o): o is SceneNode => o !== null);
  const w = isRecord(raw.world) ? raw.world : {};
  const world: WorldSettings = {
    time: num(w.time, 0, 24, DEFAULT_WORLD.time),
    ground: (["stone", "grass", "sand", "deck"] as GroundKey[]).includes(w.ground as GroundKey) ? (w.ground as GroundKey) : "stone",
    solidGround: w.solidGround !== false,
  };
  const cam = isRecord(raw.camera) ? { position: vec3(raw.camera.position, [10, 8, 12]), target: vec3(raw.camera.target, [0, 1, 0]) } : undefined;
  return {
    version: 2,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.slice(0, 60) : "Untitled World",
    objects,
    world,
    camera: cam,
  };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "world";
const fmtNum = (v: number) => String(Math.round(v * 1000) / 1000);

/* three.js objects are imperative: the scene, camera, controls and refs below are mutated on purpose
   (inside effects, frame callbacks and event handlers), which the React-Compiler lint rules can't know. */
/* eslint-disable react-hooks/immutability, react-hooks/refs */

/* ─────────────────────────  editor context  ──────────────────────── */

type PointerHandlers = {
  onPointerDown?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOver?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut?: (e: ThreeEvent<PointerEvent>) => void;
  onDoubleClick?: (e: ThreeEvent<MouseEvent>) => void;
};

type EditorCtx = {
  registry: Map<number, THREE.Object3D>;
  selectedId: number | null;
  hoveredId: number | null;
  translateMode: boolean;
  select: (id: number | null) => void;
  hover: (id: number | null) => void;
  canMove: (id: number) => boolean;
  beginDrag: (e: ThreeEvent<PointerEvent>, id: number) => void;
  gizmoHot: () => boolean;
};

const EditorContext = createContext<EditorCtx | null>(null);
function useEditor(): EditorCtx {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error("EditorContext is missing");
  return ctx;
}

type OrbitLike = { target: THREE.Vector3; update: () => void; enabled: boolean };
type GizmoImpl = ElementRef<typeof TransformControls>;
type View = { position: Vec3; target: Vec3 };

/** `axis` is the handle currently under the pointer (null when the pointer isn't over the gizmo). */
const gizmoAxis = (g: GizmoImpl | null): string | null => (g as unknown as { axis?: string | null } | null)?.axis ?? null;

type Bridge = {
  canvas: HTMLCanvasElement;
  getView: () => View;
  setView: (position: Vec3, target: Vec3, animate?: boolean) => void;
  focusOn: (obj: THREE.Object3D) => void;
  groundPoint: (clientX: number, clientY: number) => THREE.Vector3 | null;
  lookPoint: () => THREE.Vector3;
};

/* ───────────────────────────  node rendering  ────────────────────── */

function MeshLeaf({ node, hot, selected, handlers }: { node: SceneNode; hot: boolean; selected: boolean; handlers: PointerHandlers }) {
  const kind = node.kind as Shape;
  const [w, h, d] = node.size;
  const { mat } = node;
  const isBox = kind === "box";
  const bevel = node.bevel ?? DEFAULT_BEVEL;

  const tile = mat.texture === "none" ? 1 : TEX[mat.texture].tile;
  const rx = isBox ? 1 / tile : Math.max(1, Math.round((Math.PI * Math.max(w, d)) / tile));
  const ry = isBox ? 1 / tile : Math.max(1, Math.round(h / tile));
  const map = useSurfaceTexture(mat.texture, rx, ry);

  const boxGeo = useMemo(() => (isBox ? makeBoxGeometry([w, h, d], bevel) : null), [isBox, w, h, d, bevel]);
  useEffect(() => () => boxGeo?.dispose(), [boxGeo]);
  const geometry = boxGeo ?? unitGeometry(kind as Exclude<Shape, "box">);

  const nat = NATURAL[kind];
  const scale: Vec3 = isBox ? [1, 1, 1] : [w / nat[0], h / nat[1], d / nat[2]];
  const transparent = mat.opacity < 0.999;

  const glowing = mat.glow > 0;
  const emissive = glowing ? mat.color : hot ? ACCENT : "#000000";
  const emissiveIntensity = glowing ? mat.glow : hot ? (selected ? 0.22 : 0.12) : 0;

  return (
    <mesh geometry={geometry} scale={scale} castShadow={!transparent} receiveShadow {...handlers}>
      <meshStandardMaterial
        key={`${map ? "m" : "n"}${transparent ? "t" : "o"}`}
        color={mat.color}
        map={map}
        roughness={mat.roughness}
        metalness={mat.metalness}
        transparent={transparent}
        opacity={mat.opacity}
        depthWrite={!transparent}
        emissive={emissive}
        emissiveIntensity={emissiveIntensity}
      />
    </mesh>
  );
}

function LightLeaf({ node, handlers }: { node: SceneNode; handlers: PointerHandlers }) {
  return (
    <>
      <pointLight color={node.mat.color} intensity={node.intensity ?? 12} distance={0} decay={2} />
      <mesh {...handlers}>
        <sphereGeometry args={[0.09, 20, 14]} />
        <meshBasicMaterial color={node.mat.color} toneMapped={false} />
      </mesh>
    </>
  );
}

function NodeView({ node, path, hidden }: { node: SceneNode; path: number[]; hidden: boolean }) {
  const ed = useEditor();
  const setRef = useCallback(
    (o: THREE.Group | null) => {
      if (o) ed.registry.set(node.id, o);
      else ed.registry.delete(node.id);
    },
    [ed.registry, node.id],
  );
  const isHidden = hidden || !node.visible;
  const rootId = path[0];
  const selected = ed.selectedId !== null && path.includes(ed.selectedId);
  const hot = selected || ed.hoveredId === rootId;

  const handlers: PointerHandlers = isHidden
    ? {}
    : {
        onPointerDown: (e) => {
          if (e.nativeEvent.button !== 0 || ed.gizmoHot()) return;
          e.stopPropagation();
          // keep the current selection if you grab part of it, otherwise pick the whole object
          const target = ed.selectedId !== null && path.includes(ed.selectedId) ? ed.selectedId : rootId;
          ed.select(target);
          if (ed.translateMode && ed.canMove(target)) ed.beginDrag(e, target);
        },
        onPointerOver: (e) => {
          e.stopPropagation();
          ed.hover(rootId);
        },
        onPointerOut: () => ed.hover(null),
        // double-click picks the exact part instead of the whole object
        onDoubleClick: (e) => {
          e.stopPropagation();
          ed.select(node.id);
        },
      };

  return (
    <group ref={setRef} position={node.position} rotation={node.rotation} scale={node.scale} visible={node.visible}>
      {node.kind === "light" ? (
        <LightLeaf node={node} handlers={handlers} />
      ) : node.kind !== "group" ? (
        <MeshLeaf node={node} hot={hot} selected={selected} handlers={handlers} />
      ) : null}
      {node.children?.map((c) => (
        <NodeView key={c.id} node={c} path={[...path, c.id]} hidden={isHidden} />
      ))}
    </group>
  );
}

/* A bounding box around whatever is selected. */
function SelectionBox({ target }: { target: THREE.Object3D }) {
  const box = useMemo(() => new THREE.Box3(), []);
  const helper = useMemo(() => {
    const h = new THREE.Box3Helper(box, new THREE.Color(ACCENT));
    const material = h.material as THREE.LineBasicMaterial;
    material.depthTest = false;
    material.toneMapped = false;
    material.fog = false;
    h.renderOrder = 999;
    h.frustumCulled = false;
    h.raycast = () => {};
    return h;
  }, [box]);
  useFrame(() => {
    box.setFromObject(target);
  });
  useEffect(
    () => () => {
      helper.geometry.dispose();
      (helper.material as THREE.Material).dispose();
    },
    [helper],
  );
  return <primitive object={helper} dispose={null} />;
}

/* ─────────────────────────  lighting & ground  ───────────────────── */

function Lighting({ time }: { time: number }) {
  const s = useMemo(() => skyState(time), [time]);
  const scene = useThree((st) => st.scene);
  const sun = useRef<THREE.DirectionalLight>(null);

  useEffect(() => {
    (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = s.env;
  }, [scene, s.env]);

  useLayoutEffect(() => {
    const light = sun.current;
    if (!light) return;
    const cam = light.shadow.camera;
    cam.left = -16;
    cam.right = 16;
    cam.top = 16;
    cam.bottom = -16;
    cam.near = 1;
    cam.far = 80;
    cam.updateProjectionMatrix();
  }, []);

  return (
    <>
      <color attach="background" args={[s.bg]} />
      <fog attach="fog" args={[s.bg, 45, 130]} />
      <ambientLight color={s.ambientColor} intensity={s.ambient} />
      <directionalLight
        ref={sun}
        position={s.sunPos}
        intensity={s.sun}
        color={s.sunColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
      <directionalLight position={[-10, 14, 6]} intensity={s.moon} color="#9fb4ff" />
      {s.night > 0.55 && <Stars radius={120} depth={40} count={2500} factor={4} fade speed={0.4} />}
      <Environment resolution={256}>
        <Lightformer form="rect" intensity={2.2} color="#fff6ea" position={[0, 7, -9]} scale={[18, 7, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#dbe7ff" position={[-9, 4, 3]} rotation-y={Math.PI / 2} scale={[12, 5, 1]} />
        <Lightformer form="rect" intensity={0.9} color="#ffe9d2" position={[9, 3, 4]} rotation-y={-Math.PI / 2} scale={[12, 5, 1]} />
        <Lightformer form="ring" intensity={1.4} color="#ffffff" position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={8} />
      </Environment>
    </>
  );
}

/** A thick solid slab — its top face is y = 0, and nothing is allowed to sink below it. */
function Ground({ kind }: { kind: GroundKey }) {
  const g = GROUNDS[kind];
  const rep = 240 / g.tile;
  const map = useSurfaceTexture(g.texture, rep, rep);
  return (
    <mesh position={[0, -0.5, 0]} receiveShadow>
      <boxGeometry args={[240, 1, 240]} />
      <meshStandardMaterial
        key={map ? "m" : "n"}
        color={g.color}
        map={map}
        roughness={g.roughness}
        polygonOffset
        polygonOffsetFactor={1}
        polygonOffsetUnits={1}
      />
    </mesh>
  );
}

/* ───────────────────────  camera bridge (outside access)  ────────── */

function BridgeProbe({ bridgeRef, view, viewKey }: { bridgeRef: MutableRef<Bridge | null>; view: View | null; viewKey: number }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as unknown as OrbitLike | null;
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; until: number } | null>(null);
  const viewRef = useRef<View | null>(view);

  useEffect(() => {
    viewRef.current = view;
  });

  useEffect(() => {
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const el = gl.domElement;

    const setView = (p: Vec3, t: Vec3, animate = true) => {
      const pos = new THREE.Vector3(...p);
      const tgt = new THREE.Vector3(...t);
      if (!animate || !controls) {
        camera.position.copy(pos);
        controls?.target.copy(tgt);
        controls?.update();
        goal.current = null;
      } else {
        goal.current = { pos, target: tgt, until: performance.now() + 1400 };
      }
    };

    bridgeRef.current = {
      canvas: el,
      getView: () => ({
        position: camera.position.toArray() as Vec3,
        target: (controls ? controls.target : new THREE.Vector3()).toArray() as Vec3,
      }),
      setView,
      focusOn: (obj) => {
        const box = new THREE.Box3().setFromObject(obj);
        if (box.isEmpty()) return;
        const c = box.getCenter(new THREE.Vector3());
        const r = Math.max(box.getSize(new THREE.Vector3()).length() * 0.5, 0.4);
        const dir = camera.position.clone().sub(controls ? controls.target : c);
        if (dir.lengthSq() < 1e-6) dir.set(1, 0.7, 1);
        dir.y = Math.max(dir.y, dir.length() * 0.25);
        dir.normalize();
        const pos = c.clone().addScaledVector(dir, Math.max(2.5, r * 2.6));
        setView(pos.toArray() as Vec3, c.toArray() as Vec3);
      },
      groundPoint: (cx, cy) => {
        const r = el.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
        const p = new THREE.Vector3();
        return ray.ray.intersectPlane(plane, p) && p.length() < 150 ? p : null;
      },
      lookPoint: () => (controls ? new THREE.Vector3(controls.target.x, 0, controls.target.z) : new THREE.Vector3()),
    };

    const cancel = () => {
      goal.current = null;
    };
    el.addEventListener("pointerdown", cancel);
    return () => {
      el.removeEventListener("pointerdown", cancel);
      bridgeRef.current = null;
    };
  }, [camera, gl, controls, bridgeRef]);

  // jump to a saved camera whenever a world is opened
  useEffect(() => {
    const v = viewRef.current;
    if (!v || !controls) return;
    camera.position.set(v.position[0], v.position[1], v.position[2]);
    controls.target.set(v.target[0], v.target[1], v.target[2]);
    controls.update();
  }, [viewKey, controls, camera]);

  // smooth fly-to
  useFrame((_, delta) => {
    const g = goal.current;
    if (!g || !controls) return;
    const k = 1 - Math.pow(0.0005, delta);
    camera.position.lerp(g.pos, k);
    controls.target.lerp(g.target, k);
    controls.update();
    if (performance.now() > g.until || (camera.position.distanceTo(g.pos) < 0.01 && controls.target.distanceTo(g.target) < 0.01)) {
      goal.current = null;
    }
  });

  return null;
}

/* ───────────────────────────────  scene  ─────────────────────────── */

type SceneProps = {
  items: SceneNode[];
  selectedId: number | null;
  hoveredId: number | null;
  mode: Mode;
  space: Space;
  snap: boolean;
  gridSize: number;
  showGrid: boolean;
  capturing: boolean;
  world: WorldSettings;
  registry: Map<number, THREE.Object3D>;
  worldRef: MutableRef<THREE.Group | null>;
  bridgeRef: MutableRef<Bridge | null>;
  gizmoRef: MutableRef<GizmoImpl | null>;
  gizmoUpAt: MutableRef<number>;
  pendingDrop: MutableRef<{ id: number; tries: number } | null>;
  view: View | null;
  viewKey: number;
  isLocked: (id: number) => boolean;
  onSelect: (id: number | null) => void;
  onHover: (id: number | null) => void;
  /** Live (uncommitted) transform while something is being moved. */
  onLive: (id: number, obj: THREE.Object3D) => void;
  /** Write the object's current transform back into the scene data. */
  onCommit: (id: number, obj: THREE.Object3D, history: boolean) => void;
};

function Scene(p: SceneProps) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as unknown as OrbitLike | null;
  const [target, setTarget] = useState<THREE.Object3D | null>(null);
  const dragging = useRef(false);
  const groundBox = useMemo(() => new THREE.Box3(), []);

  // The gizmo is attached to the *selected object itself* (not a wrapper at the origin),
  // so it always appears on the thing you clicked.
  useLayoutEffect(() => {
    const o = p.selectedId !== null ? p.registry.get(p.selectedId) ?? null : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget((prev) => (prev === o ? prev : o));
  }, [p.selectedId, p.registry, p.items]);

  const snapTo = (v: number) => Math.round(v / p.gridSize) * p.gridSize;

  /** Click-and-drag an object across the floor. Hold Shift to lift it up and down instead. */
  const beginDrag = (e: ThreeEvent<PointerEvent>, id: number) => {
    const obj = p.registry.get(id);
    if (!obj) return;
    const native = e.nativeEvent;
    const sx = native.clientX, sy = native.clientY;
    const lift = native.shiftKey;
    const normal = new THREE.Vector3(0, 1, 0);
    if (lift) {
      camera.getWorldDirection(normal);
      normal.y = 0;
      if (normal.lengthSq() < 1e-4) normal.set(0, 0, 1);
      normal.normalize().negate();
    }
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, e.point);
    const offset = obj.getWorldPosition(new THREE.Vector3()).sub(e.point);
    if (!lift) offset.y = 0;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = new THREE.Vector3();
    const cur = new THREE.Vector3();
    const el = gl.domElement;
    let moved = false;
    if (controls) controls.enabled = false; // don't orbit while we're carrying something

    const onMove = (ev: PointerEvent) => {
      if (!moved) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        moved = true;
        dragging.current = true;
      }
      const r = el.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(plane, hit) || hit.distanceTo(camera.position) > 150) return;
      hit.add(offset);
      obj.getWorldPosition(cur);
      if (!lift) hit.y = cur.y;
      if (p.snap) {
        hit.x = snapTo(hit.x);
        hit.z = snapTo(hit.z);
        if (lift) hit.y = snapTo(hit.y);
      }
      obj.parent?.worldToLocal(hit);
      obj.position.copy(hit);
      p.onLive(id, obj);
    };
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (controls) controls.enabled = true;
      if (moved) {
        dragging.current = false;
        p.onCommit(id, obj, true);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  useFrame(() => {
    // freshly added objects fall onto whatever is below them
    const pd = p.pendingDrop.current;
    if (pd) {
      const obj = p.registry.get(pd.id);
      const root = p.worldRef.current;
      if (obj && root && dropToSurface(obj, root)) {
        p.pendingDrop.current = null;
        p.onCommit(pd.id, obj, false);
      } else if (++pd.tries > 60) {
        p.pendingDrop.current = null;
      }
    }
    // solid ground: the selected object can never sink below y = 0
    if (!p.world.solidGround || !target || p.selectedId === null) return;
    groundBox.setFromObject(target, true);
    if (!groundBox.isEmpty() && groundBox.min.y < -0.0005) {
      shiftWorldY(target, -groundBox.min.y);
      if (dragging.current) p.onLive(p.selectedId, target);
      else p.onCommit(p.selectedId, target, false);
    }
  });

  const ed: EditorCtx = {
    registry: p.registry,
    selectedId: p.selectedId,
    hoveredId: p.hoveredId,
    translateMode: p.mode === "translate",
    select: p.onSelect,
    hover: p.onHover,
    canMove: (id) => !p.isLocked(id),
    beginDrag,
    gizmoHot: () => gizmoAxis(p.gizmoRef.current) !== null,
  };

  const showGizmo = !!target && p.selectedId !== null && !p.capturing && !p.isLocked(p.selectedId);

  return (
    <EditorContext.Provider value={ed}>
      <Lighting time={p.world.time} />
      <Ground kind={p.world.ground} />
      {p.showGrid && !p.capturing && (
        <gridHelper args={[60, 60, "#9a8b7c", "#b3a698"]} position={[0, 0.004, 0]} material-transparent material-opacity={0.4} />
      )}
      <ContactShadows position={[0, 0.002, 0]} opacity={0.32} scale={28} blur={2.4} far={5} resolution={1024} />

      <group ref={p.worldRef}>
        {p.items.map((n) => (
          <NodeView key={n.id} node={n} path={[n.id]} hidden={false} />
        ))}
      </group>

      {target && !p.capturing && <SelectionBox target={target} />}
      {showGizmo && target && (
        <TransformControls
          ref={p.gizmoRef}
          object={target}
          mode={p.mode}
          space={p.space}
          size={0.8}
          translationSnap={p.snap ? p.gridSize : null}
          rotationSnap={p.snap ? THREE.MathUtils.degToRad(15) : null}
          scaleSnap={p.snap ? 0.1 : null}
          onMouseDown={() => {
            dragging.current = true;
          }}
          onObjectChange={() => {
            if (p.selectedId !== null) p.onLive(p.selectedId, target);
          }}
          onMouseUp={() => {
            dragging.current = false;
            p.gizmoUpAt.current = performance.now();
            if (p.selectedId !== null) p.onCommit(p.selectedId, target, true);
          }}
        />
      )}

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={1.5}
        maxDistance={70}
        maxPolarAngle={Math.PI / 2 - 0.02}
        screenSpacePanning={false}
      />
      <BridgeProbe bridgeRef={p.bridgeRef} view={p.view} viewKey={p.viewKey} />
    </EditorContext.Provider>
  );
}

/* eslint-enable react-hooks/immutability, react-hooks/refs */

/* ───────────────────────────  UI blocks  ─────────────────────────── */

const eyebrow = "mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#a18e7d]";
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function NumField({ label, value, step = 0.1, onChange }: { label: string; value: number; step?: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null); // null → show the live value
  return (
    <label className="flex min-w-0 items-center gap-1 rounded-xl border border-[#eee3d8] bg-white px-2 py-1.5 focus-within:border-[#bd6549]">
      <span className="text-[10px] font-bold text-[#b39f8e]">{label}</span>
      <input
        type="number"
        step={step}
        value={text ?? fmtNum(value)}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseFloat(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => setText(null)}
        className="w-full min-w-0 bg-transparent text-xs font-bold text-[#594638] outline-none"
      />
    </label>
  );
}

function VecRow({ title, values, step, onChange }: { title: string; values: Vec3; step?: number; onChange: (i: number, v: number) => void }) {
  return (
    <div className="mb-4">
      <p className={eyebrow}>{title}</p>
      <div className="grid grid-cols-3 gap-2">
        {(["X", "Y", "Z"] as const).map((l, i) => (
          <NumField key={l} label={l} value={values[i]} step={step} onChange={(v) => onChange(i, v)} />
        ))}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, format }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string;
}) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex justify-between text-[11px] font-semibold text-[#806e60]">
        <span>{label}</span>
        <span className="tabular-nums">{format ? format(value) : value.toFixed(2)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} className="w-full accent-[#bd6549]" />
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="mb-2 flex w-full items-center justify-between rounded-xl px-1 py-1.5 text-left text-xs font-semibold text-[#765b4a] hover:bg-[#f3e9df]">
      <span>{label}</span>
      <span className={`flex h-5 w-9 items-center rounded-full p-0.5 transition ${checked ? "bg-[#bd6549]" : "bg-[#d9cabb]"}`}>
        <span className={`h-4 w-4 rounded-full bg-white shadow transition ${checked ? "translate-x-4" : ""}`} />
      </span>
    </button>
  );
}

function IconBtn({ title, onClick, active, danger, disabled, children }: {
  title: string; onClick: () => void; active?: boolean; danger?: boolean; disabled?: boolean; children: ReactNode;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-xl p-2.5 transition disabled:opacity-30 ${
        active ? "bg-[#bd6549] text-white shadow-md" : danger ? "text-[#b65e49] hover:bg-[#ead5ca]" : "text-[#806e60] hover:bg-[#f0e4d8]"
      }`}
    >
      {children}
    </button>
  );
}

function MenuItem({ icon, label, hint, onClick }: { icon: ReactNode; label: string; hint: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-[#f5ebe0]">
      <span className="text-[#bd6549]">{icon}</span>
      <span>
        <span className="block text-sm font-bold text-[#4a382c]">{label}</span>
        <span className="block text-[11px] text-[#a18e7d]">{hint}</span>
      </span>
    </button>
  );
}

const matchesQuery = (n: SceneNode, q: string): boolean =>
  !q || n.name.toLowerCase().includes(q) || !!n.children?.some((c) => matchesQuery(c, q));

function HierarchyRow({ item, depth, selectedId, onSelect, expanded, toggle, onToggleVisible, onToggleLock, query }: {
  item: SceneNode;
  depth: number;
  selectedId: number | null;
  onSelect: (id: number) => void;
  expanded: Set<number>;
  toggle: (id: number) => void;
  onToggleVisible: (id: number) => void;
  onToggleLock: (id: number) => void;
  query: string;
}) {
  const hasChildren = !!item.children?.length;
  const open = query.length > 0 || expanded.has(item.id);
  const kids = hasChildren && open ? item.children!.filter((c) => matchesQuery(c, query)) : [];
  const icon = hasChildren ? <Layers size={14} /> : item.kind === "light" ? <Lightbulb size={14} /> : <Box size={14} />;
  return (
    <div>
      <div
        className={`group flex items-center gap-0.5 rounded-lg pr-1 ${selectedId === item.id ? "bg-[#f2dfd0] text-[#8d482f]" : "text-[#74665b] hover:bg-[#f3e9df]"} ${item.visible ? "" : "opacity-55"}`}
        style={{ paddingLeft: 4 + depth * 14 }}
      >
        <button className="p-1 text-[#9b8878]" onClick={() => hasChildren && toggle(item.id)} aria-label={hasChildren ? "Expand or collapse" : "No children"}>
          {hasChildren ? open ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : <span className="block w-[14px]" />}
        </button>
        <button onClick={() => onSelect(item.id)} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left text-[13px]">
          {icon}
          <span className="truncate">{item.name}</span>
        </button>
        <button onClick={() => onToggleVisible(item.id)} title={item.visible ? "Hide" : "Show"} className={`p-1 ${item.visible ? "text-[#b8a797] opacity-0 group-hover:opacity-100" : "text-[#bd6549]"}`}>
          {item.visible ? <Eye size={13} /> : <EyeOff size={13} />}
        </button>
        <button onClick={() => onToggleLock(item.id)} title={item.locked ? "Unlock" : "Lock in place"} className={`p-1 ${item.locked ? "text-[#bd6549]" : "text-[#b8a797] opacity-0 group-hover:opacity-100"}`}>
          {item.locked ? <Lock size={13} /> : <Unlock size={13} />}
        </button>
      </div>
      {kids.map((c) => (
        <HierarchyRow key={c.id} item={c} depth={depth + 1} selectedId={selectedId} onSelect={onSelect} expanded={expanded} toggle={toggle} onToggleVisible={onToggleVisible} onToggleLock={onToggleLock} query={query} />
      ))}
    </div>
  );
}

type InspectorProps = {
  node: SceneNode;
  live: Live | null;
  keepRatio: boolean;
  onKeepRatio: (v: boolean) => void;
  onRename: (name: string) => void;
  onPosition: (i: number, v: number) => void;
  onRotation: (i: number, deg: number) => void;
  onSize: (i: number, v: number) => void;
  onPaint: (patch: Partial<Mat>) => void;
  onLightColor: (color: string) => void;
  onBevel: (v: number) => void;
  onIntensity: (v: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onFocus: () => void;
  onDrop: () => void;
  onToggleLock: () => void;
  onToggleVisible: () => void;
};

function Inspector(p: InspectorProps) {
  const { node, live } = p;
  const isLive = !!live && live.id === node.id;
  const isGroup = node.kind === "group";
  const isLight = node.kind === "light";
  const pos = isLive ? live.position : node.position;
  const rot = (isLive ? live.rotation : node.rotation).map((r) => r * DEG) as Vec3;
  const dims: Vec3 = isGroup
    ? isLive ? live.scale : node.scale
    : isLive ? [node.size[0] * live.scale[0], node.size[1] * live.scale[1], node.size[2] * live.scale[2]] : node.size;
  const leaf = isLight ? node : firstLeaf(node);
  const mat = leaf?.mat;
  const isBox = node.kind === "box";

  return (
    <>
      <div className="mb-4 rounded-2xl bg-[#f3e9df] p-3">
        <input
          value={node.name}
          onChange={(e) => p.onRename(e.target.value)}
          aria-label="Object name"
          className="w-full bg-transparent text-sm font-extrabold text-[#33271f] outline-none"
        />
        <p className="mt-0.5 text-[10px] uppercase tracking-widest text-[#a18e7d]">{node.kind === "box" ? "cube" : node.kind}</p>
        <div className="mt-2 flex flex-wrap gap-0.5">
          <IconBtn title="Duplicate (Ctrl+D)" onClick={p.onDuplicate}><Copy size={16} /></IconBtn>
          <IconBtn title="Focus camera (F)" onClick={p.onFocus}><Focus size={16} /></IconBtn>
          <IconBtn title="Drop onto the floor or surface (G)" onClick={p.onDrop}><ArrowDownToLine size={16} /></IconBtn>
          <IconBtn title={node.visible ? "Hide" : "Show"} onClick={p.onToggleVisible} active={!node.visible}>{node.visible ? <Eye size={16} /> : <EyeOff size={16} />}</IconBtn>
          <IconBtn title={node.locked ? "Unlock" : "Lock in place"} onClick={p.onToggleLock} active={node.locked}>{node.locked ? <Lock size={16} /> : <Unlock size={16} />}</IconBtn>
          <IconBtn title="Delete (Del)" onClick={p.onDelete} danger><Trash2 size={16} /></IconBtn>
        </div>
      </div>

      <VecRow title="Position (m)" values={pos} onChange={p.onPosition} />
      <VecRow title="Rotation (°)" values={rot} step={5} onChange={p.onRotation} />
      {!isLight && (
        <div className="mb-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#a18e7d]">{isGroup ? "Scale" : "Size (m)"}</p>
            <button onClick={() => p.onKeepRatio(!p.keepRatio)} title="Keep proportions when editing" className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${p.keepRatio ? "bg-[#f2dfd0] text-[#8d482f]" : "text-[#a18e7d] hover:bg-[#f3e9df]"}`}>
              {p.keepRatio ? <Lock size={10} /> : <Unlock size={10} />} Proportional
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(["X", "Y", "Z"] as const).map((l, i) => (
              <NumField key={l} label={l} value={dims[i]} step={isGroup ? 0.1 : 0.05} onChange={(v) => p.onSize(i, v)} />
            ))}
          </div>
        </div>
      )}

      {isLight && mat && (
        <div className="mb-4">
          <p className={eyebrow}>Light</p>
          <div className="mb-3 flex items-center gap-3 rounded-xl border border-[#eee3d8] bg-white p-2">
            <input type="color" value={mat.color} onChange={(e) => p.onLightColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded-lg border-0 bg-transparent" />
            <span className="text-xs font-bold uppercase text-[#806e60]">{mat.color}</span>
          </div>
          <Slider label="Brightness" value={node.intensity ?? 12} min={0} max={60} step={0.5} onChange={p.onIntensity} format={(v) => v.toFixed(1)} />
        </div>
      )}

      {!isLight && mat && (
        <div className="mb-4">
          <p className={eyebrow}>{isGroup ? "Material · all parts" : "Material"}</p>
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {(Object.keys(PRESETS) as PresetKey[]).map((k) => (
              <button key={k} onClick={() => p.onPaint(PRESETS[k].mat)} title={`Apply ${PRESETS[k].label}`} className="flex items-center gap-1.5 rounded-lg border border-[#eee3d8] bg-white px-1.5 py-1.5 text-left text-[10px] font-bold text-[#765b4a] transition hover:border-[#d39a7f]">
                <span className="h-3 w-3 shrink-0 rounded-full border border-black/10" style={{ background: PRESETS[k].mat.color }} />
                <span className="truncate">{PRESETS[k].label}</span>
              </button>
            ))}
          </div>
          <div className="mb-3 flex items-center gap-3 rounded-xl border border-[#eee3d8] bg-white p-2">
            <input type="color" value={mat.color} onChange={(e) => p.onPaint({ color: e.target.value })} className="h-9 w-12 cursor-pointer rounded-lg border-0 bg-transparent" />
            <span className="text-xs font-bold uppercase text-[#806e60]">{mat.color}</span>
            <select value={mat.texture} onChange={(e) => p.onPaint({ texture: e.target.value as TexKey })} className="ml-auto min-w-0 rounded-lg border border-[#eee3d8] bg-[#fffaf4] px-2 py-1.5 text-[11px] font-bold text-[#594638] outline-none">
              <option value="none">No texture</option>
              {(Object.keys(TEX) as PaintTex[]).map((t) => (
                <option key={t} value={t}>{TEX[t].label}</option>
              ))}
            </select>
          </div>
          <Slider label="Roughness" value={mat.roughness} min={0} max={1} step={0.01} onChange={(v) => p.onPaint({ roughness: v })} />
          <Slider label="Metallic" value={mat.metalness} min={0} max={1} step={0.01} onChange={(v) => p.onPaint({ metalness: v })} />
          <Slider label="Opacity" value={mat.opacity} min={0.05} max={1} step={0.01} onChange={(v) => p.onPaint({ opacity: v })} />
          <Slider label="Glow" value={mat.glow} min={0} max={5} step={0.05} onChange={(v) => p.onPaint({ glow: v })} />
          {isBox && <Slider label="Edge rounding" value={node.bevel ?? DEFAULT_BEVEL} min={0} max={0.15} step={0.005} onChange={p.onBevel} format={(v) => `${(v * 100).toFixed(1)} cm`} />}
        </div>
      )}
    </>
  );
}

/* ──────────────────────────────  page  ───────────────────────────── */

const DEFAULT_VIEW: View = { position: [10, 8, 12], target: [0, 1, 0] };
const VIEW_PRESETS: Record<string, View> = {
  Perspective: DEFAULT_VIEW,
  Top: { position: [0, 26, 0.01], target: [0, 0, 0] },
  Front: { position: [0, 2.6, 18], target: [0, 1.2, 0] },
  Side: { position: [18, 2.6, 0], target: [0, 1.2, 0] },
};
const near = (a: Vec3, b: Vec3) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4 && Math.abs(a[2] - b[2]) < 1e-4;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

export default function Home() {
  /* ── document with undo / redo ── */
  const [doc, setDoc] = useState<DocState>(() => ({ present: createStarterScene(), past: [], future: [] }));
  const objects = doc.present;
  const [worldName, setWorldName] = useState("Untitled World");
  const [world, setWorld] = useState<WorldSettings>(DEFAULT_WORLD);
  const [worldId, setWorldId] = useState("");
  const [ready, setReady] = useState(false);

  /* ── editor state ── */
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("translate");
  const [space, setSpace] = useState<Space>("world");
  const [snap, setSnap] = useState(false);
  const [gridSize, setGridSize] = useState(0.5);
  const [showGrid, setShowGrid] = useState(true);
  const [keepRatio, setKeepRatio] = useState(true);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [libSearch, setLibSearch] = useState("");
  const [treeSearch, setTreeSearch] = useState("");
  const [live, setLive] = useState<Live | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [view, setView] = useState<View | null>(DEFAULT_VIEW);
  const [viewKey, setViewKey] = useState(1);

  /* ── ui state ── */
  const [saveState, setSaveState] = useState<"saved" | "pending">("saved");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [worldsOpen, setWorldsOpen] = useState(false);
  const [worldList, setWorldList] = useState<WorldMeta[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  /* ── refs ── */
  const [registry] = useState(() => new Map<number, THREE.Object3D>());
  const worldRef = useRef<THREE.Group | null>(null);
  const bridgeRef = useRef<Bridge | null>(null);
  const gizmoRef = useRef<GizmoImpl | null>(null);
  const gizmoUpAt = useRef(0);
  const pendingDrop = useRef<{ id: number; tries: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastCommit = useRef({ key: "", at: 0 });
  const liveRaf = useRef(0);
  const liveVal = useRef<Live | null>(null);
  const toastTimer = useRef(0);
  const spawnCount = useRef(0);
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  const latest = useRef({ objects, name: worldName, world, worldId, ready });
  useIsoLayoutEffect(() => {
    latest.current = { objects, name: worldName, world, worldId, ready };
  });

  const selectedNode = useMemo(() => (selected === null ? undefined : findNode(objects, selected)), [objects, selected]);
  const selectedId = selectedNode ? selectedNode.id : null;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  /* ── history-aware edits ── */
  const commit = useCallback((fn: (t: SceneNode[]) => SceneNode[], key?: string) => {
    const now = performance.now();
    // rapid edits to the same thing (a slider drag, typing) collapse into one undo step
    const merge = !!key && lastCommit.current.key === key && now - lastCommit.current.at < 900;
    lastCommit.current = { key: key ?? "", at: now };
    setDoc((d) => {
      const next = fn(d.present);
      if (next === d.present) return d;
      return merge ? { ...d, present: next } : { present: next, past: [...d.past.slice(-59), d.present], future: [] };
    });
  }, []);
  const commitSilent = useCallback((fn: (t: SceneNode[]) => SceneNode[]) => {
    setDoc((d) => {
      const next = fn(d.present);
      return next === d.present ? d : { ...d, present: next };
    });
  }, []);
  const undo = useCallback(() => {
    setDoc((d) => (d.past.length ? { present: d.past[d.past.length - 1], past: d.past.slice(0, -1), future: [d.present, ...d.future] } : d));
  }, []);
  const redo = useCallback(() => {
    setDoc((d) => (d.future.length ? { present: d.future[0], past: [...d.past, d.present], future: d.future.slice(1) } : d));
  }, []);
  const patchNode = useCallback((id: number, fn: (n: SceneNode) => SceneNode, key?: string) => commit((t) => updateNode(t, id, fn), key), [commit]);

  /* ── live transform feedback (throttled to one update per frame) ── */
  const onLive = useCallback((id: number, obj: THREE.Object3D) => {
    liveVal.current = {
      id,
      position: [obj.position.x, obj.position.y, obj.position.z],
      rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
      scale: [obj.scale.x, obj.scale.y, obj.scale.z],
    };
    if (!liveRaf.current) {
      liveRaf.current = requestAnimationFrame(() => {
        liveRaf.current = 0;
        setLive(liveVal.current);
      });
    }
  }, []);

  /** Copy an object's real transform back into the data model. Primitives bake scale into their size. */
  const commitFromObject = useCallback((id: number, obj: THREE.Object3D, history: boolean) => {
    cancelAnimationFrame(liveRaf.current);
    liveRaf.current = 0;
    liveVal.current = null;
    setLive(null);
    const node = findNode(latest.current.objects, id);
    if (!node) return;
    const position: Vec3 = [r4(obj.position.x), r4(obj.position.y), r4(obj.position.z)];
    const rotation: Vec3 = [r4(obj.rotation.x), r4(obj.rotation.y), r4(obj.rotation.z)];
    const s: Vec3 = [obj.scale.x, obj.scale.y, obj.scale.z];
    const isGroup = node.kind === "group";
    if (!isGroup) obj.scale.set(1, 1, 1);
    if (near(node.position, position) && near(node.rotation, rotation) && (isGroup ? near(node.scale, s) : near(s, [1, 1, 1]))) return;
    const apply = (n: SceneNode): SceneNode => {
      if (isGroup) return { ...n, position, rotation, scale: [r4(s[0]), r4(s[1]), r4(s[2])] };
      if (n.kind === "light") return { ...n, position, rotation };
      const size = n.size.map((v, i) => Math.max(0.01, r4(Math.abs(v * s[i])))) as Vec3;
      return { ...n, position, rotation, size, scale: [1, 1, 1] };
    };
    if (history) commit((t) => updateNode(t, id, apply));
    else commitSilent((t) => updateNode(t, id, apply));
  }, [commit, commitSilent]);

  const isLocked = useCallback((id: number) => !!findPath(latest.current.objects, id)?.some((n) => n.locked), []);

  /* ── saving & worlds ── */
  const persist = useCallback((announce: boolean) => {
    const l = latest.current;
    if (!l.ready || !l.worldId) return false;
    const ok = saveWorld(l.worldId, { version: 2, name: l.name, objects: l.objects, world: l.world, camera: bridgeRef.current?.getView() });
    if (ok) {
      setSaveState("saved");
      setSavedAt(Date.now());
      if (announce) notify("Saved");
    } else {
      notify("Couldn't save — storage is full or blocked. Export a .json backup instead.");
    }
    return ok;
  }, [notify]);

  const openData = useCallback((id: string, data: WorldData) => {
    setDoc({ present: data.objects, past: [], future: [] });
    setWorldName(data.name);
    setWorld(data.world);
    setWorldId(id);
    setSelected(null);
    setHovered(null);
    setLive(null);
    setExpanded(new Set());
    setView(data.camera ?? DEFAULT_VIEW);
    setViewKey((k) => k + 1);
    try {
      localStorage.setItem(CURRENT_KEY, id);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // restore the last world when the page loads
  useEffect(() => {
    let cur: string | null = null;
    try {
      cur = localStorage.getItem(CURRENT_KEY);
    } catch {
      /* storage unavailable */
    }
    const index = readIndex();
    const meta = index.find((m) => m.id === cur) ?? index[0];
    const data = meta ? readWorld(meta.id) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (meta && data) openData(meta.id, data);
    else setWorldId(newWorldId());
    setReady(true);
  }, [openData]);

  // autosave shortly after every change, and once more when the tab is hidden or closed
  useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaveState("pending");
    const t = window.setTimeout(() => persist(false), 700);
    return () => window.clearTimeout(t);
  }, [ready, objects, worldName, world, persist]);

  useEffect(() => {
    const flush = () => {
      persist(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [persist]);

  const newWorld = useCallback((starter: boolean) => {
    persist(false);
    const id = newWorldId();
    const data: WorldData = { version: 2, name: "Untitled World", objects: starter ? createStarterScene() : [], world: DEFAULT_WORLD };
    saveWorld(id, data);
    openData(id, data);
    setWorldsOpen(false);
    notify(starter ? "New world with the starter room" : "New empty world");
  }, [persist, openData, notify]);

  const openWorld = useCallback((id: string) => {
    persist(false);
    const data = readWorld(id);
    if (!data) {
      notify("That world couldn't be opened");
      return;
    }
    openData(id, data);
    setWorldsOpen(false);
  }, [persist, openData, notify]);

  const removeWorld = useCallback((id: string) => {
    if (!window.confirm("Delete this world? This can't be undone.")) return;
    deleteWorld(id);
    if (id === latest.current.worldId) {
      const next = readIndex()[0];
      const data = next ? readWorld(next.id) : null;
      if (next && data) openData(next.id, data);
      else newWorld(true);
    }
    setWorldList(readIndex());
  }, [openData, newWorld]);

  /* ── exporting ── */
  const exportJSON = useCallback(() => {
    const l = latest.current;
    const data: WorldData = { version: 2, name: l.name, objects: l.objects, world: l.world, camera: bridgeRef.current?.getView() };
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `${slug(l.name)}.srishti.json`);
    notify("Project file downloaded");
  }, [notify]);

  const exportGLB = useCallback(async () => {
    const root = worldRef.current;
    if (!root) return;
    try {
      const result = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
      downloadBlob(new Blob([result as ArrayBuffer], { type: "model/gltf-binary" }), `${slug(latest.current.name)}.glb`);
      notify("3D model exported (.glb)");
    } catch {
      notify("Couldn't export the 3D model");
    }
  }, [notify]);

  const screenshot = useCallback(async () => {
    const canvas = bridgeRef.current?.canvas;
    if (!canvas) return;
    setCapturing(true); // hides the gizmo, grid and selection box for a clean shot
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    canvas.toBlob((blob) => {
      setCapturing(false);
      if (blob) {
        downloadBlob(blob, `${slug(latest.current.name)}.png`);
        notify("Screenshot saved");
      }
    }, "image/png");
  }, [notify]);

  const importFile = useCallback(async (file: File) => {
    try {
      const data = parseWorldData(JSON.parse(await file.text()));
      if (!data) throw new Error("not a SRISHTI project");
      persist(false);
      const id = newWorldId();
      saveWorld(id, data);
      openData(id, data);
      notify(`Imported “${data.name}”`);
    } catch {
      notify("That file isn't a valid SRISHTI project");
    }
  }, [persist, openData, notify]);

  /* ── object actions ── */
  const addFromLibrary = useCallback((key: string, at?: THREE.Vector3 | null) => {
    const entry = LIBRARY_BY_KEY[key];
    if (!entry) return;
    const node = entry.make();
    const look = bridgeRef.current?.lookPoint() ?? new THREE.Vector3();
    const jitter = at ? 0 : ((spawnCount.current++ % 6) - 2.5) * 0.45;
    let x = at ? at.x : look.x + jitter;
    let z = at ? at.z : look.z + jitter * 0.6;
    if (snap) {
      x = Math.round(x / gridSize) * gridSize;
      z = Math.round(z / gridSize) * gridSize;
    }
    node.position = [r4(x), node.position[1], r4(z)];
    commit((t) => [...t, node]);
    setSelected(node.id);
    if (node.kind !== "light") pendingDrop.current = { id: node.id, tries: 0 }; // lands on whatever is below it
  }, [commit, snap, gridSize]);

  const deleteSelected = useCallback(() => {
    if (selectedId === null) return;
    commit((t) => removeNode(t, selectedId));
    setSelected(null);
  }, [commit, selectedId]);

  const duplicateSelected = useCallback(() => {
    if (!selectedNode) return;
    const copy = cloneTree(selectedNode);
    copy.name = incrementName(selectedNode.name);
    copy.position = [selectedNode.position[0] + 0.5, selectedNode.position[1], selectedNode.position[2] + 0.5];
    commit((t) => insertAfter(t, selectedNode.id, copy));
    setSelected(copy.id);
  }, [commit, selectedNode]);

  const dropSelected = useCallback(() => {
    if (selectedId === null) return;
    const obj = registry.get(selectedId);
    const root = worldRef.current;
    if (!obj || !root) return;
    if (dropToSurface(obj, root)) {
      commitFromObject(selectedId, obj, true);
      notify("Dropped onto the surface");
    }
  }, [registry, selectedId, commitFromObject, notify]);

  const focusSelected = useCallback(() => {
    if (selectedId === null) return;
    const obj = registry.get(selectedId);
    if (obj) bridgeRef.current?.focusOn(obj);
  }, [registry, selectedId]);

  const toggleFlag = useCallback((id: number, flag: "visible" | "locked") => {
    commit((t) => updateNode(t, id, (n) => ({ ...n, [flag]: !n[flag] })));
  }, [commit]);

  const toggleExpanded = useCallback((id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // reveal the selection in the scene tree
  useEffect(() => {
    if (selected === null) return;
    const path = findPath(latest.current.objects, selected);
    if (!path || path.length < 2) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      path.slice(0, -1).forEach((n) => next.add(n.id));
      return next.size === prev.size ? prev : next;
    });
  }, [selected]);

  /* ── inspector edits ── */
  const inspector = useMemo(() => {
    if (selectedId === null) return null;
    const id = selectedId;
    return {
      onRename: (name: string) => patchNode(id, (n) => ({ ...n, name }), `name:${id}`),
      onPosition: (i: number, v: number) =>
        patchNode(id, (n) => { const p: Vec3 = [...n.position]; p[i] = v; return { ...n, position: p }; }, `pos:${id}`),
      onRotation: (i: number, deg: number) =>
        patchNode(id, (n) => { const r: Vec3 = [...n.rotation]; r[i] = deg / DEG; return { ...n, rotation: r }; }, `rot:${id}`),
      onSize: (i: number, v: number) =>
        patchNode(id, (n) => {
          const base = n.kind === "group" ? n.scale : n.size;
          const nv = Math.max(0.01, v);
          const next = (keepRatio && base[i] > 1e-6 ? base.map((b) => b * (nv / base[i])) : base.map((b, j) => (j === i ? nv : b))) as Vec3;
          return n.kind === "group" ? { ...n, scale: next } : { ...n, size: next };
        }, `size:${id}`),
      onPaint: (patch: Partial<Mat>) => patchNode(id, (n) => paintNode(n, patch), `mat:${id}:${Object.keys(patch).join()}`),
      onLightColor: (color: string) => patchNode(id, (n) => ({ ...n, mat: { ...n.mat, color } }), `lc:${id}`),
      onBevel: (bevel: number) => patchNode(id, (n) => ({ ...n, bevel }), `bevel:${id}`),
      onIntensity: (intensity: number) => patchNode(id, (n) => ({ ...n, intensity }), `int:${id}`),
    };
  }, [selectedId, patchNode, keepRatio]);

  /* ── keyboard shortcuts ── */
  useIsoLayoutEffect(() => {
    keyHandler.current = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "s") {
        e.preventDefault();
        persist(true);
        return;
      }
      if (typing) return;
      if (mod && k === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && k === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && k === "d") {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (mod || e.altKey) return;
      const step = (e.shiftKey ? 5 : 1) * (snap ? gridSize : 0.1);
      const nudge = (dx: number, dy: number, dz: number) => {
        if (selectedId === null || isLocked(selectedId)) return;
        e.preventDefault();
        patchNode(selectedId, (n) => ({ ...n, position: [n.position[0] + dx * step, n.position[1] + dy * step, n.position[2] + dz * step] }), `nudge:${selectedId}`);
      };
      switch (k) {
        case "w": setMode("translate"); break;
        case "e": setMode("rotate"); break;
        case "r": setMode("scale"); break;
        case "g": dropSelected(); break;
        case "f": focusSelected(); break;
        case "delete":
        case "backspace":
          if (selectedId !== null) {
            e.preventDefault();
            deleteSelected();
          }
          break;
        case "escape": setSelected(null); break;
        case "arrowleft": nudge(-1, 0, 0); break;
        case "arrowright": nudge(1, 0, 0); break;
        case "arrowup": nudge(0, 0, -1); break;
        case "arrowdown": nudge(0, 0, 1); break;
        case "pageup": nudge(0, 1, 0); break;
        case "pagedown": nudge(0, -1, 0); break;
      }
    };
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /* ── derived UI ── */
  const q = treeSearch.trim().toLowerCase();
  const visibleRoots = objects.filter((n) => matchesQuery(n, q));
  const lq = libSearch.trim().toLowerCase();
  const libItems = LIBRARY.filter((e) => !lq || e.label.toLowerCase().includes(lq) || e.group.toLowerCase().includes(lq));
  const saveLabel = saveState === "pending" ? "Saving…" : savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Autosave on";

  return (
    <main className="flex h-screen flex-col overflow-hidden bg-[#f4eee6] text-[#33271f]">
      <header className="z-10 flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-[#e4d8ca] bg-[#fffaf4] px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#bd6549] text-lg font-black text-white shadow-md shadow-[#bd6549]/20">S</div>
          <div>
            <h1 className="text-[19px] font-black tracking-[0.18em]">SRISHTI</h1>
            <p className="text-[9px] font-semibold tracking-[0.2em] text-[#a18e7d]">A SPACE TO CREATE</p>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          <input value={worldName} onChange={(e) => setWorldName(e.target.value)} aria-label="World name" className="hidden w-48 rounded-lg bg-transparent px-2 py-1 text-sm font-semibold text-[#6f5c4e] outline-none hover:bg-[#f5ebe0] focus:bg-white sm:block" />
          <span className="hidden text-xs text-[#a18e7d] md:block">{saveLabel}</span>
        </div>
        <div className="flex items-center gap-2">
          <IconBtn title="Undo (Ctrl+Z)" onClick={undo} disabled={!doc.past.length}><Undo2 size={18} /></IconBtn>
          <IconBtn title="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={!doc.future.length}><Redo2 size={18} /></IconBtn>
          <button onClick={() => { setWorldList(readIndex()); setWorldsOpen(true); }} className="flex items-center gap-2 rounded-xl border border-[#dfd1c3] bg-white px-4 py-2.5 text-sm font-bold text-[#624c3e] hover:bg-[#f8f0e8]"><FolderOpen size={16} /> Worlds</button>
          <button onClick={() => persist(true)} title="Save (Ctrl+S)" className="flex items-center gap-2 rounded-xl bg-[#bd6549] px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#bd6549]/20 hover:bg-[#a9533a]"><Save size={16} /> Save</button>
          <div className="relative">
            <button onClick={() => setMenuOpen((o) => !o)} className="flex items-center gap-2 rounded-xl border border-[#dfd1c3] bg-white px-4 py-2.5 text-sm font-bold text-[#624c3e] hover:bg-[#f8f0e8]"><Download size={16} /> Export <ChevronDown size={14} /></button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-full z-30 mt-2 w-64 rounded-2xl border border-[#e4d8ca] bg-[#fffaf4] p-1.5 shadow-xl">
                  <MenuItem icon={<Box size={18} />} label="3D model (.glb)" hint="Opens in Blender, Unity, web viewers" onClick={() => { setMenuOpen(false); void exportGLB(); }} />
                  <MenuItem icon={<Save size={18} />} label="Project file (.json)" hint="Backup you can re-import later" onClick={() => { setMenuOpen(false); exportJSON(); }} />
                  <MenuItem icon={<Camera size={18} />} label="Screenshot (.png)" hint="Clean render without the gizmo" onClick={() => { setMenuOpen(false); void screenshot(); }} />
                  <MenuItem icon={<Upload size={18} />} label="Import project…" hint="Load a .json project file" onClick={() => { setMenuOpen(false); fileInput.current?.click(); }} />
                </div>
              </>
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = "";
            }}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* ── library ── */}
        <aside className="z-[1] w-[248px] shrink-0 overflow-y-auto border-r border-[#e4d8ca] bg-[#eee5da] p-4">
          <div className="mb-4">
            <p className="mb-1 text-[10px] font-black tracking-[0.2em] text-[#a18e7d]">BUILD YOUR WORLD</p>
            <h2 className="text-lg font-extrabold">Object library</h2>
          </div>
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#e1d4c7] bg-[#fffaf4] px-3 py-2.5">
            <Search size={15} className="text-[#a18e7d]" />
            <input value={libSearch} onChange={(e) => setLibSearch(e.target.value)} placeholder="Search the library…" className="w-full bg-transparent text-xs outline-none placeholder:text-[#b4a495]" />
          </div>
          {LIB_GROUPS.map((g) => {
            const items = libItems.filter((e) => e.group === g);
            if (!items.length) return null;
            return (
              <div key={g}>
                <p className="mb-2 mt-5 text-[10px] font-black tracking-[0.16em] text-[#a18e7d]">{g.toUpperCase()}</p>
                <div className="grid grid-cols-2 gap-2">
                  {items.map((entry) => (
                    <button
                      key={entry.key}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-srishti", entry.key);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => addFromLibrary(entry.key)}
                      title={`Click to add, or drag into the scene — ${entry.label}`}
                      className="flex flex-col items-center gap-2 rounded-2xl border border-[#e2d5c8] bg-[#fffaf4] px-2 py-3.5 text-[#705a4a] shadow-sm transition hover:-translate-y-0.5 hover:border-[#d39a7f] hover:bg-white"
                    >
                      <entry.icon size={22} />
                      <span className="text-xs font-bold">{entry.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {libItems.length === 0 && <p className="mt-6 text-xs text-[#a18e7d]">Nothing matches “{libSearch}”.</p>}
          <div className="mt-8 rounded-2xl bg-[#dfcbbb] p-3">
            <p className="text-[10px] font-black tracking-widest text-[#91634e]">QUICK TIP</p>
            <p className="mt-1 text-xs leading-5 text-[#765b4a]">Drag a piece straight into the scene — it lands on the floor, or on whatever is underneath it. Press G any time to drop a selected piece again.</p>
          </div>
        </aside>

        {/* ── viewport ── */}
        <section
          className={`relative min-w-0 flex-1 bg-[#d9cfc1] ${hovered !== null ? "cursor-pointer" : ""}`}
          onDragOver={(e) => {
            if (Array.from(e.dataTransfer.types).includes("application/x-srishti")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }
          }}
          onDrop={(e) => {
            const key = e.dataTransfer.getData("application/x-srishti");
            if (!key) return;
            e.preventDefault();
            addFromLibrary(key, bridgeRef.current?.groundPoint(e.clientX, e.clientY) ?? null);
          }}
        >
          <div className="absolute left-1/2 top-4 z-10 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-white/70 bg-[#fffaf4]/95 p-1.5 shadow-lg shadow-[#735d4c]/10 backdrop-blur">
            {([
              ["translate", <Move key="m" size={17} />, "Move (W)"],
              ["rotate", <Rotate3D key="r" size={17} />, "Rotate (E)"],
              ["scale", <Scaling key="s" size={17} />, "Scale (R)"],
            ] as const).map(([value, icon, label]) => (
              <button key={value} onClick={() => setMode(value)} title={label} aria-label={label} className={`rounded-xl p-3 transition ${mode === value ? "bg-[#bd6549] text-white shadow-md" : "text-[#806e60] hover:bg-[#f0e4d8]"}`}>{icon}</button>
            ))}
            <span className="mx-1 h-6 w-px bg-[#e4d8ca]" />
            <button onClick={() => setSpace((s) => (s === "world" ? "local" : "world"))} title="Gizmo orientation: world axes or the object's own axes" className="rounded-xl px-3 py-2.5 text-xs font-bold text-[#806e60] hover:bg-[#f0e4d8]">{space === "world" ? "World" : "Local"}</button>
            <IconBtn title="Snap to grid" onClick={() => setSnap((s) => !s)} active={snap}><Magnet size={17} /></IconBtn>
            <select value={gridSize} onChange={(e) => setGridSize(parseFloat(e.target.value))} title="Grid size" className="rounded-lg border border-[#eee3d8] bg-white px-1.5 py-1.5 text-[11px] font-bold text-[#6f5c4e] outline-none">
              {[0.1, 0.25, 0.5, 1].map((s) => (
                <option key={s} value={s}>{s} m</option>
              ))}
            </select>
            <span className="mx-1 h-6 w-px bg-[#e4d8ca]" />
            <IconBtn title="Duplicate (Ctrl+D)" onClick={duplicateSelected} disabled={!selectedNode}><Copy size={17} /></IconBtn>
            <IconBtn title="Drop onto the floor or surface (G)" onClick={dropSelected} disabled={!selectedNode}><ArrowDownToLine size={17} /></IconBtn>
            <IconBtn title="Focus camera on selection (F)" onClick={focusSelected} disabled={!selectedNode}><Focus size={17} /></IconBtn>
            <IconBtn title="Delete (Del)" onClick={deleteSelected} disabled={!selectedNode} danger><Trash2 size={17} /></IconBtn>
          </div>

          <div className="absolute bottom-4 left-4 z-10 max-w-[60%] rounded-xl border border-white/50 bg-[#fffaf4]/85 px-3 py-2 text-[11px] font-medium leading-5 text-[#806e60] backdrop-blur">
            Click select · Drag to move · Shift+drag lift · Double-click a part · Drag empty space to orbit · Right-drag pan · Scroll zoom
            <br />
            W / E / R tools · Arrows nudge · G drop · F focus · Ctrl+Z undo · Ctrl+S save
          </div>

          <div className="absolute bottom-4 right-4 z-10 flex items-center gap-1 rounded-2xl border border-white/70 bg-[#fffaf4]/95 p-1.5 shadow-lg shadow-[#735d4c]/10 backdrop-blur">
            {Object.entries(VIEW_PRESETS).map(([label, v]) => (
              <button key={label} onClick={() => bridgeRef.current?.setView(v.position, v.target)} className="rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-[#806e60] hover:bg-[#f0e4d8]">{label}</button>
            ))}
            <span className="mx-1 h-5 w-px bg-[#e4d8ca]" />
            <IconBtn title="Screenshot" onClick={() => void screenshot()}><Camera size={16} /></IconBtn>
          </div>

          {toast && <div className="absolute left-1/2 top-20 z-20 -translate-x-1/2 rounded-full bg-[#33271f] px-4 py-2 text-xs font-semibold text-white shadow-xl">{toast}</div>}

          {ready ? (
            <Canvas
              shadows
              dpr={[1, 2]}
              camera={{ position: DEFAULT_VIEW.position, fov: 45, near: 0.1, far: 1000 }}
              gl={{ antialias: true, preserveDrawingBuffer: true }}
              onPointerMissed={() => {
                // a click on the gizmo shouldn't count as a click on empty space
                if (performance.now() - gizmoUpAt.current < 250 || gizmoAxis(gizmoRef.current) !== null) return;
                setSelected(null);
              }}
            >
              <Scene
                items={objects}
                selectedId={selectedId}
                hoveredId={hovered}
                mode={mode}
                space={space}
                snap={snap}
                gridSize={gridSize}
                showGrid={showGrid}
                capturing={capturing}
                world={world}
                registry={registry}
                worldRef={worldRef}
                bridgeRef={bridgeRef}
                gizmoRef={gizmoRef}
                gizmoUpAt={gizmoUpAt}
                pendingDrop={pendingDrop}
                view={view}
                viewKey={viewKey}
                isLocked={isLocked}
                onSelect={setSelected}
                onHover={setHovered}
                onLive={onLive}
                onCommit={commitFromObject}
              />
            </Canvas>
          ) : (
            <div className="flex h-full items-center justify-center text-sm font-semibold text-[#9b8878]">Opening your world…</div>
          )}
        </section>

        {/* ── inspector ── */}
        <aside className="w-[300px] shrink-0 overflow-y-auto border-l border-[#e4d8ca] bg-[#fffaf4] p-4">
          <div className="mb-4">
            <p className="mb-1 text-[10px] font-black tracking-[0.2em] text-[#a18e7d]">EDIT & ARRANGE</p>
            <h2 className="text-lg font-extrabold">Inspector</h2>
          </div>
          {/* eslint-disable-next-line react-hooks/refs */}
          {selectedNode && inspector ? (
            <Inspector
              node={selectedNode}
              live={live}
              keepRatio={keepRatio}
              onKeepRatio={setKeepRatio}
              onDuplicate={duplicateSelected}
              onDelete={deleteSelected}
              onFocus={focusSelected}
              onDrop={dropSelected}
              onToggleLock={() => toggleFlag(selectedNode.id, "locked")}
              onToggleVisible={() => toggleFlag(selectedNode.id, "visible")}
              {...inspector}
            />
          ) : (
            <div className="mb-6 rounded-2xl border border-dashed border-[#ddcbbb] bg-[#fbf5ee] p-5 text-center">
              <Box className="mx-auto mb-2 text-[#c49b80]" size={25} />
              <p className="text-sm font-bold text-[#765b4a]">Nothing selected</p>
              <p className="mt-1 text-xs leading-5 text-[#a18e7d]">Click an object in the scene or the tree to edit it. Double-click to pick a single part.</p>
            </div>
          )}

          <div className="border-t border-[#eadfd4] pt-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black tracking-[0.2em] text-[#a18e7d]">YOUR WORLD</p>
                <h3 className="text-base font-extrabold">Scene hierarchy</h3>
              </div>
              <span className="rounded-full bg-[#f1e4d8] px-2.5 py-1 text-[10px] font-bold text-[#9b674f]">{objects.length} objects</span>
            </div>
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-[#eee3d8] bg-white px-2.5 py-2">
              <Search size={13} className="text-[#a18e7d]" />
              <input value={treeSearch} onChange={(e) => setTreeSearch(e.target.value)} placeholder="Find in scene…" className="w-full bg-transparent text-xs outline-none placeholder:text-[#b4a495]" />
              {treeSearch && <button onClick={() => setTreeSearch("")} aria-label="Clear search" className="text-[#a18e7d]"><X size={13} /></button>}
            </div>
            <div className="space-y-0.5">
              {visibleRoots.map((item) => (
                <HierarchyRow
                  key={item.id}
                  item={item}
                  depth={0}
                  selectedId={selectedId}
                  onSelect={setSelected}
                  expanded={expanded}
                  toggle={toggleExpanded}
                  onToggleVisible={(id) => toggleFlag(id, "visible")}
                  onToggleLock={(id) => toggleFlag(id, "locked")}
                  query={q}
                />
              ))}
              {visibleRoots.length === 0 && <p className="px-2 py-4 text-xs text-[#a18e7d]">{objects.length ? "No matching objects." : "The scene is empty — add something from the library."}</p>}
            </div>
          </div>

          <div className="mt-6 border-t border-[#eadfd4] pt-5">
            <div className="mb-3">
              <p className="text-[10px] font-black tracking-[0.2em] text-[#a18e7d]">ATMOSPHERE</p>
              <h3 className="text-base font-extrabold">World settings</h3>
            </div>
            <Slider label="Time of day" value={world.time} min={0} max={24} step={0.25} onChange={(v) => setWorld((w) => ({ ...w, time: v }))} format={fmtHour} />
            <p className={`${eyebrow} mt-4`}>Ground</p>
            <div className="mb-4 grid grid-cols-4 gap-1.5">
              {(Object.keys(GROUNDS) as GroundKey[]).map((k) => (
                <button key={k} onClick={() => setWorld((w) => ({ ...w, ground: k }))} className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[10px] font-bold ${world.ground === k ? "border-[#bd6549] bg-[#f8e9df] text-[#8d482f]" : "border-[#eee3d8] bg-white text-[#806e60] hover:border-[#d39a7f]"}`}>
                  <span className="h-5 w-5 rounded-full border border-black/10" style={{ background: GROUNDS[k].swatch }} />
                  {GROUNDS[k].label}
                </button>
              ))}
            </div>
            <Toggle label="Solid ground (objects can't sink in)" checked={world.solidGround} onChange={(v) => setWorld((w) => ({ ...w, solidGround: v }))} />
            <Toggle label="Show grid" checked={showGrid} onChange={setShowGrid} />
          </div>
        </aside>
      </div>

      {/* ── worlds dialog ── */}
      {worldsOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#33271f]/40 p-4" onClick={() => setWorldsOpen(false)}>
          <div className="w-full max-w-md rounded-3xl bg-[#fffaf4] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black tracking-[0.2em] text-[#a18e7d]">SAVED IN THIS BROWSER</p>
                <h3 className="text-lg font-extrabold">My worlds</h3>
              </div>
              <IconBtn title="Close" onClick={() => setWorldsOpen(false)}><X size={18} /></IconBtn>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {worldList.length === 0 && <p className="py-6 text-center text-sm text-[#a18e7d]">Nothing saved yet.</p>}
              {worldList.map((w) => (
                <div key={w.id} className={`flex items-center gap-2 rounded-2xl border p-3 ${w.id === worldId ? "border-[#bd6549] bg-[#f8e9df]" : "border-[#eee3d8] bg-white"}`}>
                  <button onClick={() => openWorld(w.id)} className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm font-extrabold text-[#4a382c]">{w.name}{w.id === worldId ? " · open" : ""}</p>
                    <p className="text-[11px] text-[#a18e7d]">{w.count} objects · {new Date(w.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
                  </button>
                  <IconBtn title="Delete world" onClick={() => removeWorld(w.id)} danger><Trash2 size={16} /></IconBtn>
                </div>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={() => newWorld(true)} className="flex items-center justify-center gap-2 rounded-xl bg-[#bd6549] px-3 py-2.5 text-sm font-bold text-white hover:bg-[#a9533a]"><FilePlus size={16} /> New · starter room</button>
              <button onClick={() => newWorld(false)} className="flex items-center justify-center gap-2 rounded-xl border border-[#dfd1c3] bg-white px-3 py-2.5 text-sm font-bold text-[#624c3e] hover:bg-[#f8f0e8]"><Plus size={16} /> New · empty</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}