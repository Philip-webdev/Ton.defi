// ─── NextPlate 3D Mall World — Three.js engine ────────────────────
// A four-mall district plus a branded, shoppable interior for each
// mall. Uses real brand logos, HDRI/PBR materials and rigged humans.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  BRANDS,
  CATEGORIES,
  PRODUCTS,
  PRODUCT_BY_ID,
  mallAsset,
  type MallBrand,
  type MallId,
  type Product,
} from "./catalog";

export type InteriorView =
  | "entrance"
  | "aisle"
  | "shelf"
  | "checkout"
  | "top";

export interface MallEngineCallbacks {
  onReady?: () => void;
  onMallChange?: (mall: MallId | null) => void;
  onSelectProduct?: (product: Product | null) => void;
  onHoverProduct?: (product: Product | null) => void;
}

interface FocusAnchor {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  category: string;
}

interface CameraTween {
  fromPosition: THREE.Vector3;
  toPosition: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  started: number;
  duration: number;
  restoreAutoRotate: boolean;
}

interface HumanRig {
  root: THREE.Object3D;
  baseRotation: number;
  seed: number;
}

interface Walker {
  root: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  speed: number;
  t: number;
  dir: number;
  facing: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const seeded = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// ─── Canvas texture helpers ───────────────────────────────────────
function canvas2d(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  return { canvas, ctx };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function hexToRgba(hex: string, alpha: number) {
  const value = hex.replace("#", "");
  const n = parseInt(
    value.length === 3
      ? value
          .split("")
          .map((c) => c + c)
          .join("")
      : value,
    16
  );
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ─── Engine ───────────────────────────────────────────────────────
export class MallEngine {
  private container: HTMLElement;
  private callbacks: MallEngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private resizeObserver?: ResizeObserver;
  private clock = new THREE.Clock();

  private worldGroup: THREE.Group | null = null;
  private interactive: THREE.Object3D[] = [];
  private productMeshes = new Map<string, THREE.Mesh[]>();
  private categoryAnchors = new Map<string, FocusAnchor>();
  private textureCache = new Map<string, THREE.Texture>();
  private brand: MallBrand | null = null;
  private mode: "district" | "mall" = "district";
  private hovered: THREE.Mesh | null = null;
  private hoveredBaseScale = new THREE.Vector3(1, 1, 1);
  private selectedMesh: THREE.Mesh | null = null;
  private focusRing: THREE.Mesh | null = null;
  private tween: CameraTween | null = null;
  private disposed = false;
  private pointerDown: { x: number; y: number } | null = null;
  private lastHoverCheck = 0;
  private envTexture: THREE.Texture | null = null;
  private envInterior: THREE.Texture | null = null;
  private envOutdoor: THREE.Texture | null = null;
  private skyHdr: THREE.Texture | null = null;
  private assetsReady: Promise<void> = Promise.resolve();
  private humansReady: Promise<void> = Promise.resolve();
  private humanTemplates = new Map<string, GLTF>();
  private humans: HumanRig[] = [];
  private walkers: Walker[] = [];
  private mixers: THREE.AnimationMixer[] = [];
  private logoImages = new Map<MallId, HTMLImageElement>();
  private logoPromises = new Map<MallId, Promise<HTMLImageElement>>();
  private pbrTextures = new Map<string, THREE.Texture>();
  private productMaterialCache = new Map<
    string,
    THREE.Material | THREE.Material[]
  >();
  private mallRequest = 0;

  constructor(container: HTMLElement, callbacks: MallEngineCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.touchAction = "none";
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.05, 500);
    this.camera.position.set(0, 17, 50);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.75;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.7;
    this.controls.screenSpacePanning = true;
    this.controls.autoRotateSpeed = 0.42;
    this.controls.target.set(0, 5, -4);

    // Soft studio reflections as an instant fallback; the real HDRIs
    // replace this as soon as they finish decoding.
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.envTexture = pmrem.fromScene(room, 0.04).texture;
      this.scene.environment = this.envTexture;
      room.dispose();
      pmrem.dispose();
    } catch {
      // Environment is a nice-to-have; the world still renders without it.
    }

    this.resize();
    this.bindEvents();
    this.renderer.setAnimationLoop(this.tick);

    // Load real brand logos, HDRIs and PBR textures before the first frame.
    // The race keeps a slow CDN from holding the loader forever.
    this.assetsReady = Promise.race([
      this.preloadWorldAssets(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 8000)),
    ]);
    this.assetsReady.finally(() => {
      if (this.disposed) return;
      this.showDistrict(false);
      this.callbacks.onReady?.();
    });

    // Rigged humans stream in separately so the district never waits on them.
    this.humansReady = this.preloadHumanModels();
  }

