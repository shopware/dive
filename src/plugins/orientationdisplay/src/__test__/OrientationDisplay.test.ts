import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Euler, Matrix4, OrthographicCamera, Scene } from 'three/webgpu';
import { COORDINATE_LAYER_MASK, type DIVE } from '@shopware-ag/dive';
import { OrientationDisplay } from '../OrientationDisplay.ts';

// jsdom has no 2D canvas context, so the axes labels cannot rasterize their text
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

/** as much of a view as the display reads */
const makeView = (matrixWorld = new Matrix4()): any => ({
    element: document.createElement('div'),
    cameraComponent: { camera: { matrixWorld } },
    dispose: vi.fn(),
});

describe('OrientationDisplay', () => {
    let engine: any;
    let mainView: any;
    let display: OrientationDisplay;

    /** what the display asked the engine to create its view with */
    const settings = (): any => engine.createView.mock.calls[0][0];

    beforeEach(() => {
        mainView = makeView();
        engine = {
            renderer: { mainView },
            clock: { addTicker: vi.fn(), removeTicker: vi.fn() },
            createView: vi.fn(() => makeView()),
        };
        Object.defineProperty(engine, 'mainView', {
            get: () => engine.renderer.mainView,
        });

        display = new OrientationDisplay(engine as DIVE);
    });

    it('draws a scene of its own through a camera that sees the axes only', () => {
        const { camera, scene, transparent } = settings();

        expect(scene).toBeInstanceOf(Scene);
        expect(transparent).toBe(true);
        expect(camera.camera).toBeInstanceOf(OrthographicCamera);
        expect(camera.camera.layers.mask).toBe(COORDINATE_LAYER_MASK);
        expect(scene.getObjectByName('OrientationDisplayAxes')).toBeDefined();
        expect(() => camera.onResize(1, 1)).not.toThrow();
    });

    it('lies over the bottom left corner of the main view and lets the pointer through', () => {
        const { element } = display.view;

        expect(element.parentElement).toBe(mainView.element);
        expect(element.style.position).toBe('absolute');
        expect(element.style.left).toBe('0px');
        expect(element.style.bottom).toBe('0px');
        expect(element.style.width).toBe('150px');
        expect(element.style.height).toBe('150px');
        expect(element.style.pointerEvents).toBe('none');
    });

    it('turns the axes against the camera of the main view right before it is drawn', () => {
        const rotation = new Euler(0.3, 0.5, 0);
        mainView.cameraComponent.camera.matrixWorld.makeRotationFromEuler(
            rotation,
        );
        const helper = settings().scene.getObjectByName(
            'OrientationDisplayAxes',
        ).children[0];

        settings().scene.onBeforeRender();

        const expected = new Euler().setFromRotationMatrix(
            new Matrix4().makeRotationFromEuler(rotation).invert(),
        );
        expect(helper.rotation.x).toBeCloseTo(expected.x);
        expect(helper.rotation.y).toBeCloseTo(expected.y);
        expect(helper.rotation.z).toBeCloseTo(expected.z);
    });

    it('takes its view away on dispose', () => {
        display.dispose();

        expect(display.view.dispose).toHaveBeenCalled();
    });
});
