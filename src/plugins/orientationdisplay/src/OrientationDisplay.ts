import { MathUtils, OrthographicCamera, Scene } from 'three/webgpu';
import {
    COORDINATE_LAYER_MASK,
    type DIVE,
    DIVECameraComponent,
    DIVENode,
    type DIVEView,
    disposeComponents,
} from '@shopware-ag/dive';
import { OrientationDisplayAxes } from './axes/Axes.ts';

/** Edge length of the display in CSS pixels. */
const SIZE = 150;

/** A fixed orthographic camera, the display does not depend on its size. */
class OrientationCameraComponent extends DIVECameraComponent {
    constructor() {
        super(new OrthographicCamera(-1, 1, 1, -1, 0.1, 100));

        this.name = 'OrientationDisplayCamera';
        this._camera.layers.mask = COORDINATE_LAYER_MASK;
    }

    public onResize(): void {}
}

/**
 * Shows the scene axes in the bottom left corner of the main view.
 *
 * A view of its own with its own scene, laid over the main view's element.
 * Nothing of it is in the DIVE scene.
 *
 * @module
 */
export class OrientationDisplay {
    public uuid: string = MathUtils.generateUUID();

    private _scene: Scene;
    private _axes: OrientationDisplayAxes;
    private _view: DIVEView;

    constructor(engine: DIVE) {
        // the view it lies over and follows, for as long as it lives
        const mainView = engine.mainView;

        this._scene = new Scene();
        this._scene.name = 'OrientationDisplayScene';

        const cameraNode = new DIVENode();
        const cameraComponent = cameraNode.addComponent(
            new OrientationCameraComponent(),
        );
        this._scene.add(cameraNode);

        this._axes = new OrientationDisplayAxes();
        this._axes.name = 'OrientationDisplayAxes';
        this._scene.add(this._axes);

        /**
         * turned right before it is drawn, so the axes never trail the camera
         * by a frame
         */
        this._scene.onBeforeRender = () => {
            this._axes.setFromCameraMatrix(
                mainView.cameraComponent.camera.matrixWorld,
            );
        };

        this._view = engine.createView({
            camera: cameraComponent,
            scene: this._scene,
            transparent: true,
        });
        this._view.element.style.cssText = `position:absolute;left:0;bottom:0;width:${SIZE}px;height:${SIZE}px;overflow:hidden;pointer-events:none`;

        mainView.element.append(this._view.element);
    }

    /** The view the axes are drawn in. */
    public get view(): DIVEView {
        return this._view;
    }

    public dispose(): void {
        this._view.dispose();
        disposeComponents(this._scene);
    }
}
