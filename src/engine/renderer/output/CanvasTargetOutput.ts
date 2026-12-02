import { CanvasTarget, type WebGPURenderer } from 'three/webgpu';
import { type DIVEView } from '../../view/View.ts';
import { type DIVEOutput, type DIVEViewDraw, fillElement } from './Output.ts';

/**
 * The output under WebGPU: every view has a canvas with a `CanvasTarget`.
 * Resources hang on the device, so no canvas is special.
 *
 * @internal
 */
export class CanvasTargetOutput implements DIVEOutput {
    private _targets: Map<DIVEView, CanvasTarget> = new Map();

    constructor(private _renderer: WebGPURenderer) {}

    public addView(view: DIVEView): void {
        const canvas = document.createElement('canvas');
        fillElement(canvas);
        view.element.prepend(canvas);

        this._targets.set(view, new CanvasTarget(canvas));

        this.resizeView(view);
    }

    public removeView(view: DIVEView): void {
        const target = this._targets.get(view);
        if (!target) return;

        this._targets.delete(view);
        target.dispose();
        (target.domElement as HTMLCanvasElement).remove();
    }

    public resizeView(view: DIVEView): void {
        if (view.width === 0 || view.height === 0) return;

        const target = this._targets.get(view);
        if (!target) return;

        /**
         * three drops the cached depth buffer only of the target it points
         * at, another one would keep its old size
         */
        this._renderer.setCanvasTarget(target);

        // the target keeps its pixel ratio of 1, so this is in pixels
        target.setSize(view.pixelWidth, view.pixelHeight, false);
    }

    public render(views: readonly DIVEView[], draw: DIVEViewDraw): void {
        for (const view of views) {
            const target = this._targets.get(view);
            if (!target || !view.isRenderable) continue;

            this._renderer.setCanvasTarget(target);
            draw(view);
        }
    }

    public invalidate(): void {
        for (const view of this._targets.keys()) this.resizeView(view);
    }

    public dispose(): void {
        for (const view of [...this._targets.keys()]) this.removeView(view);
    }
}
