import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { CanvasTarget } from 'three/webgpu';
import { type DIVEView } from '../../../view/View.ts';
import { type DIVEViewDraw } from '../Output.ts';
import { CanvasTargetOutput } from '../CanvasTargetOutput.ts';

/** as much of a view as an output reads */
function makeView(width = 320, height = 180): DIVEView {
    return {
        element: document.createElement('div'),
        width,
        height,
        pixelWidth: width * 2,
        pixelHeight: height * 2,
        isRenderable: true,
    } as unknown as DIVEView;
}

describe('CanvasTargetOutput', () => {
    let renderer: any;
    let output: CanvasTargetOutput;
    let draw: Mock<DIVEViewDraw>;

    beforeEach(() => {
        renderer = {
            setCanvasTarget: vi.fn(),
        };
        output = new CanvasTargetOutput(renderer);
        draw = vi.fn<DIVEViewDraw>();
    });

    it('gives a view a canvas of its size, at the resolution of the view', () => {
        const view = makeView();

        output.addView(view);

        const canvas = view.element.querySelector('canvas')!;
        expect(canvas).toBe(view.element.firstElementChild);
        expect(canvas.width).toBe(640);
        expect(canvas.height).toBe(360);
        expect(canvas.style.width).toBe('100%');
    });

    it('applies a new resolution of a view', () => {
        const view = makeView() as any;
        output.addView(view);

        view.pixelWidth = 160;
        output.resizeView(view);

        expect(view.element.querySelector('canvas')!.width).toBe(160);
    });

    it('points the renderer at a target while resizing it', () => {
        const first = makeView() as any;
        const second = makeView();
        output.addView(first);
        output.addView(second);

        first.pixelWidth = 800;
        output.resizeView(first);

        // three resizes the depth buffer only of the target it points at
        const [target] = renderer.setCanvasTarget.mock.lastCall;
        expect(target.domElement).toBe(first.element.querySelector('canvas'));
    });

    it('leaves a view without a size alone until it has one', () => {
        const view = makeView(0, 0) as any;
        output.addView(view);
        const canvas = view.element.querySelector('canvas')!;
        const before = canvas.width;

        view.width = 400;
        view.height = 300;
        view.pixelWidth = 800;
        view.pixelHeight = 600;
        output.resizeView(view);

        expect(before).not.toBe(800);
        expect(canvas.width).toBe(800);
        expect(canvas.height).toBe(600);
    });

    it('draws every view into its own canvas target', () => {
        const first = makeView();
        const second = makeView();
        output.addView(first);
        output.addView(second);
        renderer.setCanvasTarget.mockClear();

        output.render([first, second], draw);

        const targets = renderer.setCanvasTarget.mock.calls.map(
            ([target]: [CanvasTarget]) => target.domElement,
        );
        expect(targets).toEqual([
            first.element.querySelector('canvas'),
            second.element.querySelector('canvas'),
        ]);
        expect(draw.mock.calls).toEqual([[first], [second]]);
        expect(
            renderer.setCanvasTarget.mock.invocationCallOrder[1],
        ).toBeGreaterThan(draw.mock.invocationCallOrder[0]);
    });

    it('skips a view that cannot be drawn and one it does not know', () => {
        const hidden = makeView() as any;
        hidden.isRenderable = false;
        const unknown = makeView();
        output.addView(hidden);

        output.render([hidden, unknown], draw);

        expect(draw).not.toHaveBeenCalled();
    });

    it('frees the canvas target of a removed view', () => {
        const dispose = vi.spyOn(CanvasTarget.prototype, 'dispose');
        const view = makeView();
        output.addView(view);

        output.removeView(view);
        output.removeView(view);

        expect(dispose).toHaveBeenCalledTimes(1);
        expect(view.element.querySelector('canvas')).toBeNull();
        dispose.mockRestore();
    });

    it('applies every size again when invalidated', () => {
        const view = makeView();
        output.addView(view);
        const canvas = view.element.querySelector('canvas')!;
        canvas.width = 1;

        output.invalidate();

        expect(canvas.width).toBe(640);
    });

    it('removes every view on dispose', () => {
        const first = makeView();
        const second = makeView();
        output.addView(first);
        output.addView(second);

        output.dispose();

        expect(first.element.children).toHaveLength(0);
        expect(second.element.children).toHaveLength(0);
    });
});