  // ── Lifecycle ───────────────────────────────────────────────────
  private bindEvents() {
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.handlePointerDown);
    el.addEventListener("pointerup", this.handlePointerUp);
    el.addEventListener("pointermove", this.handlePointerMove);
    el.addEventListener("pointerleave", this.handlePointerLeave);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
  }

  private resize = () => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.handlePointerDown);
    el.removeEventListener("pointerup", this.handlePointerUp);
    el.removeEventListener("pointermove", this.handlePointerMove);
    el.removeEventListener("pointerleave", this.handlePointerLeave);
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    this.clearWorld();
    this.textureCache.forEach((texture) => texture.dispose());
    this.textureCache.clear();
    this.pbrTextures.forEach((texture) => texture.dispose());
    this.pbrTextures.clear();
    this.humanTemplates.forEach((gltf) => this.disposeGroup(gltf.scene));
    this.humanTemplates.clear();
    this.envTexture?.dispose();
    this.envInterior?.dispose();
    this.envOutdoor?.dispose();
    this.skyHdr?.dispose();
    this.scene.environment = null;
    this.renderer.dispose();
    if (el.parentElement === this.container) this.container.removeChild(el);
  }

  // ── Real-world asset loading ────────────────────────────────────
  private preloadWorldAssets(): Promise<void> {
    const jobs: Array<Promise<unknown>> = [];
    for (const id of Object.keys(BRANDS) as MallId[]) {
      jobs.push(this.ensureLogo(BRANDS[id]).catch(() => null));
    }
    jobs.push(this.loadHdr("interior", "textures/studio_small_09_1k.hdr"));
    jobs.push(this.loadHdr("outdoor", "textures/district_sunset_1k.hdr"));
    const pbrSets: Array<[string, string, string, string]> = [
      ["marble_01", "marble_01_diff_1k.jpg", "marble_01_nor_gl_1k.jpg", "marble_01_rough_1k.jpg"],
      ["concrete_floor_worn_001", "concrete_floor_worn_001_diff_1k.jpg", "concrete_floor_worn_001_nor_gl_1k.jpg", "concrete_floor_worn_001_rough_1k.jpg"],
      ["wood_floor_deck", "wood_floor_deck_diff_1k.jpg", "wood_floor_deck_nor_gl_1k.jpg", "wood_floor_deck_rough_1k.jpg"],
      ["metal_plate", "metal_plate_diff_1k.jpg", "metal_plate_nor_gl_1k.jpg", "metal_plate_rough_1k.jpg"],
      ["painted_plaster_wall", "painted_plaster_wall_diff_1k.jpg", "painted_plaster_wall_nor_gl_1k.jpg", ""],
    ];
    for (const [name, diff, nor, rough] of pbrSets) {
      jobs.push(this.loadPbrSet(name, diff, nor, rough));
    }
    return Promise.allSettled(jobs).then(() => undefined);
  }

  private loadHdr(kind: "interior" | "outdoor", path: string): Promise<void> {
    return new Promise((resolve) => {
      new RGBELoader().load(
        mallAsset(path),
        (hdr) => {
          if (this.disposed) {
            hdr.dispose();
            resolve();
            return;
          }
          try {
            hdr.mapping = THREE.EquirectangularReflectionMapping;
            const pmrem = new THREE.PMREMGenerator(this.renderer);
            const target = pmrem.fromEquirectangular(hdr);
            if (kind === "interior") {
              this.envInterior = target.texture;
              hdr.dispose();
            } else {
              this.envOutdoor = target.texture;
              // Keep the equirectangular source for the sky background;
              // the PMREM copy is only valid as an environment map.
              this.skyHdr?.dispose();
              this.skyHdr = hdr;
            }
            pmrem.dispose();
            this.applyEnvironment();
          } catch {
            // Keep the RoomEnvironment fallback.
          }
          resolve();
        },
        undefined,
        () => resolve()
      );
    });
  }

  private loadPbrSet(
    name: string,
    diff: string,
    nor: string,
    rough: string
  ): Promise<void> {
    const loader = new THREE.TextureLoader();
    const load = (file: string, srgb: boolean) =>
      new Promise<THREE.Texture | null>((resolve) => {
        if (!file) {
          resolve(null);
          return;
        }
        loader.load(
          mallAsset(`textures/${file}`),
          (texture) => {
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;
            texture.colorSpace = srgb
              ? THREE.SRGBColorSpace
              : THREE.NoColorSpace;
            texture.anisotropy = Math.min(
              8,
              this.renderer.capabilities.getMaxAnisotropy()
            );
            resolve(texture);
          },
          undefined,
          () => resolve(null)
        );
      });

    return Promise.all([load(diff, true), load(nor, false), load(rough, false)]).then(
      ([diffuse, normal, roughness]) => {
        if (diffuse) this.pbrTextures.set(`${name}:diff`, diffuse);
        if (normal) this.pbrTextures.set(`${name}:nor`, normal);
        if (roughness) this.pbrTextures.set(`${name}:rough`, roughness);
      }
    );
  }

  private applyPbr(
    material: THREE.MeshStandardMaterial,
    setName: string,
    repeatX: number,
    repeatY: number,
    tint?: THREE.ColorRepresentation
  ) {
    const diffuse = this.pbrTextures.get(`${setName}:diff`);
    const normal = this.pbrTextures.get(`${setName}:nor`);
    const roughness = this.pbrTextures.get(`${setName}:rough`);

    if (diffuse) {
      const map = diffuse.clone();
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(repeatX, repeatY);
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
      material.map = map;
    }
    if (normal) {
      const map = normal.clone();
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(repeatX, repeatY);
      map.needsUpdate = true;
      material.normalMap = map;
      material.normalScale.set(0.55, 0.55);
    }
    if (roughness) {
      const map = roughness.clone();
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(repeatX, repeatY);
      map.needsUpdate = true;
      material.roughnessMap = map;
      material.roughness = 1;
    }
    if (tint) material.color.set(tint);
    material.needsUpdate = true;
  }

  private applyEnvironment() {
    if (this.mode === "district") {
      this.scene.environment =
        this.envOutdoor ?? this.envInterior ?? this.envTexture;
      if (this.skyHdr) {
        this.scene.background = this.skyHdr;
        this.scene.backgroundIntensity = 0.9;
        this.scene.backgroundBlurriness = 0.02;
      } else {
        this.scene.background = new THREE.Color("#201A22");
      }
    } else {
      this.scene.environment =
        this.envInterior ?? this.envOutdoor ?? this.envTexture;
      this.scene.background = new THREE.Color(this.brand?.fog ?? "#201A22");
      this.scene.backgroundIntensity = 1;
      this.scene.backgroundBlurriness = 0;
    }
  }

  private ensureLogo(brand: MallBrand): Promise<HTMLImageElement> {
    const existing = this.logoPromises.get(brand.id);
    if (existing) return existing;
    const promise = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        this.logoImages.set(brand.id, image);
        resolve(image);
      };
      image.onerror = () => reject(new Error(`Could not load ${brand.logo}`));
      image.src = brand.logo;
    });
    this.logoPromises.set(brand.id, promise);
    return promise;
  }

  private brandLockupTexture(
    brand: MallBrand,
    key: string,
    subtitle?: string
  ): THREE.Texture {
    const cacheKey = `lockup:${brand.id}:${key}`;
    const cached = this.textureCache.get(cacheKey);
    if (cached) return cached;

    const { canvas, ctx } = canvas2d(1400, 420);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(
      8,
      this.renderer.capabilities.getMaxAnisotropy()
    );

    const draw = () => {
      ctx.clearRect(0, 0, 1400, 420);
      const background = ctx.createLinearGradient(0, 0, 1400, 420);
      background.addColorStop(0, brand.secondary);
      background.addColorStop(1, "#0B0A10");
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, 1400, 420);
      ctx.fillStyle = brand.accent;
      ctx.fillRect(0, 0, 1400, 12);

      roundRect(ctx, 48, 42, 1304, 244, 30);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = hexToRgba(brand.primary, 0.4);
      ctx.lineWidth = 3;
      ctx.stroke();

      const logo = this.logoImages.get(brand.id);
      let drewLogo = false;
      if (logo && logo.width > 0) {
        try {
          const maxWidth = 1190;
          const maxHeight = 176;
          const scale = Math.min(
            maxWidth / logo.width,
            maxHeight / logo.height
          );
          const width = logo.width * scale;
          const height = logo.height * scale;
          ctx.drawImage(
            logo,
            (1400 - width) / 2,
            42 + (244 - height) / 2,
            width,
            height
          );
          drewLogo = true;
        } catch {
          drewLogo = false;
        }
      }
      if (!drewLogo) {
        ctx.fillStyle = brand.secondary;
        ctx.font = "800 118px Sora, Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(brand.name, 700, 164);
      }

      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.font = "600 42px Sora, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(subtitle ?? brand.tagline, 700, 350);
      ctx.fillStyle = brand.accent;
      ctx.fillRect(590, 386, 220, 4);
    };

    draw();
    this.textureCache.set(cacheKey, texture);
    if (!this.logoImages.has(brand.id)) {
      this.ensureLogo(brand)
        .then(() => {
          draw();
          texture.needsUpdate = true;
        })
        .catch(() => undefined);
    }
    return texture;
  }

  private preloadHumanModels(): Promise<void> {
    const models: Array<[string, string]> = [
      ["shopperA", "models/readyplayer.glb"],
      ["shopperB", "models/michelle.glb"],
      ["staff", "models/soldier.glb"],
      ["walker", "models/cesium-man.glb"],
    ];
    return Promise.all(
      models.map(([key, path]) => this.loadHumanTemplate(key, path))
    ).then(() => undefined);
  }

  private loadHumanTemplate(key: string, path: string): Promise<GLTF | null> {
    const cached = this.humanTemplates.get(key);
    if (cached) return Promise.resolve(cached);
    return new Promise<GLTF | null>((resolve) => {
      new GLTFLoader().load(
        mallAsset(path),
        (gltf) => {
          if (this.disposed) {
            this.disposeGroup(gltf.scene);
            resolve(null);
            return;
          }
          gltf.scene.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
          });
          this.humanTemplates.set(key, gltf);
          resolve(gltf);
        },
        undefined,
        () => resolve(null)
      );
    });
  }

  // ── Public camera API ───────────────────────────────────────────

  // ── Public camera API ───────────────────────────────────────────
  showDistrict(cancelPending = true) {
    if (cancelPending) this.mallRequest += 1;
    this.mode = "district";
    this.brand = null;
    this.clearWorld();
    const group = new THREE.Group();
    this.worldGroup = group;
    this.scene.add(group);
    this.buildDistrict(group);
    this.applyEnvironment();

    this.scene.fog = new THREE.Fog(
      this.envOutdoor ? "#CBB9A4" : "#3A2F36",
      80,
      this.envOutdoor ? 235 : 200
    );

    this.controls.minDistance = 16;
    this.controls.maxDistance = 95;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = Math.PI / 2.08;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.32;
    this.controls.enabled = true;

    this.camera.fov = 46;
    this.camera.updateProjectionMatrix();
    this.animateCamera(
      new THREE.Vector3(0, 17, 50),
      new THREE.Vector3(0, 5, -4),
      0
    );
    this.callbacks.onMallChange?.(null);
    this.callbacks.onSelectProduct?.(null);
  }

  async enterMall(id: MallId) {
    const brand = BRANDS[id];
    if (!brand) return;
    const request = ++this.mallRequest;
    await this.assetsReady;
    if (this.disposed || request !== this.mallRequest) return;

    this.mode = "mall";
    this.brand = brand;
    this.clearWorld();

    const group = new THREE.Group();
    this.worldGroup = group;
    this.scene.add(group);
    this.buildInterior(group, brand);
    this.applyEnvironment();

    this.scene.fog = new THREE.Fog(brand.fog, 65, 170);

    this.controls.minDistance = 0.85;
    this.controls.maxDistance = 62;
    this.controls.minPolarAngle = 0.18;
    this.controls.maxPolarAngle = Math.PI / 2.04;
    this.controls.autoRotate = false;
    this.controls.enabled = true;

    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.spawnHumans(group);
    // Step through the doors: the first frame is the main aisle, not the car park.
    this.animateCamera(
      new THREE.Vector3(0, 2.8, 12.5),
      new THREE.Vector3(0, 1.8, -18),
      0
    );
    this.callbacks.onMallChange?.(id);
    this.callbacks.onSelectProduct?.(null);
  }

  setView(view: InteriorView) {
    if (this.mode !== "mall") {
      this.animateCamera(
        new THREE.Vector3(0, 17, 50),
        new THREE.Vector3(0, 5, -4)
      );
      return;
    }
    const presets: Record<InteriorView, [number[], number[]]> = {
      entrance: [
        [0, 4.4, 45],
        [0, 3.2, 23],
      ],
      aisle: [
        [0, 2.7, 20],
        [0, 2.3, -14],
      ],
      shelf: [
        [-4.4, 2.15, 3.2],
        [-9, 1.8, -2.4],
      ],
      checkout: [
        [0, 3.4, 25],
        [0, 2.1, 16],
      ],
      top: [
        [18, 8.3, 19],
        [0, 2.2, -8],
      ],
    };
    const preset = presets[view];
    this.animateCamera(
      new THREE.Vector3(...(preset[0] as [number, number, number])),
      new THREE.Vector3(...(preset[1] as [number, number, number]))
    );
  }

  showOverview() {
    if (this.mode === "mall") {
      this.animateCamera(
        new THREE.Vector3(0, 7.4, 30),
        new THREE.Vector3(0, 2.4, -6)
      );
    } else {
      this.animateCamera(
        new THREE.Vector3(0, 17, 50),
        new THREE.Vector3(0, 5, -4)
      );
    }
  }

  zoomBy(factor: number) {
    const direction = this.camera.position.clone().sub(this.controls.target);
    const distance = clamp(
      direction.length() * factor,
      this.controls.minDistance,
      this.controls.maxDistance
    );
    this.camera.position.copy(
      this.controls.target.clone().add(direction.setLength(distance))
    );
    this.controls.update();
  }

  setAutoRotate(value: boolean) {
    this.controls.autoRotate = value;
    if (value) this.controls.autoRotateSpeed = this.mode === "district" ? 0.32 : 0.5;
  }

  focusProduct(productId: string) {
    const meshes = this.productMeshes.get(productId);
    if (!meshes || meshes.length === 0) return;
    this.selectMesh(meshes[0]);
  }

  focusCategory(category: string) {
    const anchor = this.categoryAnchors.get(category);
    if (!anchor) return;
    const cameraPosition = anchor.position
      .clone()
      .add(anchor.normal.clone().multiplyScalar(4.4))
      .add(new THREE.Vector3(0, 1.15, 1.3));
    const target = anchor.position
      .clone()
      .add(anchor.normal.clone().multiplyScalar(0.35))
      .add(new THREE.Vector3(0, 0.2, 0));
    this.animateCamera(cameraPosition, target);
  }

  private animateCamera(
    toPosition: THREE.Vector3,
    toTarget: THREE.Vector3,
    duration = 950
  ) {
    if (duration <= 0) {
      this.tween = null;
      this.camera.position.copy(toPosition);
      this.controls.target.copy(toTarget);
      this.controls.update();
      return;
    }
    this.tween = {
      fromPosition: this.camera.position.clone(),
      toPosition: toPosition.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget.clone(),
      started: performance.now(),
      duration,
      restoreAutoRotate: this.controls.autoRotate,
    };
    this.controls.autoRotate = false;
    this.controls.enabled = false;
  }

  // ── Pointer interaction ─────────────────────────────────────────
  private handlePointerDown = (event: PointerEvent) => {
    this.pointerDown = { x: event.clientX, y: event.clientY };
  };

  private handlePointerUp = (event: PointerEvent) => {
    if (!this.pointerDown) return;
    const moved = Math.hypot(
      event.clientX - this.pointerDown.x,
      event.clientY - this.pointerDown.y
    );
    this.pointerDown = null;
    if (moved > 7) return;
    this.pick(event.clientX, event.clientY);
  };

  private handlePointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const now = performance.now();
    if (now - this.lastHoverCheck < 55) return;
    this.lastHoverCheck = now;

    const hit = this.raycastAt(event.clientX, event.clientY);
    const mesh = hit && hit.object.userData.productId ? (hit.object as THREE.Mesh) : null;
    if (mesh === this.hovered) return;

    if (this.hovered) {
      this.hovered.scale.copy(this.hoveredBaseScale);
      this.hovered = null;
    }
    if (mesh) {
      this.hovered = mesh;
      this.hoveredBaseScale = mesh.scale.clone();
      mesh.scale.copy(this.hoveredBaseScale).multiplyScalar(1.13);
      this.renderer.domElement.style.cursor = "pointer";
      this.callbacks.onHoverProduct?.(PRODUCT_BY_ID[mesh.userData.productId] ?? null);
    } else {
      const building = hit?.object.userData.mallId as MallId | undefined;
      this.renderer.domElement.style.cursor = building ? "pointer" : "grab";
      this.callbacks.onHoverProduct?.(null);
    }
  };

  private handlePointerLeave = () => {
    if (this.hovered) {
      this.hovered.scale.copy(this.hoveredBaseScale);
      this.hovered = null;
    }
    this.callbacks.onHoverProduct?.(null);
    this.renderer.domElement.style.cursor = "grab";
  };

  private raycastAt(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactive, false);
    return hits[0] ?? null;
  }

  private pick(clientX: number, clientY: number) {
    const hit = this.raycastAt(clientX, clientY);
    if (!hit) return;
    const data = hit.object.userData;

    if (data.mallId) {
      this.enterMall(data.mallId as MallId);
      return;
    }
    if (data.productId) {
      this.selectMesh(hit.object as THREE.Mesh);
    }
  }

  private selectMesh(mesh: THREE.Mesh) {
    const product = PRODUCT_BY_ID[mesh.userData.productId];
    if (!product) return;
    this.selectedMesh = mesh;
    const normal = (mesh.userData.normal as THREE.Vector3) ?? new THREE.Vector3(0, 0, 1);
    const position = mesh.position.clone();

    this.addFocusRing(position, normal);
    const cameraPosition = position
      .clone()
      .add(normal.clone().multiplyScalar(2.25))
      .add(new THREE.Vector3(0, 0.25, 0));
    this.animateCamera(cameraPosition, position.clone(), 720);
    this.callbacks.onSelectProduct?.(product);
  }

  private addFocusRing(position: THREE.Vector3, normal: THREE.Vector3) {
    if (this.focusRing) {
      this.worldGroup?.remove(this.focusRing);
      this.focusRing.geometry.dispose();
      (this.focusRing.material as THREE.Material).dispose();
      this.focusRing = null;
    }
    if (!this.worldGroup) return;
    const geometry = new THREE.TorusGeometry(0.4, 0.035, 10, 40);
    const material = new THREE.MeshBasicMaterial({
      color: this.brand?.accent ?? "#24ACF2",
      toneMapped: false,
      transparent: true,
      opacity: 0.95,
    });
    const ring = new THREE.Mesh(geometry, material);
    ring.position.copy(position).add(normal.clone().multiplyScalar(0.26));
    ring.lookAt(position.clone().add(normal));
    this.focusRing = ring;
    this.worldGroup.add(ring);
  }

  // ── Render loop ─────────────────────────────────────────────────
  private tick = () => {
    if (this.disposed) return;
    const dt = Math.min(0.05, this.clock.getDelta());

    if (this.tween) {
      const t = clamp(
        (performance.now() - this.tween.started) / this.tween.duration,
        0,
        1
      );
      const eased = easeInOutCubic(t);
      this.camera.position.lerpVectors(
        this.tween.fromPosition,
        this.tween.toPosition,
        eased
      );
      this.controls.target.lerpVectors(
        this.tween.fromTarget,
        this.tween.toTarget,
        eased
      );
      if (t >= 1) {
        this.controls.enabled = true;
        this.controls.autoRotate = this.tween.restoreAutoRotate;
        this.tween = null;
      }
    }

    this.controls.update();

    if (this.focusRing) {
      const pulse = 1 + Math.sin(performance.now() * 0.004) * 0.08;
      this.focusRing.scale.setScalar(pulse);
    }

    const time = performance.now() * 0.001;
    for (const mixer of this.mixers) mixer.update(dt);

    for (const human of this.humans) {
      human.root.rotation.y =
        human.baseRotation + Math.sin(time * 0.5 + human.seed) * 0.035;
    }

    for (const walker of this.walkers) {
      const distance = walker.from.distanceTo(walker.to) || 1;
      walker.t += (walker.speed / distance) * dt * walker.dir;
      if (walker.t >= 1) {
        walker.t = 1;
        walker.dir = -1;
      } else if (walker.t <= 0) {
        walker.t = 0;
        walker.dir = 1;
      }
      walker.root.position.lerpVectors(walker.from, walker.to, walker.t);
      const base = Math.atan2(
        walker.to.x - walker.from.x,
        walker.to.z - walker.from.z
      );
      walker.root.rotation.y = base + (walker.dir > 0 ? 0 : Math.PI);
    }

    this.renderer.render(this.scene, this.camera);
  };

  // ── World cleanup ───────────────────────────────────────────────
  private clearWorld() {
    this.tween = null;
    this.hovered = null;
    this.selectedMesh = null;
    this.focusRing = null;
    this.productMeshes.clear();
    this.categoryAnchors.clear();
    this.interactive = [];
    this.productMaterialCache.clear();
    this.mixers.forEach((mixer) => mixer.stopAllAction());
    this.mixers = [];
    this.humans = [];
    this.walkers = [];
    if (this.worldGroup) {
      this.disposeGroup(this.worldGroup);
      this.scene.remove(this.worldGroup);
      this.worldGroup = null;
    }
    this.renderer.domElement.style.cursor = "grab";
    this.callbacks.onHoverProduct?.(null);
  }

  private disposeGroup(group: THREE.Object3D) {
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (Array.isArray(material)) {
        material.forEach((m) => m.dispose());
      } else if (material) {
        material.dispose();
      }
    });
  }

  // ── Texture factory ─────────────────────────────────────────────
  private texture(key: string, factory: () => HTMLCanvasElement): THREE.Texture {
    const existing = this.textureCache.get(key);
    if (existing) return existing;
    const texture = new THREE.CanvasTexture(factory());
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(
      8,
      this.renderer.capabilities.getMaxAnisotropy()
    );
    this.textureCache.set(key, texture);
    return texture;
  }

  private productTexture(product: Product) {
    return this.texture(`product:${product.id}`, () => {
      const { canvas, ctx } = canvas2d(512, 512);
      ctx.fillStyle = product.color;
      ctx.fillRect(0, 0, 512, 512);

      // Soft vertical shading for a printed-package feel.
      const shade = ctx.createLinearGradient(0, 0, 0, 512);
      shade.addColorStop(0, "rgba(255,255,255,0.24)");
      shade.addColorStop(0.45, "rgba(255,255,255,0)");
      shade.addColorStop(1, "rgba(0,0,0,0.22)");
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, 512, 512);

      ctx.fillStyle = product.accent;
      ctx.fillRect(0, 0, 512, 132);
      ctx.fillStyle = product.ink;
      ctx.font = "700 34px Sora, Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(product.categoryName.toUpperCase(), 38, 84);

      // Simple brand mark.
      ctx.beginPath();
      ctx.arc(438, 66, 32, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(product.ink, 0.2);
      ctx.fill();
      ctx.fillStyle = product.ink;
      ctx.font = "800 30px Sora, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("N", 438, 68);

      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = product.ink;
      ctx.font = "800 52px Sora, Arial, sans-serif";
      const lines = wrapText(ctx, product.shortName.toUpperCase(), 420);
      let y = 230;
      for (const line of lines.slice(0, 2)) {
        ctx.fillText(line, 38, y);
        y += 62;
      }

      ctx.fillStyle = hexToRgba(product.ink, 0.82);
      ctx.font = "500 32px Sora, Arial, sans-serif";
      ctx.fillText(product.unit, 38, y + 12);

      ctx.fillStyle = hexToRgba(product.ink, 0.62);
      ctx.font = "500 22px Sora, Arial, sans-serif";
      const desc = wrapText(ctx, product.description, 420);
      let dy = y + 72;
      for (const line of desc.slice(0, 2)) {
        ctx.fillText(line, 38, dy);
        dy += 30;
      }

      // Barcode-ish flourish.
      ctx.fillStyle = hexToRgba(product.ink, 0.75);
      for (let i = 0; i < 26; i++) {
        const w = i % 3 === 0 ? 7 : 3;
        ctx.fillRect(342 + i * 7, 430, w, 44);
      }
      ctx.font = "500 15px Sora, Arial, sans-serif";
      ctx.fillStyle = hexToRgba(product.ink, 0.55);
      ctx.fillText("NEXTPLATE FOOD VALUE", 38, 478);

      return canvas;
    });
  }

  /** Dense shelf-edge price rail: tiny tags, barcodes and colour blocks. */
  private priceRailTexture(brand: MallBrand) {
    return this.texture(`price-rail:${brand.id}`, () => {
      const { canvas, ctx } = canvas2d(2048, 64);
      ctx.fillStyle = "#F4F2EC";
      ctx.fillRect(0, 0, 2048, 64);
      const tones = [brand.primary, brand.accent, brand.secondary, "#FFFFFF"];
      for (let i = 0; i < 16; i++) {
        const x = i * 128;
        const tone = tones[i % tones.length];
        ctx.fillStyle = tone;
        ctx.fillRect(x + 4, 6, 52, 52);
        ctx.fillStyle = tone === "#FFFFFF" ? brand.secondary : "#FFFFFF";
        ctx.font = "800 20px Sora, Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(i % 3 === 0 ? "VALUE" : "NEXT", x + 30, 33);

        // Price placeholder + barcode.
        ctx.fillStyle = "rgba(20,18,16,0.85)";
        ctx.font = "700 19px Sora, Arial, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText("₦ — —", x + 64, 24);
        ctx.fillStyle = "rgba(20,18,16,0.55)";
        for (let b = 0; b < 10; b++) {
          ctx.fillRect(x + 64 + b * 5, 38, b % 3 === 0 ? 3 : 1, 16);
        }
        ctx.fillStyle = "rgba(20,18,16,0.14)";
        ctx.fillRect(x + 126, 4, 2, 56);
      }
      return canvas;
    });
  }

  private signTexture(
    key: string,
    lines: string[],
    background: string,
    foreground: string,
    accent: string,
    options: { width?: number; height?: number; rotate?: boolean } = {}
  ) {
    return this.texture(key, () => {
      const width = options.width ?? 1024;
      const height = options.height ?? 320;
      const { canvas, ctx } = canvas2d(width, height);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);

      // Subtle panel texture.
      const wash = ctx.createLinearGradient(0, 0, width, height);
      wash.addColorStop(0, "rgba(255,255,255,0.09)");
      wash.addColorStop(0.55, "rgba(255,255,255,0)");
      wash.addColorStop(1, "rgba(0,0,0,0.18)");
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, width, Math.max(10, height * 0.035));

      const main = lines[0] ?? "";
      const sub = lines.slice(1).join("  ·  ");
      let fontSize = Math.round(height * 0.36);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = foreground;
      ctx.font = `800 ${fontSize}px Sora, Arial, sans-serif`;
      const maxWidth = width * 0.86;
      while (ctx.measureText(main).width > maxWidth && fontSize > 24) {
        fontSize -= 2;
        ctx.font = `800 ${fontSize}px Sora, Arial, sans-serif`;
      }
      ctx.fillText(main, width / 2, sub ? height * 0.43 : height * 0.52);

      if (sub) {
        ctx.font = `500 ${Math.round(height * 0.095)}px Sora, Arial, sans-serif`;
        ctx.fillStyle = hexToRgba(foreground, 0.78);
        ctx.fillText(sub, width / 2, height * 0.72);
      }

      ctx.fillStyle = hexToRgba(accent, 0.9);
      ctx.fillRect(width * 0.34, height * 0.86, width * 0.32, Math.max(3, height * 0.012));

      return canvas;
    });
  }

  private floorTexture(brand: MallBrand) {
    return this.texture(`floor:${brand.id}`, () => {
      const { canvas, ctx } = canvas2d(512, 512);
      ctx.fillStyle = brand.floor;
      ctx.fillRect(0, 0, 512, 512);
      const tile = 128;
      for (let y = 0; y < 512; y += tile) {
        for (let x = 0; x < 512; x += tile) {
          const offset = (y / tile) % 2 === 0 ? 0 : tile / 2;
          ctx.fillStyle =
            ((x + y) / tile) % 2 === 0 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.045)";
          ctx.fillRect(x + offset, y, tile - 2, tile - 2);
          ctx.strokeStyle = "rgba(0,0,0,0.14)";
          ctx.lineWidth = 2;
          ctx.strokeRect(x + offset, y, tile - 2, tile - 2);
        }
      }
      // Fine speckle to break up the flatness.
      for (let i = 0; i < 1400; i++) {
        const x = seeded(i * 3.1) * 512;
        const y = seeded(i * 7.7 + 9) * 512;
        ctx.fillStyle =
          i % 2 === 0 ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.035)";
        ctx.fillRect(x, y, 2, 2);
      }
      const tex = canvas;
      return tex;
    });
  }

  private pavingTexture(brand: MallBrand) {
    return this.texture(`paving:${brand.id}`, () => {
      const { canvas, ctx } = canvas2d(512, 512);
      ctx.fillStyle = brand.style === "luxe" ? "#1E1B22" : "#8C8379";
      ctx.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y += 64) {
        for (let x = 0; x < 512; x += 64) {
          ctx.fillStyle =
            (x / 64 + y / 64) % 2 === 0
              ? "rgba(255,255,255,0.06)"
              : "rgba(0,0,0,0.1)";
          ctx.fillRect(x + 1, y + 1, 62, 62);
        }
      }
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = "rgba(255,255,255,0.04)";
        ctx.fillRect(seeded(i * 2.3) * 512, seeded(i * 5.9) * 512, 1.5, 1.5);
      }
      return canvas;
    });
  }

  private shadowTexture() {
    return this.texture("contact-shadow", () => {
      const { canvas, ctx } = canvas2d(256, 256);
      const gradient = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
      gradient.addColorStop(0, "rgba(0,0,0,0.62)");
      gradient.addColorStop(0.55, "rgba(0,0,0,0.3)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);
      return canvas;
    });
  }

  private contactShadow(
    group: THREE.Object3D,
    width: number,
    depth: number,
    x: number,
    z: number,
    opacity = 0.5
  ) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshBasicMaterial({
        map: this.shadowTexture(),
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.028, z);
    mesh.renderOrder = 2;
    group.add(mesh);
  }

  private skyTexture(top: string, bottom: string) {
    return this.texture(`sky:${top}:${bottom}`, () => {
      const { canvas, ctx } = canvas2d(32, 512);
      const gradient = ctx.createLinearGradient(0, 0, 0, 512);
      gradient.addColorStop(0, top);
      gradient.addColorStop(0.62, bottom);
      gradient.addColorStop(1, bottom);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 32, 512);
      return canvas;
    });
  }

  // ── Small mesh helpers ──────────────────────────────────────────
  private box(
    group: THREE.Object3D,
    size: [number, number, number],
    position: [number, number, number],
    material: THREE.Material,
    options: { cast?: boolean; receive?: boolean; rotationY?: number } = {}
  ) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    if (options.rotationY) mesh.rotation.y = options.rotationY;
    mesh.castShadow = options.cast ?? true;
    mesh.receiveShadow = options.receive ?? true;
    group.add(mesh);
    return mesh;
  }

  private cylinder(
    group: THREE.Object3D,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    position: [number, number, number],
    material: THREE.Material,
    segments = 24,
    options: { cast?: boolean; receive?: boolean } = {}
  ) {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments),
      material
    );
    mesh.position.set(...position);
    mesh.castShadow = options.cast ?? true;
    mesh.receiveShadow = options.receive ?? true;
    group.add(mesh);
    return mesh;
  }

  private plane(
    group: THREE.Object3D,
    size: [number, number],
    position: [number, number, number],
    material: THREE.Material,
    rotationY = 0
  ) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
    mesh.position.set(...position);
    mesh.rotation.y = rotationY;
    group.add(mesh);
    return mesh;
  }

  private standard(
    color: THREE.ColorRepresentation,
    roughness = 0.75,
    metalness = 0.05
  ) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  private glass(color: string, opacity = 0.22) {
    return new THREE.MeshStandardMaterial({
      color,
      transparent: true,
      opacity,
      roughness: 0.08,
      metalness: 0.25,
      depthWrite: false,
    });
  }

  // ── District ────────────────────────────────────────────────────
  private buildDistrict(group: THREE.Group) {
    const hasIbl = Boolean(this.envOutdoor || this.envInterior);
    if (!this.envOutdoor) {
      const sky = new THREE.Mesh(
        new THREE.SphereGeometry(240, 32, 18),
        new THREE.MeshBasicMaterial({
          map: this.skyTexture("#161226", "#D07A5A"),
          side: THREE.BackSide,
          fog: false,
        })
      );
      group.add(sky);
    }

    const hemi = new THREE.HemisphereLight(
      hasIbl ? "#EAF4FF" : "#FFD6B0",
      hasIbl ? "#6B5A48" : "#2A1E26",
      hasIbl ? 0.55 : 1.1
    );
    group.add(hemi);
    const sun = new THREE.DirectionalLight(
      hasIbl ? "#FFF2DC" : "#FFC48A",
      hasIbl ? 2.1 : 2.4
    );
    sun.position.set(-28, 42, 24);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -70;
    sun.shadow.camera.right = 70;
    sun.shadow.camera.top = 70;
    sun.shadow.camera.bottom = -70;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 170;
    sun.shadow.bias = -0.0004;
    group.add(sun);

    const groundMaterial = new THREE.MeshStandardMaterial({
      color: "#A99A87",
      roughness: 0.92,
      metalness: 0.02,
    });
    if (this.pbrTextures.has("concrete_floor_worn_001:diff")) {
      this.applyPbr(
        groundMaterial,
        "concrete_floor_worn_001",
        26,
        26,
        "#B4A48F"
      );
    } else {
      const paving = this.pavingTexture(BRANDS.bokku);
      paving.wrapS = THREE.RepeatWrapping;
      paving.wrapT = THREE.RepeatWrapping;
      paving.repeat.set(18, 18);
      groundMaterial.map = paving;
    }
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    group.add(ground);

    // Central plaza disc with a warmer stone.
    const plazaMaterial = new THREE.MeshStandardMaterial({
      color: "#C6A78B",
      roughness: 0.8,
      metalness: 0.04,
    });
    if (this.pbrTextures.has("marble_01:diff")) {
      this.applyPbr(plazaMaterial, "marble_01", 7, 7, "#D8C3A8");
    }
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(24, 80), plazaMaterial);
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.02;
    plaza.receiveShadow = true;
    group.add(plaza);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(21.8, 22.4, 80),
      new THREE.MeshBasicMaterial({ color: "#F2C28C", toneMapped: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    group.add(ring);

    const pathMaterial = this.standard("#BFA58A", 0.9);
    const slots: Array<{ id: MallId; x: number; z: number; rot: number }> = [
      { id: "bokku", x: -23, z: -5, rot: 0.16 },
      { id: "justrite", x: -8, z: -17, rot: 0.05 },
      { id: "foodco", x: 8, z: -17, rot: -0.05 },
      { id: "afive", x: 23, z: -5, rot: -0.16 },
    ];

    for (const slot of slots) {
      const path = this.box(
        group,
        [4.2, 0.04, 22],
        [slot.x * 0.55, 0.03, -2],
        pathMaterial,
        { cast: false }
      );
      path.rotation.y = Math.atan2(slot.x, slot.z + 12) * 0.35;
    }

    const fountain = this.buildFountain();
    fountain.position.set(0, 0, 10);
    group.add(fountain);

    for (const slot of slots) {
      const building = this.buildMallExterior(BRANDS[slot.id]);
      building.position.set(slot.x, 0, slot.z);
      building.rotation.y = slot.rot;
      group.add(building);

      // Clickable volume around the building.
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(16, 12, 14),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      hit.position.set(slot.x, 6, slot.z);
      hit.userData.mallId = slot.id;
      group.add(hit);
      this.interactive.push(hit);
    }

    this.buildLandscaping(group);
  }

  private buildFountain() {
    const group = new THREE.Group();
    const stone = this.standard("#8B7462", 0.72, 0.05);
    const water = new THREE.MeshStandardMaterial({
      color: "#7FC8E2",
      transparent: true,
      opacity: 0.78,
      roughness: 0.05,
      metalness: 0.18,
      emissive: "#2D758E",
      emissiveIntensity: 0.2,
    });

    this.cylinder(group, 4.2, 4.5, 0.55, [0, 0.28, 0], stone, 40);
    this.cylinder(group, 3.7, 3.7, 0.12, [0, 0.55, 0], water, 40);
    this.cylinder(group, 0.55, 0.8, 2.3, [0, 1.45, 0], stone, 20);
    this.cylinder(group, 1.65, 0.4, 0.32, [0, 2.5, 0], stone, 24);
    this.cylinder(group, 1.25, 1.25, 0.08, [0, 2.68, 0], water, 30);

    const glow = new THREE.PointLight("#FFD9A0", 55, 18, 2);
    glow.position.set(0, 2.8, 0);
    group.add(glow);
    return group;
  }

  private buildLandscaping(group: THREE.Group) {
    const trunk = this.standard("#5A3C25", 0.9);
    const leavesA = this.standard("#3D7A4A", 0.85);
    const leavesB = this.standard("#5A9A5F", 0.85);
    const positions: Array<[number, number]> = [
      [-32, 12],
      [32, 12],
      [-31, 28],
      [31, 28],
      [-37, -12],
      [37, -12],
      [-14, 24],
      [14, 24],
    ];
    positions.forEach(([x, z], index) => {
      const tree = new THREE.Group();
      this.cylinder(tree, 0.22, 0.32, 3.5, [0, 1.75, 0], trunk, 10);
      const canopy = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.9, 1),
        index % 2 === 0 ? leavesA : leavesB
      );
      canopy.position.y = 4.2;
      canopy.scale.set(1, 1.18, 1);
      canopy.castShadow = true;
      tree.add(canopy);
      const canopy2 = canopy.clone();
      canopy2.position.set(0.8, 3.55, 0.3);
      canopy2.scale.setScalar(0.78);
      tree.add(canopy2);
      tree.position.set(x, 0, z);
      tree.scale.setScalar(0.9 + (index % 3) * 0.08);
      group.add(tree);
    });

    const poleMaterial = this.standard("#3B3530", 0.5, 0.6);
    const lampMaterial = new THREE.MeshBasicMaterial({
      color: "#FFE3B0",
      toneMapped: false,
    });
    const lamps: Array<[number, number]> = [
      [-18, 20],
      [18, 20],
      [-34, 0],
      [34, 0],
      [-12, 28],
      [12, 28],
    ];
    lamps.forEach(([x, z]) => {
      const lamp = new THREE.Group();
      this.cylinder(lamp, 0.1, 0.14, 5.6, [0, 2.8, 0], poleMaterial, 8);
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 12, 8),
        lampMaterial
      );
      head.position.y = 5.7;
      lamp.add(head);
      const glow = new THREE.PointLight("#FFD9A0", 24, 16, 2);
      glow.position.y = 5.6;
      lamp.add(glow);
      lamp.position.set(x, 0, z);
      group.add(lamp);
    });

    // Benches
    const wood = this.standard("#7A5738", 0.8);
    const metal = this.standard("#2F2B28", 0.5, 0.5);
    [
      [6, 12],
      [-6, 12],
      [12, 4],
      [-12, 4],
    ].forEach(([x, z]) => {
      const bench = new THREE.Group();
      this.box(bench, [3, 0.18, 0.7], [0, 0.55, 0], wood);
      this.box(bench, [3, 0.12, 0.55], [0, 0.95, -0.3], wood);
      this.box(bench, [0.14, 0.55, 0.55], [-1.2, 0.3, 0], metal);
      this.box(bench, [0.14, 0.55, 0.55], [1.2, 0.3, 0], metal);
      bench.position.set(x, 0, z);
      bench.rotation.y = Math.atan2(-x, -z + 10);
      group.add(bench);
    });

    // Cars in the parking bays.
    const carColors = ["#1E2A38", "#6B1F24", "#D8D2C4", "#203328"];
    [
      [-30, 22, 0.2],
      [-25, 25, 0.2],
      [30, 22, -0.2],
      [25, 25, -0.2],
    ].forEach(([x, z, rot], index) => {
      const car = this.buildCar(carColors[index % carColors.length]);
      car.position.set(x, 0, z);
      car.rotation.y = rot;
      group.add(car);
    });
  }

  private buildCar(color: string) {
    const car = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.3,
      metalness: 0.55,
    });
    const dark = this.standard("#0C0C0E", 0.4, 0.3);
    this.box(car, [4.2, 0.7, 1.9], [0, 0.7, 0], paint);
    this.box(car, [2.4, 0.55, 1.65], [-0.1, 1.3, 0], paint);
    this.box(car, [2.2, 0.36, 1.5], [-0.1, 1.34, 0], this.glass("#8FD0E8", 0.5), {
      cast: false,
    });
    const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18);
    for (const x of [-1.35, 1.35]) {
      for (const z of [-0.96, 0.96]) {
        const tire = new THREE.Mesh(wheel, dark);
        tire.rotation.x = Math.PI / 2;
        tire.position.set(x, 0.38, z);
        car.add(tire);
      }
    }
    this.box(car, [0.5, 0.18, 0.1], [2.08, 0.75, 0], new THREE.MeshBasicMaterial({ color: "#FFE8B0", toneMapped: false }), { cast: false });
    return car;
  }

  private buildMallExterior(brand: MallBrand) {
    const group = new THREE.Group();
    const body = this.standard(brand.secondary, 0.55, 0.18);
    const trim = this.standard(brand.primary, 0.42, 0.25);
    const cream = this.standard(brand.wall, 0.8);
    const glass = this.glass("#BFE4F2", 0.3);
    const width = 13;
    const height = brand.style === "luxe" ? 9.4 : 7.4;
    const depth = 10;

    this.box(group, [14.5, 0.5, 11.5], [0, 0.25, 0], this.standard("#4A423B", 0.9));
    this.box(group, [width, height, depth], [0, height / 2 + 0.3, 0], body);

    // Glazed shopfront.
    this.box(group, [8.4, 4.1, 0.22], [0, 2.5, depth / 2 + 0.05], glass, {
      cast: false,
    });
    this.box(group, [0.22, 4.2, 0.3], [-4.25, 2.4, depth / 2 + 0.14], cream);
    this.box(group, [0.22, 4.2, 0.3], [4.25, 2.4, depth / 2 + 0.14], cream);

    // Canopy
    this.box(group, [9.6, 0.28, 2.2], [0, 4.55, depth / 2 + 1], trim);
    this.box(group, [9.6, 0.12, 2.3], [0, 4.38, depth / 2 + 1], cream, {
      cast: false,
    });

    // Main sign — the real brand lockup, not a painted approximation.
    const sign = this.brandLockupTexture(brand, "district");
    const signMaterial = new THREE.MeshBasicMaterial({
      map: sign,
      toneMapped: false,
    });
    this.plane(group, [10, 3], [0, height * 0.8, depth / 2 + 0.3], signMaterial);

    // Door glow / entry marker.
    const entryGlow = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 3.5, 48),
      new THREE.MeshBasicMaterial({
        color: brand.primary,
        transparent: true,
        opacity: 0.5,
        toneMapped: false,
      })
    );
    entryGlow.rotation.x = -Math.PI / 2;
    entryGlow.position.set(0, 0.06, depth / 2 + 3.4);
    group.add(entryGlow);

    const glow = new THREE.PointLight(brand.accent, 38, 16, 2);
    glow.position.set(0, 3.2, depth / 2 + 2.2);
    group.add(glow);

    // Style-specific architecture.
    if (brand.style === "warm") {
      // Timber pergola lifts above the sign so the brand stays readable.
      const timber = this.standard("#8A5B32", 0.9);
      for (let i = -3; i <= 3; i++) {
        this.box(group, [0.16, 0.16, 2.2], [i * 1.1, 8, depth / 2 + 1.6], timber, { cast: false });
      }
      this.box(group, [8.4, 0.18, 0.18], [0, 8, depth / 2 + 0.55], timber, { cast: false });
      this.box(group, [8.4, 0.18, 0.18], [0, 8, depth / 2 + 2.65], timber, { cast: false });
      this.box(group, [0.28, 8, 0.28], [-6.4, 4, depth / 2 + 2.4], timber);
      this.box(group, [0.28, 8, 0.28], [6.4, 4, depth / 2 + 2.4], timber);
      for (const x of [-6.2, 6.2]) {
        this.box(group, [2.6, 0.18, 2], [x, 4.55, depth / 2 + 1], trim);
      }
    } else if (brand.style === "bright") {
      this.box(group, [1.5, height + 0.2, 0.35], [0, height / 2 + 0.3, depth / 2 + 0.12], trim);
      this.box(group, [11.5, 3.2, 0.4], [0, height + 1.9, 0], body);
      const billboard = this.brandLockupTexture(
        brand,
        "billboard",
        "EVERYDAY VALUE"
      );
      this.plane(
        group,
        [10.8, 3.24],
        [0, height + 1.9, 0.24],
        new THREE.MeshBasicMaterial({ map: billboard, toneMapped: false })
      );
    } else if (brand.style === "fresh") {
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(9.2, 3.4, 4),
        this.glass("#BFE7C6", 0.32)
      );
      roof.position.set(0, height + 1.5, 0);
      roof.rotation.y = Math.PI / 4;
      group.add(roof);
      const frame = this.standard(brand.secondary, 0.5, 0.35);
      for (const x of [-4.2, 0, 4.2]) {
        this.box(group, [0.16, 3.2, 0.16], [x, height + 1.5, 0], frame, { rotationY: 0 });
      }
      for (let i = 0; i < 3; i++) {
        const planter = new THREE.Group();
        this.cylinder(planter, 0.7, 0.55, 0.8, [0, 0.4, 0], this.standard("#A0724A", 0.9), 12);
        const bush = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.85, 1),
          this.standard("#3E8C47", 0.85)
        );
        bush.position.y = 1.25;
        planter.add(bush);
        planter.position.set(-5 + i * 5, 0, depth / 2 + 2.8);
        group.add(planter);
      }
    } else {
      // A-five — twin dark towers with gold seams.
      this.box(group, [3.6, height + 3.4, 9.2], [-4.6, (height + 3.4) / 2 + 0.3, -0.4], body);
      this.box(group, [3.6, height + 3.4, 9.2], [4.6, (height + 3.4) / 2 + 0.3, -0.4], body);
      for (const x of [-4.6, 4.6]) {
        for (let i = 0; i < 4; i++) {
          this.box(group, [0.1, height + 3.2, 0.12], [x - 1.75 + i * 1.16, (height + 3.2) / 2 + 0.4, 4.25], new THREE.MeshBasicMaterial({ color: brand.primary, toneMapped: false }), { cast: false });
        }
      }
      this.box(group, [12.6, 0.4, 0.4], [0, height + 2.1, 4.3], new THREE.MeshBasicMaterial({ color: brand.primary, toneMapped: false }), { cast: false });
      const neon = new THREE.MeshBasicMaterial({ color: brand.accent, toneMapped: false });
      this.box(group, [10.8, 0.12, 0.12], [0, 0.4, depth / 2 + 0.35], neon, { cast: false });
      this.box(group, [0.12, 4.2, 0.12], [-5.2, 2.4, depth / 2 + 0.35], neon, { cast: false });
      this.box(group, [0.12, 4.2, 0.12], [5.2, 2.4, depth / 2 + 0.35], neon, { cast: false });
    }

    return group;
  }

  // ── Interior ────────────────────────────────────────────────────
  private buildInterior(group: THREE.Group, brand: MallBrand) {
    const luxe = brand.style === "luxe";
    const warm = brand.style === "warm";
    const fresh = brand.style === "fresh";

    // Lighting — the HDRI does most of the work once it lands.
    const hasIbl = Boolean(this.envInterior || this.envOutdoor);
    const hemi = new THREE.HemisphereLight(
      brand.ceiling,
      brand.floor,
      (luxe ? 0.34 : 0.52) * (hasIbl ? 0.72 : 1)
    );
    group.add(hemi);
    const sun = new THREE.DirectionalLight(
      brand.sun,
      (luxe ? 1.9 : 3.1) * (hasIbl ? 0.95 : 1)
    );
    sun.position.set(-17, 24, 18);
    sun.target.position.set(0, 0, -6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -42;
    sun.shadow.camera.right = 42;
    sun.shadow.camera.top = 42;
    sun.shadow.camera.bottom = -42;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 130;
    sun.shadow.bias = -0.0005;
    group.add(sun);
    group.add(sun.target);

    const ambient = new THREE.AmbientLight(
      brand.ceiling,
      (luxe ? 0.09 : 0.15) * (hasIbl ? 0.6 : 1)
    );
    group.add(ambient);
    const fill = new THREE.DirectionalLight(
      luxe ? "#8E7CC8" : "#DCE9FF",
      luxe ? 0.35 : 0.55
    );
    fill.position.set(20, 14, -18);
    group.add(fill);

    const pointPositions: Array<[number, number, number]> = [
      [-12, 7.2, 18],
      [12, 7.2, 18],
      [0, 7.2, 2],
      [0, 7.2, -16],
    ];
    pointPositions.forEach(([x, y, z]) => {
      const light = new THREE.PointLight(
        warm ? "#FFD7A6" : fresh ? "#F2FFE8" : luxe ? "#FFE3A8" : "#FFFFFF",
        luxe ? 44 : 27,
        26,
        2
      );
      light.position.set(x, y, z);
      group.add(light);
    });

    if (luxe) {
      const spot = new THREE.SpotLight("#FFD77A", 70, 34, Math.PI / 5, 0.6, 1.5);
      spot.position.set(0, 8.4, 12);
      spot.target.position.set(0, 0, 12);
      group.add(spot, spot.target);
    }

    // Floor — real stone or timber underfoot, tinted to the brand palette.
    const floorSet = fresh ? "wood_floor_deck" : "marble_01";
    const floorMaterial = new THREE.MeshStandardMaterial({
      color: brand.floor,
      roughness: fresh ? 0.5 : luxe ? 0.22 : 0.36,
      metalness: luxe ? 0.3 : 0.05,
      envMapIntensity: luxe ? 1 : 0.62,
    });
    if (this.pbrTextures.has(`${floorSet}:diff`)) {
      this.applyPbr(
        floorMaterial,
        floorSet,
        fresh ? 9 : 10,
        fresh ? 13 : 14,
        fresh ? "#F3E6CC" : luxe ? "#4A4450" : "#F7F2E9"
      );
    } else {
      const floorMap = this.floorTexture(brand);
      floorMap.wrapS = THREE.RepeatWrapping;
      floorMap.wrapT = THREE.RepeatWrapping;
      floorMap.repeat.set(20, 27);
      floorMaterial.map = floorMap;
    }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(44, 60), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 1);
    floor.receiveShadow = true;
    group.add(floor);

    // Branded centre runner — gives the main aisle a sense of direction.
    const runner = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 34),
      new THREE.MeshStandardMaterial({
        color: brand.secondary,
        transparent: true,
        opacity: luxe ? 0.46 : 0.15,
        roughness: luxe ? 0.25 : 0.72,
        metalness: luxe ? 0.35 : 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, 0.018, -4);
    runner.receiveShadow = true;
    group.add(runner);
    for (const x of [-2.9, 2.9]) {
      this.box(
        group,
        [0.07, 0.012, 34],
        [x, 0.026, -4],
        new THREE.MeshBasicMaterial({
          color: brand.primary,
          transparent: true,
          opacity: 0.5,
          toneMapped: false,
        }),
        { cast: false, receive: false }
      );
    }

    // Exterior apron
    const apronMap = this.pavingTexture(brand);
    apronMap.wrapS = THREE.RepeatWrapping;
    apronMap.wrapT = THREE.RepeatWrapping;
    apronMap.repeat.set(8, 6);
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 22),
      new THREE.MeshStandardMaterial({ map: apronMap, roughness: 0.9 })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, 0.01, 41);
    apron.receiveShadow = true;
    group.add(apron);

    // Shell
    const wallMaterial = new THREE.MeshStandardMaterial({
      color: brand.wall,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.55,
    });
    this.applyPbr(wallMaterial, "painted_plaster_wall", 6, 2, brand.wall);
    this.box(group, [44, 9, 0.4], [0, 4.5, -28], wallMaterial);
    this.box(group, [0.4, 9, 58], [-22, 4.5, 1], wallMaterial);
    this.box(group, [0.4, 9, 58], [22, 4.5, 1], wallMaterial);

    // Front facade with a 10m entrance opening.
    this.box(group, [17, 9, 0.4], [-13.5, 4.5, 30], wallMaterial);
    this.box(group, [17, 9, 0.4], [13.5, 4.5, 30], wallMaterial);
    this.box(group, [10, 4, 0.4], [0, 7, 30], wallMaterial);

    // Ceiling
    this.box(group, [44, 0.3, 58], [0, 9.1, 1], this.standard(brand.ceiling, 0.95), {
      cast: false,
    });

    // Ceiling light panels
    const lightPanel = new THREE.MeshBasicMaterial({
      color: luxe ? "#FFE1A8" : "#FFFDF5",
      toneMapped: false,
    });
    for (let z = -24; z <= 24; z += 8) {
      for (const x of [-13, 0, 13]) {
        this.box(group, [3.1, 0.08, 1.15], [x, 8.95, z], lightPanel, {
          cast: false,
          receive: false,
        });
      }
    }
    if (fresh) {
      // Greenhouse skylight strips.
      for (let z = -18; z <= 18; z += 9) {
        this.box(group, [16, 0.06, 2.2], [0, 8.9, z], new THREE.MeshBasicMaterial({ color: "#E9FFE3", toneMapped: false }), { cast: false });
      }
    }
    if (luxe) {
      const neon = new THREE.MeshBasicMaterial({ color: brand.primary, toneMapped: false });
      this.box(group, [40, 0.08, 0.08], [0, 8.72, 28], neon, { cast: false });
      this.box(group, [40, 0.08, 0.08], [0, 8.72, -26], neon, { cast: false });
      this.box(group, [0.08, 0.08, 54], [-20, 8.72, 1], neon, { cast: false });
      this.box(group, [0.08, 0.08, 54], [20, 8.72, 1], neon, { cast: false });
    }

    // Entrance glass + frames
    const doorGlass = this.glass("#CFEAF5", 0.2);
    this.box(group, [3.4, 4.5, 0.12], [-3.2, 2.3, 30.15], doorGlass, { cast: false });
    this.box(group, [3.4, 4.5, 0.12], [3.2, 2.3, 30.15], doorGlass, { cast: false });
    const frame = this.standard(luxe ? brand.primary : "#2B2B30", 0.4, 0.6);
    for (const x of [-5, -1.45, 1.45, 5]) {
      this.box(group, [0.18, 4.8, 0.24], [x, 2.4, 30.1], frame);
    }
    this.box(group, [10, 0.18, 0.24], [0, 4.8, 30.1], frame);

    // Canopy + facade sign outside
    this.box(group, [13, 0.28, 2.2], [0, 5.8, 31.6], this.standard(brand.secondary, 0.5, 0.3));
    this.box(
      group,
      [13, 0.1, 0.12],
      [0, 5.64, 32.7],
      new THREE.MeshBasicMaterial({ color: brand.accent, toneMapped: false }),
      { cast: false }
    );
    const facadeSign = this.brandLockupTexture(brand, "facade", "WELCOME IN");
    this.plane(
      group,
      [10.4, 3.12],
      [0, 7.2, 30.35],
      new THREE.MeshBasicMaterial({ map: facadeSign, toneMapped: false })
    );
    const canopyLight = new THREE.PointLight(brand.accent, 40, 20, 2);
    canopyLight.position.set(0, 5.1, 33);
    group.add(canopyLight);

    // Exterior planters and bollards
    for (const x of [-9, 9]) {
      const planter = new THREE.Group();
      this.cylinder(planter, 1, 0.8, 0.9, [0, 0.45, 0], this.standard("#8C6A4A", 0.9), 14);
      const bush = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.05, 1),
        this.standard("#3E8C47", 0.85)
      );
      bush.position.y = 1.45;
      planter.add(bush);
      planter.position.set(x, 0, 34);
      group.add(planter);
    }
    for (let i = -4; i <= 4; i++) {
      this.cylinder(group, 0.09, 0.11, 1.1, [i * 2.2, 0.55, 37.5], this.standard("#3B3B40", 0.4, 0.6), 8);
    }

    // Back wall brand sign + mezzanine
    const backSign = this.brandLockupTexture(
      brand,
      "back",
      "FRESH · VALUE · EVERY DAY"
    );
    this.plane(
      group,
      [16, 4.8],
      [0, 6.7, -27.6],
      new THREE.MeshBasicMaterial({ map: backSign, toneMapped: false })
    );

    this.box(group, [44, 0.3, 8.4], [0, 5.2, -23.8], this.standard(brand.secondary, 0.7));
    const railingGlass = this.glass(brand.accent, 0.16);
    this.box(group, [44, 1.1, 0.08], [0, 5.95, -19.7], railingGlass, { cast: false });
    this.box(group, [44, 0.08, 0.12], [0, 6.5, -19.7], frame, { cast: false });
    for (let x = -20; x <= 20; x += 5) {
      this.box(group, [0.08, 1.2, 0.08], [x, 5.95, -19.7], frame, { cast: false });
    }
    // Mezzanine supports and a little café sign, kept off the brand wall.
    for (const x of [-15, 15]) {
      this.box(group, [0.5, 5.2, 0.5], [x, 2.6, -22.2], frame);
    }
    const cafeSign = this.signTexture(
      `cafe:${brand.id}`,
      ["THE MEZZANINE", "CAFÉ · TASTING BAR"],
      brand.secondary,
      "#FFFFFF",
      brand.accent,
      { width: 900, height: 220 }
    );
    this.plane(
      group,
      [5.4, 1.26],
      [14, 6.15, -19.62],
      new THREE.MeshBasicMaterial({ map: cafeSign, toneMapped: false, side: THREE.DoubleSide })
    );

    // ── Shelving + products ──
    const shelfMaterial = new THREE.MeshStandardMaterial({
      color: brand.shelf,
      roughness: luxe ? 0.32 : 0.55,
      metalness: luxe ? 0.45 : 0.14,
      envMapIntensity: 0.6,
    });
    // The metal texture is nearly black; only use it on the dark luxe store.
    if (luxe) {
      this.applyPbr(shelfMaterial, "metal_plate", 2, 2, "#A19BAC");
    }
    const shelfEdge = new THREE.MeshStandardMaterial({
      color: brand.accent,
      roughness: 0.35,
      metalness: 0.35,
      emissive: luxe ? brand.accent : "#000000",
      emissiveIntensity: luxe ? 0.25 : 0,
    });
    const railMaterial = this.standard("#F2F2F0", 0.45, 0.2);
    const uprightMaterial = this.standard(luxe ? "#3A3740" : "#565A5F", 0.42, 0.55);

    const boardHeights = [0.5, 1.45, 2.4];
    const faces: Array<{
      baseX: number;
      normal: number;
      wall: boolean;
      zCenters: number[];
    }> = [
      { baseX: -9, normal: -1, wall: false, zCenters: [-18, -10, -2] },
      { baseX: -9, normal: 1, wall: false, zCenters: [-18, -10, -2] },
      { baseX: 9, normal: -1, wall: false, zCenters: [-18, -10, -2] },
      { baseX: 9, normal: 1, wall: false, zCenters: [-18, -10, -2] },
      { baseX: -20, normal: 1, wall: true, zCenters: [-18, -10, -2] },
      { baseX: 20, normal: -1, wall: true, zCenters: [-18, -10, -2] },
    ];

    // Structural gondola shells.
    for (const x of [-9, 9]) {
      this.box(group, [0.2, 3.5, 24.4], [x, 1.75, -10], shelfMaterial);
      for (let z = -22; z <= 2; z += 4) {
        this.box(group, [1.5, 3.5, 0.1], [x, 1.75, z], uprightMaterial);
      }
      for (const y of [0.5, 1.45, 2.4, 3.35]) {
        this.box(group, [1.7, 0.07, 24.2], [x, y, -10], shelfMaterial);
      }
      // Price rails and LED strips on both faces
      const railTexture = this.priceRailTexture(brand);
      const railTagMaterial = new THREE.MeshBasicMaterial({
        map: railTexture,
        toneMapped: false,
      });
      const ledMaterial = new THREE.MeshStandardMaterial({
        color: "#FFFFFF",
        emissive: "#FFF2D0",
        emissiveIntensity: luxe ? 2.4 : 1.1,
        roughness: 0.4,
        metalness: 0,
      });
      for (const normal of [-1, 1]) {
        for (const y of boardHeights) {
          this.box(group, [0.05, 0.13, 24.2], [x + normal * 0.87, y + 0.09, -10], railMaterial, { cast: false });
          this.plane(
            group,
            [24.2, 0.11],
            [x + normal * 0.897, y + 0.09, -10],
            railTagMaterial,
            normal > 0 ? Math.PI / 2 : -Math.PI / 2
          );
          this.box(
            group,
            [0.035, 0.02, 24.2],
            [x + normal * 0.48, y - 0.045, -10],
            ledMaterial,
            { cast: false, receive: false }
          );
        }
      }
    }

    // Contact shadows ground the shelving on the polished floor.
    for (const x of [-9, 9]) this.contactShadow(group, 5, 26.5, x, -10, 0.5);
    for (const x of [-20, 20]) this.contactShadow(group, 3.2, 26.5, x, -10, 0.42);

    // Wall shelving.
    for (const x of [-20, 20]) {
      const normal = x < 0 ? 1 : -1;
      for (const y of [0.5, 1.45, 2.4, 3.35]) {
        this.box(group, [1.05, 0.07, 24.2], [x + normal * 0.52, y, -10], shelfMaterial);
      }
      for (let z = -22; z <= 2; z += 4) {
        this.box(group, [1.05, 3.5, 0.1], [x + normal * 0.52, 1.75, z], uprightMaterial);
      }
      for (const y of boardHeights) {
        this.box(group, [0.05, 0.13, 24.2], [x + normal * 1.04, y + 0.09, -10], railMaterial, { cast: false });
        this.box(
          group,
          [0.035, 0.02, 24.2],
          [x + normal * 0.72, y - 0.045, -10],
          new THREE.MeshStandardMaterial({
            color: "#FFFFFF",
            emissive: "#FFF2D0",
            emissiveIntensity: luxe ? 2.4 : 1.1,
            roughness: 0.4,
          }),
          { cast: false, receive: false }
        );
      }
    }

    // Hanging aisle signs — four markers set deep enough to stay out of the HUD.
    const signCategories = CATEGORIES.slice(0, 4);
    signCategories.forEach((category, index) => {
      const texture = this.signTexture(
        `aisle:${category.id}:${brand.id}`,
        [category.name, `${brand.name} · FOOD HALL`],
        category.color,
        "#FFFFFF",
        brand.secondary,
        { width: 900, height: 240 }
      );
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const x = index % 2 === 0 ? -9 : 9;
      const z = index < 2 ? -18 : -10;
      this.plane(group, [3.6, 0.9], [x, 6.55, z], material);
      // Hanging wires
      this.box(group, [0.025, 1.4, 0.025], [x - 1.4, 7.7, z], this.standard("#333333", 0.4, 0.5), { cast: false });
      this.box(group, [0.025, 1.4, 0.025], [x + 1.4, 7.7, z], this.standard("#333333", 0.4, 0.5), { cast: false });
    });

    // Product meshes — a dense planogram: 11 facings per bay, every tier
    // filled, with back-stock rows visible between the front facings.
    const facingsPerSection = 11;
    let faceIndex = 0;
    for (const face of faces) {
      for (let sectionIndex = 0; sectionIndex < face.zCenters.length; sectionIndex++) {
        const category =
          CATEGORIES[(faceIndex * 3 + sectionIndex) % CATEGORIES.length];
        const items = PRODUCTS.filter((product) => product.category === category.id);
        const pool = items.length ? items : PRODUCTS;
        const zCenter = face.zCenters[sectionIndex];
        const rotation = face.normal > 0 ? Math.PI / 2 : -Math.PI / 2;

        for (let tier = 0; tier < boardHeights.length; tier++) {
          const boardY = boardHeights[tier];
          for (let facing = 0; facing < facingsPerSection; facing++) {
            const seed =
              faceIndex * 71 + sectionIndex * 29 + tier * 13 + facing;
            const product =
              pool[
                (sectionIndex * 3 + facing + tier * 2 + faceIndex) % pool.length
              ];
            if (!product) continue;

            const z =
              zCenter +
              (facing - (facingsPerSection - 1) / 2) *
                (7.6 / (facingsPerSection - 1)) +
              (seeded(seed) - 0.5) * 0.12;
            const x =
              face.baseX +
              face.normal * (face.wall ? 0.84 : 0.72) +
              (seeded(seed + 5) - 0.5) * 0.05;

            const mesh = this.createProductMesh(product);
            const scale = 0.9 + seeded(seed + 9) * 0.16;
            mesh.scale.setScalar(scale);
            mesh.position.set(
              x,
              boardY + mesh.userData.halfHeight * scale + 0.02,
              z
            );
            mesh.rotation.y = rotation + (seeded(seed + 3) - 0.5) * 0.04;
            mesh.userData.productId = product.id;
            mesh.userData.category = category.id;
            mesh.userData.normal = new THREE.Vector3(face.normal, 0, 0);
            group.add(mesh);

            const list = this.productMeshes.get(product.id) ?? [];
            list.push(mesh);
            this.productMeshes.set(product.id, list);
            this.interactive.push(mesh);

            // Second row behind the face — fills the shelf depth.
            if (facing % 2 === 1 && tier < 2) {
              const back = this.createProductMesh(product);
              back.scale.setScalar(scale * 0.94);
              back.position.set(
                x - face.normal * 0.24,
                boardY + back.userData.halfHeight * scale * 0.94 + 0.02,
                z + 0.03
              );
              back.rotation.y = rotation + (seeded(seed + 11) - 0.5) * 0.12;
              back.userData.productId = product.id;
              back.userData.category = category.id;
              back.userData.normal = new THREE.Vector3(face.normal, 0, 0);
              group.add(back);
              const backList = this.productMeshes.get(product.id) ?? [];
              backList.push(back);
              this.productMeshes.set(product.id, backList);
              this.interactive.push(back);
            }

            if (!this.categoryAnchors.has(category.id)) {
              this.categoryAnchors.set(category.id, {
                position: new THREE.Vector3(x, boardY + 0.6, z),
                normal: new THREE.Vector3(face.normal, 0, 0),
                category: category.id,
              });
            }
          }
        }
      }
      faceIndex += 1;
    }

    // Overstock cartons on the top boards — the unglamorous detail that
    // makes a supermarket feel stocked rather than staged.
    const cartonMaterial = this.standard("#B58A5A", 0.85, 0.02);
    const cartonTape = this.standard("#E4C79A", 0.7, 0.05);
    for (const x of [-9, 9]) {
      for (let z = -21; z <= 0; z += 2.6) {
        const carton = new THREE.Mesh(
          new RoundedBoxGeometry(1.05, 0.48, 0.62, 3, 0.02),
          cartonMaterial
        );
        carton.position.set(
          x + (seeded(z * 3) - 0.5) * 0.3,
          3.62,
          z + (seeded(z * 7) - 0.5) * 0.4
        );
        carton.rotation.y = (seeded(z * 11) - 0.5) * 0.18;
        carton.castShadow = false;
        carton.receiveShadow = true;
        group.add(carton);
        const tape = new THREE.Mesh(
          new RoundedBoxGeometry(1.06, 0.02, 0.1, 1, 0.01),
          cartonTape
        );
        tape.position.y = 0.25;
        carton.add(tape);
      }
    }

    // Endcap display tables at the head of each gondola.
    for (const x of [-9, 9]) {
      const table = new THREE.Group();
      this.box(table, [2.2, 0.18, 3.2], [0, 0.85, 0], this.standard(brand.accent, 0.6));
      this.box(table, [1.9, 0.82, 2.9], [0, 0.42, 0], shelfMaterial);
      const display = ["rice-5kg", "tomatoes", "juice", "chinchin"][x < 0 ? 0 : 2];
      const product = PRODUCT_BY_ID[display];
      for (let i = 0; i < 4; i++) {
        const mesh = this.createProductMesh(product);
        mesh.position.set(-0.75 + (i % 2) * 1.5, 1.0 + Math.floor(i / 2) * 0.72, -0.8 + (i % 2) * 1.6);
        mesh.rotation.y = x < 0 ? 0.3 : -0.3;
        mesh.userData.productId = product.id;
        mesh.userData.category = product.category;
        mesh.userData.normal = new THREE.Vector3(0, 0, 1);
        table.add(mesh);
        const list = this.productMeshes.get(product.id) ?? [];
        list.push(mesh);
        this.productMeshes.set(product.id, list);
        this.interactive.push(mesh);
      }
      table.position.set(x, 0, 4.2);
      group.add(table);
    }

    // Checkout lanes.
    this.buildCheckout(group, brand, frame);

    // Entrance island.
    this.buildEntranceIsland(group, brand);

    // Shopping carts.
    for (let i = 0; i < 3; i++) {
      const cart = this.buildCart(brand);
      cart.position.set(-7 + i * 2.1, 0, 27.4);
      cart.rotation.y = 0.3;
      group.add(cart);
    }

    // Foreground pallet display — balances the entrance island.
    const pallet = this.buildPalletDisplay(brand);
    pallet.position.set(-8.6, 0, 9.2);
    group.add(pallet);
    this.contactShadow(group, 3.8, 3.4, -8.6, 9.2, 0.45);
    this.contactShadow(group, 5.2, 5.2, 8.5, 8.5, 0.45);

    // Plants + people.
    const plantSpots: Array<[number, number]> = [
      [-19, 27],
      [19, 27],
      [-19, -26],
      [19, -26],
      [-15, 7],
      [15, 7],
    ];
    plantSpots.forEach(([x, z], index) => {
      const plant = this.buildPlant(index % 2 === 0);
      plant.position.set(x, 0, z);
      group.add(plant);
    });

    // Promo banners hanging from the ceiling.
    const promos = [
      ["FRESH", "TODAY"],
      ["VALUE", "EVERY DAY"],
      ["FOOD", "CREDITS"],
      ["NEXTPLATE", "VERIFIED"],
    ];
    promos.forEach(([main, sub], index) => {
      const texture = this.signTexture(
        `promo:${brand.id}:${index}`,
        [main, sub],
        index % 2 === 0 ? brand.primary : brand.secondary,
        "#FFFFFF",
        brand.accent,
        { width: 512, height: 900 }
      );
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const x = index % 2 === 0 ? -15.5 : 15.5;
      const z = 20 - index * 8;
      this.plane(group, [2.4, 4.2], [x, 5.9, z], material, index % 2 === 0 ? 0.18 : -0.18);
    });

    // Category colour accents on the walls.
    CATEGORIES.forEach((category, index) => {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.35, 5.4),
        new THREE.MeshBasicMaterial({ color: category.color, toneMapped: false })
      );
      strip.position.set(-21.8, 4.4, 8 - index * 3.4);
      group.add(strip);
      const strip2 = strip.clone();
      strip2.position.x = 21.8;
      group.add(strip2);
    });

    // A little atmosphere: dust motes in the light.
    this.buildDust(group, brand);
  }

  private createProductMesh(product: Product) {
    let mesh: THREE.Mesh;
    let halfHeight = 0.35;
    const labelTexture = this.productTexture(product);
    const glossy =
      product.shape === "bottle" ||
      product.shape === "can" ||
      product.shape === "jar";

    // The label art is expensive; share one material per SKU across the store.
    let labelMaterial = this.productMaterialCache.get(
      product.id
    ) as THREE.MeshStandardMaterial | undefined;
    if (!labelMaterial) {
      labelMaterial = glossy
        ? new THREE.MeshPhysicalMaterial({
            map: labelTexture,
            roughness: 0.28,
            metalness: 0.12,
            clearcoat: 0.5,
            clearcoatRoughness: 0.16,
            envMapIntensity: 0.9,
          })
        : new THREE.MeshStandardMaterial({
            map: labelTexture,
            roughness: 0.52,
            metalness: 0.03,
            envMapIntensity: 0.5,
          });
      this.productMaterialCache.set(product.id, labelMaterial);
    }

    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: product.color,
      roughness: glossy ? 0.32 : 0.66,
      metalness: glossy ? 0.14 : 0.03,
      envMapIntensity: 0.45,
    });
    const addLabel = (width: number, height: number, z: number) => {
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        labelMaterial
      );
      label.position.z = z;
      label.castShadow = false;
      label.receiveShadow = false;
      mesh.add(label);
    };

    if (product.shape === "produce") {
      const green = this.standard("#3E7A35", 0.62, 0.02);
      if (product.id === "bananas") {
        mesh = new THREE.Mesh(
          new THREE.TorusGeometry(0.21, 0.052, 8, 22, Math.PI),
          this.standard(product.color, 0.5, 0.02)
        );
        mesh.rotation.z = Math.PI;
        halfHeight = 0.2;
        for (const offset of [-0.09, 0.09]) {
          const finger = new THREE.Mesh(
            new THREE.TorusGeometry(0.2, 0.038, 8, 20, Math.PI),
            this.standard(product.color, 0.48, 0.02)
          );
          finger.position.set(offset, 0.02, 0.02);
          finger.rotation.z = Math.PI;
          mesh.add(finger);
        }
      } else if (product.id === "spinach") {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.17, 14, 10),
          this.standard(product.color, 0.72, 0.02)
        );
        mesh.scale.set(1.35, 0.55, 1.15);
        halfHeight = 0.13;
        for (let i = 0; i < 4; i++) {
          const leaf = new THREE.Mesh(
            new THREE.SphereGeometry(0.09, 10, 8),
            this.standard(i % 2 ? "#4C9A5B" : "#2F6E3A", 0.72, 0.02)
          );
          leaf.scale.set(1.5, 0.4, 0.9);
          leaf.position.set(Math.cos(i * 1.7) * 0.13, 0.04, Math.sin(i * 1.7) * 0.13);
          leaf.rotation.y = i * 1.2;
          mesh.add(leaf);
        }
      } else if (product.id === "peppers") {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.13, 16, 12),
          this.standard(product.color, 0.48, 0.02)
        );
        mesh.scale.set(1, 1.55, 0.85);
        halfHeight = 0.2;
        ["#D94A3A", "#3E8C47"].forEach((tone, index) => {
          const pepper = new THREE.Mesh(
            new THREE.SphereGeometry(0.11, 14, 10),
            this.standard(tone, 0.48, 0.02)
          );
          pepper.scale.set(1, 1.5, 0.85);
          pepper.position.set(index ? 0.13 : -0.13, -0.02, 0.03);
          pepper.rotation.z = index ? -0.18 : 0.18;
          mesh.add(pepper);
        });
      } else {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.19, 20, 16),
          this.standard(product.color, 0.48, 0.02)
        );
        mesh.scale.set(1.06, 0.9, 1.06);
        halfHeight = 0.18;
        const calyx = new THREE.Mesh(
          new THREE.SphereGeometry(0.07, 8, 6),
          green
        );
        calyx.scale.set(1.5, 0.38, 1.5);
        calyx.position.y = 0.16;
        mesh.add(calyx);
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.014, 0.02, 0.07, 6),
          green
        );
        stem.position.y = 0.2;
        mesh.add(stem);
      }
    } else if (product.shape === "can") {
      const capMetal = this.standard("#D4D4D4", 0.24, 0.82);
      mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.17, 0.4, 24),
        [labelMaterial, capMetal, capMetal]
      );
      halfHeight = 0.2;
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.165, 0.012, 6, 22),
        capMetal
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.2;
      mesh.add(rim);
    } else if (product.shape === "bottle") {
      mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.145, 0.16, 0.5, 20),
        labelMaterial
      );
      halfHeight = 0.26;
      const shoulder = new THREE.Mesh(
        new THREE.SphereGeometry(0.143, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        labelMaterial
      );
      shoulder.position.y = 0.23;
      mesh.add(shoulder);
      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.085, 0.13, 14),
        labelMaterial
      );
      neck.position.y = 0.33;
      mesh.add(neck);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.072, 0.072, 0.06, 14),
        this.standard(product.accent, 0.38, 0.25)
      );
      cap.position.y = 0.42;
      mesh.add(cap);
    } else if (product.shape === "jar") {
      mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.19, 0.19, 0.34, 22),
        labelMaterial
      );
      halfHeight = 0.17;
      const lid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.2, 0.055, 22),
        this.standard(product.accent, 0.32, 0.45)
      );
      lid.position.y = 0.19;
      mesh.add(lid);
    } else if (product.shape === "bag") {
      mesh = new THREE.Mesh(
        new RoundedBoxGeometry(0.46, 0.62, 0.26, 4, 0.035),
        bodyMaterial
      );
      halfHeight = 0.31;
      addLabel(0.4, 0.54, 0.134);
      const seal = new THREE.Mesh(
        new RoundedBoxGeometry(0.48, 0.05, 0.28, 2, 0.02),
        this.standard(product.accent, 0.5, 0.15)
      );
      seal.position.y = 0.3;
      mesh.add(seal);
    } else {
      mesh = new THREE.Mesh(
        new RoundedBoxGeometry(0.44, 0.58, 0.26, 4, 0.03),
        bodyMaterial
      );
      halfHeight = 0.29;
      addLabel(0.38, 0.5, 0.134);
      const topBand = new THREE.Mesh(
        new RoundedBoxGeometry(0.44, 0.045, 0.262, 2, 0.018),
        this.standard(product.accent, 0.45, 0.12)
      );
      topBand.position.y = 0.257;
      mesh.add(topBand);
    }

    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.userData.halfHeight = halfHeight;
    return mesh;
  }

  private buildCheckout(
    group: THREE.Group,
    brand: MallBrand,
    frame: THREE.Material
  ) {
    const counter = this.standard(brand.style === "luxe" ? "#252329" : "#D5D8DE", 0.55, 0.25);
    const belt = this.standard("#202024", 0.35, 0.4);
    const screen = new THREE.MeshBasicMaterial({
      color: brand.accent,
      toneMapped: false,
    });
    for (let i = 0; i < 4; i++) {
      const x = -12 + i * 8;
      this.box(group, [3.4, 1.0, 1.9], [x, 0.5, 17], counter);
      this.contactShadow(group, 4, 2.6, x, 17, 0.4);
      this.box(group, [2.9, 0.06, 1.4], [x, 1.02, 17], belt, { cast: false });
      this.box(group, [0.55, 0.7, 0.18], [x + 1.25, 1.4, 16.5], frame, { cast: false });
      this.box(group, [0.45, 0.36, 0.03], [x + 1.25, 1.48, 16.4], screen, { cast: false });
      this.box(group, [0.18, 1.3, 0.18], [x - 1.5, 0.65, 17.5], frame, { cast: false });
      const light = new THREE.PointLight(brand.accent, 8, 5, 2);
      light.position.set(x, 1.7, 17.4);
      group.add(light);
    }
    const text = this.brandLockupTexture(
      brand,
      "checkout",
      "CHECKOUT · SELF-SERVICE"
    );
    this.plane(
      group,
      [8.5, 2.55],
      [0, 6.25, 17],
      new THREE.MeshBasicMaterial({ map: text, toneMapped: false, side: THREE.DoubleSide })
    );

    // Queue barriers.
    const post = this.standard("#8E8E96", 0.35, 0.7);
    for (let i = 0; i < 3; i++) {
      const z = 19.2 + i * 1.4;
      for (const x of [-18, 18]) {
        this.cylinder(group, 0.06, 0.08, 1.05, [x, 0.52, z], post, 10);
      }
      this.box(group, [36, 0.04, 0.04], [0, 0.9, z], this.standard(brand.primary, 0.4, 0.3), { cast: false });
    }
  }

  private buildEntranceIsland(group: THREE.Group, brand: MallBrand) {
    const island = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.5, 0.4, 32),
      this.standard(brand.secondary, 0.5, 0.2)
    );
    base.position.y = 0.2;
    base.receiveShadow = true;
    island.add(base);
    const mid = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.8, 0.8, 32),
      this.standard(brand.primary, 0.45, 0.2)
    );
    mid.position.y = 0.8;
    island.add(mid);
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(1.9, 1.7, 0.14, 32),
      this.standard(brand.wall, 0.4, 0.2)
    );
    top.position.y = 1.25;
    island.add(top);

    const display = ["tomatoes", "bananas", "juice", "chinchin", "eggs"];
    display.forEach((id, index) => {
      const product = PRODUCT_BY_ID[id];
      if (!product) return;
      const mesh = this.createProductMesh(product);
      const angle = (index / display.length) * Math.PI * 2;
      mesh.position.set(Math.cos(angle) * 1.2, 1.45, Math.sin(angle) * 1.2);
      mesh.rotation.y = -angle;
      island.add(mesh);
    });

    const sign = this.signTexture(
      `island-sign:${brand.id}`,
      ["TODAY'S PICKS", brand.tagline],
      brand.primary,
      "#FFFFFF",
      brand.secondary,
      { width: 800, height: 240 }
    );
    const signMaterial = new THREE.MeshBasicMaterial({
      map: sign,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.plane(island, [2.6, 0.78], [0, 2.15, 0.06], signMaterial);
    this.plane(island, [2.6, 0.78], [0, 2.15, -0.06], signMaterial, Math.PI);

    const light = new THREE.PointLight(brand.accent, 22, 10, 2);
    light.position.set(0, 2.7, 0);
    island.add(light);

    island.position.set(8.5, 0, 8.5);
    island.scale.setScalar(0.85);
    group.add(island);
  }

  private buildCart(brand: MallBrand) {
    const cart = new THREE.Group();
    const wire = new THREE.MeshBasicMaterial({
      color: brand.style === "luxe" ? brand.primary : "#9AA0A6",
      wireframe: true,
    });
    const basket = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.05), wire);
    basket.position.y = 1.0;
    cart.add(basket);
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.9, 0.06),
      this.standard("#4A4A4F", 0.4, 0.6)
    );
    handle.position.set(-0.7, 1.5, -0.5);
    cart.add(handle);
    const wheelGeometry = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10);
    const wheelMaterial = this.standard("#17171A", 0.6);
    for (const x of [-0.55, 0.55]) {
      for (const z of [-0.4, 0.4]) {
        const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(x, 0.14, z);
        cart.add(wheel);
      }
    }
    return cart;
  }

  private buildPalletDisplay(brand: MallBrand) {
    const group = new THREE.Group();
    const wood = this.standard("#8A5A32", 0.85);
    this.box(group, [2.6, 0.18, 2.1], [0, 0.09, 0], wood);
    const cartonColours = [brand.primary, brand.secondary, brand.accent, brand.wall];
    for (let layer = 0; layer < 2; layer++) {
      for (let i = 0; i < 3; i++) {
        this.box(
          group,
          [0.72, 0.4, 0.62],
          [-0.78 + i * 0.78, 0.38 + layer * 0.42, layer % 2 ? -0.38 : 0.38],
          this.standard(cartonColours[(i + layer) % cartonColours.length], 0.72, 0.04)
        );
      }
    }

    const display = ["tomatoes", "bananas", "juice", "chinchin"];
    display.forEach((id, index) => {
      const product = PRODUCT_BY_ID[id];
      if (!product) return;
      const mesh = this.createProductMesh(product);
      mesh.position.set(-0.9 + index * 0.6, 1.32, 0.1);
      mesh.rotation.y = -0.2 + index * 0.1;
      mesh.userData.productId = product.id;
      mesh.userData.category = product.category;
      mesh.userData.normal = new THREE.Vector3(0, 0, 1);
      group.add(mesh);
      const list = this.productMeshes.get(product.id) ?? [];
      list.push(mesh);
      this.productMeshes.set(product.id, list);
      this.interactive.push(mesh);
    });

    const label = this.signTexture(
      `pallet:${brand.id}`,
      ["FRESH PICK", "TODAY"],
      brand.primary,
      "#FFFFFF",
      brand.accent,
      { width: 620, height: 240 }
    );
    const board = this.plane(
      group,
      [1.5, 0.58],
      [0, 1.9, -0.95],
      new THREE.MeshBasicMaterial({ map: label, toneMapped: false })
    );
    board.rotation.x = -0.08;
    this.box(group, [0.05, 1.5, 0.05], [0, 1.05, -0.92], this.standard("#3A3330", 0.5, 0.5), {
      cast: false,
    });

    return group;
  }

  private buildPlant(large: boolean) {
    const plant = new THREE.Group();
    this.cylinder(plant, large ? 0.5 : 0.36, large ? 0.42 : 0.3, large ? 0.7 : 0.5, [0, 0.35, 0], this.standard("#9C7A56", 0.9), 14);
    const leafMaterial = this.standard(large ? "#3C7C43" : "#4F9255", 0.82);
    for (let i = 0; i < 4; i++) {
      const leaf = new THREE.Mesh(
        new THREE.IcosahedronGeometry(large ? 0.55 : 0.4, 0),
        leafMaterial
      );
      const angle = (i / 4) * Math.PI * 2;
      leaf.position.set(Math.cos(angle) * 0.35, 1.05 + (i % 2) * 0.35, Math.sin(angle) * 0.35);
      leaf.scale.set(0.8, 1.4, 0.8);
      plant.add(leaf);
    }
    return plant;
  }

  // ── People ──────────────────────────────────────────────────────
  private spawnHumans(group: THREE.Group) {
    const spawn = () => {
      if (
        this.disposed ||
        this.mode !== "mall" ||
        this.worldGroup !== group
      ) {
        return;
      }

      const shopperA = this.humanTemplates.get("shopperA");
      const shopperB = this.humanTemplates.get("shopperB");
      const staff = this.humanTemplates.get("staff");
      const walker = this.humanTemplates.get("walker");

      // If the GLBs are blocked, fall back to the improved procedural people
      // rather than leaving the aisles empty.
      if (!shopperA && !shopperB && !staff && !walker) {
        const colors = [
          "#2F4C72",
          "#7A3A3A",
          "#415C3D",
          "#5A4A78",
          "#8A6A3D",
        ];
        [
          [-5.6, 17.5],
          [2.8, 18.3],
          [8.6, 17.6],
          [-13.2, 12],
          [14.6, 6],
        ].forEach(([x, z], index) => {
          const person = this.buildPerson(
            colors[index % colors.length],
            index % 2 === 0
          );
          person.position.set(x, 0, z);
          person.rotation.y = seeded(index * 9) * Math.PI * 2;
          group.add(person);
          this.humans.push({
            root: person,
            baseRotation: person.rotation.y,
            seed: index * 2.17,
          });
          this.contactShadow(group, 0.9, 0.9, x, z, 0.3);
        });
        return;
      }

      const shoppers: Array<{
        x: number;
        z: number;
        rot: number;
        kind: "A" | "B";
      }> = [
        { x: -6.6, z: 8.4, rot: -Math.PI * 0.62, kind: "A" },
        { x: 6.4, z: 5.2, rot: Math.PI * 0.55, kind: "B" },
        { x: -12.4, z: 1.8, rot: Math.PI * 0.5, kind: "A" },
        { x: 12.8, z: -3.6, rot: -Math.PI * 0.5, kind: "B" },
        { x: -6.2, z: -8.4, rot: Math.PI * 0.12, kind: "A" },
        { x: 5.8, z: -12.2, rot: Math.PI * 1.05, kind: "B" },
      ];

      shoppers.forEach((spot, index) => {
        const gltf = spot.kind === "A" ? shopperA : shopperB;
        if (!gltf) return;
        const root = this.prepareHumanClone(
          gltf,
          index + (spot.kind === "A" ? 0 : 7)
        );
        if (!root) return;
        root.position.set(spot.x, 0, spot.z);
        root.rotation.y = spot.rot;
        group.add(root);
        this.humans.push({
          root,
          baseRotation: spot.rot,
          seed: index * 2.17,
        });
        this.contactShadow(group, 1.15, 1.15, spot.x, spot.z, 0.3);
      });

      if (staff) {
        const root = this.prepareHumanClone(staff, 30, true);
        if (root) {
          root.position.set(-12.6, 0, 9.6);
          root.rotation.y = Math.PI * 0.45;
          group.add(root);
          this.humans.push({ root, baseRotation: Math.PI * 0.45, seed: 4.4 });
          this.contactShadow(group, 1.15, 1.15, -12.6, 9.6, 0.32);
          const mixer = new THREE.AnimationMixer(root);
          const clip =
            staff.animations.find((animation) => animation.name === "Idle") ??
            staff.animations[0];
          if (clip) mixer.clipAction(clip).play();
          this.mixers.push(mixer);
        }
      }

      if (walker) {
        const routes = [
          {
            from: new THREE.Vector3(-1.9, 0, 21),
            to: new THREE.Vector3(-1.9, 0, -14),
            speed: 0.72,
            facing: Math.PI,
          },
          {
            from: new THREE.Vector3(2.1, 0, -12),
            to: new THREE.Vector3(2.1, 0, 21),
            speed: 0.6,
            facing: 0,
          },
        ];
        routes.forEach((route, index) => {
          const root = this.prepareHumanClone(walker, 50 + index);
          if (!root) return;
          root.position.copy(route.from);
          root.rotation.y = route.facing;
          group.add(root);
          this.walkers.push({
            root,
            from: route.from,
            to: route.to,
            speed: route.speed,
            t: index * 0.3,
            dir: 1,
            facing: route.facing,
          });
          const mixer = new THREE.AnimationMixer(root);
          const clip = walker.animations[0];
          if (clip) mixer.clipAction(clip).play();
          this.mixers.push(mixer);
        });
      }
    };

    this.humansReady.then(spawn).catch(() => undefined);
  }

  private prepareHumanClone(
    gltf: GLTF,
    seed: number,
    isStaff = false
  ): THREE.Object3D | null {
    try {
      const model = cloneSkeleton(gltf.scene);
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const height = Math.max(0.1, box.max.y - box.min.y);
      const targetHeight = isStaff ? 1.8 : 1.72 + (seed % 4) * 0.02;
      model.scale.setScalar(targetHeight / height);
      model.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(model);
      model.position.y -= scaledBox.min.y;

      const shirts = [
        "#2F4C72",
        "#7A3A3A",
        "#415C3D",
        "#5A4A78",
        "#8A6A3D",
        "#2E6B8A",
      ];
      const trousers = ["#1E2430", "#3B3B44", "#263A2E", "#2B2A33"];

      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        // Clones share the template's geometry; give each human its own
        // copy so leaving a mall cannot dispose the template.
        mesh.geometry = mesh.geometry.clone();
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        const cloned = materials.map((material) => {
          const next = material.clone() as THREE.MeshStandardMaterial;
          const name = next.name ?? "";
          if (name.includes("Outfit_Top")) {
            next.color.set(shirts[seed % shirts.length]);
          } else if (name.includes("Outfit_Bottom")) {
            next.color.set(trousers[seed % trousers.length]);
          } else if (name.includes("Outfit_Footwear")) {
            next.color.set("#17171B");
          }
          if ("envMapIntensity" in next) next.envMapIntensity = 0.55;
          return next;
        });
        mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
      });

      if (!isStaff) this.poseHumanArms(model);

      const wrapper = new THREE.Group();
      wrapper.add(model);
      return wrapper;
    } catch {
      return null;
    }
  }

  private poseHumanArms(model: THREE.Object3D) {
    model.updateMatrixWorld(true);
    const find = (name: string) =>
      model.getObjectByName(name) ?? model.getObjectByName(`mixamorig:${name}`);
    const rotateWorld = (
      bone: THREE.Object3D | undefined,
      axis: THREE.Vector3,
      angle: number
    ) => {
      if (!bone || !bone.parent) return;
      const parentWorld = new THREE.Quaternion();
      bone.parent.getWorldQuaternion(parentWorld);
      const worldRotation = new THREE.Quaternion().setFromAxisAngle(
        axis,
        angle
      );
      const local = parentWorld
        .clone()
        .invert()
        .multiply(worldRotation)
        .multiply(parentWorld);
      bone.quaternion.premultiply(local);
      bone.updateMatrixWorld(true);
    };
    const z = new THREE.Vector3(0, 0, 1);
    rotateWorld(find("LeftArm"), z, -1.15);
    rotateWorld(find("RightArm"), z, 1.15);
    rotateWorld(find("LeftForeArm"), z, -0.16);
    rotateWorld(find("RightForeArm"), z, 0.16);
  }

  private buildPerson(shirt: string, dark: boolean) {
    const person = new THREE.Group();
    const skin = this.standard(dark ? "#6B4630" : "#A9744F", 0.62);
    const trouser = this.standard(dark ? "#23262E" : "#2E3542", 0.8);
    const shoe = this.standard("#15151A", 0.55, 0.1);
    const hair = this.standard(dark ? "#171114" : "#2A1A12", 0.85);
    const shirtMaterial = this.standard(shirt, 0.7);

    for (const x of [-0.13, 0.13]) {
      const leg = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.085, 0.62, 4, 10),
        trouser
      );
      leg.position.set(x, 0.52, 0);
      person.add(leg);
      const foot = new THREE.Mesh(
        new THREE.BoxGeometry(0.17, 0.09, 0.32),
        shoe
      );
      foot.position.set(x, 0.06, 0.06);
      person.add(foot);
    }

    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.2, 0.48, 6, 14),
      shirtMaterial
    );
    torso.position.y = 1.2;
    torso.scale.set(1.05, 1, 0.72);
    person.add(torso);

    const shoulders = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 12, 10),
      shirtMaterial
    );
    shoulders.position.y = 1.42;
    shoulders.scale.set(1.15, 0.55, 0.72);
    person.add(shoulders);

    for (const x of [-0.26, 0.26]) {
      const arm = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.06, 0.5, 4, 8),
        shirtMaterial
      );
      arm.position.set(x, 1.15, 0);
      arm.rotation.z = x < 0 ? 0.12 : -0.12;
      person.add(arm);
      const hand = new THREE.Mesh(
        new THREE.SphereGeometry(0.065, 10, 8),
        skin
      );
      hand.position.set(x + (x < 0 ? 0.03 : -0.03), 0.86, 0);
      person.add(hand);
    }

    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.08, 0.1, 10),
      skin
    );
    neck.position.y = 1.53;
    person.add(neck);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 18, 14),
      skin
    );
    head.position.y = 1.66;
    head.scale.set(0.92, 1.08, 0.95);
    person.add(head);

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(
        0.155,
        16,
        10,
        0,
        Math.PI * 2,
        0,
        Math.PI * 0.55
      ),
      hair
    );
    cap.position.y = 1.69;
    cap.scale.set(0.95, 1.05, 0.98);
    person.add(cap);

    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 8, 6),
      skin
    );
    nose.position.set(0, 1.65, 0.145);
    person.add(nose);

    person.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    return person;
  }

  private buildDust(group: THREE.Group, brand: MallBrand) {
    const count = 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (seeded(i * 1.7) - 0.5) * 40;
      positions[i * 3 + 1] = 0.4 + seeded(i * 3.9) * 8;
      positions[i * 3 + 2] = -26 + seeded(i * 7.1) * 54;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: brand.style === "luxe" ? brand.accent : "#FFFFFF",
      size: 0.045,
      transparent: true,
      opacity: brand.style === "luxe" ? 0.5 : 0.28,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, material);
    group.add(points);
  }
}
