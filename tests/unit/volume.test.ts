import { describe, expect, it } from 'vite-plus/test';
import {
  fitVolume,
  lngLatToMercator,
  MAX_LATITUDE,
  mercatorX,
  mercatorY,
  sameVolume,
  visibleVolume,
  type SnowVolume,
  type VolumeViewport,
} from '../../src/volume';

/** A box, for the tests that only carry it from one place to another. */
const FROM: SnowVolume = {
  minX: 0.4,
  minY: 0.3,
  maxX: 0.6,
  maxY: 0.7,
  altSpan: 0.01,
};
const TO: SnowVolume = {
  minX: 0.2,
  minY: 0.5,
  maxX: 0.5,
  maxY: 0.9,
  altSpan: 0.04,
};

/**
 * A viewport whose screen is a known window onto the world: 800 × 600 pixels
 * showing mercator x 0.3 … 0.5 and y 0.4 … 0.6, with the usual mercator maths so
 * the numbers can be worked out by hand.
 */
function windowViewport(width = 800, height = 600): VolumeViewport {
  const lowX = 0.3;
  const highX = 0.5;
  const lowY = 0.4;
  const highY = 0.6;
  const toPlace = (x: number, y: number) => {
    const mercX = lowX + (x / width) * (highX - lowX);
    const mercY = highY - (y / height) * (highY - lowY);
    return {
      lng: mercX * 360 - 180,
      lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * mercY))) * 180) / Math.PI,
    };
  };
  return {
    project: ([lng, lat]) => {
      const merc = lngLatToMercator(lng, lat);
      return {
        x: ((merc.x - lowX) / (highX - lowX)) * width,
        y: ((highY - merc.y) / (highY - lowY)) * height,
      };
    },
    unproject: ([x, y]) => toPlace(x, y),
  };
}

describe('mercator', () => {
  it('puts the equator halfway down and the poles at the ends', () => {
    expect(mercatorY(0)).toBeCloseTo(0.5, 12);
    expect(mercatorY(MAX_LATITUDE)).toBeCloseTo(0, 6);
    expect(mercatorY(-MAX_LATITUDE)).toBeCloseTo(1, 6);
    expect(mercatorX(0)).toBeCloseTo(0.5, 12);
    expect(mercatorX(-180)).toBeCloseTo(0, 12);
    expect(mercatorX(180)).toBeCloseTo(1, 12);
  });

  it('clamps a latitude past the end of the square', () => {
    expect(mercatorY(89)).toBe(mercatorY(MAX_LATITUDE));
    expect(lngLatToMercator(0, -90).y).toBe(1);
  });
});

describe('fitVolume', () => {
  it('maps the low corner onto the low corner and the high onto the high', () => {
    const fit = fitVolume(FROM, TO);
    // Worked out from the boxes alone: the x span grows 0.2 → 0.3, so 1.5, and
    // the low corner has to land on 0.2: 0.4 × 1.5 + offset = 0.2, so −0.4.
    expect(fit.scaleX).toBeCloseTo(1.5, 12);
    expect(fit.offsetX).toBeCloseTo(-0.4, 12);
    // The y span is 0.4 either side: no rescale, and 0.3 has to reach 0.5.
    expect(fit.scaleY).toBeCloseTo(1, 12);
    expect(fit.offsetY).toBeCloseTo(0.2, 12);
    // Altitude grows 0.01 → 0.04.
    expect(fit.scaleZ).toBeCloseTo(4, 12);

    expect(FROM.minX * fit.scaleX + fit.offsetX).toBeCloseTo(TO.minX, 12);
    expect(FROM.maxX * fit.scaleX + fit.offsetX).toBeCloseTo(TO.maxX, 12);
    expect(FROM.minY * fit.scaleY + fit.offsetY).toBeCloseTo(TO.minY, 12);
    expect(FROM.maxY * fit.scaleY + fit.offsetY).toBeCloseTo(TO.maxY, 12);
  });

  it('keeps every flake inside the new box', () => {
    const fit = fitVolume(FROM, TO);
    for (let i = 0; i <= 20; i += 1) {
      for (let j = 0; j <= 20; j += 1) {
        const x = FROM.minX + ((FROM.maxX - FROM.minX) * i) / 20;
        const y = FROM.minY + ((FROM.maxY - FROM.minY) * j) / 20;
        const moved = {
          x: x * fit.scaleX + fit.offsetX,
          y: y * fit.scaleY + fit.offsetY,
        };
        expect(moved.x).toBeGreaterThanOrEqual(TO.minX - 1e-12);
        expect(moved.x).toBeLessThanOrEqual(TO.maxX + 1e-12);
        expect(moved.y).toBeGreaterThanOrEqual(TO.minY - 1e-12);
        expect(moved.y).toBeLessThanOrEqual(TO.maxY + 1e-12);
      }
    }
  });

  it('is the identity for a box that has not moved', () => {
    expect(fitVolume(FROM, FROM)).toEqual({
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      offsetX: 0,
      offsetY: 0,
    });
  });
});

