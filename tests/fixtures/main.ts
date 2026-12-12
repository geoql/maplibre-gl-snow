/**
 * A bare map for the browser tests: a black background layer, no controls, no
 * basemap. Every light pixel on the canvas is then a snowflake, which is what
 * the tests measure.
 *
 * The view comes from the query string so one page serves every case:
 * `?zoom=9&pitch=55&bearing=-17&projection=globe&density=0.5`.
 */
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { MaplibreSnowLayer } from '../../src/index';

// MapLibre v6 looks for its worker beside its own module; the dev server moves
// the module, so point it at the worker file Vite emits.
maplibregl.setWorkerUrl(maplibreWorkerUrl);

const params = new URLSearchParams(location.search);

function number(key: string, fallback: number): number {
  const raw = params.get(key);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

const style = {
  version: 8,
  sources: {},
  layers: [
    {
      id: 'ground',
      type: 'background',
      paint: { 'background-color': '#000000' },
    },
  ],
} as unknown as maplibregl.StyleSpecification;

const map = new maplibregl.Map({
  container: 'map',
  style,
  center: [-73.98, 40.758],
  zoom: number('zoom', 13),
  pitch: number('pitch', 55),
  bearing: number('bearing', -17),
  interactive: false,
  attributionControl: false,
  ...(params.get('projection') === 'globe'
    ? { projection: { type: 'globe' } as never }
    : {}),
});

const layer = new MaplibreSnowLayer({
  density: number('density', 0.5),
  intensity: number('intensity', 0.5),
  flakeSize: number('flakeSize', 4),
  opacity: 1,
  direction: [number('azimuth', 0), number('speed', 50)],
  fog: false,
});

map.on('load', () => map.addLayer(layer));

Object.assign(window, { __snow: { map, layer } });
