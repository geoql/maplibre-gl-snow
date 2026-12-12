/** The fixture page exposes the map and the layer to the tests. */
declare global {
  interface Window {
    __snow: {
      map: import('maplibre-gl').Map;
      layer: import('../src/index').MaplibreSnowLayer;
    };
  }
}

export {};
