import { OrbitController } from '@shopware-ag/dive/orbitcontroller';
import { Vector3 } from 'three/webgpu';
import { type DIVERenderer, type DIVEScene, DIVE } from '@shopware-ag/dive';
import { Overlay } from './overlay/Overlay.ts';
import { DIVEWebXRController } from './controller/WebXRController.ts';

export class DIVEWebXR {
    // general members
    private static _renderer: DIVERenderer;
    private static _engine: DIVE;
    private static _scene: DIVEScene;
    private static _controller: OrbitController;

    /**
     * Where the camera stood before the session, to be put back afterwards.
     *
     * Position and target are the whole transform -- the controller rebuilds the
     * orientation from them -- and the position belongs to the node the camera
     * component is attached to, not to the camera.
     */
    private static _cameraPosition = new Vector3();
    private static _cameraTarget = new Vector3();

    // render loop members
    private static _renderCallbackId: string | null = null;

    // setup members
    private static _session: XRSession | null = null;
    private static _referenceSpaceType: XRReferenceSpaceType = 'local';
    private static _overlay: Overlay | null = null;
    private static _options: XRSessionInit = {
        requiredFeatures: ['local', 'hit-test'],
        optionalFeatures: [
            'light-estimation',
            'local-floor',
            'dom-overlay',
            'depth-sensing',
        ],
        depthSensing: {
            usagePreference: ['gpu-optimized'],
            dataFormatPreference: [] as XRDepthDataFormat[],
        },
        domOverlay: { root: {} as HTMLElement },
    };

    private static _xrController: DIVEWebXRController | null = null;

    public static async Launch(
        engine: DIVE,
        controller: OrbitController,
    ): Promise<void> {
        this._renderer = engine.renderer;
        this._engine = engine;
        this._scene = engine.scene;
        this._controller = controller;

        // what to put back when the session ends
        this._cameraPosition.copy(this._controller.object.owner.position);
        this._cameraTarget.copy(this._controller.target);

        if (!navigator.xr) {
            return Promise.reject(new Error('WebXR is not supported'));
        }

        // three's XR manager only runs on the WebGL backend
        await this._renderer.initAsync();
        if (this._renderer.backend !== 'webgl') {
            return Promise.reject(
                new Error(
                    "WebXR needs the WebGL backend. Create DIVE with backend: 'webgl'.",
                ),
            );
        }

        // setup current instance
        this._renderer.webgpurenderer.xr.enabled = true;
        // this._scene.InitXR(renderer);

        // creating overlay
        if (!DIVEWebXR._overlay) {
            const overlay = new Overlay();
            DIVEWebXR._overlay = overlay;
        }
        DIVEWebXR._options.domOverlay = { root: DIVEWebXR._overlay.element };

        // request session
        const session = await navigator.xr
            .requestSession('immersive-ar', this._options)
            .catch((reason) => {
                return Promise.reject(reason);
            });
        session.addEventListener('end', () => {
            this._onSessionEnded();
        });

        // build up session
        this._renderer.webgpurenderer.xr.setReferenceSpaceType(
            this._referenceSpaceType,
        );
        await this._renderer.webgpurenderer.xr.setSession(session);
        DIVEWebXR._overlay.element.style.display = '';
        this._session = session;

        // add end session event listener
        DIVEWebXR._overlay.closeButton.addEventListener('click', () =>
            this.end(),
        );

        // start session
        await this._onSessionStarted();

        return Promise.resolve();
    }

    public static update(_time: DOMHighResTimeStamp, frame: XRFrame): void {
        if (!this._session) return;

        if (this._xrController) {
            this._xrController.update(frame);
        }
    }

    public static end(): void {
        if (!this._session) return;
        this._session.end();
    }

    private static async _onSessionStarted(): Promise<void> {
        if (!this._session) return;

        // add update callback to render loop
        // this._renderCallbackId = this._renderer.AddPreRenderCallback(
        //     (time: DOMHighResTimeStamp, frame: XRFrame) => {
        //         this.Update(time, frame);
        //     },
        // );

        this._xrController = new DIVEWebXRController(
            this._session,
            this._renderer,
            this._scene,
        );
        await this._xrController.init().catch(() => {
            this.end();
        });

        return Promise.resolve();
    }

    private static _onSessionEnded(): void {
        if (!this._session) return;

        if (this._xrController) {
            this._xrController.dispose();
        }

        // remove Update() callback
        if (this._renderCallbackId) {
            // this._renderer.RemovePreRenderCallback(this._renderCallbackId);
            this._renderCallbackId = null;
        }

        // disable XR on renderer to restore canvas rendering
        this._renderer.webgpurenderer.xr.enabled = false;

        // the session resized the canvas, the next frame puts it back
        this._renderer.invalidateSize();

        const { width, height } = this._engine.mainView;
        if (width > 0 && height > 0) {
            this._controller.object.onResize(width, height);
        }

        // reset camera
        this._controller.object.owner.position.copy(this._cameraPosition);
        this._controller.target.copy(this._cameraTarget);
        this._controller.update();

        // dispose xr scene
        // this._scene.DisposeXR();

        this._session.removeEventListener('end', this._onSessionEnded);
        DIVEWebXR._overlay!.element.style.display = 'none';
        this._session = null;
    }
}
