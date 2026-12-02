export type DIVETileSize = { width: number; height: number };

export type DIVETileLayout = {
    /** top left corner of every tile, in the order given */
    tiles: { x: number; y: number }[];
    width: number;
    height: number;
};

/**
 * Packs tiles into rows, left to right and top to bottom.
 *
 * @param sizes - The tiles.
 * @param rowWidth - The width a row may fill. A wider tile gets its own row.
 * @returns Where every tile lies, and the area all of them cover.
 */
export function layoutTiles(
    sizes: readonly DIVETileSize[],
    rowWidth: number,
): DIVETileLayout {
    const tiles: { x: number; y: number }[] = [];
    let x = 0;
    let y = 0;
    let rowHeight = 0;
    let width = 0;

    for (const size of sizes) {
        if (x > 0 && x + size.width > rowWidth) {
            x = 0;
            y += rowHeight;
            rowHeight = 0;
        }

        tiles.push({ x, y });
        x += size.width;
        rowHeight = Math.max(rowHeight, size.height);
        width = Math.max(width, x);
    }

    return { tiles, width, height: y + rowHeight };
}
