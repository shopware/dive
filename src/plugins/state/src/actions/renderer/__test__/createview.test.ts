import { type EngineGateway } from '../../../EngineGateway.ts';
import { CreateViewAction } from '../createview.ts';

describe('CreateViewAction', () => {
    it('should hand back the view the gateway creates', () => {
        const view = { element: document.createElement('div') };
        const gateway = {
            createView: vi.fn(() => view),
        } as unknown as EngineGateway;
        const payload = { camera: 'camera-1', layer: 'EDITOR' as const };

        const result = new CreateViewAction(payload, { gateway }).execute();

        expect(gateway.createView).toHaveBeenCalledWith(payload);
        expect(result).toBe(view);
    });
});
