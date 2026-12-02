# Orientation Display
Displays scene axes in the corner of the screen for orientation.

## Features:
- Renders X, Y, Z axes with colored labels
- Updates orientation based on main camera
- A view of its own with its own scene, laid over the main view
- Easy disposal and setup

## Usage
```ts
import { OrientationDisplay } from '@shopware-ag/dive/orientationdisplay';

const orientationDisplay = new OrientationDisplay(dive);
// Lies over the bottom left corner of the main view and follows its camera
```