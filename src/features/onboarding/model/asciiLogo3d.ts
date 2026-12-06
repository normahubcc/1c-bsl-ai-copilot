/**
 * Pure FSD model for the 3D extruded ASCII NormaHub logo centerpiece.
 * Zero dependency on `vscode` or DOM APIs so host/unit tests run in Node.
 */

export const NH_LOGO_COLS = 30;
export const NH_LOGO_ROWS_COUNT = 17;
export const NH_LOGO_GLYPH_RAMP = ' .:+*#%@';

/**
 * Calibrated 30x17 semantic matrix sampled from `media/normahub-logo.png`:
 * - `0`: transparent exterior
 * - `.`: recessed terminal cavity
 * - `3..9`: structural rounded `N` frame (brightness levels 3/9..9/9)
 * - `p`/`P`: raised `>_` terminal prompt inside the cavity
 */
export const NH_LOGO_SEMANTIC_ROWS: readonly string[] = [
    '000555544400000000004444444000',
    '079999999984000000008988887750',
    '099844444799700000000000007770',
    '0998......48996000000000006770',
    '0998........589840000000006770',
    '0998..........6887000000006770',
    '0998...........478860000006870',
    '0998.............5787400006880',
    '0898...............57864006880',
    '0898..PP.............678606880',
    '0897...PP.............47887880',
    '0897....PP..............588880',
    '0897...PP.................7880',
    '0897..PP...PPPPp..........7880',
    '0988......................7880',
    '0699999888888887888884....7990',
    '000444444444444444444500004550',
];

export type LogoCellKind = 'frame' | 'cavity' | 'prompt';

export interface LogoCell {
    x: number;
    y: number;
    u: number;
    v: number;
    br: number;
    kind: LogoCellKind;
    ch: string;
    isEdge: boolean;
    nx: number;
    ny: number;
}

export interface LogoPose {
    angleY: number;
    angleX: number;
    floatY: number;
    specularPos: number;
}

export interface ProjectedPoint {
    x: number;
    y: number;
    z: number;
    scale: number;
}

function isFrameChar(code: string | undefined): boolean {
    return code !== undefined && code >= '1' && code <= '9';
}

function computeFrameNormal(rows: readonly string[], x: number, y: number): { isEdge: boolean; nx: number; ny: number } {
    const isEdge = !isFrameChar(rows[y]?.[x - 1])
        || !isFrameChar(rows[y]?.[x + 1])
        || !isFrameChar(rows[y - 1]?.[x])
        || !isFrameChar(rows[y + 1]?.[x]);

    if (!isEdge) {
        return { isEdge: false, nx: 0, ny: 0 };
    }

    let sumX = 0;
    let sumY = 0;
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (!isFrameChar(rows[y + dy]?.[x + dx])) {
                const dist = Math.hypot(dx, dy);
                sumX += dx / dist;
                sumY += dy / dist;
            }
        }
    }

    const len = Math.hypot(sumX, sumY);
    if (len < 1e-6) {
        return { isEdge: true, nx: 0, ny: -1 };
    }
    return { isEdge: true, nx: sumX / len, ny: sumY / len };
}

/** Builds normalized semantic cells (frame, recessed cavity, raised prompt) from the ASCII grid. */
export function buildNormahubAsciiCells(rows: readonly string[] = NH_LOGO_SEMANTIC_ROWS): LogoCell[] {
    const rowCount = rows.length;
    const cols = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const cells: LogoCell[] = [];

    for (let y = 0; y < rowCount; y++) {
        const row = rows[y];
        for (let x = 0; x < row.length; x++) {
            const code = row[x];
            if (!code || code === '0' || code === ' ') continue;

            const u = cols > 1 ? x / (cols - 1) : 0.5;
            const v = rowCount > 1 ? y / (rowCount - 1) : 0.5;

            if (code === '.') {
                cells.push({
                    x,
                    y,
                    u,
                    v,
                    br: 0.16,
                    kind: 'cavity',
                    ch: '.',
                    isEdge: false,
                    nx: 0,
                    ny: 0,
                });
                continue;
            }

            if (code === 'p' || code === 'P') {
                const isBright = code === 'P';
                const ch = y === 13 && x >= 9 ? '=' : '>';
                cells.push({
                    x,
                    y,
                    u,
                    v,
                    br: isBright ? 0.95 : 0.72,
                    kind: 'prompt',
                    ch,
                    isEdge: true,
                    nx: 0,
                    ny: 0,
                });
                continue;
            }

            if (isFrameChar(code)) {
                const br = Number(code) / 9;
                const ch = br >= 0.60 ? '@' : '#';
                const { isEdge, nx, ny } = computeFrameNormal(rows, x, y);
                cells.push({
                    x,
                    y,
                    u,
                    v,
                    br,
                    kind: 'frame',
                    ch,
                    isEdge,
                    nx,
                    ny,
                });
            }
        }
    }

    return cells;
}

/** Computes the 3D sculptural pose, hover/drag offsets, and diagonal specular sweep. */
export function computeLogoPose(
    elapsedMs: number,
    ptrX: number,
    ptrY: number,
    dragYaw: number,
    dragPitch: number,
    reducedMotion: boolean,
): LogoPose {
    if (reducedMotion) {
        return {
            angleY: -0.34,
            angleX: 0.16,
            floatY: 0,
            specularPos: -2,
        };
    }

    const clampedPtrX = Math.max(-1, Math.min(1, ptrX));
    const clampedPtrY = Math.max(-1, Math.min(1, ptrY));
    const baseY = Math.sin(elapsedMs * 0.00125 - 0.85) * 0.40;
    const baseX = Math.cos(elapsedMs * 0.00095 - 0.40) * 0.16;
    const angleY = baseY + clampedPtrX * 0.44 + dragYaw;
    const angleX = Math.max(-1.05, Math.min(1.05, baseX - clampedPtrY * 0.24 + dragPitch));
    const floatY = Math.sin(elapsedMs * 0.0018) * 2.2;
    const cycle = ((elapsedMs % 4200) + 4200) % 4200;
    const specularPos = cycle < 1500 ? -0.35 + (cycle / 1500) * 1.70 : -2;

    return {
        angleY,
        angleX,
        floatY,
        specularPos,
    };
}

/** Projects a local 3D voxel coordinate through Y-then-X rotation and perspective projection. */
export function projectLogoPoint(
    lx: number,
    ly: number,
    lz: number,
    angleY: number,
    angleX: number,
    fov = 290,
): ProjectedPoint {
    const cosY = Math.cos(angleY);
    const sinY = Math.sin(angleY);
    const cosX = Math.cos(angleX);
    const sinX = Math.sin(angleX);

    const x1 = lx * cosY - lz * sinY;
    const z1 = lx * sinY + lz * cosY;
    const y2 = ly * cosX - z1 * sinX;
    const z2 = ly * sinX + z1 * cosX;

    const scale = fov / Math.max(70, fov - z2);
    return {
        x: x1 * scale,
        y: y2 * scale,
        z: z2,
        scale,
    };
}
