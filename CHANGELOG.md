# Changelog

## [5.0.0](https://github.com/shopware/dive/compare/v4.4.1...v5.0.0) (2026-12-16)


### ⚠ BREAKING CHANGES

* line width for MultiLineComponent ([#295](https://github.com/shopware/dive/issues/295))

### 🚀 Features

* line width for MultiLineComponent ([#295](https://github.com/shopware/dive/issues/295)) ([b146e67](https://github.com/shopware/dive/commit/b146e67011bf37faf3b93395d38ac5564cd7cbbd))


### 🧹 Chores

* **deps:** bump brace-expansion from 2.1.2 to 2.1.8 ([#304](https://github.com/shopware/dive/issues/304)) ([0f5e68b](https://github.com/shopware/dive/commit/0f5e68b59c3f172d580665e39b037f55acb1e523))
* **deps:** bump cross-spawn from 7.0.6 to 7.1.2 ([#303](https://github.com/shopware/dive/issues/303)) ([e4e9526](https://github.com/shopware/dive/commit/e4e9526ca00faa263927a6adda901f5fbf31808a))

## [4.4.1](https://github.com/shopware/dive/compare/v4.4.0...v4.4.1) (2026-12-02)


### 🐛 Bug Fixes

* serve @types/three ([e4abd08](https://github.com/shopware/dive/commit/e4abd088e15d847dc2af3dcd56d92d3c6c0d99bd))


### 🧹 Chores

* **deps:** bump the all-npm group across 1 directory with 3 updates ([#298](https://github.com/shopware/dive/issues/298)) ([b7a335f](https://github.com/shopware/dive/commit/b7a335ff9d0a0f6e9c0a24a33e775b2e7c9dd506))
* include chore in release-please. ([#302](https://github.com/shopware/dive/issues/302)) ([e2a457b](https://github.com/shopware/dive/commit/e2a457b25b121e72f9f4fe2a0c956f3379ce0ea4))

## [4.4.0](https://github.com/shopware/dive/compare/v4.3.0...v4.4.0) (2026-11-18)


### 🚀 Features

* add camera visual representation and collider component. ([#284](https://github.com/shopware/dive/issues/284)) ([e4e6c09](https://github.com/shopware/dive/commit/e4e6c095306c66bf145db5b3d47ce5a5a0447d33))
* collider extensions (BVH, convex, capsule, debug view, dropIt and drag through colliders) ([#293](https://github.com/shopware/dive/issues/293)) ([c59e1f0](https://github.com/shopware/dive/commit/c59e1f0bb6ba3da3f1d95dcd4e7f994f28656d1d))
* collider family with box and mesh colliders ([#286](https://github.com/shopware/dive/issues/286)) ([4961d9a](https://github.com/shopware/dive/commit/4961d9a4c48626861e57d3d25cd89682499bff38))
* image component, an image on a fixed plane ([#294](https://github.com/shopware/dive/issues/294)) ([efc411e](https://github.com/shopware/dive/commit/efc411e36b102c6b9fec715b71ef2410a794b505))
* pick through colliders with a collider raycaster ([#288](https://github.com/shopware/dive/issues/288)) ([5552cdc](https://github.com/shopware/dive/commit/5552cdc53f76df543f93f8e6d3b23db543630b5a))
* show the point light as a light bulb sprite ([#289](https://github.com/shopware/dive/issues/289)) ([c826ff1](https://github.com/shopware/dive/commit/c826ff1fb46193b92451c251129690db0d68c615))
* sphere collider for the point light ([#287](https://github.com/shopware/dive/issues/287)) ([10838e0](https://github.com/shopware/dive/commit/10838e09fa6d1071d9b589a06f66819aacc82ab5))


### 🐛 Bug Fixes

* change pixel order on webgpu renderer. ([#280](https://github.com/shopware/dive/issues/280)) ([9a7cc3e](https://github.com/shopware/dive/commit/9a7cc3e58e54ea990d36394e32417e19b62e1ea6))
* check for all supported browsers on iOS instead of only Safari t… ([#292](https://github.com/shopware/dive/issues/292)) ([7cc06a6](https://github.com/shopware/dive/commit/7cc06a6f9aa801e516f078d8e49873a2982a0d15))

## [4.3.0](https://github.com/shopware/dive/compare/v4.2.2...v4.3.0) (2026-10-26)


### 🚀 Features

* dome environment ([#276](https://github.com/shopware/dive/issues/276)) ([1121d87](https://github.com/shopware/dive/commit/1121d879a9b9e02dab23b452776b9d7c9dab4ab8))


### 📚 Documentation

* add agentic issue tracker to dive project. ([#273](https://github.com/shopware/dive/issues/273)) ([1ee681f](https://github.com/shopware/dive/commit/1ee681fd20594806699a83cd634b43e8d814c9fd))

## [4.2.2](https://github.com/shopware/dive/compare/v4.2.1...v4.2.2) (2026-10-15)


### 🐛 Bug Fixes

* reverse azimuthal TiltController movement. ([#270](https://github.com/shopware/dive/issues/270)) ([6d774f9](https://github.com/shopware/dive/commit/6d774f9206a6054ce6eaf9de9890f3e3529361a6))

## [4.2.1](https://github.com/shopware/dive/compare/v4.2.0...v4.2.1) (2026-10-14)


### 🐛 Bug Fixes

* remove touch action from canvas in pointer input. ([#267](https://github.com/shopware/dive/issues/267)) ([a6658dd](https://github.com/shopware/dive/commit/a6658dddfe7e88247c9ef24037a642ac16c663ba))

## [4.2.0](https://github.com/shopware/dive/compare/v4.1.0...v4.2.0) (2026-10-14)


### 🚀 Features

* TiltController and GyroInput ([#263](https://github.com/shopware/dive/issues/263)) ([ec9312b](https://github.com/shopware/dive/commit/ec9312b2b9992ae5f330bb00d5b7d24c9ea4b55b))

## [4.1.0](https://github.com/shopware/dive/compare/v4.0.2...v4.1.0) (2026-10-02)


### 🚀 Features

* change draco loader to gltf version. ([#256](https://github.com/shopware/dive/issues/256)) ([f1b0443](https://github.com/shopware/dive/commit/f1b044381475b8415610922a83652c0f03bf970c))
* change how bytecode is transformed in vite build. ([#258](https://github.com/shopware/dive/issues/258)) ([f140fa5](https://github.com/shopware/dive/commit/f140fa564e84908c14843bea534625065ef1dd4a))
* **components:** add SoftShadowComponent. ([#252](https://github.com/shopware/dive/issues/252)) ([3a7a2f1](https://github.com/shopware/dive/commit/3a7a2f164e956552707664b1cc78d40452bcac99))
* remove choosing specific decoder version and instead let system capabilities decide. ([#257](https://github.com/shopware/dive/issues/257)) ([bec4114](https://github.com/shopware/dive/commit/bec41145be838a224fe088975a11b446002a768c))


### 🐛 Bug Fixes

* **node:** ignore own geometry in dropIt raycast. ([#254](https://github.com/shopware/dive/issues/254)) ([2274912](https://github.com/shopware/dive/commit/22749121140b1283d6a6f6c16ef5dcbac5ecee5b))

## [4.0.2](https://github.com/shopware/dive/compare/v4.0.1...v4.0.2) (2026-09-18)


### 🐛 Bug Fixes

* grid floor jitter ([#246](https://github.com/shopware/dive/issues/246)) ([5247d37](https://github.com/shopware/dive/commit/5247d3789c6130451a46adeeecdc48c1a3ae7cbb))
* **state:** change scene object behaviour with cameras. ([#244](https://github.com/shopware/dive/issues/244)) ([d2b40b0](https://github.com/shopware/dive/commit/d2b40b01a6002fb6676c683e9fd6fa10eb06fde4))

## [4.0.1](https://github.com/shopware/dive/compare/v4.0.0...v4.0.1) (2026-09-16)


### 🐛 Bug Fixes

* correctly focus objects after load. ([#241](https://github.com/shopware/dive/issues/241)) ([c325cb7](https://github.com/shopware/dive/commit/c325cb7909b4f376c2a1485642c2dcaac4d36a11))

## [4.0.0](https://github.com/shopware/dive/compare/v3.1.0...v4.0.0) (2026-09-09)


### ⚠ BREAKING CHANGES

* change aimAt to lookAt to fit threejs standards. ([#237](https://github.com/shopware/dive/issues/237))
* Component system ([#232](https://github.com/shopware/dive/issues/232))
* State plugin refactor ([#227](https://github.com/shopware/dive/issues/227))

### 🚀 Features

* change aimAt to lookAt to fit threejs standards. ([#237](https://github.com/shopware/dive/issues/237)) ([b05dd61](https://github.com/shopware/dive/commit/b05dd61cc9b76f0c03766b431b00d3d6b86ed099))
* Component system ([#232](https://github.com/shopware/dive/issues/232)) ([d5969f5](https://github.com/shopware/dive/commit/d5969f549ecdc8f20cf4b2520e90ae8b1e7c7d93))
* State plugin refactor ([#227](https://github.com/shopware/dive/issues/227)) ([053f333](https://github.com/shopware/dive/commit/053f3332d95f4326370756265688babd0b1280b3))


### 🐛 Bug Fixes

* add animations correctly to exported model. ([#236](https://github.com/shopware/dive/issues/236)) ([2a5b937](https://github.com/shopware/dive/commit/2a5b937e6702f7aa318e9a502e4882f4ea13fe8b))

## [3.1.0](https://github.com/shopware/dive/compare/v3.0.11...v3.1.0) (2026-08-06)


### 🚀 Features

* add context loss protection by limiting active dive instances. ([#213](https://github.com/shopware/dive/issues/213)) ([792f331](https://github.com/shopware/dive/commit/792f33101032a6c8455bb19b5640fbed575fe20c))
* add own SpriteText class. remove three-spritetext dependency. ([#222](https://github.com/shopware/dive/issues/222)) ([245b335](https://github.com/shopware/dive/commit/245b335e06d3959e2c3c7bb8767a59406b01622e))
* add release please setup. ([#212](https://github.com/shopware/dive/issues/212)) ([56ca9dd](https://github.com/shopware/dive/commit/56ca9dd63789ed901cd042b23f014510bf05f92e))
* change naming from "pov" to "camera". ([#220](https://github.com/shopware/dive/issues/220)) ([181b64b](https://github.com/shopware/dive/commit/181b64b3e682a86981c6f2fa1702684e31b74c20))
* QuickView Dive states ([#226](https://github.com/shopware/dive/issues/226)) ([d861a5b](https://github.com/shopware/dive/commit/d861a5b27fe0e7074f06d2cc667186855ac5b77b))


### 🐛 Bug Fixes

* change environment saving in HDR Environment. ([#221](https://github.com/shopware/dive/issues/221)) ([9d6ee19](https://github.com/shopware/dive/commit/9d6ee19f0eed07ae0eccc88f7024313d7608c931))
