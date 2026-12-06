import {
    BasicShadowMap,
    LinearToneMapping,
    MathUtils,
    PCFShadowMap,
    PCFSoftShadowMap,
    SRGBColorSpace,
    type Texture,
    WebGPURenderer,
} from 'three/webgpu';
import { type DIVETicker } from '../clock/Clock.ts';
import { DIVEScene } from '../scene/Scene.ts';
import { ImageBasedLightBaker } from './ImageBasedLightBaker.ts';
import { DIVEEnvironment } from '../environment/Environment.ts';
import { DIVEView, type DIVEViewSettings } from '../view/View.ts';
import { type DIVEOutput } from './output/Output.ts';
import { CanvasTargetOutput } from './output/CanvasTargetOutput.ts';
import { HostCanvasOutput } from './output/HostCanvasOutput.ts';

/** `'auto'` takes WebGPU where the browser has it and WebGL elsewhere. */
export type DIVERendererBackend = 'auto' | 'webgpu' | 'webgl';

export type DIVERendererSettings = {
    /**
     * Which graphics API draws. `'webgpu'` fails to start where WebGPU is
     * missing, `'auto'` falls back to WebGL there.
     *
     * @default 'auto'
     */
    backend: DIVERendererBackend;
    /**
     * Whether to enable antialiasing
     *
     * @default true
     */
    antialias: boolean;
    /** Whether to enable alpha channel */
    alpha: boolean;
    /**
     * Power preference for the WebGL context
     *
     * @default 'high-performance'
     */
    powerPreference: 'high-performance' | 'low-power';
    /**
     * Precision of the shader
     *
     * @default 'highp'
     */
    precision: 'highp' | 'mediump' | 'lowp';
    /**
     * Whether to enable stencil buffer
     *
     * @default false
     */
    stencil: boolean;
    /**
     * Whether to enable depth buffer
     *
     * @default true
     */
    depth: boolean;
    /**
     * Whether to use logarithmic depth buffer
     *
     * Off, and {@link reversedDepthBuffer} on in its place: both answer the same
     * question, and only one of them answers it in the projection. A logarithmic
     * buffer has every fragment shader write its own depth, which costs early-z
     * and makes every rasterizer-level depth bias a no-op -- `polygonOffset`
     * included, which is how coplanar surfaces are normally settled.
     *
     * @default false
     */
    logarithmicDepthBuffer: boolean;
    /**
     * Whether to use a reversed depth buffer
     *
     * Floating point depth is near-uniform in its exponent, and a reversed range
     * lines that up with where a perspective divide puts its precision. That is
     * what makes a near plane of a millimeter and a far plane of a kilometer
     * survivable without writing depth per fragment.
     *
     * The WebGL backend needs `EXT_clip_control` for it; three warns and falls
     * back to a plain depth buffer where the extension is missing.
     *
     * @default true
     */
    reversedDepthBuffer: boolean;
    /**
     * Whether to enable shadows
     *
     * @default true
     */
    shadows: boolean;

    /**
     * The quality of the shadows
     *
     * @default 'high'
     */
    shadowQuality: 'high' | 'medium' | 'low';
};

export const DIVERendererDefaultSettings: Required<DIVERendererSettings> = {
    backend: 'auto',
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
    precision: 'highp',
    stencil: false,
    depth: true,
    logarithmicDepthBuffer: false,
    reversedDepthBuffer: true,
    shadows: true,
    shadowQuality: 'high',
};

/**
 * Draws every view of a DIVE instance. It owns the device or context, the
 * views own none, so a second view uploads nothing a second time.
 *
 * How a frame gets onto the canvases differs by backend and is known only
 * after {@link initAsync}, see ADR 0002.
 */
export class DIVERenderer implements DIVETicker {
    public readonly isDIVERenderer: true = true;

    public readonly uuid: string = MathUtils.generateUUID();

    private _webgpurenderer: WebGPURenderer;
    private _environment: DIVEEnvironment;
    private _baker: ImageBasedLightBaker;
    private _output: DIVEOutput | null = null;

    private _views: DIVEView[] = [];
    private _mainView: DIVEView | null = null;
    private _hadMainView: boolean = false;

    /** the light's texture at the last bake, `null` for none */
    private _bakedLightTexture: Texture | null = null;

    private _initPromise: Promise<void> | null = null;
    private _disposed: boolean = false;

    private _settings: DIVERendererSettings;

    constructor(
        private _scene: DIVEScene,
        settings?: Partial<DIVERendererSettings>,
    ) {
        this._settings = {
            ...DIVERendererDefaultSettings,
            ...(settings ?? {}),
        };

        this._webgpurenderer = this._createWebGPURenderer();

        this._baker = new ImageBasedLightBaker(this._webgpurenderer);
        this._environment = new DIVEEnvironment(
            this._webgpurenderer,
            this._scene,
        );
    }

    public get webgpurenderer(): WebGPURenderer {
        return this._webgpurenderer;
    }

    /**
     * @deprecated Use `scene.setImageBasedLight` and `scene.setBackground`.
     */
    public get environment(): DIVEEnvironment {
        return this._environment;
    }

    public get initialized(): boolean {
        return this._output !== null;
    }

    /** The backend in use, `null` until the renderer is initialized. */
    public get backend(): 'webgpu' | 'webgl' | null {
        if (!this._output) return null;

        return this._isWebGPU(this._webgpurenderer) ? 'webgpu' : 'webgl';
    }

    public get views(): readonly DIVEView[] {
        return this._views;
    }

    /**
     * The first view created, `null` before that and once it is disposed. It
     * is where plugins put what belongs to a view when they are told no other.
     */
    public get mainView(): DIVEView | null {
        return this._mainView;
    }