describe('visibleVolume', () => {
  it('covers the ground the screen shows, at the area the cloud keeps', () => {
    // A 800 × 600 screen over mercator x 0.3…0.5, y 0.4…0.6, at 2.5e-4
    // mercator units per pixel, which is what a zoom-13 world would give for
    // this window.
    const volume = visibleVolume(windowViewport(), 800, 600, 2.5e-4);

    // The footprint is 0.2 × 0.2 = 0.04. The cloud keeps an area of
    // 5.76 × (800 × 2.5e-4)² = 0.2304, so every side grows by √(0.2304/0.04) = 2.4.
    // Half-sides: 0.1 × 2.4 = 0.24 around the centre (0.4, 0.5).
    expect(volume.minX).toBeCloseTo(0.16, 9);
    expect(volume.maxX).toBeCloseTo(0.64, 9);
    expect(volume.minY).toBeCloseTo(0.26, 9);
    expect(volume.maxY).toBeCloseTo(0.74, 9);
    // Half the smaller half-side, as the altitude the flakes fall through.
    expect(volume.altSpan).toBeCloseTo(0.12, 9);
  });

  it('shrinks with the zoom, keeping the same area in viewports', () => {
    const near = visibleVolume(windowViewport(), 800, 600, 2.5e-4);
    const far = visibleVolume(windowViewport(), 800, 600, 5e-4);
    const area = (v: SnowVolume) => (v.maxX - v.minX) * (v.maxY - v.minY);
    // Four times the mercator units per pixel, four times the area.
    expect(area(far) / area(near)).toBeCloseTo(4, 6);
  });

  it('never asks for more than the world, and keeps the cloud centred', () => {
    const volume = visibleVolume(windowViewport(), 800, 600, 1);
    expect(volume.minX).toBeCloseTo(0, 9);
    expect(volume.maxX).toBeCloseTo(1, 9);
    expect(volume.minY).toBeCloseTo(0, 9);
    expect(volume.maxY).toBeCloseTo(1, 9);
  });

  it('drops a corner that is not where the pixel was', () => {
    const viewport = windowViewport();
    const truth = viewport.unproject([0, 0]);
    const skewed: VolumeViewport = {
      project: (place) => {
        // The top-left corner reports an impossible position; the rest are fine.
        if (place[0] === truth.lng && place[1] === truth.lat) {
          return { x: 5000, y: 5000 };
        }
        return viewport.project(place);
      },
      unproject: (point) => viewport.unproject(point),
    };
    const volume = visibleVolume(skewed, 800, 600, 2.5e-4);
    const clean = visibleVolume(viewport, 800, 600, 2.5e-4);
    // It still covers the view: the other seven samples describe the same ground.
    expect(volume.minX).toBeCloseTo(clean.minX, 9);
    expect(volume.maxY).toBeCloseTo(clean.maxY, 9);
  });

  it('falls back to the reported centre when nothing can be placed', () => {
    const nothing: VolumeViewport = {
      project: () => ({ x: Number.NaN, y: Number.NaN }),
      unproject: ([x, y]) => ({
        lng: (x / 800) * 0.1,
        lat: 0.1 * (y / 600),
      }),
    };
    const volume = visibleVolume(nothing, 800, 600, 2.5e-4);
    expect(volume.maxX - volume.minX).toBeGreaterThan(0);
    expect(volume.maxY - volume.minY).toBeGreaterThan(0);
    expect(volume.altSpan).toBeGreaterThan(0);
  });
});

describe('sameVolume', () => {
  it('tells a still camera from a moved one', () => {
    expect(sameVolume(FROM, { ...FROM })).toBe(true);
    expect(sameVolume(FROM, { ...FROM, maxX: FROM.maxX + 1e-9 })).toBe(false);
  });
});
