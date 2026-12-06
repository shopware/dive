import { type DIVEView } from '../../view/View.ts';

/** Draws one view into whatever the renderer currently points at. */
export type DIVEViewDraw = (view: DIVEView) => void;

/**
 * How the frames of all views get onto their canvases. One per backend, see
 * ADR 0002.
 *
 * @internal
 */
export interface DIVEOutput {
    /** Gives the view a canvas inside its element. */
    addView(view: DIVEView): void;

    /** Takes the view's canvas away again. */
    removeView(view: DIVEView): void;

    /** The view's element changed its size, or the view its resolution. */
    resizeView(view: DIVEView): void;

    /**
     * Draws one frame of every view that can be drawn.
     *
     * @param views - Every view of the renderer, the main view first.
     * @param draw - Draws a single view.
     */
    render(views: readonly DIVEView[], draw: DIVEViewDraw): void;

    /** Forgets cached sizes, so the next frame applies them again. */
    invalidate(): void;

    dispose(): void;
}

/** styles a canvas so it fills its view's element */
export function fillElement(canvas: HTMLCanvasElement): void {
    canvas.style.cssText =
        'display:block;position:absolute;top:0;left:0;width:100%;height:100%';
}
