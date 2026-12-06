import { describe, expect, it } from 'vitest';
import { layoutTiles } from '../layoutTiles.ts';

describe('layoutTiles', () => {
    it('covers nothing without tiles', () => {
        expect(layoutTiles([], 800)).toEqual({
            tiles: [],
            width: 0,
            height: 0,
        });
    });

    it('puts tiles side by side while they fit the row', () => {
        const layout = layoutTiles(
            [
                { width: 320, height: 180 },
                { width: 150, height: 150 },
            ],
            800,
        );

        expect(layout.tiles).toEqual([
            { x: 0, y: 0 },
            { x: 320, y: 0 },
        ]);
        expect(layout).toMatchObject({ width: 470, height: 180 });
    });

    it('starts a new row below the tallest tile of the row before', () => {
        const layout = layoutTiles(
            [
                { width: 500, height: 100 },
                { width: 200, height: 300 },
                { width: 400, height: 50 },
            ],
            800,
        );

        expect(layout.tiles).toEqual([
            { x: 0, y: 0 },
            { x: 500, y: 0 },
            { x: 0, y: 300 },
        ]);
        expect(layout).toMatchObject({ width: 700, height: 350 });
    });

    it('gives a tile wider than the row a row of its own', () => {
        const layout = layoutTiles(
            [
                { width: 100, height: 100 },
                { width: 900, height: 200 },
            ],
            800,
        );

        expect(layout.tiles).toEqual([
            { x: 0, y: 0 },
            { x: 0, y: 100 },
        ]);
        expect(layout).toMatchObject({ width: 900, height: 300 });
    });
});
