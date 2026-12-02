import { MathUtils, type Scene } from 'three/webgpu';
import { type DIVECameraComponent } from '../../components/camera/CameraComponent.ts';
import { type DIVERenderer } from '../renderer/Renderer.ts';
import { DIVEDeferredPromise } from '../promise/deferred/DeferredPromise.ts';

/** A number of pixels to draw, whatever the size of the element. */
export type DIVEViewResolution = { width: number; height: number };

export type DIVEViewSettings = {
    /** What the view looks through. */
    camera: DIVECameraComponent;
    /**
     * A scene to draw instead of the DIVE scene, for content that belongs to
     * the view alone.
     *
     * @default undefined
     */
    scene?: Scene;
    /**
     * Whether the view is drawn without the scene's background, over whatever
     * lies behind its element.
     *
     * @default false
     */
    transparent?: boolean;
    /**
     * How many pixels the view draws. The image is scaled to the element, so
     * a small resolution makes a cheap, coarse view. Without one the view
     * draws as many pixels as its element has on the screen.
     *
     * @default null
     */
    resolution?: DIVEViewResolution | null;
};

/**
 * One look into a scene: an element and a camera. The renderer of the DIVE
 * instance draws every view, see ADR 0002.
 *
 * Created through `dive.createView()`. The caller places {@link element};
 * the canvas inside belongs to the renderer and differs by backend.
 */
export class DIVEView {
    public readonly isDIVEView: true = true;

    public readonly uuid: string = MathUtils.generateUUID();

    /** Fills its parent. Place it, do not put content of your own inside. */
    public readonly element: HTMLDivElement;

    /** The view's own scene, `null` for the DIVE scene. */
    public readonly scene: Scene | null;

    public readonly transparent: boolean;

    private _cameraComponent: DIVECameraComponent;
    private _resolution: DIVEViewResolution | null;
    private _width: number = 0;
    private _height: number = 0;
    private _paused: boolean = false;
    private _disposed: boolean = false;
    private _resizeObserver: ResizeObserver;
    private _sized = new DIVEDeferredPromise<void>();

    constructor(
        private _renderer: DIVERenderer,
        settings: DIVEViewSettings,
    ) {
        this._cameraComponent = settings.camera;
        this.scene = settings.scene ?? null;
        this.transparent = settings.transparent ?? false;
        this._resolution = settings.resolution ?? null;

        this.element = document.createElement('div');
        this.element.style.cssText =
            'position:relative;overflow:hidden;width:100%;height:100%';

        // a view disposed before anyone waited for it is no error
        this._sized.catch(() => {});

        this._resizeObserver = new ResizeObserver(() => this._measure());
        this._resizeObserver.observe(this.element);
        this._measure();
    }

    /**
     * What the view looks through. The component, not the camera: `camera`,
     * `owner` and `onResize` all hang off it.
     */
    public get cameraComponent(): DIVECameraComponent {
        return this._cameraComponent;
    }

    public set cameraComponent(cameraComponent: DIVECameraComponent) {
        this._cameraComponent = cameraComponent;

        if (this._width > 0 && this._height > 0) {
            cameraComponent.onResize(this._width, this._height);
        }
    }

    /**
     * How many pixels the view draws, `null` for as many as its element has
     * on the screen.
     */
    public get resolution(): DIVEViewResolution | null {
        return this._resolution;
    }

    public set resolution(resolution: DIVEViewResolution | null) {
        this._resolution = resolution;
        if (this._width > 0 && this._height > 0) {
            this._renderer.onViewResize(this);
        }
    }

    /** Width of the frame the view draws, in pixels. */
    public get pixelWidth(): number {
        return Math.max(
            1,
            Math.floor(
                this._resolution?.width ??
                    this._width * window.devicePixelRatio,
            ),
        );
    }

    /** Height of the frame the view draws, in pixels. */
    public get pixelHeight(): number {
        return Math.max(
            1,
            Math.floor(
                this._resolution?.height ??
                    this._height * window.devicePixelRatio,
            ),
        );
    }

    /** Width of the element in CSS pixels, `0` until it is laid out. */
    public get width(): number {
        return this._width;
    }

    /** Height of the element in CSS pixels, `0` until it is laid out. */
    public get height(): number {
        return this._height;
    }

    public get paused(): boolean {
        return this._paused;
    }

    /** Whether a frame of this view can be drawn and seen right now. */
    public get isRenderable(): boolean {
        return (
            !this._paused &&
            !this._disposed &&
            this._width > 0 &&
            this._height > 0 &&
            this.element.isConnected
        );
    }

    /**
     * Resolves once the element has a size and the renderer is ready.
     * Rejects when the view is disposed before that.
     */
    public async initAsync(): Promise<void> {
        await this._sized;
        await this._renderer.initAsync();
    }

    public pause(): void {
        this._paused = true;
    }

    public resume(): void {
        this._paused = false;
    }

    public dispose(): void {
        if (this._disposed) return;

        this._disposed = true;
        this._resizeObserver.disconnect();
        this._sized.reject(new Error('DIVEView initialization aborted'));
        this._renderer.removeView(this);
        this.element.remove();
    }

    private _measure(): void {
        const width = this.element.clientWidth;
        const height = this.element.clientHeight;
        if (width === this._width && height === this._height) return;

        this._width = width;
        this._height = height;
        if (width === 0 || height === 0) return;

        this._cameraComponent.onResize(width, height);
        this._sized.resolve();

        // drawn at once, or the old frame is stretched until the next tick
        this._renderer.onViewResize(this);
    }
}
