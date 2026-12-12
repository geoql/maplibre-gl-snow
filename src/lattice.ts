/**
 * A flake is a thing in the world, not a dot on the glass.
 *
 * The cloud is a repeating lattice: every flake has a fixed seed inside one unit
 * cell, the world is tiled with cells of period `period`, and each flake is drawn
 * at the copy of its cell that falls inside the covered box. A pan moves the box
 * and leaves every flake where it was in the world — the copy that leaves one
 * edge is the same lattice point entering the other, and that happens outside the
 * screen because the period is wider than the box. A zoom has no effect at all
 * inside an octave: the projection carries the flakes apart, exactly as it
 * carries the ground apart.
 *
 * The period cannot follow the zoom continuously, or the flakes would slide as it
 * changed. It is pinned to the octave's own integer zoom, and two octaves are
 * drawn across the crossing, cross-faded by the fractional zoom.
 */
import type { SnowVolume } from './volume';

/** One lattice period, and the share of the cloud it carries. */
export interface Octave {
  /** `floor(zoom)` for the lower octave, one more for the upper. */
  readonly index: number;
  /** Lattice period, in mercator world units. */
  readonly period: number;
  /** Height a flake falls through, in the same units. */
  readonly altSpan: number;
  /** Share of the cloud this octave draws, `0..1`. */
  readonly weight: number;
}

/**
 * Periods of the covered box's own side, squared.
 *
 * `2.4` is the density the layer has always had at its opening view: the period
 * is about 2.4 viewport widths, so roughly one flake in six is on screen.
 */
const SPREAD = 2.4;

/** Fall height as a share of the period — the same ratio the box used to keep. */
const ALTITUDE = 0.25;

/** A period wider than half the world would wrap inside the view. */
const MAX_PERIOD = 0.5;

/**
 * How much the covered box is grown before it is used.
 *
 * A flake that leaves the box enters at the opposite edge; that is a visible jump
 * unless both edges are off screen, so the box is wider than the view.
 */
export const COVER_MARGIN = 1.15;

/**
 * `value` folded into `[min, min + period)`.
 *
 * This is the whole trick: the box moves, the value does not, and the result is
 * either the same world position or one period away — which is off screen.
 */
export function folded(value: number, period: number, min: number): number {
  const safe = period > 0 ? period : Number.EPSILON;
  const span = (((value - min) % safe) + safe) % safe;
  return min + span;
}

/** The box the cloud is drawn in: the view's footprint, grown by the margin. */
export function growBox(
  footprint: SnowVolume,
  margin = COVER_MARGIN,
): SnowVolume {
  const centreX = (footprint.minX + footprint.maxX) / 2;
  const centreY = (footprint.minY + footprint.maxY) / 2;
  const halfX = Math.min(0.5, ((footprint.maxX - footprint.minX) / 2) * margin);
  const halfY = Math.min(0.5, ((footprint.maxY - footprint.minY) / 2) * margin);
  const lowX = Math.max(0, Math.min(1 - 2 * halfX, centreX - halfX));
  const lowY = Math.max(0, Math.min(1 - 2 * halfY, centreY - halfY));
  return {
    minX: lowX,
    maxX: lowX + 2 * halfX,
    minY: lowY,
    maxY: lowY + 2 * halfY,
    altSpan: footprint.altSpan,
  };
}

/**
 * The two octaves a zoom draws.
 *
 * The period is a function of the octave's *integer* zoom: the ground shrinks by
 * `2^-fraction` across an octave and `2^fraction` puts it back, so the period does
 * not move while the zoom does, and only halves when the zoom crosses a whole
 * level. The upper octave is twice as dense and is drawn at the fractional
 * weight, which is what makes the crossing invisible.
 *
 * Two things set the period, and the larger wins. `SPREAD` viewport widths is the
 * density the layer has always had. The footprint is the ground the screen shows,
 * which at a pitch is several times the canvas — a period narrower than that would
 * leave the far half of the map bare, because a lattice only reaches one period
 * past the box edge.
 */
export function octavesFor(
  zoom: number,
  footprint: SnowVolume,
  screen: { readonly width: number; readonly height: number },
): { lower: Octave; upper: Octave } {
  const index = Math.floor(zoom);
  const fraction = zoom - index;
  const scale = 2 ** fraction;

  const footWidth = Math.max(footprint.maxX - footprint.minX, Number.EPSILON);
  const footHeight = Math.max(footprint.maxY - footprint.minY, Number.EPSILON);
  // What one screenful of ground measures, as a side: the density at pitch 0.
  const spread =
    SPREAD * Math.sqrt(Math.max(screen.width * screen.height, Number.EPSILON));

  // The period has to reach the *covered* box, not just the footprint, or the far
  // edge of a pitched view (which the box extends past) is bare.
  const period = Math.min(
    MAX_PERIOD,
    Math.max(spread, COVER_MARGIN * Math.max(footWidth, footHeight)) * scale,
  );
  // How high a flake may be is a screen measure, not a footprint one, or a pitched
  // view would lift the whole cloud off the top of the map.
  const altSpan = Math.min(period, spread * scale) * ALTITUDE;

  // The upper octave is four times as dense in a given area, so a plain fade
  // would swell the cloud by 4/3 mid-octave. The weights carry the inverse of
  // that: the leaving octave thickens in alpha as its numbers thin, the entering
  // one stays thin until it has the numbers. The visible count is then flat.
  return {
    lower: {
      index,
      period,
      altSpan,
      weight: (1 - fraction) * scale * scale,
    },
    upper: {
      index: index + 1,
      period: period / 2,
      altSpan: altSpan / 2,
      weight: (fraction * (scale * scale)) / 4,
    },
  };
}
