import { type DIVEView } from '@shopware-ag/dive';
import { Action } from '../action.ts';
import { registerAction } from '../../ActionRegistry.ts';
import { type ActionDependencies } from '../../../types/index.ts';

export const CreateViewAction = Action.define<
    {
        camera: string;
        layer?: 'LIVE' | 'EDITOR';
        transparent?: boolean;
        resolution?: { width: number; height: number } | null;
    },
    Pick<ActionDependencies, 'gateway'>,
    DIVEView
>({
    description:
        'Creates a further view of the scene that looks through a camera entity, as `dive.createView` does, and returns it. `camera` is the id of the camera entity; `layer` is `LIVE` (default, the scene as a customer sees it) or `EDITOR` (with icons, helpers and gizmos); `transparent` and `resolution` are passed on. Place the `element` of the view, which fills its parent, and call `dispose()` on the view to remove it. Deleting the camera disposes its views.',
    execute: (payload, { gateway }) => gateway.createView(payload),
});

declare global {
    interface ActionTypes {
        CREATE_VIEW: typeof CreateViewAction;
    }
}

registerAction<'CREATE_VIEW'>('CREATE_VIEW', CreateViewAction);
