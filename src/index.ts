/**
 * @geoql/maplibre-gl-snow
 *
 * WebGPU-accelerated snow particle layer for MapLibre GL JS.
 * Uses Three.js WebGPU renderer with TSL compute shaders.
 *
 * Architecture:
 * - Two-canvas overlay: MapLibre (WebGL2) + Three.js WebGPU overlay
 * - Flakes live in the world: a seed folded into a lattice whose period is pinned
 *   to a zoom octave, placed at render time rather than stored (see `lattice.ts`)
 * - Camera syncs to MapLibre's mercator projection matrix directly
 * - MapLibre drives the frame loop via triggerRepaint()
 */
import type { CustomRenderMethodInput, Map as MaplibreMap } from 'maplibre-gl';
import { SnowGPU } from './gpu';
import { visibleVolume } from './volume';

export interface MaplibreSnowOptions {
  /** Unique layer ID (default: 'snow') */
  id?: string;
  /** Particle density 0–1 (default: 0.5) */
  density?: number;
  /** Fall speed intensity 0–1 (default: 0.5) */
  intensity?: number;
  /** Base flake size in CSS pixels (default: 4) */
  flakeSize?: number;
  /** Global opacity 0–1 (default: 0.8) */
  opacity?: number;
  /** Wind as [azimuth degrees, horizontal speed px/s] (default: [0, 50]) */
  direction?: [number, number];
  /** Enable atmospheric fog overlay (default: true) */
  fog?: boolean;
  /** Fog opacity 0–1 (default: 0.08) */
  fogOpacity?: number;
  /**
   * How high the flakes fall from, as a share of the default depth, `0..1`.
   *
   * `1` (the default) is the depth the layer is tuned for. `0` puts every flake
   * on the ground plane: the cloud then moves with the ground exactly, with no
   * parallax from being above it.
   */
  altitude?: number;
}

class MaplibreSnowLayer {
  id: string;
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: MaplibreMap | null = null;
  private overlayCanvas: HTMLCanvasElement | null = null;
  private overlayDiv: HTMLDivElement | null = null;
  private gpu: SnowGPU | null = null;
  private resizeObserver: ResizeObserver | null = null;

  // Options
  private _density: number;
  private _intensity: number;
  private _flakeSize: number;
  private _opacity: number;
  private _direction: [number, number];
  private _fog: boolean;
  private _fogOpacity: number;
  private _altitude: number;

  // Frame timing
  private _lastFrameTime = 0;

  constructor(options: MaplibreSnowOptions = {}) {
    this.id = options.id ?? 'snow';
    this._density = options.density ?? 0.5;
    this._intensity = options.intensity ?? 0.5;
    this._flakeSize = options.flakeSize ?? 4;
    this._opacity = options.opacity ?? 0.8;
    this._direction = options.direction ?? [0, 50];
    this._fog = options.fog ?? true;
    this._fogOpacity = options.fogOpacity ?? 0.08;
    this._altitude = options.altitude ?? 1;
  }

  // -------------------------------------------------------------------------
  // MapLibre lifecycle
  // -------------------------------------------------------------------------

  onAdd(
    map: MaplibreMap,
    _gl: WebGL2RenderingContext | WebGLRenderingContext,
  ): void {
    this.map = map;

    const container = map.getContainer();
    container.style.position = 'relative';

    // Overlay div
    this.overlayDiv = document.createElement('div');
    Object.assign(this.overlayDiv.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '10',
    });

    // Overlay canvas
    this.overlayCanvas = document.createElement('canvas');
    Object.assign(this.overlayCanvas.style, {
      width: '100%',
      height: '100%',
      display: 'block',
    });

    this.overlayDiv.appendChild(this.overlayCanvas);
    container.appendChild(this.overlayDiv);

    // Physical canvas size
    const dpr = window.devicePixelRatio;
    this.overlayCanvas.width = container.clientWidth * dpr;
    this.overlayCanvas.height = container.clientHeight * dpr;

