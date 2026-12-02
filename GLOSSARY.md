# DIVE

A 3D engine for showing and editing products in the browser.

## Language

### Surroundings

**Image based light**:
The light a scene gets from an equirectangular image around it. There is at most one per scene.
_Avoid_: Environment, environment map, HDR

**Background**:
What is shown behind the scene's content where nothing else is drawn: nothing (transparent), a colour, or an image at infinity.
_Avoid_: Environment, skybox, backdrop

**Dome**:
Geometry that carries an image and has a flat floor at its node's origin, so that a product can stand on the ground of the image.
_Avoid_: Ground projection (as a setting), grounded skybox

### Rendering

**View**:
One look into a scene: an element the caller places, and a camera. All views of a DIVE instance are drawn by one renderer.
_Avoid_: Viewport, canvas, window

**Main view**:
The view a DIVE instance creates itself. Plugins put input and overlays such as the orientation display there. It cannot be chosen, and once it is disposed no other view inherits the role.
_Avoid_: Primary canvas, default view

**Host canvas**:
Under WebGL, the one canvas that holds the context. It shows the main view directly; every other view is a copy of a tile of it.
_Avoid_: Main canvas, shared canvas, offscreen canvas

**Overhang**:
The part of the host canvas beyond the main view, where tiles lie that do not fit into it. The view's element clips it away.
_Avoid_: Overflow, padding

**Resolution**:
The number of pixels a view draws, scaled to its element. Without one a view draws as many pixels as its element has on the screen.
_Avoid_: Pixel ratio, DPR, quality

### Resources

**Resource prototype**:
The loaded data that exists once per URL; resources are drawn from it. Once the last resource drawn from it is given back, its cache keeps it for a later draw or frees it. Relative and absolute forms of one URL share one.
_Avoid_: Asset, source, cache entry

**Resource**:
What one DIVE object holds of a resource prototype, requested by URL: the loaded data itself where it can be shared (an image), or a copy of its own where it cannot. The same URL used in several places is loaded once; each user holds its own resource.
_Avoid_: Asset, slot, handle

"Asset" stays the word for files (`AssetLoader`, `AssetExporter`).
