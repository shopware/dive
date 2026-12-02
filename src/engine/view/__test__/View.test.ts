import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scene } from 'three/webgpu';
import { DIVEView } from '../View.ts';

/** the callbacks of every ResizeObserver made, newest last */
const observers: {
    callback: () => void;
    disconnect: ReturnType<typeof vi.fn>;
}[] = [];

/** lays the view's element out at a size and reports it, as a browser does */
function layOut(view: DIVEView, width: number, height: number): void {
    Object.defineProperty(view.element, 'clientWidth', {
        configurable: true,
        value: width,
    });
    Object.defineProperty(view.element, 'clientHeight', {
        configurable: true,
        value: height,
    });
    observers.forEach((observer) => observer.callback());
}

describe('DIVEView', () => {
    let renderer: any;
    let cameraComponent: any;
    let view: DIVEView;

    beforeEach(() => {
        observers.length = 0;
        vi.stubGlobal(
            'ResizeObserver',
            vi.fn(function (this: any, callback: () => void) {
                this.observe = vi.fn();
                this.disconnect = vi.fn();
                observers.push({ callback, disconnect: this.disconnect });
            }),
        );

        renderer = {
            initAsync: vi.fn(async () => {}),
            removeView: vi.fn(),
            onViewResize: vi.fn(),
        };
        cameraComponent = { camera: {}, onResize: vi.fn() };
        view = new DIVEView(renderer, { camera: cameraComponent });
    });

    afterEach(() => {
        view.dispose();
        document.body.replaceChildren();
        vi.unstubAllGlobals();
    });

    it('offers an empty element that fills its parent and clips', () => {
        expect(view.element.tagName).toBe('DIV');
        expect(view.element.children).toHaveLength(0);
        expect(view.element.style.overflow).toBe('hidden');
        expect(view.element.style.width).toBe('100%');
        expect(view.element.style.height).toBe('100%');
    });

    it('draws the DIVE scene with its background unless told otherwise', () => {
        const scene = new Scene();
        const own = new DIVEView(renderer, {
            camera: cameraComponent,
            scene,
            transparent: true,
        });

        expect(view.scene).toBeNull();
        expect(view.transparent).toBe(false);
        expect(own.scene).toBe(scene);
        expect(own.transparent).toBe(true);
        own.dispose();
    });

    describe('size', () => {
        it('has none until its element is laid out', () => {
            expect(view.width).toBe(0);
            expect(view.height).toBe(0);
            expect(cameraComponent.onResize).not.toHaveBeenCalled();
            expect(renderer.onViewResize).not.toHaveBeenCalled();
        });

        it('follows its element, resizes the camera and has the frame drawn at once', () => {
            layOut(view, 800, 600);

            expect(view.width).toBe(800);
            expect(view.height).toBe(600);
            expect(cameraComponent.onResize).toHaveBeenCalledWith(800, 600);
            expect(renderer.onViewResize).toHaveBeenCalledWith(view);
        });

        it('reports a size only when it changed', () => {
            layOut(view, 800, 600);
            layOut(view, 800, 600);

            expect(renderer.onViewResize).toHaveBeenCalledTimes(1);
        });

        it('keeps the camera as it is while the element is collapsed', () => {
            layOut(view, 800, 600);
            layOut(view, 0, 600);

            expect(view.width).toBe(0);
            expect(cameraComponent.onResize).toHaveBeenCalledTimes(1);
            expect(renderer.onViewResize).toHaveBeenCalledTimes(1);
        });
    });

    describe('resolution', () => {
        it('draws as many pixels as its element has on the screen by default', () => {
            vi.stubGlobal('devicePixelRatio', 2);
            layOut(view, 800, 600);

            expect(view.resolution).toBeNull();
            expect(view.pixelWidth).toBe(1600);
            expect(view.pixelHeight).toBe(1200);
        });

        it('draws the resolution it is given, whatever the size of its element', () => {
            const coarse = new DIVEView(renderer, {
                camera: cameraComponent,
                resolution: { width: 320, height: 180 },
            });
            layOut(coarse, 800, 600);

            expect(coarse.pixelWidth).toBe(320);
            expect(coarse.pixelHeight).toBe(180);
            coarse.dispose();
        });

        it('has the frame drawn at once when it changes', () => {
            layOut(view, 800, 600);
            renderer.onViewResize.mockClear();

            view.resolution = { width: 64, height: 64 };

            expect(view.pixelWidth).toBe(64);
            expect(renderer.onViewResize).toHaveBeenCalledWith(view);

            view.resolution = null;
            expect(view.pixelWidth).toBe(800 * window.devicePixelRatio);
        });

        it('waits for a size before anything is drawn', () => {
            view.resolution = { width: 64, height: 64 };

            expect(renderer.onViewResize).not.toHaveBeenCalled();
            expect(view.pixelWidth).toBe(64);
        });
    });

    describe('camera', () => {
        it('resizes a camera it is handed later', () => {
            const other: any = { camera: {}, onResize: vi.fn() };
            layOut(view, 800, 600);

            view.cameraComponent = other;

            expect(view.cameraComponent).toBe(other);
            expect(other.onResize).toHaveBeenCalledWith(800, 600);
        });

        it('leaves a camera alone while it has no size to give it', () => {
            const other: any = { camera: {}, onResize: vi.fn() };

            view.cameraComponent = other;

            expect(other.onResize).not.toHaveBeenCalled();
        });
    });

    describe('whether it can be drawn', () => {
        it('needs a size and a place in the document', () => {
            expect(view.isRenderable).toBe(false);

            layOut(view, 800, 600);
            expect(view.isRenderable).toBe(false);

            document.body.append(view.element);
            expect(view.isRenderable).toBe(true);
        });

        it('is not drawn while paused', () => {
            document.body.append(view.element);
            layOut(view, 800, 600);

            view.pause();
            expect(view.paused).toBe(true);
            expect(view.isRenderable).toBe(false);

            view.resume();
            expect(view.isRenderable).toBe(true);
        });
    });

    describe('initAsync', () => {
        it('waits for a size, then for the renderer', async () => {
            const ready = vi.fn();
            const init = view.initAsync().then(ready);

            await Promise.resolve();
            expect(renderer.initAsync).not.toHaveBeenCalled();

            layOut(view, 800, 600);
            await init;

            expect(renderer.initAsync).toHaveBeenCalledTimes(1);
            expect(ready).toHaveBeenCalled();
        });

        it('passes a failing renderer on', async () => {
            renderer.initAsync.mockRejectedValue(new Error('no device'));
            layOut(view, 800, 600);

            await expect(view.initAsync()).rejects.toThrow('no device');
        });

        it('rejects when the view is disposed before it had a size', async () => {
            const init = view.initAsync();

            view.dispose();

            await expect(init).rejects.toThrow(
                'DIVEView initialization aborted',
            );
        });
    });

    describe('dispose', () => {
        it('leaves the renderer and the document and stops observing', () => {
            document.body.append(view.element);
            layOut(view, 800, 600);

            view.dispose();
            view.dispose();

            expect(renderer.removeView).toHaveBeenCalledTimes(1);
            expect(renderer.removeView).toHaveBeenCalledWith(view);
            expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
            expect(view.element.isConnected).toBe(false);
            expect(view.isRenderable).toBe(false);
        });
    });
});