    // Resize observer
    this.resizeObserver = new ResizeObserver(() => {
      if (!this.overlayCanvas || !this.map) return;
      const c = this.map.getContainer();
      const d = window.devicePixelRatio;
      this.overlayCanvas.width = c.clientWidth * d;
      this.overlayCanvas.height = c.clientHeight * d;
      this.gpu?.resize(c.clientWidth, c.clientHeight);
    });
    this.resizeObserver.observe(container);

    // Init WebGPU async
    this.gpu = new SnowGPU();
    void this.gpu.init(this.overlayCanvas).then((ok) => {
      if (!ok) return;
      // Apply initial options after init
      this.gpu!.setDensity(this._density);
      this.gpu!.setOpacity(this._opacity);
      this.gpu!.setFog(this._fog);
      this.gpu!.setFogOpacity(this._fogOpacity);
      this.gpu!.setAltitudeScale(this._altitude);
      this.map?.triggerRepaint();
    });
  }

  render(
    _gl: WebGL2RenderingContext | WebGLRenderingContext,
    args: CustomRenderMethodInput,
  ): void {
    if (!this.map) return;
    if (!this.gpu?.ready) {
      // The device takes a moment to come up. Keep asking for frames meanwhile:
      // MapLibre stops drawing when nothing moves, so a layer that waits for the
      // next unrelated repaint can stay blank over a map that is perfectly still.
      this.map.triggerRepaint();
      return;
    }
    const now = performance.now();
    const dt = this._lastFrameTime > 0 ? (now - this._lastFrameTime) / 1000 : 0;
    this._lastFrameTime = now;

    const container = this.map.getContainer();
    const cssW = container.clientWidth;
    const cssH = container.clientHeight;
    const zoom = this.map.getZoom();
    // Pixels per mercator unit at this zoom, and the ground the canvas shows.
    const mercPerPixel = 1 / (512 * Math.pow(2, zoom));

    this.gpu.updateView(
      visibleVolume(this.map, cssW, cssH, mercPerPixel),
      zoom,
      { width: cssW * mercPerPixel, height: cssH * mercPerPixel },
    );
    this.gpu.updateFlakeRadiusPx(this._flakeSize);
    const azimuth = (this._direction[0] * Math.PI) / 180;
    const speed = this._direction[1];
    this.gpu.advance(
      // A tab that was hidden for a minute must not teleport the weather.
      Math.min(dt, 0.1),
      [Math.sin(azimuth) * speed, Math.cos(azimuth) * speed],
      this._intensity,
      mercPerPixel,
    );
    this.gpu.runInit();
    this.gpu.frame(
      new Float32Array(args.defaultProjectionData.mainMatrix),
      cssW,
      cssH,
    );
    this.map.triggerRepaint();
  }

  onRemove(
    _map: MaplibreMap,
    _gl: WebGL2RenderingContext | WebGLRenderingContext,
  ): void {
    this.resizeObserver?.disconnect();
    this.gpu?.dispose();

    if (this.overlayDiv?.parentElement) {
      this.overlayDiv.parentElement.removeChild(this.overlayDiv);
    }

    this.map = null;
    this.overlayDiv = null;
    this.overlayCanvas = null;
    this.gpu = null;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  setDensity(density: number): void {
    this._density = density;
    this.gpu?.setDensity(density);
  }

  setIntensity(intensity: number): void {
    this._intensity = Math.max(0, Math.min(1, intensity));
  }

  setFlakeSize(size: number): void {
    this._flakeSize = size;
    this.gpu?.updateFlakeRadiusPx(size);
  }

  setOpacity(opacity: number): void {
    this._opacity = opacity;
    this.gpu?.setOpacity(opacity);
  }

  setDirection(direction: [number, number]): void {
    this._direction = direction;
  }

  setFog(enabled: boolean): void {
    this._fog = enabled;
    this.gpu?.setFog(enabled);
  }

  setFogOpacity(opacity: number): void {
    this._fogOpacity = opacity;
    this.gpu?.setFogOpacity(opacity);
  }

  setAltitude(altitude: number): void {
    this._altitude = Math.max(0, Math.min(1, altitude));
    this.gpu?.setAltitudeScale(this._altitude);
  }
}

export { MaplibreSnowLayer };
