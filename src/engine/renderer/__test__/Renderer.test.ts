import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    BasicShadowMap,
    Color,
    LinearToneMapping,
    PCFShadowMap,
    PCFSoftShadowMap,
    PMREMGenerator as PMREMGeneratorOriginal,
    Scene,
    SRGBColorSpace,
    Texture,
    WebGPURenderer as WebGPURendererOriginal,
} from 'three/webgpu';
import { DIVEEnvironment } from '../../environment/Environment.ts';
import { DIVEScene } from '../../scene/Scene.ts';
import { type DIVEView } from '../../view/View.ts';
import { DIVERenderer, DIVERendererDefaultSettings } from '../Renderer.ts';

/** what the browser offers, read by the renderer stand-in when it initializes */
const browser = vi.hoisted(() => ({ webgpu: true }));

const loaders = vi.hoisted(() => {
    /** a texture per load, named after its url */
    const loader = () =>
        vi.fn(async (url: string) => {
            const texture = new (await import('three/webgpu')).Texture();
            texture.name = url;
            vi.spyOn(texture, 'dispose');
            return texture;
        });

    return { hdr: loader(), exr: loader(), texture: loader() };
});

vi.mock('three/examples/jsm/loaders/HDRLoader.js', () => ({
    HDRLoader: vi.fn(function (this: any) {
        this.loadAsync = loaders.hdr;
    }),
}));

vi.mock('three/examples/jsm/loaders/EXRLoader.js', () => ({
    EXRLoader: vi.fn(function (this: any) {
        this.loadAsync = loaders.exr;
    }),
}));

vi.mock('three/webgpu', async (importOriginal) => {
    const actual = await importOriginal<typeof import('three/webgpu')>();

    return {
        ...actual,
        WebGPURenderer: vi.fn(function (this: any, settings: any = {}) {
            this.domElement = settings.canvas;
            this.settings = settings;
            this.xr = { isPresenting: false };
            this.backend = {};
            this.getPixelRatio = vi.fn(() => 1);
            this.setPixelRatio = vi.fn();
            this.setSize = vi.fn();
            this.setViewport = vi.fn();
            this.setScissor = vi.fn();
            this.setScissorTest = vi.fn();
            this.setCanvasTarget = vi.fn();
            this.render = vi.fn();
            this.dispose = vi.fn();

            // falls back to WebGL where WebGPU is missing, as three does
            this.init = vi.fn(async () => {
                this.backend = {
                    isWebGPUBackend: browser.webgpu && !settings.forceWebGL,
                };
            });
            this.shadowMap = { enabled: false, type: 0 };
            this.outputColorSpace = actual.LinearSRGBColorSpace;
            this.toneMapping = actual.NoToneMapping;
            this.toneMappingExposure = 0;
            return this;
        }),
        TextureLoader: vi.fn(function (this: any) {
            this.loadAsync = loaders.texture;
        }),
        PMREMGenerator: vi.fn(function (this: any, renderer: unknown) {
            this.renderer = renderer;
            this.dispose = vi.fn();
            /** a target per bake, telling which renderer made it */
            this.fromCubemap = vi.fn(() => {
                const texture = new actual.Texture();
                texture.userData.renderer = renderer;
                vi.spyOn(texture, 'dispose');
                return { texture, dispose: vi.fn() };
            });
        }),
        CubeRenderTarget: vi.fn(function (this: any) {
            this.texture = new actual.Texture();
            this.dispose = vi.fn();
        }),
        CubeCamera: vi.fn(function (this: any) {
            this.update = vi.fn();
        }),
    };
});

const WebGPURenderer = WebGPURendererOriginal as any;
const PMREMGenerator = PMREMGeneratorOriginal as any;

/** how many bakes happened, across every renderer */
const bakes = (): number =>
    PMREMGenerator.mock.instances.reduce(
        (sum: number, pmrem: any) => sum + pmrem.fromCubemap.mock.calls.length,
        0,
    );

/** the callbacks of every ResizeObserver made */
const observers: (() => void)[] = [];

/** puts the view's element in the document at a size, as a browser reports it */
function layOut(view: DIVEView, width: number, height: number): void {
    document.body.append(view.element);
    Object.defineProperty(view.element, 'clientWidth', {
        configurable: true,
        value: width,
    });
    Object.defineProperty(view.element, 'clientHeight', {
        configurable: true,
        value: height,
    });
    observers.forEach((callback) => callback());
}

