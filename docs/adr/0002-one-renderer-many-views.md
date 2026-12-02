# One renderer per DIVE instance, many views

Every `DIVEView` used to own a `DIVERenderer`, and the renderer was forced to WebGL (`forceWebGL: true`, left over from debugging). A second view therefore meant a second context with its own copy of every geometry and texture. We want several views of one scene: a clean orientation display without scissor tricks in the main canvas, and camera previews, where a camera entity of the state renders into its own canvas.

We decided:

- **One `DIVERenderer` per DIVE instance.** It owns the device or context. Views own no renderer.
- **A view is an element plus a camera, optionally with its own scene.** `view.element` is a stable wrapper `<div>` (`overflow: hidden`) that DIVE owns and the caller places. The canvas inside is an implementation detail, because only after the asynchronous `renderer.init()` is it known which backend runs and which kind of canvas is needed.
- **One render ticker for all views.** The image based light bake and the shadow map run once per frame, not once per view.
- **A `backend` setting**, `'auto' | 'webgpu' | 'webgl'`, default `'auto'`.
- **The output differs by backend**, behind the same view API (see below).

## Output per backend

|                      | WebGPU                          | WebGL                                         |
| -------------------- | ------------------------------- | --------------------------------------------- |
| Strategy             | one `CanvasTarget` per view     | host canvas + tiles + `drawImage`             |
| Resources hang on    | the device, no canvas           | one host canvas that DIVE owns                |
| Removing a view      | `CanvasTarget.dispose()`        | copied view: drop its 2D canvas; host: move   |
| Order within a frame | any                             | fixed, see below                              |

**WebGPU.** The renderer is created on a canvas of its own that is never attached and never gets a context. Each view has a canvas with a `CanvasTarget`. Never `drawImage` from a WebGPU canvas: in Safari and Firefox that is a synchronous readback.

**WebGL.** The context lives on one host canvas, which sits in the wrapper of the main view and shows it directly. Every other view has a 2D canvas and gets its image copied from a tile of the host canvas. The order within a frame is fixed:

1. Render all secondary views into tiles of the host canvas.
2. Copy all tiles into their 2D canvases back to back, with no render in between.
3. Render the main view into its area. It is never copied.

The order exists for Safari: on macOS a render between two copies costs 9-39 ms of main thread, while batched the second copy costs 0 ms. On iOS the main thread does not show it (1-3 ms either way), but the whole frame is 8-12 ms shorter with batched copies at 3024 x 1964. Chrome and Firefox on desktop do not care.

Rules for the host canvas:

- **The host is the main view.** While that cannot be drawn or is gone, the oldest view that can be drawn takes the host canvas.
- **Tiles may lie in an overhang.** When the secondary views do not fit into the main view, the drawing buffer becomes larger than the view and the wrapper clips the rest.
- **The host is never hidden and never neutral.** It has to be in the document and belong to a visible view. This holds on iOS as well: at 1920 x 1080 a hidden host is cheap there, at 3024 x 1964 every way of hiding it blocks for 26-33 ms (p95) and costs about a fifth of the frame rate.
- **The context runs with `alpha: true`.** A copied view clears its tile and its 2D canvas before copying.

## Moving the host instead of the context

When the host view is removed or hidden, DIVE moves the host canvas element into the wrapper of another visible view, whose 2D canvas goes away. The context stays on the same canvas object, so nothing is uploaded again; only the drawing buffer is resized. With no view left, the canvas stays detached and the context stays alive.

If someone removes the host view's wrapper from the document, the context survives, but Safari then copies at 54 ms per frame. DIVE has to notice and move the host into a view that is attached.

## Context loss

three does not draw again by itself after `webglcontextrestored` in any of the three desktop browsers. On iOS it did, but DIVE cannot rely on that. On `webglcontextlost` DIVE discards the renderer and builds a new one on a new host canvas. The views and their elements stay. Measured: 454-495 ms for 370 MB of resources on desktop, 450 ms for 225 MB on an iPhone.

## Shadows

The shadow map is rendered once per frame:

1. `shadow.camera.layers.mask` is set to `PRODUCT_LAYER_MASK` on every light.
2. `shadow.autoUpdate = false`.
3. `shadow.needsUpdate = true` once per frame, before the first view.

The light components do this themselves: the mask and `autoUpdate` when they are built, `needsUpdate` in their `tick`, which the scene runs before the renderer draws.

Without a mask of its own, three gives the shadow camera the mask of whichever camera renders first, so the result depends on the order of the views and the main view can lose a shadow. With the fixed mask every view shows the shadows of all product objects, including ones it does not show itself.

## API (breaking)

