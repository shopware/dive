import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    type Mock,
    vi,
} from 'vitest';
import { type DIVEView } from '../../../view/View.ts';
import { type DIVEViewDraw } from '../Output.ts';
import { HostCanvasOutput } from '../HostCanvasOutput.ts';

/** as much of a view as an output reads */
function makeView(width: number, height: number, pixelRatio = 2): DIVEView {
    return {
        element: document.createElement('div'),
        width,
        height,
        pixelWidth: Math.floor(width * pixelRatio),
        pixelHeight: Math.floor(height * pixelRatio),
        isRenderable: true,
    } as unknown as DIVEView;
}

describe('HostCanvasOutput', () => {
    let hostCanvas: HTMLCanvasElement;
    let renderer: any;
    let output: HostCanvasOutput;
    let draw: Mock<DIVEViewDraw>;
    let context: any;

    /** the 2D canvas a copied view shows */
    const copyOf = (view: DIVEView): HTMLCanvasElement =>
        [...view.element.querySelectorAll('canvas')].find(
            (canvas) => canvas !== hostCanvas,
        )!;

    beforeEach(() => {
        context = { drawImage: vi.fn(), globalCompositeOperation: '' };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
            context,
        );

        hostCanvas = document.createElement('canvas');
        renderer = {
            domElement: hostCanvas,
            xr: { isPresenting: false },
            setPixelRatio: vi.fn(),
            setSize: vi.fn(),
            setViewport: vi.fn(),
            setScissor: vi.fn(),
            setScissorTest: vi.fn(),
        };
        output = new HostCanvasOutput(renderer);
        draw = vi.fn<DIVEViewDraw>();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('shows the main view through the host canvas itself, without a copy', () => {
        const main = makeView(800, 500);
        output.addView(main);

        output.render([main], draw);

        expect(main.element.firstElementChild).toBe(hostCanvas);
        expect(copyOf(main)).toBeUndefined();
        // the renderer runs at a ratio of 1, every size is in buffer pixels
        expect(renderer.setPixelRatio).toHaveBeenCalledWith(1);
        expect(renderer.setSize).toHaveBeenCalledWith(1600, 1000, false);
        expect(hostCanvas.style.width).toBe('100%');
        expect(hostCanvas.style.height).toBe('100%');
        expect(renderer.setViewport).toHaveBeenCalledWith(0, 0, 1600, 1000);
        expect(draw.mock.calls).toEqual([[main]]);
        expect(context.drawImage).not.toHaveBeenCalled();
    });

    it('renders the tiles first, then copies all of them, then renders the main view', () => {
        const main = makeView(800, 500);
        const preview = makeView(320, 180);
        const axes = makeView(150, 150);
        [main, preview, axes].forEach((view) => output.addView(view));

        output.render([main, preview, axes], draw);

        expect(draw.mock.calls).toEqual([[preview], [axes], [main]]);
        expect(renderer.setViewport.mock.calls).toEqual([
            [0, 0, 640, 360],
            [640, 0, 300, 300],
            [0, 0, 1600, 1000],
        ]);
        expect(renderer.setScissor.mock.calls).toEqual(
            renderer.setViewport.mock.calls,
        );

        // top left of each tile
        expect(context.drawImage.mock.calls).toEqual([
            [hostCanvas, 0, 0, 640, 360, 0, 0, 640, 360],
            [hostCanvas, 640, 0, 300, 300, 0, 0, 300, 300],
        ]);

        const [tileA, tileB, host] = draw.mock.invocationCallOrder;
        const [copyA, copyB] = context.drawImage.mock.invocationCallOrder;
        expect(tileB).toBeLessThan(copyA);
        expect(copyB).toBe(copyA + 1);
        expect(copyB).toBeLessThan(host);
    });

    it('keeps the drawing buffer at the size of the main view while the tiles fit', () => {
        const main = makeView(800, 500);
        const preview = makeView(320, 180);
        output.addView(main);
        output.addView(preview);

        output.render([main, preview], draw);
        output.render([main, preview], draw);

        expect(renderer.setSize).toHaveBeenCalledTimes(1);
        expect(renderer.setSize).toHaveBeenCalledWith(1600, 1000, false);
    });

    it('lets the drawing buffer overhang the main view when the tiles do not fit', () => {
        const main = makeView(320, 180);
        const large = makeView(800, 500);
        const axes = makeView(150, 150);
        [main, large, axes].forEach((view) => output.addView(view));

        output.render([main, large, axes], draw);

        expect(renderer.setSize).toHaveBeenCalledWith(1600, 1300, false);
        // in percent of the main view's element, which clips the rest
        expect(hostCanvas.style.width).toBe('250%');
        expect(parseFloat(hostCanvas.style.height)).toBeCloseTo(361.11);
        expect(renderer.setViewport.mock.calls).toEqual([
            [0, 0, 1600, 1000],
            [0, 1000, 300, 300],
            [0, 0, 640, 360],
        ]);
    });

    it('draws every view at its own resolution', () => {
        const main = makeView(800, 500, 1.5);
        const preview = makeView(320, 180, 0.5) as any;
        output.addView(main);
        output.addView(preview);

        output.render([main, preview], draw);

        expect(renderer.setSize).toHaveBeenCalledWith(1200, 750, false);
        expect(hostCanvas.style.width).toBe('100%');
        expect(renderer.setViewport.mock.calls).toEqual([
            [0, 0, 160, 90],
            [0, 0, 1200, 750],
        ]);
        expect(copyOf(preview).width).toBe(160);
        expect(context.drawImage).toHaveBeenCalledWith(
            hostCanvas,
            0,
            0,
            160,
            90,
            0,
            0,
            160,
            90,
        );

        preview.pixelWidth = 320;
        output.resizeView(preview);
        expect(copyOf(preview).width).toBe(320);
    });

    it('keeps tiles from bleeding into a host view that the browser scales', () => {
        const main = makeView(800, 500, 0.2) as any;
        main.resolution = { width: 160, height: 100 };
        const preview = makeView(320, 180, 1);
        output.addView(main);
        output.addView(preview);

        output.render([main, preview], draw);

        // half a pixel of the frame lies beyond the element on both axes
        expect(renderer.setSize).toHaveBeenCalledWith(320, 180, false);
        expect(parseFloat(hostCanvas.style.width)).toBeCloseTo(
            (320 / 159.5) * 100,
        );
        expect(parseFloat(hostCanvas.style.height)).toBeCloseTo(
            (180 / 99.5) * 100,
        );
    });

    it('keeps the host canvas over its view when a new resolution changes the buffer', () => {
        const main = makeView(800, 500, 2) as any;
        output.addView(main);
        output.render([main], draw);

        main.pixelWidth = 800;
        main.pixelHeight = 500;
        output.render([main], draw);

        expect(renderer.setSize).toHaveBeenLastCalledWith(800, 500, false);
        expect(hostCanvas.style.width).toBe('100%');
    });

    it('sizes a copy in pixels of the buffer and makes it replace what it shows', () => {
        const main = makeView(800, 500);
        const preview = makeView(320, 180) as any;
        output.addView(main);
        output.addView(preview);
        const copy = copyOf(preview);

        expect(copy.width).toBe(640);
        expect(copy.height).toBe(360);
        expect(context.globalCompositeOperation).toBe('copy');

        context.globalCompositeOperation = 'source-over';
        output.resizeView(preview);
        expect(context.globalCompositeOperation).toBe('source-over');

        preview.pixelWidth = 800;
        output.resizeView(preview);
        expect(copy.width).toBe(800);
        expect(context.globalCompositeOperation).toBe('copy');
    });

    it('moves the host canvas back once the main view can be drawn again', () => {
        const main = makeView(800, 500) as any;
        const preview = makeView(320, 180);
        output.addView(main);
        output.addView(preview);
        output.render([main, preview], draw);
        const previewCopy = copyOf(preview);

        main.isRenderable = false;
        output.render([main, preview], draw);

        expect(preview.element.firstElementChild).toBe(hostCanvas);
        expect(previewCopy.isConnected).toBe(false);
        expect(previewCopy.width).toBe(0);
        expect(copyOf(main).width).toBe(1600);

        main.isRenderable = true;
        output.render([main, preview], draw);

        expect(main.element.firstElementChild).toBe(hostCanvas);
        expect(copyOf(main)).toBeUndefined();
        expect(copyOf(preview).width).toBe(640);
    });

    it('lends the host canvas to another view while the main view cannot be drawn', () => {
        const main = makeView(800, 500) as any;
        const preview = makeView(320, 180);
        output.addView(main);
        output.addView(preview);
        main.isRenderable = false;

        output.render([main, preview], draw);

        expect(preview.element.firstElementChild).toBe(hostCanvas);
        expect(draw.mock.calls).toEqual([[preview]]);
    });

    it('draws nothing while no view can be drawn', () => {
        const main = makeView(800, 500) as any;
        output.addView(main);
        main.isRenderable = false;

        output.render([main], draw);
        output.render([makeView(1, 1)], draw);

        expect(draw).not.toHaveBeenCalled();
        expect(renderer.setSize).not.toHaveBeenCalled();
    });

    it('keeps the host canvas, detached, when its view is removed', () => {
        const main = makeView(800, 500);
        const preview = makeView(320, 180);
        output.addView(main);
        output.addView(preview);
        output.render([main, preview], draw);

        output.removeView(main);
        expect(hostCanvas.isConnected).toBe(false);
        expect(hostCanvas.parentElement).toBeNull();

        output.render([preview], draw);
        expect(preview.element.firstElementChild).toBe(hostCanvas);
        expect(main.element.children).toHaveLength(0);
    });

    it('applies the size of the drawing buffer again when invalidated', () => {
        const main = makeView(800, 500);
        output.addView(main);
        output.render([main], draw);

        output.invalidate();
        output.render([main], draw);

        expect(renderer.setSize).toHaveBeenCalledTimes(2);
    });

    it('draws only the host view while an XR session presents', () => {
        const main = makeView(800, 500);
        const preview = makeView(320, 180);
        output.addView(main);
        output.addView(preview);
        renderer.xr.isPresenting = true;

        output.render([main, preview], draw);

        expect(draw.mock.calls).toEqual([[main]]);
        expect(renderer.setViewport).not.toHaveBeenCalled();
    });

    it('fails loudly where no 2D context can be had', () => {
        vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);

        expect(() => output.addView(makeView(1, 1))).toThrow(
            '2D canvas context',
        );
    });

    it('removes every canvas on dispose', () => {
        const main = makeView(800, 500);
        const preview = makeView(320, 180);
        output.addView(main);
        output.addView(preview);
        output.render([main, preview], draw);

        output.dispose();

        expect(main.element.children).toHaveLength(0);
        expect(preview.element.children).toHaveLength(0);
    });
});
