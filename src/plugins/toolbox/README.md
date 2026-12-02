# Toolbox
A Toolbox to activate and deactivate tools for pointer-based interaction in the 3D scene.

## Features:
- Tool activation and deactivation (e.g. select, transform)
- Pointer event handling (move, down, up, wheel)
- Gizmo mode switching (translate, rotate, scale)

## Usage
```ts
import { DIVEScene } from '@shopware-ag/dive';
import { PointerInput } from '@shopware-ag/dive';
import { OrbitController } from '@shopware-ag/dive/orbitcontroller';
import { Toolbox } from '@shopware-ag/dive/toolbox';

const scene = new DIVEScene();
const controller = new OrbitController(camera);
const element = dive.mainView.element;
controller.connect(new PointerInput(element));
const toolbox = new Toolbox(scene, controller, element);

toolbox.useTool('select');
toolbox.setGizmoMode('translate');
```