    /**
     * Creates a view of the scene. The first one is the main view.
     *
     * @param settings - The camera, and optionally a scene of its own.
     * @returns The view. Place its `element` in the document.
     */
    public createView(settings: DIVEViewSettings): DIVEView {
        const view = new DIVEView(this, settings);

        this._views.push(view);
        if (this._views.length === 1 && !this._hadMainView) {
            this._mainView = view;
            this._hadMainView = true;
        }
        this._output?.addView(view);

        return view;
    }

    /**
     * Takes a view out. Called by `view.dispose()`.
     *
     * @internal
     */
    public removeView(view: DIVEView): void {
        const index = this._views.indexOf(view);
        if (index === -1) return;

        this._views.splice(index, 1);
        this._output?.removeView(view);

        // nobody inherits the role: plugins were built around this view
        if (this._mainView === view) this._mainView = null;
    }

    /**
     * A view's element changed its size, or the view its resolution. Called
     * by the view.
     *
     * @internal
     */
    public onViewResize(view: DIVEView): void {
        this._output?.resizeView(view);
        this.tick();
    }

    /**
     * Makes the next frame apply every canvas size again, for code that
     * resized the renderer behind DIVE's back.
     *
     * @internal
     */
    public invalidateSize(): void {
        this._output?.invalidate();
    }

    public async initAsync(): Promise<void> {
        this._initPromise ??= this._init();

        await this._initPromise;
    }

    public tick(): void {
        if (!this._output) return;

        this._applyImageBasedLight();
        this._output.render(this._views, this._drawView);
    }

    public dispose(): void {
        if (this._disposed) return;

        this._disposed = true;

        for (const view of [...this._views]) view.dispose();

        this._environment.dispose();
        this._releaseBake();
        this._baker.dispose();
        this._output?.dispose();
        this._output = null;
        this._webgpurenderer.dispose();
    }

    private async _init(): Promise<void> {
        const renderer = this._webgpurenderer;

        await renderer.init();

        // disposed or rebuilt while the device was requested
        if (this._disposed || renderer !== this._webgpurenderer) return;

        if (this._isWebGPU(renderer)) {
            this._output = new CanvasTargetOutput(renderer);
        } else if (this._settings.backend === 'webgpu') {
            throw new Error(
                "DIVERenderer: WebGPU is not available in this browser. Use backend 'auto' to fall back to WebGL.",
            );
        } else {
            this._output = new HostCanvasOutput(renderer);
            renderer.domElement.addEventListener(
                'webglcontextlost',
                this._onContextLost,
            );
        }

        for (const view of this._views) this._output.addView(view);
    }

    /**
     * three does not draw again by itself after a restored context, so the
     * renderer is built anew on a new canvas. The views stay.
     */
    private _onContextLost = (): void => {
        if (this._disposed) return;

        const previous = this._webgpurenderer;
        previous.domElement.removeEventListener(
            'webglcontextlost',
            this._onContextLost,
        );

        // freed while the renderer that made them still listens
        this._releaseBake();
        this._baker.dispose();
        this._output?.dispose();
        this._output = null;

        this._webgpurenderer = this._createWebGPURenderer();
        this._baker = new ImageBasedLightBaker(this._webgpurenderer);
        previous.dispose();

        this._initPromise = this._init();
        this._initPromise.catch((error) => {
            console.error(
                'DIVERenderer: rebuilding after a lost context failed.',
                error,
            );
        });
    };

    private _drawView = (view: DIVEView): void => {
        const scene = view.scene ?? this._scene;
        const camera = view.cameraComponent.camera;

        if (!view.transparent || scene.background === null) {
            this._webgpurenderer.render(scene, camera);
            return;
        }

        const background = scene.background;
        scene.background = null;
        this._webgpurenderer.render(scene, camera);
        scene.background = background;
    };

    /**
     * Puts the scene's image based light on the scene for this frame.
     *
     * Bakes only when the image changed since the last bake, so several
     * changes within one frame cost one bake. Rotation and intensity are
     * evaluated per frame by three and never cost one.
     */
    private _applyImageBasedLight(): void {
        const light = this._scene.imageBasedLight;
        const texture = this._scene.imageBasedLightTexture;

        if (texture !== this._bakedLightTexture) {
            this._bakedLightTexture = texture;
            this._scene.environment = this._baker.bake(texture);
        }

        if (!light) return;
        this._scene.environmentRotation.set(0, light.rotation, 0);
        this._scene.environmentIntensity = light.intensity;
    }

    /** takes the bake off the scene, so the next tick bakes afresh */
    private _releaseBake(): void {
        if (this._baker.owns(this._scene.environment)) {
            this._scene.environment = null;
        }
        this._baker.release();
        this._bakedLightTexture = null;
    }

    private _isWebGPU(renderer: WebGPURenderer): boolean {
        return (
            (renderer.backend as { isWebGPUBackend?: boolean })
                .isWebGPUBackend === true
        );
    }

    /**
     * The renderer gets a canvas of its own that no caller sees. Under WebGPU
     * it never gets a context, under WebGL it becomes the host canvas.
     */
    private _createWebGPURenderer(): WebGPURenderer {
        const { backend, ...settings } = this._settings;
        const renderer = new WebGPURenderer({
            ...settings,
            canvas: document.createElement('canvas'),
            forceWebGL: backend === 'webgl',
        });
        renderer.shadowMap.enabled = this._settings.shadows;
        renderer.shadowMap.type =
            this._settings.shadowQuality === 'high'
                ? PCFSoftShadowMap
                : this._settings.shadowQuality === 'medium'
                  ? PCFShadowMap
                  : BasicShadowMap;

        renderer.outputColorSpace = SRGBColorSpace;
        renderer.toneMapping = LinearToneMapping;
        renderer.toneMappingExposure = 1.0;

        return renderer;
    }
}
