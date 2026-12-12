# Changelog

## [0.0.15](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.14...v0.0.15) (2026-12-12)


### Bug Fixes

* **layer:** keep 0.0.12's density, and let setDensity move nothing (demo evidence pending) ([40912a0](https://github.com/geoql/maplibre-gl-snow/commit/40912a0e2926f1c53dcc6bd95427b56c78a6cdd5))

## [0.0.14](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.13...v0.0.14) (2026-12-12)


### Bug Fixes

* **layer:** pin the flakes to the world instead of the screen ([453614b](https://github.com/geoql/maplibre-gl-snow/commit/453614babe46807b479f034e5dd43d24ccff16a2))
* **layer:** pin the flakes to the world, not to the screen ([75da949](https://github.com/geoql/maplibre-gl-snow/commit/75da9492b83d8995fdea63545b95895b24a3fe40))


### Miscellaneous

* keep playwright artifacts out of git and the format gate ([5d3a5f9](https://github.com/geoql/maplibre-gl-snow/commit/5d3a5f98768fcc445c7c88756ea17e983481bcaf))
* keep playwright artifacts out of git and the format gate ([bc3a9a1](https://github.com/geoql/maplibre-gl-snow/commit/bc3a9a1d38538b2bed0d4ac06c96f0a181470b59))

## [0.0.13](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.12...v0.0.13) (2026-12-12)


### Bug Fixes

* **particle-layer:** place the cloud for the view it is in ([8edc8ab](https://github.com/geoql/maplibre-gl-snow/commit/8edc8aba1230097e277566eded98111c18d6ed30))
* **particle-layer:** place the cloud for the view it is in ([5ce9915](https://github.com/geoql/maplibre-gl-snow/commit/5ce991561a638abe20af1d59e56c71b81a328170))

## [0.0.12](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.11...v0.0.12) (2026-10-28)


### Documentation

* link live demo and related projects ([#21](https://github.com/geoql/maplibre-gl-snow/issues/21)) ([bdb44bf](https://github.com/geoql/maplibre-gl-snow/commit/bdb44bfd8bc13dbb6f302c58504c4df20bddf674))

## [0.0.11](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.10...v0.0.11) (2026-10-25)


### Features

* **demo:** enable ga4 ([#20](https://github.com/geoql/maplibre-gl-snow/issues/20)) ([4467c9f](https://github.com/geoql/maplibre-gl-snow/commit/4467c9f779aed8e0f029a7fc298046cae252223e))


### Miscellaneous

* move the demo to cloudflare workers, pnpm and latest deps ([#18](https://github.com/geoql/maplibre-gl-snow/issues/18)) ([5007ff8](https://github.com/geoql/maplibre-gl-snow/commit/5007ff866f18b82bbb760ca4c0372fd8554365a2))

## [0.0.10](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.9...v0.0.10) (2026-08-15)


### Bug Fixes

* **example:** use namespace import for maplibre-gl v6 ([a87595d](https://github.com/geoql/maplibre-gl-snow/commit/a87595dd505a8bedcedf389eac8c45906af4c782))


### Miscellaneous

* update commit-msg husky hook ([a772595](https://github.com/geoql/maplibre-gl-snow/commit/a772595c8b0dd58b0c0b0388230c03d245ce9be0))

## [0.0.9](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.8...v0.0.9) (2026-02-28)


### Bug Fixes

* reduce default particle counts — MIN 2k, DEFAULT 8k, MAX 20k ([762e4d2](https://github.com/geoql/maplibre-gl-snow/commit/762e4d259529ff2a4db79e354b49d3369a3373ff))

## [0.0.8](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.7...v0.0.8) (2026-02-27)


### Bug Fixes

* 3D sphere snow — crisp disc mask, Lambertian diffuse, sane spawn area and density ([417ae42](https://github.com/geoql/maplibre-gl-snow/commit/417ae42b19ba3319f9d46294b6c1383740bbf08d))
* **snow:** screen-space billboard \u2014 replace world-space axes with MapLibre matrix projection ([82801dd](https://github.com/geoql/maplibre-gl-snow/commit/82801dd1715a6a1493e650cf297d2537b353e4cc))

## [0.0.7](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.6...v0.0.7) (2026-02-26)


### Features

* billboard snowflakes — screen-aligned quads via camera right/up uniforms ([f3b2243](https://github.com/geoql/maplibre-gl-snow/commit/f3b224377d5acbeeb116784905277e27048868ee))


### Bug Fixes

* add DoubleSide + uv()-based SDF for correct PlaneGeometry rendering ([1475a03](https://github.com/geoql/maplibre-gl-snow/commit/1475a03056ef9fe6ebe0b6587f5f27c67b94cc5a))
* use PlaneGeometry + circle SDF to eliminate altitude-stretch artefacts ([5228a5b](https://github.com/geoql/maplibre-gl-snow/commit/5228a5b68f28d47490b2f9a1c4dbd8dbd5f63bb2))

## [0.0.6](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.5...v0.0.6) (2026-02-26)


### Bug Fixes

* use element(instanceIndex) for per-instance particle positioning ([9fda44c](https://github.com/geoql/maplibre-gl-snow/commit/9fda44c90bec347444102a1c1a143f3f5998b447))

## [0.0.5](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.4...v0.0.5) (2026-02-25)


### Bug Fixes

* add extra-files for JSR publishing ([24d38b7](https://github.com/geoql/maplibre-gl-snow/commit/24d38b721b52838bceb10889440c580818d05306))

## [0.0.4](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.3...v0.0.4) (2026-02-25)


### Features

* initial implementation of @geoql/maplibre-gl-snow ([00b7b76](https://github.com/geoql/maplibre-gl-snow/commit/00b7b766de2036bfd0d87358be63d73061792eee))
* rewrite with correct three/webgpu + TSL compute shader API ([5e2a352](https://github.com/geoql/maplibre-gl-snow/commit/5e2a352f996fcfdc6451cf82b2fa443fab4f175e))


### Bug Fixes

* **example:** add missing three dependency ([05b3015](https://github.com/geoql/maplibre-gl-snow/commit/05b301532c1c579bd14d5feaacd6bf706a760b87))
* jitter and visual issues ([9747b49](https://github.com/geoql/maplibre-gl-snow/commit/9747b49c39e0b022820dd38dcd7866a4ea86fb26))
* render snowflakes as billboarded quads with soft-circle shader ([5fec523](https://github.com/geoql/maplibre-gl-snow/commit/5fec523438068a5d82030ca6763f74985d26ef5d))
* switch to screen-space NDC particles for correct pitch and pan behavior ([664bdea](https://github.com/geoql/maplibre-gl-snow/commit/664bdea0e6a01a274ec887b9637bf64c4a6b0f45))
* **types:** replace bare declare modules with precise typed declarations ([be7c8d4](https://github.com/geoql/maplibre-gl-snow/commit/be7c8d4d91d726bf7d6c0d1b4103d2b46ce5474d))
* use 32-segment spheres for smooth snowflakes ([95d89de](https://github.com/geoql/maplibre-gl-snow/commit/95d89de05feabc451f155331d868785e6c975698))


### Documentation

* add README with usage, options, and architecture overview ([8baf27a](https://github.com/geoql/maplibre-gl-snow/commit/8baf27ae11e44a52e3bc57acf543a17f1f1beaad))


### Miscellaneous

* add jsr.json for JSR publishing ([70fab23](https://github.com/geoql/maplibre-gl-snow/commit/70fab239845949f79930aa830ff729dc9890e74d))
* add type declarations for three/webgpu and three/tsl ([44d18e8](https://github.com/geoql/maplibre-gl-snow/commit/44d18e8c8f8ed06624b87d98d32626e9d1685217))
* **deps:** Bump actions/checkout from 4 to 6 in the actions group ([07b99a8](https://github.com/geoql/maplibre-gl-snow/commit/07b99a8207ffd675bd94e351b4b8d15d422563a3))
* **main:** release 0.0.2 ([#2](https://github.com/geoql/maplibre-gl-snow/issues/2)) ([93c2ad0](https://github.com/geoql/maplibre-gl-snow/commit/93c2ad0483b240e135e6a6e549f0375bd0944313))

## [0.0.3](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.2...v0.0.3) (2026-02-25)


### Bug Fixes

* render snowflakes as billboarded quads with soft-circle shader ([5fec523](https://github.com/geoql/maplibre-gl-snow/commit/5fec523438068a5d82030ca6763f74985d26ef5d))

## [0.0.2](https://github.com/geoql/maplibre-gl-snow/compare/v0.0.1...v0.0.2) (2026-02-24)


### Features

* initial implementation of @geoql/maplibre-gl-snow ([00b7b76](https://github.com/geoql/maplibre-gl-snow/commit/00b7b766de2036bfd0d87358be63d73061792eee))
* rewrite with correct three/webgpu + TSL compute shader API ([5e2a352](https://github.com/geoql/maplibre-gl-snow/commit/5e2a352f996fcfdc6451cf82b2fa443fab4f175e))


### Bug Fixes

* **example:** add missing three dependency ([05b3015](https://github.com/geoql/maplibre-gl-snow/commit/05b301532c1c579bd14d5feaacd6bf706a760b87))
* jitter and visual issues ([9747b49](https://github.com/geoql/maplibre-gl-snow/commit/9747b49c39e0b022820dd38dcd7866a4ea86fb26))
* switch to screen-space NDC particles for correct pitch and pan behavior ([664bdea](https://github.com/geoql/maplibre-gl-snow/commit/664bdea0e6a01a274ec887b9637bf64c4a6b0f45))
* **types:** replace bare declare modules with precise typed declarations ([be7c8d4](https://github.com/geoql/maplibre-gl-snow/commit/be7c8d4d91d726bf7d6c0d1b4103d2b46ce5474d))


### Documentation

* add README with usage, options, and architecture overview ([8baf27a](https://github.com/geoql/maplibre-gl-snow/commit/8baf27ae11e44a52e3bc57acf543a17f1f1beaad))


### Miscellaneous

* add jsr.json for JSR publishing ([70fab23](https://github.com/geoql/maplibre-gl-snow/commit/70fab239845949f79930aa830ff729dc9890e74d))
* add type declarations for three/webgpu and three/tsl ([44d18e8](https://github.com/geoql/maplibre-gl-snow/commit/44d18e8c8f8ed06624b87d98d32626e9d1685217))
* **deps:** Bump actions/checkout from 4 to 6 in the actions group ([07b99a8](https://github.com/geoql/maplibre-gl-snow/commit/07b99a8207ffd675bd94e351b4b8d15d422563a3))