const makeCamera = (): any => ({
    camera: { isCamera: true },
    onResize: vi.fn(),
});

/** a scene and an initialized renderer drawing it */
async function setUp(
    settings?: ConstructorParameters<typeof DIVEScene>[0],
): Promise<{ scene: DIVEScene; renderer: DIVERenderer }> {
    const scene = new DIVEScene(settings);
    const renderer = new DIVERenderer(scene);
    await renderer.initAsync();
    return { scene, renderer };
}

describe('DIVERenderer', () => {
    let renderer: DIVERenderer;
    let scene: any;

    /** the three renderer in use right now */
    const three = (): any => renderer.webgpurenderer;

    beforeEach(() => {
        vi.clearAllMocks();
        browser.webgpu = true;
        observers.length = 0;
        vi.stubGlobal(
            'ResizeObserver',
            vi.fn(function (this: any, callback: () => void) {
                this.observe = vi.fn();
                this.disconnect = vi.fn();
                observers.push(callback);
            }),
        );
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            drawImage: vi.fn(),
        } as any);

        scene = new Scene();
        renderer = new DIVERenderer(scene);
    });

    afterEach(() => {
        renderer.dispose();
        document.body.replaceChildren();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    describe('construction', () => {
        it('applies the default settings', () => {
            const instance = three();

            expect(WebGPURenderer).toHaveBeenCalledWith(
                expect.objectContaining({
                    antialias: DIVERendererDefaultSettings.antialias,
                    alpha: DIVERendererDefaultSettings.alpha,
                    powerPreference:
                        DIVERendererDefaultSettings.powerPreference,
                    reversedDepthBuffer:
                        DIVERendererDefaultSettings.reversedDepthBuffer,
                    forceWebGL: false,
                }),
            );
            expect(instance.shadowMap.enabled).toBe(true);
            expect(instance.shadowMap.type).toBe(PCFSoftShadowMap);
            expect(instance.outputColorSpace).toBe(SRGBColorSpace);
            expect(instance.toneMapping).toBe(LinearToneMapping);
        });

        it('applies custom settings', () => {
            const low = new DIVERenderer(scene, {
                antialias: false,
                shadows: false,
                shadowQuality: 'low',
            });
            const medium = new DIVERenderer(scene, { shadowQuality: 'medium' });

            expect(WebGPURenderer).toHaveBeenCalledWith(
                expect.objectContaining({ antialias: false }),
            );
            expect(low.webgpurenderer.shadowMap.enabled).toBe(false);
            expect(low.webgpurenderer.shadowMap.type).toBe(BasicShadowMap);
            expect(medium.webgpurenderer.shadowMap.type).toBe(PCFShadowMap);
            low.dispose();
            medium.dispose();
        });

        it('gives three a canvas of its own and keeps the backend choice to itself', () => {
            const settings = three().settings;

            expect(settings.canvas).toBeInstanceOf(HTMLCanvasElement);
            expect(settings.canvas.isConnected).toBe(false);
            expect(settings).not.toHaveProperty('backend');
        });

        it('forces WebGL only when asked to', () => {
            const webgl = new DIVERenderer(scene, { backend: 'webgl' });

            expect((webgl.webgpurenderer as any).settings.forceWebGL).toBe(
                true,
            );
            webgl.dispose();
        });

        it('exposes the environment facade', () => {
            expect(renderer.environment).toBeInstanceOf(DIVEEnvironment);
        });
    });

    describe('initialization', () => {
        it('knows its backend only once it is initialized', async () => {
            expect(renderer.initialized).toBe(false);
            expect(renderer.backend).toBeNull();

            await renderer.initAsync();

            expect(renderer.initialized).toBe(true);
            expect(renderer.backend).toBe('webgpu');
        });

        it('initializes three once, however often it is asked', async () => {
            await Promise.all([renderer.initAsync(), renderer.initAsync()]);
            await renderer.initAsync();

            expect(three().init).toHaveBeenCalledTimes(1);
        });

        it('falls back to WebGL where WebGPU is missing', async () => {
            browser.webgpu = false;

            await renderer.initAsync();

            expect(renderer.backend).toBe('webgl');
        });

        it('uses WebGL when asked to, even where WebGPU is there', async () => {
            const webgl = new DIVERenderer(scene, { backend: 'webgl' });

            await webgl.initAsync();

            expect(webgl.backend).toBe('webgl');
            webgl.dispose();
        });

        it('fails to start when WebGPU is demanded and missing', async () => {
            browser.webgpu = false;
            const demanding = new DIVERenderer(scene, { backend: 'webgpu' });

            await expect(demanding.initAsync()).rejects.toThrow(
                'WebGPU is not available',
            );
            expect(demanding.initialized).toBe(false);
            demanding.dispose();
        });

        it('stays without output when disposed while three initializes', async () => {
            const init = renderer.initAsync();

            renderer.dispose();
            await init;

            expect(renderer.initialized).toBe(false);
        });

        it('draws nothing before it is initialized', () => {
            layOut(renderer.createView({ camera: makeCamera() }), 800, 600);

            renderer.tick();

            expect(three().render).not.toHaveBeenCalled();
        });
    });

    describe('views', () => {
        it('makes the first view the main one', () => {
            expect(renderer.mainView).toBeNull();

            const first = renderer.createView({ camera: makeCamera() });
            const second = renderer.createView({ camera: makeCamera() });

            expect(renderer.views).toEqual([first, second]);
            expect(renderer.mainView).toBe(first);
        });

        it('has no main view once that is disposed, and no view inherits the role', () => {
            const first = renderer.createView({ camera: makeCamera() });
            const second = renderer.createView({ camera: makeCamera() });

            first.dispose();
            expect(renderer.views).toEqual([second]);
            expect(renderer.mainView).toBeNull();

            renderer.createView({ camera: makeCamera() });
            expect(renderer.mainView).toBeNull();

            second.dispose();
            renderer.removeView(second);
            expect(renderer.views).toHaveLength(1);
        });

        it('gives a view its canvas at once when it is already initialized', async () => {
            await renderer.initAsync();

            const view = renderer.createView({ camera: makeCamera() });

            expect(view.element.querySelector('canvas')).not.toBeNull();
        });

        it('gives views made before its start their canvas when it starts', async () => {
            const view = renderer.createView({ camera: makeCamera() });
            expect(view.element.querySelector('canvas')).toBeNull();

            await renderer.initAsync();

            expect(view.element.querySelector('canvas')).not.toBeNull();
        });
    });

    describe('a frame', () => {
        it('draws every view through its own camera', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            const preview = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();
            layOut(main, 800, 600);
            layOut(preview, 320, 180);
            three().render.mockClear();

            renderer.tick();

            expect(three().render.mock.calls).toEqual([
                [scene, main.cameraComponent.camera],
                [scene, preview.cameraComponent.camera],
            ]);
        });

        it('follows a view that is handed another camera', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();
            layOut(main, 800, 600);
            const other = makeCamera();
            main.cameraComponent = other;
            three().render.mockClear();

            renderer.tick();

            expect(three().render).toHaveBeenCalledWith(scene, other.camera);
        });

        it('leaves out a view that cannot be seen', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            const paused = renderer.createView({ camera: makeCamera() });
            const unsized = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();
            layOut(main, 800, 600);
            layOut(paused, 320, 180);
            paused.pause();
            three().render.mockClear();

            renderer.tick();

            expect(three().render).toHaveBeenCalledTimes(1);
            expect(unsized.isRenderable).toBe(false);
        });

        it('draws a view with a scene of its own from that scene', async () => {
            const own = new Scene();
            const view = renderer.createView({
                camera: makeCamera(),
                scene: own,
            });
            await renderer.initAsync();
            layOut(view, 150, 150);
            three().render.mockClear();

            renderer.tick();

            expect(three().render).toHaveBeenCalledWith(
                own,
                view.cameraComponent.camera,
            );
        });

        it('hides the background from a transparent view only', async () => {
            const background = new Color('red');
            scene.background = background;
            const main = renderer.createView({ camera: makeCamera() });
            const overlay = renderer.createView({
                camera: makeCamera(),
                transparent: true,
            });
            await renderer.initAsync();
            layOut(main, 800, 600);
            layOut(overlay, 150, 150);
            const seen: unknown[] = [];
            three().render.mockReset();
            three().render.mockImplementation(() =>
                seen.push(scene.background),
            );

            renderer.tick();

            expect(seen).toEqual([background, null]);
            expect(scene.background).toBe(background);
        });

        it('draws the frame at once when a view changes its size', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();

            layOut(main, 800, 600);

            expect(three().render).toHaveBeenCalledTimes(1);
            expect(main.cameraComponent.onResize).toHaveBeenCalledWith(
                800,
                600,
            );
        });
    });

    describe('under WebGL', () => {
        beforeEach(() => {
            browser.webgpu = false;
        });

        it('shows the main view through the canvas with the context and copies the others', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            const preview = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();
            layOut(main, 800, 600);
            layOut(preview, 320, 180);

            renderer.tick();

            expect(main.element.firstElementChild).toBe(three().domElement);
            expect(preview.element.firstElementChild).not.toBe(
                three().domElement,
            );
            expect(three().setCanvasTarget).not.toHaveBeenCalled();
        });

        it('moves the canvas with the context when the main view goes', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            const preview = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();
            layOut(main, 800, 600);
            layOut(preview, 320, 180);

            main.dispose();
            renderer.tick();

            expect(preview.element.firstElementChild).toBe(three().domElement);
            expect(WebGPURenderer).toHaveBeenCalledTimes(1);
        });

        it('applies the canvas size again after it was changed behind its back', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();
            layOut(main, 800, 600);
            three().setSize.mockClear();

            renderer.invalidateSize();
            renderer.tick();

            expect(three().setSize).toHaveBeenCalledWith(800, 600, false);
        });

        describe('after a lost context', () => {
            it('builds three anew on a new canvas and keeps the views', async () => {
                const main = renderer.createView({ camera: makeCamera() });
                await renderer.initAsync();
                layOut(main, 800, 600);
                const lost = three();

                lost.domElement.dispatchEvent(new Event('webglcontextlost'));
                await renderer.initAsync();
                renderer.tick();

                expect(three()).not.toBe(lost);
                expect(lost.dispose).toHaveBeenCalled();
                expect(lost.domElement.isConnected).toBe(false);
                expect(renderer.views).toEqual([main]);
                expect(main.element.firstElementChild).toBe(three().domElement);
                expect(three().render).toHaveBeenCalledWith(
                    scene,
                    main.cameraComponent.camera,
                );
            });

            it('reports a rebuild that fails', async () => {
                const error = vi
                    .spyOn(console, 'error')
                    .mockImplementation(() => {});
                await renderer.initAsync();
                const lost = three();
                WebGPURenderer.mockImplementationOnce(function (
                    this: any,
                    settings: any,
                ) {
                    this.domElement = settings.canvas;
                    this.setPixelRatio = vi.fn();
                    this.shadowMap = {};
                    this.dispose = vi.fn();
                    this.init = vi.fn(async () => {
                        throw new Error('no context');
                    });
                });

                lost.domElement.dispatchEvent(new Event('webglcontextlost'));
                await renderer.initAsync().catch(() => {});

                expect(error).toHaveBeenCalledWith(
                    expect.stringContaining('rebuilding'),
                    expect.any(Error),
                );
                expect(renderer.initialized).toBe(false);
            });

            it('ignores a context lost after its own dispose', async () => {
                await renderer.initAsync();
                const canvas = three().domElement;

                renderer.dispose();
                canvas.dispatchEvent(new Event('webglcontextlost'));

                expect(WebGPURenderer).toHaveBeenCalledTimes(1);
            });
        });
    });

    describe('dispose', () => {
        it('disposes its views, its output and three, once', async () => {
            const main = renderer.createView({ camera: makeCamera() });
            await renderer.initAsync();
            layOut(main, 800, 600);

            renderer.dispose();
            renderer.dispose();

            expect(renderer.views).toHaveLength(0);
            expect(main.element.isConnected).toBe(false);
            expect(renderer.initialized).toBe(false);
            expect(three().dispose).toHaveBeenCalledTimes(1);
        });
    });

    describe('image based light', () => {
        beforeEach(() => {
            vi.clearAllMocks();
        });

        it('bakes the default HDR into the scene environment', async () => {
            const { scene, renderer } = await setUp();
            await scene.setImageBasedLight({});

            renderer.tick();

            expect(loaders.hdr).toHaveBeenCalledTimes(1);
            expect(bakes()).toBe(1);
            expect(scene.environment).toBeInstanceOf(Texture);
            expect(scene.environment).toBe(
                PMREMGenerator.mock.instances[0].fromCubemap.mock.results[0]
                    .value.texture,
            );
        });

        it('clears the scene environment for null', async () => {
            const { scene, renderer } = await setUp();
            await scene.setImageBasedLight({});
            renderer.tick();
            const baked = scene.environment!;

            await scene.setImageBasedLight(null);
            renderer.tick();

            expect(scene.environment).toBeNull();
            expect(baked.dispose).toHaveBeenCalled();
        });

        it('bakes nothing for a scene without a light', async () => {
            const { scene, renderer } = await setUp({ imageBasedLight: null });

            renderer.tick();

            expect(scene.environment).toBeNull();
            expect(bakes()).toBe(0);
        });

        it('rotates and dims the light without a rebake', async () => {
            const { scene, renderer } = await setUp();
            await scene.setImageBasedLight({});
            renderer.tick();
            const baked = scene.environment;

            await scene.setImageBasedLight({ rotation: 1.5, intensity: 0.25 });
            renderer.tick();

            expect(bakes()).toBe(1);
            expect(scene.environment).toBe(baked);
            expect(scene.environmentRotation.y).toBe(1.5);
            expect(scene.environmentIntensity).toBe(0.25);
        });

        it('rebakes once for a new image and frees the bake before', async () => {
            const { scene, renderer } = await setUp();
            await scene.setImageBasedLight({});
            renderer.tick();
            const before = scene.environment!;

            await scene.setImageBasedLight({ image: 'studio.hdr' });
            renderer.tick();
            renderer.tick();

            expect(bakes()).toBe(2);
            expect(scene.environment).not.toBe(before);
            expect(before.dispose).toHaveBeenCalled();
        });

        it('bakes once for several changes within one frame', async () => {
            const { scene, renderer } = await setUp();
            await scene.setImageBasedLight({});
            renderer.tick();

            await scene.setImageBasedLight({ image: 'a.hdr' });
            await scene.setImageBasedLight({ image: 'b.hdr', rotation: 2 });
            await scene.setImageBasedLight({ intensity: 3 });
            renderer.tick();

            expect(bakes()).toBe(2);
            expect(scene.environmentRotation.y).toBe(2);
            expect(scene.environmentIntensity).toBe(3);
        });

        it('gets the same texture back and does not rebake when the light comes back to a url still loaded', async () => {
            const { scene, renderer } = await setUp();
            // the background keeps the image loaded, so coming back loads nothing
            await scene.setBackground({ image: 'studio.hdr' });
            await scene.setImageBasedLight({ image: 'studio.hdr' });
            renderer.tick();
            const baked = scene.imageBasedLightTexture!;
            const loads = loaders.hdr.mock.calls.length;
            const bakesBefore = bakes();
            const freed = vi.fn();
            baked.addEventListener('dispose', freed);

            await scene.setImageBasedLight({ image: 'a.hdr' });
            await scene.setImageBasedLight({ image: 'studio.hdr' });
            renderer.tick();

            expect(freed).not.toHaveBeenCalled();
            expect(scene.imageBasedLightTexture).toBe(baked);
            expect(
                loaders.hdr.mock.calls
                    .slice(loads)
                    .filter(([url]) => url === 'studio.hdr'),
            ).toHaveLength(0);
            expect(bakes()).toBe(bakesBefore);
        });

        it('bakes nothing before the renderer is initialized', async () => {
            const scene = new DIVEScene();
            const renderer = new DIVERenderer(scene);
            await scene.setImageBasedLight({});

            renderer.tick();

            expect(bakes()).toBe(0);
            expect(scene.environment).toBeNull();
        });

        it('rebakes on the new renderer after a lost context', async () => {
            browser.webgpu = false;
            const { scene, renderer } = await setUp();
            await scene.setImageBasedLight({});
            renderer.tick();
            const first = renderer.webgpurenderer;
            const before = scene.environment!;

            first.domElement.dispatchEvent(new Event('webglcontextlost'));
            await renderer.initAsync();
            renderer.tick();

            // freed while the renderer that made it was still there
            expect(
                (before.dispose as any).mock.invocationCallOrder[0],
            ).toBeLessThan((first.dispose as any).mock.invocationCallOrder[0]);
            expect(bakes()).toBe(2);
            expect(scene.environment!.userData.renderer).toBe(
                renderer.webgpurenderer,
            );
        });

        it('frees its bake on dispose', async () => {
            const { scene, renderer } = await setUp();
            await scene.setImageBasedLight({});
            renderer.tick();
            const baked = scene.environment!;

            renderer.dispose();

            expect(baked.dispose).toHaveBeenCalled();
            expect(scene.environment).toBeNull();
        });
    });
});
