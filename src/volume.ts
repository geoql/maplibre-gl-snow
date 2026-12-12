/**
 * Where a cloud of flakes lives, and how it moves when the view does.
 *
 * A particle is a point in mercator space: `x` and `y` in `[0, 1]` across the
 * world square, `z` in `[0, altSpan]` above it. The cloud is a box. The box has
 * to be the view's own footprint, or the flakes are packed into a rectangle that
 * belongs to a view the map no longer shows.
 */

/** The latitude where the mercator square ends. */
export const MAX_LATITUDE = 85.051_129;

/** The box a cloud of flakes is drawn from, in `[0, 1]` mercator units. */
export interface SnowVolume {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  /** How far a flake falls before it is born again, in the same units. */
  readonly altSpan: number;
}

/**
 * The affine map that carries one box onto another:
 * `p' = p * scale + offset`, applied to `x` and `y`, and `z * scaleZ` to the
 * altitude. It is a pure rescale, not a reseed, so a particle keeps its place in
 * the cloud and the change is continuous: no flake jumps, nothing pops.
 */
export interface VolumeFit {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** The part of the map this module needs: enough to convert pixels to places. */
export interface VolumeViewport {
  project(lngLat: [number, number]): { x: number; y: number };
  unproject(point: [number, number]): { lng: number; lat: number };
}

/**
 * The area a cloud always spreads over, in square viewport widths.
 *
 * This is the square the layer used to seed: `1.2 × width` either side of the
 * centre, so `2.4 × width` across. Keeping the area, rather than the box,
 * means the flakes stay as far apart as they were on the view the layer was
 * tuned against, while the box follows whatever the view is now.
 */
const CLOUD_AREA = 2.4 * 2.4;

/** The view's footprint is grown by at least this much on each side. */
const MIN_COVER = 1.05;

/** A pixel this far from where it was projected is not a place on the map. */
const ROUND_TRIP_PX = 2;

/** Longitude to mercator x, in `[0, 1]`. */
export function mercatorX(lng: number): number {
  return (lng + 180) / 360;
}

/** Latitude to mercator y, in `[0, 1]`, clamped at the ends of the square. */
export function mercatorY(lat: number): number {
  const clamped = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  // The ends are a hair outside the square in double precision.
  return Math.max(0, Math.min(1, y));
}

/** A place and its position in the world square. */
export function lngLatToMercator(
  lng: number,
  lat: number,
): { x: number; y: number } {
  return { x: mercatorX(lng), y: mercatorY(lat) };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** How wide the box is, guarded against the degenerate box. */
function widthOf(volume: SnowVolume): number {
  return Math.max(volume.maxX - volume.minX, Number.EPSILON);
}

/** How tall the box is, guarded against the degenerate box. */
function heightOf(volume: SnowVolume): number {
  return Math.max(volume.maxY - volume.minY, Number.EPSILON);
}

/**
 * The map that carries `from` onto `to`.
 *
 * Reading it out: the low corner goes to the low corner, the high corner goes to
 * the high corner, so `from.minX * scaleX + offsetX === to.minX` and the same at
 * the top. Every flake in between keeps its relative place.
 */
export function fitVolume(from: SnowVolume, to: SnowVolume): VolumeFit {
  const scaleX = widthOf(to) / widthOf(from);
  const scaleY = heightOf(to) / heightOf(from);
  const scaleZ =
    (to.altSpan || Number.EPSILON) / (from.altSpan || Number.EPSILON);
  return {
    scaleX,
    scaleY,
    scaleZ,
    offsetX: to.minX - from.minX * scaleX,
    offsetY: to.minY - from.minY * scaleY,
  };
}

/**
 * The places the screen shows, as a box in the world square.
 *
 * `mercPerPixel` is the map's own scale, `1 / (512 · 2^zoom)`; it is what turns
 * the area the flakes should cover back into mercator units.
 */
export function visibleVolume(
  viewport: VolumeViewport,
  width: number,
  height: number,
  mercPerPixel: number,
): SnowVolume {
  const corners: [number, number][] = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
    [width / 2, 0],
    [width / 2, height],
    [0, height / 2],
    [width, height / 2],
  ];

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let placed = 0;

  for (const [x, y] of corners) {
    const place = viewport.unproject([x, y]);
    if (!Number.isFinite(place.lng) || !Number.isFinite(place.lat)) continue;
    // Under globe projection a corner can fall off the planet and come back as
    // a place that is not where the pixel was; a round trip catches that.
    const back = viewport.project([place.lng, place.lat]);
    if (
      !Number.isFinite(back.x) ||
      !Number.isFinite(back.y) ||
      Math.hypot(back.x - x, back.y - y) > ROUND_TRIP_PX
    ) {
      continue;
    }
    const merc = lngLatToMercator(place.lng, place.lat);
    minX = Math.min(minX, merc.x);
    maxX = Math.max(maxX, merc.x);
    minY = Math.min(minY, merc.y);
    maxY = Math.max(maxY, merc.y);
    placed += 1;
  }

  const centre = viewport.unproject([width / 2, height / 2]);
  const centreMerc = lngLatToMercator(centre.lng, centre.lat);

  // Nothing usable on screen: fall back to the view the map reports, so the
  // layer keeps drawing rather than seeding a box of no width.
  if (placed < 3) {
    const halfX = (width / 2) * mercPerPixel;
    const halfY = (height / 2) * mercPerPixel;
    return {
      minX: centreMerc.x - halfX,
      maxX: centreMerc.x + halfX,
      minY: centreMerc.y - halfY,
      maxY: centreMerc.y + halfY,
      altSpan: Math.min(halfX, halfY) * 0.5,
    };
  }

  minX = clamp01(minX);
  maxX = clamp01(maxX);
  minY = clamp01(minY);
  maxY = clamp01(maxY);

  const footX = Math.max(maxX - minX, Number.EPSILON);
  const footY = Math.max(maxY - minY, Number.EPSILON);
  const centreX = (minX + maxX) / 2;
  const centreY = (minY + maxY) / 2;

  // The box keeps the cloud's areal density: the same flakes over the same
  // amount of world, spread over the view instead of a square beside it.
  const targetArea = CLOUD_AREA * (width * mercPerPixel) ** 2;
  const grow = Math.max(MIN_COVER, Math.sqrt(targetArea / (footX * footY)));

  let halfX = (footX / 2) * grow;
  let halfY = (footY / 2) * grow;

  // A box wider than the world is drawn from the whole world: clamping one side
  // alone would push the cloud off centre, so take the middle either way.
  const clampedHalfX = Math.min(halfX, 0.5);
  const clampedHalfY = Math.min(halfY, 0.5);
  halfX = clampedHalfX;
  halfY = clampedHalfY;
  const lowX = Math.max(0, Math.min(1 - 2 * halfX, centreX - halfX));
  const lowY = Math.max(0, Math.min(1 - 2 * halfY, centreY - halfY));

  return {
    minX: lowX,
    maxX: lowX + 2 * halfX,
    minY: lowY,
    maxY: lowY + 2 * halfY,
    altSpan: Math.min(halfX, halfY) * 0.5,
  };
}

/** Whether two boxes are the same, to the bit: the camera has not moved. */
export function sameVolume(a: SnowVolume, b: SnowVolume): boolean {
  return (
    a.minX === b.minX &&
    a.minY === b.minY &&
    a.maxX === b.maxX &&
    a.maxY === b.maxY &&
    a.altSpan === b.altSpan
  );
}
