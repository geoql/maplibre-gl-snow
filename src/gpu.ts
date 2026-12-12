/**
 * The WebGPU side of the layer: one seed buffer and two draws of it.
 *
 * A flake's position is never stored. Each flake is a fixed seed in a unit cell,
 * and the vertex stage places it at the copy of that cell inside the box the view
 * is in — so a pan leaves it where it was in the world, and a zoom inside an
 * octave does not touch it at all. See `lattice.ts` for why the period is pinned
 * to an octave and why two octaves are drawn across a crossing.
 */
import * as THREE from 'three/webgpu';
import {
  Fn,
  vec3,
  vec4,
  float,
  uint,
  dot,
  instanceIndex,
  instancedArray,
  mix,
  mod,
  positionLocal,
  uniform,
  hash,
  color,
  screenUV,
  smoothstep,
  uv,
} from 'three/tsl';
import type { SnowVolume } from './volume';
import { growBox, octavesFor } from './lattice';

/** One octave's draw call and the uniforms it alone owns. */
interface OctaveDraw {
  readonly mesh: THREE.Mesh;
  readonly uPeriod: ReturnType<typeof uniform>;
  readonly uAltSpan: ReturnType<typeof uniform>;
  readonly uOpacity: ReturnType<typeof uniform>;
  readonly uPhase: ReturnType<typeof uniform>;
}

const DEFAULT_PARTICLE_COUNT = 8_000;
const MIN_PARTICLE_COUNT = 2_000;
const MAX_PARTICLE_COUNT = 20_000;

/** Pixels a flake falls per second, per unit of `intensity`. */
const FALL_PIXELS_PER_SECOND = 40;

export class SnowGPU {
  private renderer: THREE.WebGPURenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;

  /**
   * How many flakes are drawn. The seed buffer always holds the maximum, so a
   * density change moves nothing: the surviving flakes keep their index and their
   * world position, and only the number drawn changes.
   */
  private particleCount = DEFAULT_PARTICLE_COUNT;
  private computeInit: ReturnType<ReturnType<typeof Fn>['compute']> | null =
    null;
  private geometry: THREE.PlaneGeometry | null = null;
  private flakes: OctaveDraw[] = [];

  // Uniforms shared by both octaves.
  private uBoxMin = uniform(new THREE.Vector2(0.4, 0.4));
  private uDrift = uniform(new THREE.Vector2(0, 0));
  private uRadiusPx = uniform(4.0);
  private uColor = uniform(new THREE.Color(1, 1, 1));
  private uMainMatrix = uniform(new THREE.Matrix4());
  private uViewportW = uniform(1.0);
  private uViewportH = uniform(1.0);
  private uFogOpacity = uniform(0.08);
  /**
   * How much farther a flake is than the ground under the middle of the screen.
   *
   * A volume that reaches the horizon puts more flakes on every pixel there: at a
   * pitch the far ground is compressed into a thin band and the lattice stacks up
   * in it. Reducing size and opacity with that ratio is what a real volume does
   * (more air between you and it) and what keeps the band off the horizon.
   */
  private uCentreDepth = uniform(1.0);

  // Carried between frames: wind is integrated in world units, so a zoom does
  // not change how far the flakes have already blown.
  private baseOpacity = 0.8;
  /** The world point at the middle of the screen, and its clip-space depth. */
  private centre = { x: 0.5, y: 0.5 };
  /** How high the flakes are, as a share of the octave's own fall height. */
  private altitudeScale = 1;
  private driftX = 0;
  private driftY = 0;
  private phase: [number, number] = [0, 0];
  private octaves = octavesFor(
    13,
    { minX: 0.4, minY: 0.4, maxX: 0.5, maxY: 0.5, altSpan: 0 },
    { width: 0.1, height: 0.1 },
  );

  private fogMesh: THREE.Mesh | null = null;
  private _fogEnabled = true;

  private initialized = false;
  private resizeObserver: ResizeObserver | null = null;

