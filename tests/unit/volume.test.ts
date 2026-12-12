import { describe, expect, it } from 'vite-plus/test';
import {
  lngLatToMercator,
  MAX_LATITUDE,
  mercatorX,
  mercatorY,
  visibleVolume,
  type VolumeViewport,
} from '../../src/volume';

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
  return {
    project: ([lng, lat]) => {
      const merc = lngLatToMercator(lng, lat);
      return {
        x: ((merc.x - lowX) / (highX - lowX)) * width,
        y: ((highY - merc.y) / (highY - lowY)) * height,
      };
    },
    unproject: ([x, y]) => {
      const mercX = lowX + (x / width) * (highX - lowX);
      const mercY = highY - (y / height) * (highY - lowY);
      return {
        lng: mercX * 360 - 180,
        lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * mercY))) * 180) / Math.PI,
      };
    },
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

describe('visibleVolume', () => {
  it('is the ground the screen shows, and nothing more', () => {
    // The window is x 0.3…0.5, y 0.4…0.6: the box is exactly that. Growing it is
    // the caller's job, because the period is sized from the true footprint.
    const volume = visibleVolume(windowViewport(), 800, 600, 2.5e-4);
    expect(volume.minX).toBeCloseTo(0.3, 9);
    expect(volume.maxX).toBeCloseTo(0.5, 9);
    expect(volume.minY).toBeCloseTo(0.4, 9);
    expect(volume.maxY).toBeCloseTo(0.6, 9);
    // Half the shorter side, which is the fall height the box used to carry.
    expect(volume.altSpan).toBeCloseTo(0.05, 9);
  });

  it('does not depend on the zoom scale it is given', () => {
    // The corners are unprojected, so the scale only matters to the fallback.
    const near = visibleVolume(windowViewport(), 800, 600, 2.5e-4);
    const far = visibleVolume(windowViewport(), 800, 600, 5e-4);
    expect(far).toEqual(near);
  });

  it('drops a corner that is not where the pixel was', () => {
    const viewport = windowViewport();
    const truth = viewport.unproject([0, 0]);
    const skewed: VolumeViewport = {
      project: (place) => {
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

  it('stays inside the world square', () => {
    const beyond: VolumeViewport = {
      project: () => ({ x: 0, y: 0 }),
      unproject: ([x, y]) => ({ lng: -400 + x, lat: 120 - y }),
    };
    const volume = visibleVolume(beyond, 800, 600, 2.5e-4);
    expect(volume.minX).toBeGreaterThanOrEqual(0);
    expect(volume.maxX).toBeLessThanOrEqual(1);
    expect(volume.minY).toBeGreaterThanOrEqual(0);
    expect(volume.maxY).toBeLessThanOrEqual(1);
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
    // A screenful of ground at 2.5e-4 mercator units per pixel, either side of
    // the centre the map reports.
    expect(volume.maxX - volume.minX).toBeCloseTo(800 * 2.5e-4, 9);
    expect(volume.maxY - volume.minY).toBeCloseTo(600 * 2.5e-4, 9);
  });
});
