import {
    RenderTarget,
    SRGBColorSpace,
    type WebGPURenderer,
} from 'three/webgpu';
import { type DIVE, DIVECameraComponent } from '@shopware-ag/dive';
import { type OrbitController } from '@shopware-ag/dive/orbitcontroller';
import {
    type MediaGenerationByPosition,
    type MediaGenerationResolution,
} from '../types/index.ts';

/**
 * @internal
 */
export class MediaCreator {
    private _engine: DIVE;
    private _controller: OrbitController;

    constructor(engine: DIVE, controller: OrbitController) {
        this._engine = engine;
        this._controller = controller;
    }

    public async generateMedia(
        options: MediaGenerationByPosition,
    ): Promise<string> {
        const { position, target, resolution } = options;
        const { width, height } = resolution;
        const restorePosition = this._controller.object.owner.position.clone();
        const restoreTarget = this._controller.target.clone();
        // read per call, the main view may have changed
        const restoreWidth = this._engine.mainView.width || width;
        const restoreHeight = this._engine.mainView.height || height;

        try {
            this._controller.object.onResize(width, height);
            this._controller.object.owner.position.copy(position);
            this._controller.target.copy(target);
            this._controller.update();

            const dataUri = (
                await this.drawCanvas(undefined, resolution)
            ).toDataURL();

            return dataUri;
        } finally {
            this._controller.object.owner.position.copy(restorePosition);
            this._controller.target.copy(restoreTarget);
            this._controller.update();

            this._controller.object.onResize(restoreWidth, restoreHeight);
        }
    }

    public async drawCanvas(
        canvasElement?: HTMLCanvasElement,
        resolution?: MediaGenerationResolution,
    ): Promise<HTMLCanvasElement> {
        await this._engine.renderer.initAsync();

        const renderer = this._engine.renderer.webgpurenderer;
        const width = Math.max(
            1,
            resolution?.width ??
                canvasElement?.width ??
                canvasElement?.clientWidth ??
                this._engine.mainView.width,
        );
        const height = Math.max(
            1,
            resolution?.height ??
                canvasElement?.height ??
                canvasElement?.clientHeight ??
                this._engine.mainView.height,
        );
        const renderTarget = new RenderTarget(width, height, {
            colorSpace: SRGBColorSpace,
        });
        const restoreRenderTarget = renderer.getRenderTarget();
        const camera = this._controller.object.camera;
        const restoreLayerMask = camera.layers.mask;

        try {
            renderer.setRenderTarget(renderTarget);
            camera.layers.mask = DIVECameraComponent.LIVE_VIEW_LAYER_MASK;
            renderer.render(this._engine.scene, camera);

            const pixels = await renderer.readRenderTargetPixelsAsync(
                renderTarget,
                0,
                0,
                width,
                height,
            );

            const outputCanvas =
                canvasElement ?? document.createElement('canvas');
            outputCanvas.width = width;
            outputCanvas.height = height;
            this._writePixelsToCanvas(
                outputCanvas,
                pixels,
                width,
                height,
                this._readsBottomUp(renderer),
            );

            return outputCanvas;
        } finally {
            camera.layers.mask = restoreLayerMask;
            renderer.setRenderTarget(restoreRenderTarget);
            renderTarget.dispose();
        }
    }

    /**
     * WebGL's readPixels returns rows bottom-up, WebGPU top-down.
     */
    private _readsBottomUp(renderer: WebGPURenderer): boolean {
        return (
            (renderer.backend as { isWebGLBackend?: boolean })
                .isWebGLBackend === true
        );
    }

    private _writePixelsToCanvas(
        canvas: HTMLCanvasElement,
        pixels: ArrayLike<number>,
        width: number,
        height: number,
        flipY: boolean,
    ): void {
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error(
                'MediaCreator.drawCanvas: 2D canvas context is not available.',
            );
        }

        const imageData = context.createImageData(width, height);
        const source = new Uint8ClampedArray(Array.from(pixels));

        if (flipY) {
            const rowLength = width * 4;
            for (let row = 0; row < height; row++) {
                const from = (height - 1 - row) * rowLength;
                imageData.data.set(
                    source.subarray(from, from + rowLength),
                    row * rowLength,
                );
            }
        } else {
            imageData.data.set(source);
        }
        context.putImageData(imageData, 0, 0);
    }
}
