/// <reference path="../globals.d.ts" />
/**
 * A bare map for the browser tests: a black background layer, no controls, no
 * basemap. Every light pixel on the canvas is then a snowflake, which is what
 * the tests measure.
 *
 * The view comes from the query string so one page serves every case:
 * `?zoom=9&pitch=55&bearing=-17&projection=globe&density=0.5`.
 *
 * `?style=dark` swaps the black background for a real basemap and drops a marker
 * on a fixed place, which is what the strips use: the flakes then have ground
 * under them to be seen against.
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

const black = {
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

/** A real basemap, the same one the demo site draws under the snow. */
const dark = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

const map = new maplibregl.Map({
  container: 'map',
  style: params.get('style') === 'dark' ? dark : black,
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

// `defaults=1` is the library's own look, nothing overridden: the density and
// band measurements are compared against 0.0.12 that way.
const layer =
  params.get('defaults') === '1'
    ? new MaplibreSnowLayer()
    : new MaplibreSnowLayer({
        density: number('density', 0.5),
        intensity: number('intensity', 0.5),
        flakeSize: number('flakeSize', 4),
        opacity: 1,
        direction: [number('azimuth', 0), number('speed', 50)],
        fog: false,
        ...(params.get('altitude') === null
          ? {}
          : { altitude: number('altitude', 1) }),
      });

/** Pin a dot to a place on the ground, on every move. */
function magicallyAttachPin(pin: HTMLDivElement): void {
  const place: [number, number] = [-73.9855, 40.758];
  map.getContainer().appendChild(pin);
  const placePin = () => {
    const at = map.project(place);
    pin.style.transform = `translate(${at.x}px, ${at.y}px)`;
  };
  map.on('move', placePin);
  map.on('render', placePin);
  map.once('idle', placePin);
  placePin();
}

map.on('load', () => {
  map.addLayer(layer);
  if (params.get('style') === 'dark') {
    // A fixed place on the ground, so the strips show whether the flakes and the
    // ground move together. Placed from the map's own projection, so it is pinned
    // to the world and not to the glass.
    const pin = document.createElement('div');
    Object.assign(pin.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: '16px',
      height: '16px',
      marginLeft: '-8px',
      marginTop: '-8px',
      borderRadius: '50%',
      background: '#ff5c5c',
      boxShadow: '0 0 0 3px rgba(255, 92, 92, 0.4)',
      pointerEvents: 'none',
      zIndex: '20',
    });
    magicallyAttachPin(pin);
  }
});

Object.assign(window, { __snow: { map, layer } });