```ts
const dive = new DIVE({ backend: 'auto' });
parent.append(dive.mainView.element);

const preview = dive.createView({ camera: cameraComponent }); // optional: scene, transparent, resolution
sidebar.append(preview.element);
preview.resolution = { width: 320, height: 180 };
preview.dispose();
```

- Removed: `settings.canvas`, `dive.canvas`, `view.canvas`, `view.renderer`, `view.setCanvas()`, `DIVERenderer.activeCamera`, `DIVERenderer.setCanvas()`, `_keepCanvasUsable`, `DIVECanvasLifecycleManager`. The renderer is `dive.renderer`. Instead of `setCanvas()` a caller moves `view.element` in the DOM.
- **A resolution per view.** `view.resolution` is `{ width, height }` in pixels or `null` (default), which means as many pixels as the element has on the screen (`window.devicePixelRatio`). The image is scaled to the element; the camera keeps the aspect of the element. There is no pixel ratio setting. In both backends three runs at a pixel ratio of 1 and gets sizes in pixels: under WebGPU the view's `CanvasTarget`, under WebGL the tiles, copies and viewports of the host canvas, which is scaled by CSS so that the host view's frame covers its element.
- **The main view cannot be chosen.** `dive.mainView` is the view DIVE creates itself, and once it is disposed no view inherits the role: an overlay such as the orientation display would otherwise become the main view. A setter was built and removed again: a caller who wants another view in a place moves `view.element`, and nothing else depended on the choice.
- `PointerInput` and `Toolbox` listen on `view.element`, not on the canvas.
- State, QuickView and MediaCreator read renderer, element and camera through `dive`.
- **Orientation display:** a transparent view with its own scene and orthographic camera. Its axes and camera leave the DIVE scene, and the viewport, `autoClear` and background switching goes away. With `displayAxes: true` DIVE puts its element as an overlay into the main view's wrapper.
- **Views from the state:** the action `CREATE_VIEW { camera, layer?, transparent?, resolution? }` is `dive.createView` for a camera entity and returns the view. The entity gets a camera component for as long as the view lives; `view.dispose()` removes both, and so does deleting the entity. `layer` picks the live layers (default) or the editor layers.

## Considered Options

- **One context per view.** Rejected: every resource is uploaded once per view.
- **Moving the context to another canvas when the host view goes away.** Rejected: that is a full rebuild, 454-495 ms for 370 MB, growing with the scene. Moving the canvas element costs 0 ms.
- **A neutral host on an `OffscreenCanvas` or a detached canvas, every view copied.** Rejected: it blocks the main thread in Safari and partly in Firefox (18-165 ms per frame).
- **A host in the document but hidden** (covered, `opacity: 0`, `visibility: hidden`, `display: none`, off screen, clipped). Rejected: none of the eight ways was cheap in Safari on macOS once the main view is copied (18-62 ms per frame), and on iOS they block for 26-33 ms (p95) at 3024 x 1964.
- **The largest view is the host, swapping roles on resize.** Dropped in favour of the overhang, which needs no swap and no hysteresis.
- **WebGPU only.** Rejected: not every device supports it.
- **A shadow map per camera** (three's default). Rejected: in Safari the second shadow render is about three quarters of what a second view costs (2.3-3.5 ms), in Firefox just under half (4.3-5.4 ms).

## Consequences

- A second view costs no second upload on either backend.
- Under WebGL in Safari the first copy after the host moved costs 9-25 ms once. Role changes are rare, so this is accepted.
- A view cannot hide the shadow of a product object it hides. Both camera masks show the product layer today, so this only matters if a view is to hide products later.
- A larger overhang makes every copy in Safari slightly more expensive, since the copy time follows the size of the source canvas, and it is bounded by the device's maximum canvas size.
- Callers no longer hand DIVE a canvas. Existing integrations have to place `view.element` instead.

## Not measured yet

The numbers come from the benchmark in `MEASURE.md` and from spikes on macOS in Chrome 158, Safari 27 and Firefox 160, three 0.187.0. The spikes were repeated on an iPhone (WebKit 26.6 in Safari, Brave, Firefox and Chrome, which behave alike): moving the host, the overhang, the shadow rules and every WebGPU step work there as on desktop, on both backends. Open:

- Device pixel ratio 2; everything ran at 1.
- More than two secondary views; that a third and fourth batched copy also cost 0 ms in Safari is an assumption.
- An overhang wider than 320 px.
- Point light shadows; the shadow spike used one directional light.
- Device loss under WebGPU.
- Memory limits on phones. The spike page was killed by iOS at a 5120 x 2880 drawing buffer and when it built many renderers in a row; what a DIVE scene with several views may use there is unknown.
- WebXR, which is postponed and not in use. three's XR manager does not run on the WebGPU backend, so `DIVEWebXR.Launch` rejects unless the backend is WebGL.
