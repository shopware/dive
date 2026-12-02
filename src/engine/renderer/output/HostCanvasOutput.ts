import { type WebGPURenderer } from 'three/webgpu';
import { type DIVEView } from '../../view/View.ts';
import { type DIVEOutput, type DIVEViewDraw, fillElement } from './Output.ts';
import { layoutTiles } from './layoutTiles.ts';

type Copy = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };

/** the size of a view's frame in pixels of the drawing buffer */
function frameSize(view: DIVEView): { width: number; height: number } {
    return { width: view.pixelWidth, height: view.pixelHeight };
}

/**
 * The output under WebGL: the context lives on one host canvas, which shows
 * one view directly. Every other view is rendered into a tile of the host
 * canvas and copied into a 2D canvas of its own.
 *
 * Every view has its own resolution, so the renderer runs at a pixel ratio
 * of 1 and all sizes here are pixels of the drawing buffer.
 *
 * The order within a frame is fixed, because Safari reads the host canvas
 * back once per copy that follows a render: tiles, then all copies, then the
 * host view.
 *
 * @internal
 */
export class HostCanvasOutput implements DIVEOutput {
    private _hostCanvas: HTMLCanvasElement;
    private _hostView: DIVEView | null = null;
    private _copies: Map<DIVEView, Copy> = new Map();
    private _views: Set<DIVEView> = new Set();

    /** size of the drawing buffer and of the host canvas, as last applied */
    private _bufferWidth: number = 0;
    private _bufferHeight: number = 0;
    private _styleWidth: string = '';
    private _styleHeight: string = '';

    constructor(private _renderer: WebGPURenderer) {
        this._renderer.setPixelRatio(1);
        this._hostCanvas = this._renderer.domElement as HTMLCanvasElement;
        this._hostCanvas.style.cssText =
            'display:block;position:absolute;top:0;left:0';
    }

    public addView(view: DIVEView): void {
        this._views.add(view);
        this._giveCopy(view);
    }

    public removeView(view: DIVEView): void {
        this._views.delete(view);
        this._dropCopy(view);

        if (this._hostView === view) {
            // stays alive without a parent, until another view takes it
            this._hostCanvas.remove();
            this._hostView = null;
        }
    }

    public resizeView(view: DIVEView): void {
        const copy = this._copies.get(view);
        if (!copy) return;

        const { width, height } = frameSize(view);
        if (copy.canvas.width === width && copy.canvas.height === height) {
            return;
        }

        copy.canvas.width = width;
        copy.canvas.height = height;

        // resizing resets the context
        copy.context.globalCompositeOperation = 'copy';
    }

    public render(views: readonly DIVEView[], draw: DIVEViewDraw): void {
        const renderable = views.filter(
            (view) => this._views.has(view) && view.isRenderable,
        );
        if (renderable.length === 0) return;

        // the main view comes first
        const host = renderable[0];
        if (host !== this._hostView) this._moveHost(host);

        const renderer = this._renderer;

        // an XR session draws into its own framebuffer
        if (renderer.xr.isPresenting) {
            draw(host);
            return;
        }

        const hostSize = frameSize(host);
        const tiles = renderable.slice(1);
        const sizes = tiles.map(frameSize);
        const layout = layoutTiles(
            sizes,
            Math.max(hostSize.width, ...sizes.map((size) => size.width)),
        );
        const width = Math.max(hostSize.width, layout.width);
        const height = Math.max(hostSize.height, layout.height);

        /**
         * A host view with a resolution of its own is scaled by the browser,
         * which blends the last pixel of its frame with the tile beside it.
         * Half a pixel of the frame is therefore left to the clipping.
         */
        const crop = host.resolution ? 0.5 : 0;
        this._resizeBuffer(
            width,
            height,
            (width / (hostSize.width - (width > hostSize.width ? crop : 0))) *
                100,
            (height /
                (hostSize.height - (height > hostSize.height ? crop : 0))) *
                100,
        );

        renderer.setScissorTest(true);

        tiles.forEach((view, index) => {
            const { x, y } = layout.tiles[index];
            const { width, height } = sizes[index];
            renderer.setViewport(x, y, width, height);
            renderer.setScissor(x, y, width, height);
            draw(view);
        });

        // all copies back to back, with no render in between
        tiles.forEach((view, index) => {
            const copy = this._copies.get(view);
            if (!copy) return;

            const { x, y } = layout.tiles[index];
            const { width, height } = sizes[index];
            copy.context.drawImage(
                this._hostCanvas,
                x,
                y,
                width,
                height,
                0,
                0,
                width,
                height,
            );
        });

        renderer.setViewport(0, 0, hostSize.width, hostSize.height);
        renderer.setScissor(0, 0, hostSize.width, hostSize.height);
        draw(host);
    }

    public invalidate(): void {
        this._bufferWidth = 0;
        this._bufferHeight = 0;
        this._styleWidth = '';
        this._styleHeight = '';
    }

    public dispose(): void {
        for (const view of [...this._views]) this.removeView(view);
        this._hostCanvas.remove();
    }

    /**
     * Moves the host canvas into another view. The context stays on the same
     * canvas, so nothing is uploaded again.
     */
    private _moveHost(view: DIVEView): void {
        const previous = this._hostView;

        this._dropCopy(view);
        view.element.prepend(this._hostCanvas);
        this._hostView = view;

        if (previous && this._views.has(previous)) this._giveCopy(previous);
    }

    private _giveCopy(view: DIVEView): void {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error(
                'DIVERenderer: a 2D canvas context is not available.',
            );
        }

        // replaces what is there, so a transparent view stays transparent
        context.globalCompositeOperation = 'copy';
        fillElement(canvas);
        view.element.prepend(canvas);

        this._copies.set(view, { canvas, context });
        this.resizeView(view);
    }

    private _dropCopy(view: DIVEView): void {
        const copy = this._copies.get(view);
        if (!copy) return;

        this._copies.delete(view);
        copy.canvas.remove();

        // frees the pixels at once, iOS keeps them until collected otherwise
        copy.canvas.width = 0;
        copy.canvas.height = 0;
    }

    /**
     * The drawing buffer covers the host view and every tile. What lies beyond
     * the host view is clipped by the view's element.
     *
     * @param width - Width of the buffer in pixels.
     * @param height - Height of the buffer in pixels.
     * @param cssWidth - Width of the host canvas in percent of the host
     * view's element, so that the view's frame covers the element exactly.
     * Percent and not pixels: an element's size is rarely a whole number,
     * and a rounded one would show a sliver of the tile beside the frame.
     * @param cssHeight - The same for the height.
     */
    private _resizeBuffer(
        width: number,
        height: number,
        cssWidth: number,
        cssHeight: number,
    ): void {
        if (width !== this._bufferWidth || height !== this._bufferHeight) {
            this._bufferWidth = width;
            this._bufferHeight = height;
            this._renderer.setSize(width, height, false);
        }

        const styleWidth = `${cssWidth}%`;
        const styleHeight = `${cssHeight}%`;
        if (
            styleWidth === this._styleWidth &&
            styleHeight === this._styleHeight
        ) {
            return;
        }

        this._styleWidth = styleWidth;
        this._styleHeight = styleHeight;
        this._hostCanvas.style.width = styleWidth;
        this._hostCanvas.style.height = styleHeight;
    }
}
