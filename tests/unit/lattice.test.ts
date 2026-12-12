import { describe, expect, it } from 'vite-plus/test';
import { folded, growBox, octavesFor } from '../../src/lattice';
import type { SnowVolume } from '../../src/volume';

describe('folded', () => {
  it('leaves a value that is already inside the box alone', () => {
    expect(folded(0.5, 1, 0.2)).toBeCloseTo(0.5, 12);
    expect(folded(0.4, 0.5, 0.4)).toBeCloseTo(0.4, 12);
  });

  it('lifts a value below the box by one period', () => {
    // 0.2 is 0.1 under 0.3, so it comes back at the far edge: 0.3 + 0.9 = 1.2.
    expect(folded(0.2, 1, 0.3)).toBeCloseTo(1.2, 12);
    expect(folded(-0.1, 1, 0)).toBeCloseTo(0.9, 12);
  });

  it('snaps a value exactly one period away back to the low edge', () => {
    expect(folded(0.9, 0.4, 0.5)).toBeCloseTo(0.5, 12);
    expect(folded(1.0, 0.25, 0.5)).toBeCloseTo(0.5, 12);
  });

  it('holds a world position still while the box moves, and steps it by a period at the edge', () => {
    // The pan invariance the layer depends on: three boxes, the same world point.
    expect(folded(1.0, 2, 0.2)).toBeCloseTo(1.0, 12);
    expect(folded(1.0, 2, 0.6)).toBeCloseTo(1.0, 12);
    // Once the box has moved past the point it comes back one period away: 3.0,
    // which is 2 further along, i.e. the same lattice point, not a new one.
    expect(folded(1.0, 2, 1.5)).toBeCloseTo(3.0, 12);
  });
});

describe('growBox', () => {
  it('grows the footprint about its centre by the cover margin', () => {
    const grown = growBox(
      { minX: 0.4, minY: 0.4, maxX: 0.6, maxY: 0.6, altSpan: 0.01 },
      1.15,
    );
    // Half of 0.2 is 0.1, times 1.15 is 0.115 either side of 0.5.
    expect(grown.minX).toBeCloseTo(0.385, 12);
    expect(grown.maxX).toBeCloseTo(0.615, 12);
    expect(grown.minY).toBeCloseTo(0.385, 12);
    expect(grown.maxY).toBeCloseTo(0.615, 12);
    expect(grown.altSpan).toBeCloseTo(0.01, 12);
  });

  it('never asks for more than the world', () => {
    const grown = growBox(
      { minX: 0, minY: 0, maxX: 1, maxY: 1, altSpan: 0 },
      1.15,
    );
    expect(grown.minX).toBeCloseTo(0, 12);
    expect(grown.maxX).toBeCloseTo(1, 12);
    expect(grown.minY).toBeCloseTo(0, 12);
    expect(grown.maxY).toBeCloseTo(1, 12);
  });
});