  async init(overlayCanvas: HTMLCanvasElement): Promise<boolean> {
    if (!(navigator as unknown as { gpu?: unknown }).gpu) {
      console.warn('[maplibre-gl-snow] WebGPU not supported');
      return false;
    }

    try {
      this.renderer = new THREE.WebGPURenderer({
        canvas: overlayCanvas,
        antialias: false,
        alpha: true,
      });
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.setPixelRatio(window.devicePixelRatio);
      await this.renderer.init();

      this.scene = new THREE.Scene();

      // PerspectiveCamera with identity projection override — positionNode emits clip-space
      // coords directly (no camera transform applied on top).
      this.camera = new THREE.PerspectiveCamera(60, 1, 0.001, 1000);
      this.camera.matrixAutoUpdate = false;
      this.camera.matrixWorld.identity();
      this.camera.matrixWorldInverse.identity();
      // Prevent Three.js from overwriting our projection matrix
      this.camera.updateProjectionMatrix = () => {};

      this._buildParticleSystem();
      this._buildFogOverlay();

      this.initialized = true;
      return true;
    } catch (err) {
      console.error('[maplibre-gl-snow] WebGPU init failed:', err);
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Particle system construction
  // -------------------------------------------------------------------------

  private _buildParticleSystem(): void {
    if (!this.renderer || !this.scene) return;

    // The seed is all a flake needs: a place in its cell, a height, and a speed
    // multiplier. It never changes after this one pass, and a density change never
    // re-runs it.
    const seeds = instancedArray(MAX_PARTICLE_COUNT, 'vec4');
    const salt = () => uint(Math.floor(Math.random() * 0xffffff));

    const initFn = Fn(() => {
      const seed = seeds.element(instanceIndex);
      seed.x = hash(instanceIndex.add(salt()));
      seed.y = hash(instanceIndex.add(salt()));
      seed.z = hash(instanceIndex.add(salt()));
      seed.w = hash(instanceIndex.add(salt()));
    });

    this.computeInit = initFn().compute(MAX_PARTICLE_COUNT);

    this.geometry = new THREE.PlaneGeometry(2, 2);
    this.flakes = [this._buildOctave(seeds), this._buildOctave(seeds)];
  }

  /**
   * One octave: the same seeds, drawn at this octave's period and opacity.
   *
   * PlaneGeometry(2, 2) is a flat XY disc with no local Z, so MapLibre's mercator
   * stretch of altitude cannot elongate it. The flake is then billboarded in
   * screen space, which keeps its size in pixels at any pitch.
   */
  private _buildOctave(seeds: ReturnType<typeof instancedArray>): OctaveDraw {
    const uPeriod = uniform(0.001);
    const uAltSpan = uniform(0.00025);
    const uOpacity = uniform(this.baseOpacity);
    const uPhase = uniform(0.0);

    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    // DoubleSide (=2) not typed in three/webgpu; set at runtime so the plane
    // renders regardless of winding order after MapLibre's projection transform.
    Object.assign(material, { side: 2 });

    const uBoxMin = this.uBoxMin;
    const uDrift = this.uDrift;
    const uRadiusPx = this.uRadiusPx;
    const uCentreDepth = this.uCentreDepth;
    const uColor = this.uColor;
    const uMainMatrix = this.uMainMatrix;
    const uViewportW = this.uViewportW;
    const uViewportH = this.uViewportH;

    const seed = seeds.element(instanceIndex);

    // The flake's place in the world: its seed's cell, folded into the box the
    // view is in. A pan changes the box and leaves this world point alone; the
    // copy that crosses an edge enters at the other, outside the screen.
    const worldX = uBoxMin.x.add(
      mod(seed.x.mul(uPeriod).add(uDrift.x).sub(uBoxMin.x), uPeriod),
    );
    const worldY = uBoxMin.y.add(
      mod(seed.y.mul(uPeriod).add(uDrift.y).sub(uBoxMin.y), uPeriod),
    );
    // Fall: the phase counts periods per second, so both octaves descend at the
    // same pixel rate even though their cells differ. `seed.w` staggers the rate.
    const speed = seed.w.mul(0.5).add(0.5);
    const fall = mod(uPhase.mul(speed).add(seed.z), 1.0);
    const worldZ = uAltSpan.mul(float(1.0).sub(fall));

    // Screen-space billboard: project the world point, then offset in NDC.
    const clipCenter = uMainMatrix.mul(
      vec4(worldX, worldY, worldZ, float(1.0)),
    );
    const w = clipCenter.w;
    const localX = dot(positionLocal, vec3(1, 0, 0));
    const localY = dot(positionLocal, vec3(0, 1, 0));
    // Far flakes are drawn smaller: a flake at the horizon is only as wide as the
    // ground there, which is a fraction of the screen it would take in front.
    // The flake's own depth over the centre's: nearer than the middle it is 1.
    const depth = uCentreDepth.div(clipCenter.w).saturate();
    const radius = uRadiusPx.mul(depth);
    const rNDC_x = radius.mul(float(2.0)).div(uViewportW);
    const rNDC_y = radius.mul(float(2.0)).div(uViewportH);
    const ndcX = clipCenter.x.div(w).add(localX.mul(rNDC_x));
    const ndcY = clipCenter.y.div(w).add(localY.mul(rNDC_y));
    const ndcZ = clipCenter.z.div(w);
    material.positionNode = vec3(ndcX, ndcY, ndcZ);

    // 3D sphere shading: crisp circular disc + Lambertian diffuse.
    const dist = uv().distance(float(0.5));
    const mask = float(1.0).sub(smoothstep(float(0.42), float(0.5), dist));
    const ndotl = float(1.0).sub(smoothstep(float(0.0), float(0.5), dist));
    const brightness = float(0.3).add(ndotl.mul(float(0.7)));
    // ... and fainter, for the air in between.
    const near = mix(float(0.6), float(1.0), depth);
    material.colorNode = vec4(
      uColor.mul(brightness),
      mask.mul(uOpacity).mul(near),
    );

    const mesh = new THREE.Mesh(this.geometry as THREE.PlaneGeometry, material);
    mesh.count = this.particleCount;
    mesh.frustumCulled = false;
    this.scene?.add(mesh);

    return { mesh, uPeriod, uAltSpan, uOpacity, uPhase };
  }

  private _buildFogOverlay(): void {
    if (!this.scene) return;

    // Fullscreen quad using NDC-space plane
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });

    const uFogOpacity = this.uFogOpacity;

    // Radial vignette fog (blue-white tint)
    const vignette = screenUV.distance(float(0.5)).mul(2.0).saturate();
    mat.colorNode = vec4(
      color(0xffffff), // white atmospheric haze (matches Mapbox vignette-color: #ffffff)
      vignette.mul(uFogOpacity),
    );

    this.fogMesh = new THREE.Mesh(geo, mat);
    this.fogMesh.frustumCulled = false;
    this.fogMesh.renderOrder = 999;
    this.fogMesh.visible = this._fogEnabled;

    this.scene.add(this.fogMesh);
  }

  // -------------------------------------------------------------------------
  // Called by MaplibreSnowLayer.render() every frame
  // -------------------------------------------------------------------------

  frame(projMatrix: Float32Array, cssWidth: number, cssHeight: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.initialized)
      return;

    // Screen-space billboard: identity camera, matrix passed as uniform.
    // Three.js MVP = identity × identity = identity, so positionNode IS clip-space.
    this.camera.projectionMatrix.identity();
    this.camera.projectionMatrixInverse.identity();

    this.uMainMatrix.value.fromArray(projMatrix);
    this.uViewportW.value = cssWidth;
    this.uViewportH.value = cssHeight;

    // Depth of the ground under the middle of the screen, from the same matrix
    // the flakes are projected with: the fourth row of the matrix times the point.
    const m = this.uMainMatrix.value.elements;
    const centreW =
      (m[3] ?? 0) * this.centre.x + (m[7] ?? 0) * this.centre.y + (m[15] ?? 0);
    if (Number.isFinite(centreW) && centreW !== 0) {
      this.uCentreDepth.value = Math.abs(centreW);
    }

    this.renderer.render(this.scene, this.camera);
  }

  // Called once on first render to fill the seed buffer
  private _initRan = false;
  runInit(): void {
    if (this._initRan || !this.computeInit || !this.renderer) return;
    this.renderer.compute(this.computeInit);
    this._initRan = true;
  }

  // -------------------------------------------------------------------------
  // Uniform updates (called from MaplibreSnowLayer)
  // -------------------------------------------------------------------------

  /**
   * Tell the cloud where the view is.
   *
   * The box is the view's footprint, grown so the lattice wraps outside the
   * screen. Nothing about the flakes moves: the shader folds each seed into this
   * box, and a box that moved by a pan leaves every world position alone.
   */
  updateView(
    footprint: SnowVolume,
    zoom: number,
    screen: { width: number; height: number },
  ): void {
    const box = growBox(footprint);
    this.uBoxMin.value.set(box.minX, box.minY);
    this.centre = {
      x: (box.minX + box.maxX) / 2,
      y: (box.minY + box.maxY) / 2,
    };
    this.octaves = octavesFor(zoom, footprint, screen);
    const octaves = [this.octaves.lower, this.octaves.upper];
    for (const [index, draw] of this.flakes.entries()) {
      const octave = octaves[index];
      if (!octave) continue;
      draw.uPeriod.value = octave.period;
      draw.uAltSpan.value = octave.altSpan * this.altitudeScale;
      draw.uOpacity.value = this.baseOpacity * octave.weight;
      draw.mesh.visible = octave.weight > 0.002;
    }
  }

  /**
   * Move the flakes: wind in world units, fall in periods of each octave.
   *
   * Both are integrated rather than derived from a clock, so a change of zoom
   * does not teleport the weather.
   */
  advance(
    dtSeconds: number,
    windPxPerSecond: readonly [number, number],
    intensity: number,
    mercPerPixel: number,
  ): void {
    if (dtSeconds <= 0) return;
    this.driftX += windPxPerSecond[0] * mercPerPixel * dtSeconds;
    this.driftY += windPxPerSecond[1] * mercPerPixel * dtSeconds;
    this.uDrift.value.set(this.driftX, this.driftY);

    const fallWorld =
      FALL_PIXELS_PER_SECOND * intensity * mercPerPixel * dtSeconds;
    const octaves = [this.octaves.lower, this.octaves.upper];
    for (const [index, draw] of this.flakes.entries()) {
      const octave = octaves[index];
      if (!octave) continue;
      this.phase[index] = (this.phase[index] ?? 0) + fallWorld / octave.altSpan;
      draw.uPhase.value = this.phase[index] ?? 0;
    }
  }

  /** 0 puts every flake on the ground plane; 1 is the default depth. */
  setAltitudeScale(scale: number): void {
    this.altitudeScale = Math.max(0, Math.min(1, scale));
  }

  updateFlakeRadiusPx(flakeSizePx: number): void {
    this.uRadiusPx.value = flakeSizePx;
  }

  // -------------------------------------------------------------------------
  // Public API setters
  // -------------------------------------------------------------------------

  setDensity(density: number): void {
    const newCount = Math.round(
      MIN_PARTICLE_COUNT +
        Math.max(0, Math.min(1, density)) *
          (MAX_PARTICLE_COUNT - MIN_PARTICLE_COUNT),
    );
    if (newCount === this.particleCount) return;
    this.particleCount = newCount;
    // Draw fewer of the same flakes. Rebuilding here would hand every flake a new
    // seed, and a flake that moves when the density changes is not in the world.
    for (const draw of this.flakes) draw.mesh.count = newCount;
  }

  setOpacity(value: number): void {
    this.baseOpacity = Math.max(0, Math.min(1, value));
    const octaves = [this.octaves.lower, this.octaves.upper];
    for (const [index, draw] of this.flakes.entries()) {
      const octave = octaves[index];
      draw.uOpacity.value = this.baseOpacity * (octave ? octave.weight : 1);
    }
  }

  setColor(r: number, g: number, b: number): void {
    this.uColor.value.setRGB(r, g, b);
  }

  setFog(enabled: boolean): void {
    this._fogEnabled = enabled;
    if (this.fogMesh) this.fogMesh.visible = enabled;
  }

  setFogOpacity(value: number): void {
    this.uFogOpacity.value = Math.max(0, Math.min(1, value));
  }

  resize(cssWidth: number, cssHeight: number): void {
    if (!this.renderer) return;
    this.renderer.setSize(cssWidth, cssHeight);
  }

  dispose(): void {
    for (const draw of this.flakes) {
      (draw.mesh.material as THREE.Material).dispose();
    }
    this.geometry?.dispose();
    if (this.fogMesh) {
      this.fogMesh.geometry.dispose();
      (this.fogMesh.material as THREE.Material).dispose();
    }
    this.renderer?.dispose();
    this.resizeObserver?.disconnect();
  }

  get ready(): boolean {
    return this.initialized;
  }
}