describe('octavesFor', () => {
  /** A footprint whose side halves with the zoom, as the real one does. */
  const footprintAt = (side: number): SnowVolume => ({
    minX: 0.4,
    minY: 0.4,
    maxX: 0.4 + side,
    maxY: 0.4 + side,
    altSpan: 0,
  });
  /** At pitch 0 the screen shows a square of ground; the footprint is that square. */
  const screenFor = (side: number): { width: number; height: number } => ({
    width: side,
    height: side,
  });

  it('pins the period to the octave, not to the fractional zoom', () => {
    // 2.4 viewport widths: the side at zoom 13 is 8e-4, so the period is 1.92e-3.
    const at13 = octavesFor(13, footprintAt(8e-4), screenFor(8e-4));
    expect(at13.lower.period).toBeCloseTo(1.92e-3, 12);

    // Half a level in, the footprint has halved in area (side / √2) and the
    // 2^fraction puts the period back where it was.
    const at1325 = octavesFor(
      13.25,
      footprintAt(8e-4 / 2 ** 0.25),
      screenFor(8e-4 / 2 ** 0.25),
    );
    expect(at1325.lower.period).toBeCloseTo(1.92e-3, 12);

    const at1399 = octavesFor(
      13.99,
      footprintAt(8e-4 / 2 ** 0.99),
      screenFor(8e-4 / 2 ** 0.99),
    );
    expect(at1399.lower.period).toBeCloseTo(1.92e-3, 12);
  });

  it('halves the period at the next whole level', () => {
    // At zoom 14 the identical footprint is half the side of zoom 13's.
    const at14 = octavesFor(14, footprintAt(4e-4), screenFor(4e-4));
    expect(at14.lower.period).toBeCloseTo(9.6e-4, 12);
  });

  it('splits the cloud by the fractional zoom', () => {
    expect(
      octavesFor(13, footprintAt(8e-4), screenFor(8e-4)).lower.weight,
    ).toBeCloseTo(1, 12);
    expect(
      octavesFor(13, footprintAt(8e-4), screenFor(8e-4)).upper.weight,
    ).toBeCloseTo(0, 12);

    const quarter = octavesFor(
      13.25,
      footprintAt(8e-4 / 2 ** 0.25),
      screenFor(8e-4 / 2 ** 0.25),
    );
    // The weights carry the inverse of the density: the upper octave is four times
    // as dense, so at a quarter it is drawn at a quarter of a quarter.
    const scaleSquared = 2 ** 0.5;
    expect(quarter.lower.weight).toBeCloseTo(0.75 * scaleSquared, 12);
    expect(quarter.upper.weight).toBeCloseTo((0.25 * scaleSquared) / 4, 12);
    expect(quarter.upper.index).toBe(14);
    // The upper octave is twice as dense: half the period, half the fall height.
    expect(quarter.upper.period).toBeCloseTo(quarter.lower.period / 2, 12);
    expect(quarter.upper.altSpan).toBeCloseTo(quarter.lower.altSpan / 2, 12);
  });

  it('widens the period to the ground a pitched screen shows', () => {
    // Pitch 55: the screen is one square of ground, the footprint three.
    const pitched = octavesFor(
      13,
      {
        minX: 0.4,
        minY: 0.4,
        maxX: 0.4 + 2.4e-3,
        maxY: 0.4 + 2.4e-3,
        altSpan: 0,
      },
      { width: 8e-4, height: 8e-4 },
    );
    // The footprint wins, and it must reach the box the cloud is drawn in (1.15),
    // because a narrower lattice leaves the far edge of a pitched view bare.
    expect(pitched.lower.period).toBeCloseTo(1.15 * 2.4e-3, 12);
    // The fall height stays a screen measure, so the cloud does not lift off.
    expect(pitched.lower.altSpan).toBeCloseTo(2.4 * 8e-4 * 0.25, 12);
  });

  it('keeps the fall height a quarter of the period', () => {
    const octave = octavesFor(13, footprintAt(8e-4), screenFor(8e-4)).lower;
    expect(octave.altSpan).toBeCloseTo(1.92e-3 * 0.25, 12);
  });

  it('will not let a period exceed half the world', () => {
    // The whole world on screen at zoom 2: 2.4 periods would wrap inside the view.
    const whole = octavesFor(
      2,
      { minX: 0, minY: 0, maxX: 1, maxY: 1, altSpan: 0 },
      { width: 1, height: 1 },
    );
    expect(whole.lower.period).toBeCloseTo(0.5, 12);
    expect(whole.upper.period).toBeCloseTo(0.25, 12);
  });

  it('keeps a placed flake inside the box it is folded into', () => {
    const { lower } = octavesFor(
      13.4,
      footprintAt(8e-4 / 2 ** 0.4),
      screenFor(8e-4 / 2 ** 0.4),
    );
    const box = growBox(footprintAt(8e-4 / 2 ** 0.4));
    for (const seed of [0, 0.1, 0.5, 0.999, 1]) {
      const x = folded(0.37 + seed * lower.period, lower.period, box.minX);
      expect(x).toBeGreaterThanOrEqual(box.minX - 1e-12);
      expect(x).toBeLessThan(box.minX + lower.period + 1e-12);
    }
  });
});
