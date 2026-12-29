import type { Point, ProjectState } from '../types';
import {
    createCharacterBuildPlanV1,
    type BuildPlanCharacterPartV1,
    type BuildPlanObjectPartV1,
    type BuildPlanV1
} from './buildPlan';
import { SCENE_PX_PER_MM } from './coordinates';
import { buildCharacterPrintLayout } from './fabricationCharacterPrintLayout';
import { svgNumber } from './numberFormat';
import { partOutlineBounds } from './partGeometry';
import { pointInsideOutline } from './outlineContainment';
import { projectContentFingerprint } from './projectSerialization';
import { characterFabricationHoles } from './characterFabricationHoles';
import { characterPieceOutline } from './characterPieceOutline';
import { characterFabricationOutlineIssues } from './fabricationOutlineIssues';
import { circlePath, hexRgb, LETTER_PDF_PAGE, makePdfDocument, num, PDF_POINTS_PER_MM, pdfText } from './simplePdf';

export const makeCustomPartsSvg = (project: ProjectState) => {
    const kit = project.settings.physicalKit;
    const esc = (value: unknown) => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch] ?? ch));
    const layout = buildCharacterPrintLayout(project);
    const totalHeightMm = kit.sheetHeightMm * layout.pageCount;
    const point = (p: Point) => `${svgNumber(p.x)} ${svgNumber(p.y)}`;
    const path = (points: Point[]) => points.length ? `M ${point(points[0])} ${points.slice(1).map(p => `L ${point(p)}`).join(' ')} Z` : '';
    const pageY = (pageIndex: number) => pageIndex * kit.sheetHeightMm;
    const shift = (point: Point, pageIndex: number) => ({ x: point.x, y: point.y + pageY(pageIndex) });
    const pageFrames = Array.from({ length: layout.pageCount }, (_, pageIndex) => {
        const y = pageY(pageIndex);
        return `<g data-character-sheet-page="${pageIndex + 1}">
<rect x="6" y="${svgNumber(y + 6)}" width="${svgNumber(kit.sheetWidthMm - 12)}" height="${svgNumber(kit.sheetHeightMm - 12)}" rx="6" fill="none" stroke="#dbe3f0" stroke-width="0.5"/>
<text x="10" y="${svgNumber(y + 12)}" font-family="Inter,Arial" font-size="5" font-weight="900" fill="#172033">MotionCraft character cut sheet</text>
<text x="${svgNumber(kit.sheetWidthMm - 38)}" y="${svgNumber(y + 12)}" font-family="Inter,Arial" font-size="3.4" font-weight="800" fill="#64748b">Page ${pageIndex + 1}/${layout.pageCount}</text>
<text x="10" y="${svgNumber(y + kit.sheetHeightMm - 8)}" font-family="Inter,Arial" font-size="3.4" font-weight="700" fill="#64748b">${layout.parts.filter(part => part.pageIndex === pageIndex).length} parts · ${kit.holeDiameterMm}mm holes · ${layout.partPaddingMm}mm spacing</text>
</g>`;
    }).join('\n');
    const items = layout.parts.map(({ part, pageIndex, outlineMm, holeMm }) => {
        const shiftedOutline = outlineMm.map(point => shift(point, pageIndex));
        const d = path(outlineMm);
        const shiftedD = path(shiftedOutline);
        const holes = holeMm
            .map(p => shift(p, pageIndex))
            .map(p => `<circle cx="${svgNumber(p.x)}" cy="${svgNumber(p.y)}" r="${svgNumber(layout.holeRadiusMm)}" fill="#ffffff" stroke="#334155" stroke-width="0.45"/>`)
            .join('');
        return `<g data-part-id="${esc(part.id)}">
<path d="${shiftedD || d}" fill="#f8fafc" stroke="#172033" stroke-width="0.5"/>
<path d="${shiftedD || d}" fill="${esc(part.fillColor)}" opacity="0.18"/>
${holes}
</g>`;
    }).join('\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${kit.sheetWidthMm}mm" height="${totalHeightMm}mm" viewBox="0 0 ${kit.sheetWidthMm} ${totalHeightMm}" data-character-print-page="letter" data-character-print-page-count="${layout.pageCount}" data-character-print-mode="whole-character-exploded">
<metadata>${esc(JSON.stringify({ project: project.metadata.name, mode: 'custom-parts', printMode: 'whole-character-exploded', page: 'letter', pageCount: layout.pageCount, spacingMm: layout.partPaddingMm, units: 'mm', scale: layout.scale, source: 'fabricablePartOutlinePoints' }))}</metadata>
<rect width="100%" height="100%" fill="#ffffff"/>
${pageFrames}
<g data-character-exploded-sheet="true">
${items}
</g>
</svg>`;
};

const stlNum = (value: number) => Number.isFinite(value) ? Number(value.toFixed(4)) : 0;

export const CUSTOM_PARTS_STL_LIMITS = Object.freeze({
    maxCells: 100_000,
    maxFacets: 20_000,
    maxBytes: 1_300_000
});

export const makeCustomPartsStl = (project: ProjectState) => {
    const thicknessMm = 2.4;
    const holeRadiusMm = Math.max(0.5, project.settings.physicalKit.holeDiameterMm / 2);
    const cellMm = Math.max(1.5, Math.min(2.75, holeRadiusMm * 1.375));
    const header = `solid motionsmith_custom_parts_with_${project.settings.physicalKit.holeDiameterMm}mm_holes`;
    const footer = 'endsolid motionsmith_custom_parts';
    const plans: Array<{
        outlineMm: Point[];
        holesMm: Point[];
        widthMm: number;
        cols: number;
        rows: number;
    }> = [];
    let totalCells = 0;
    const fabricationHoles = characterFabricationHoles(project);
    project.partOrder.forEach(partId => {
        const part = project.parts[partId];
        if (!part?.visible) return;
        const holes = fabricationHoles.get(part.id) ?? [];
        const outline = characterPieceOutline(part, project.skeleton, holes);
        if (outline.length < 3) return;
        const bounds = partOutlineBounds(outline);
        const partScale = Math.abs(part.transform.scale || 1);
        const widthMm = bounds.width * partScale / SCENE_PX_PER_MM;
        const heightMm = bounds.height * partScale / SCENE_PX_PER_MM;
        const cols = Math.ceil(widthMm / cellMm);
        const rows = Math.ceil(heightMm / cellMm);
        const partCells = cols * rows;
        if (
            !Number.isSafeInteger(partCells) ||
            partCells < 0 ||
            totalCells + partCells > CUSTOM_PARTS_STL_LIMITS.maxCells
        ) {
            throw new Error('STL exceeds the 100,000-cell classroom limit. Use SVG or PDF.');
        }
        totalCells += partCells;
        plans.push({
            outlineMm: outline.map(p => ({
                x: (p.x - bounds.minX) * partScale / SCENE_PX_PER_MM,
                y: (p.y - bounds.minY) * partScale / SCENE_PX_PER_MM
            })),
            holesMm: holes
                .map(hole => ({
                    x: (hole.center.x - bounds.minX) * partScale / SCENE_PX_PER_MM,
                    y: (hole.center.y - bounds.minY) * partScale / SCENE_PX_PER_MM
                })),
            widthMm,
            cols,
            rows
        });
    });

    const facets: string[] = [];
    let bodyBytes = 0;
    const fixedBytes = header.length + footer.length + 3;
    // Without the usual indentation, which would take a fifth of the bytes that the file may have.
    const vertex = (x: number, y: number, z: number) => `vertex ${stlNum(x)} ${stlNum(y)} ${stlNum(z)}`;
    const tri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
        if (facets.length >= CUSTOM_PARTS_STL_LIMITS.maxFacets) {
            throw new Error('STL exceeds the 20,000-facet classroom limit. Use SVG or PDF.');
        }
        const facet = `facet normal 0 0 0\nouter loop\n${vertex(...a)}\n${vertex(...b)}\n${vertex(...c)}\nendloop\nendfacet`;
        const nextBytes = bodyBytes + (facets.length ? 1 : 0) + facet.length;
        if (fixedBytes + nextBytes > CUSTOM_PARTS_STL_LIMITS.maxBytes) {
            throw new Error('STL exceeds the 1.3 MB classroom limit. Use SVG or PDF.');
        }
        bodyBytes = nextBytes;
        facets.push(facet);
    };
    const edge = (a: [number, number], b: [number, number]) => {
        tri([a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], thicknessMm]);
        tri([a[0], a[1], 0], [b[0], b[1], thicknessMm], [a[0], a[1], thicknessMm]);
    };
    let cursorX = 0;
    plans.forEach(({ outlineMm, holesMm, widthMm, cols, rows }) => {
        const occupied = new Set<string>();
        const inside = (x: number, y: number) => pointInsideOutline({ x, y }, outlineMm, cellMm * 0.75)
            && !holesMm.some(hole => Math.hypot(x - hole.x, y - hole.y) < holeRadiusMm);
        for (let col = 0; col < cols; col += 1) {
            for (let row = 0; row < rows; row += 1) {
                const cx = (col + 0.5) * cellMm;
                const cy = (row + 0.5) * cellMm;
                if (inside(cx, cy)) occupied.add(`${col}:${row}`);
            }
        }
        const hasCell = (col: number, row: number) => occupied.has(`${col}:${row}`);
        const runsByRow: Array<Array<{ start: number; end: number }>> = [];
        for (let row = 0; row < rows; row += 1) {
            const runs: Array<{ start: number; end: number }> = [];
            let col = 0;
            while (col < cols) {
                while (col < cols && !hasCell(col, row)) col += 1;
                if (col >= cols) break;
                const startCol = col;
                while (col < cols && hasCell(col, row)) col += 1;
                runs.push({ start: startCol, end: col });
            }
            runsByRow.push(runs);
        }
        const boundaryColumns = new Set(
            runsByRow.flatMap(runs => runs.flatMap(run => [run.start, run.end])),
        );
        runsByRow.forEach((runs, row) => {
            for (const run of runs) {
                const splitColumns = new Set([run.start, run.end]);
                for (const column of boundaryColumns) {
                    if (column > run.start && column < run.end) {
                        splitColumns.add(column);
                    }
                }
                const splits = [...splitColumns].sort((a, b) => a - b);
                const y0 = row * cellMm;
                const y1 = (row + 1) * cellMm;
                edge(
                    [cursorX + run.start * cellMm, y0],
                    [cursorX + run.start * cellMm, y1],
                );
                edge(
                    [cursorX + run.end * cellMm, y1],
                    [cursorX + run.end * cellMm, y0],
                );
                for (let index = 0; index < splits.length - 1; index += 1) {
                    const startCol = splits[index];
                    const endCol = splits[index + 1];
                    const x0 = cursorX + startCol * cellMm;
                    const x1 = cursorX + endCol * cellMm;
                    tri([x0, y0, thicknessMm], [x1, y0, thicknessMm], [x1, y1, thicknessMm]);
                    tri([x0, y0, thicknessMm], [x1, y1, thicknessMm], [x0, y1, thicknessMm]);
                    tri([x0, y0, 0], [x1, y1, 0], [x1, y0, 0]);
                    tri([x0, y0, 0], [x0, y1, 0], [x1, y1, 0]);
                    if (!hasCell(startCol, row - 1)) edge([x1, y0], [x0, y0]);
                    if (!hasCell(startCol, row + 1)) edge([x0, y1], [x1, y1]);
                }
            }
        });
        cursorX += widthMm + 12;
    });
    return `${header}\n${facets.join('\n')}\n${footer}\n`;
};

export type BuildPlanPrintPart = {
    part: BuildPlanCharacterPartV1 | BuildPlanObjectPartV1;
    pageIndex: number;
    outlineMm: Point[];
    holeMm: Point[];
    /** Scene Y-up -> print millimeters Y-down; packing never rescales geometry. */
    sceneToPageMm: { scale: number; x: number; y: number };
};

const buildPlanPrintBounds = (points: Point[]) => {
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys)
    };
};

export const buildPlanCharacterPrintLayout = (plan: BuildPlanV1) => {
    const margin = 10;
    const titleBand = 22;
    const footerBand = 10;
    const partPaddingMm = 4;
    const kit = plan.profile;
    const pins = [...plan.character.fixedPins, ...plan.character.freePivots];
    // A kit build is the whole design at the kit's scale, so its character pieces are too, with holes for its pins;
    // a part pinned to the ground beam also gets holes over its beam holes (kitBuild.characterPins).
    const kitBuild = plan.kitBuild && plan.kitBuild.scale > 0 && plan.kitBuild.pinHoleMm > 0 ? plan.kitBuild : undefined;
    const beamHolesOf = (partId: string): Point[] => (kitBuild?.characterPins ?? [])
        .filter(pin => pin.partId === partId && pin.groundHole !== undefined)
        .map(pin => ({ x: (pin.xMm / kitBuild!.scale) * SCENE_PX_PER_MM, y: (pin.yMm / kitBuild!.scale) * SCENE_PX_PER_MM }));
    const withBeamHoles = (partId: string, design: Point[]) => {
        // A beam hole on a design hole is that hole: one hole, not two overlapping ones.
        const sameHole = ((kitBuild?.pinHoleMm ?? 0) / (kitBuild?.scale || 1)) * SCENE_PX_PER_MM;
        return [...design, ...beamHolesOf(partId).filter(hole => design.every(point => Math.hypot(point.x - hole.x, point.y - hole.y) >= sameHole))];
    };
    const rawParts = [...plan.character.parts, ...(plan.objects?.parts ?? [])].flatMap(part => {
        if (part.outline.length < 3) return [];
        const toRawMm = (point: Point) => ({
            x: point.x / SCENE_PX_PER_MM,
            y: -point.y / SCENE_PX_PER_MM
        });
        const outlineRawMm = part.outline.map(toRawMm);
        return [{
            part,
            outlineRawMm,
            holeRawMm: withBeamHoles('sourcePartId' in part ? part.sourcePartId : '', pins
                .filter(pin => 'sourcePartId' in part && pin.partIds.includes(part.sourcePartId))
                .map(pin => pin.scene)).map(toRawMm),
            bounds: buildPlanPrintBounds(outlineRawMm)
        }];
    });
    if (!rawParts.length) return {
        parts: [] as BuildPlanPrintPart[],
        pageCount: 1,
        scale: 1,
        partPaddingMm,
        holeRadiusMm: kit.holeDiameterMm / 2
    };
    const pageRight = kit.sheetWidthMm - margin;
    const pageBottom = kit.sheetHeightMm - footerBand;
    const maxPages = Math.max(1, rawParts.length);
    const packAtScale = (scale: number): BuildPlanPrintPart[] | null => {
        let pageIndex = 0;
        let cursorX = margin;
        let cursorY = titleBand;
        let rowHeight = 0;
        const packed: BuildPlanPrintPart[] = [];
        const newRow = () => {
            cursorX = margin;
            cursorY += rowHeight;
            rowHeight = 0;
        };
        const newPage = () => {
            pageIndex += 1;
            cursorX = margin;
            cursorY = titleBand;
            rowHeight = 0;
        };
        for (const item of rawParts) {
            const itemWidth = item.bounds.width * scale + partPaddingMm * 2;
            const itemHeight = item.bounds.height * scale + partPaddingMm * 2;
            if (itemWidth > pageRight - margin || itemHeight > pageBottom - titleBand) return null;
            if (cursorX > margin && cursorX + itemWidth > pageRight) newRow();
            if (cursorY + itemHeight > pageBottom) newPage();
            if (pageIndex >= maxPages) return null;
            const origin = {
                x: cursorX + partPaddingMm - item.bounds.minX * scale,
                y: cursorY + partPaddingMm - item.bounds.minY * scale
            };
            const toPageMm = (point: Point) => ({
                x: origin.x + point.x * scale,
                y: origin.y + point.y * scale
            });
            packed.push({
                part: item.part,
                pageIndex,
                outlineMm: item.outlineRawMm.map(toPageMm),
                holeMm: item.holeRawMm.map(toPageMm),
                sceneToPageMm: { scale: scale / SCENE_PX_PER_MM, ...origin }
            });
            cursorX += itemWidth;
            rowHeight = Math.max(rowHeight, itemHeight);
        }
        return packed;
    };
    const scale = kitBuild?.scale ?? 1;
    const parts = packAtScale(scale);
    if (!parts) throw new Error(`Character part exceeds the printable Letter area at ${Math.round(scale * 100)}% scale.`);
    return {
        parts,
        pageCount: Math.max(1, parts.reduce((count, part) => Math.max(count, part.pageIndex + 1), 1)),
        scale,
        partPaddingMm,
        holeRadiusMm: kitBuild ? kitBuild.pinHoleMm / 2 : Math.max(0.5, (kit.holeDiameterMm / 2) * scale)
    };
};

export const makeCharacterTemplatePdfPageContentsFromBuildPlan = (
    plan: BuildPlanV1,
    _sourceProjectFingerprint?: string,
    options: { painted?: boolean } = {}
) => {
    const kit = plan.profile;
    const layout = buildPlanCharacterPrintLayout(plan);
    const page = { width: 612, height: 792, margin: 38 };
    const pageScale = PDF_POINTS_PER_MM;
    const toPdf = (point: Point) => ({ x: point.x * pageScale, y: page.height - point.y * pageScale });
    const border = {
        x: 6 * pageScale,
        y: page.height - (kit.sheetHeightMm - 6) * pageScale,
        width: (kit.sheetWidthMm - 12) * pageScale,
        height: (kit.sheetHeightMm - 12) * pageScale
    };
    const pageContents = Array.from({ length: layout.pageCount }, (_, pageIndex) => {
        const sheetParts = layout.parts.filter(item => item.pageIndex === pageIndex);
        const holeLabel = sheetParts.some(item => item.holeMm.length) ? ` / ${layout.holeRadiusMm * 2} mm holes` : '';
        const commands: string[] = [
            `BT /F1 14 Tf ${num(page.margin)} ${num(page.height - 32)} Td (${pdfText(options.painted ? 'MotionCraft painted cut sheets' : 'MotionCraft character cut sheet')}) Tj ET`,
            `BT /F1 8 Tf ${num(page.margin)} ${num(page.height - 48)} Td (${pdfText(plan.projectName)}) Tj ET`,
            `BT /F1 7 Tf ${num(page.margin)} ${num(page.height - 61)} Td (${pdfText(`Sheet ${pageIndex + 1} of ${layout.pageCount} / Print at 100% scale${holeLabel}`)}) Tj ET`,
            `0.86 0.89 0.94 RG 0.5 w ${num(border.x)} ${num(border.y)} ${num(border.width)} ${num(border.height)} re S`
        ];
        sheetParts.forEach(({ part, outlineMm, holeMm }) => {
        const mapped = outlineMm.map(toPdf);
        if (mapped.length) {
            commands.push(`0.10 0.16 0.28 RG ${options.painted ? hexRgb(part.fillColor) : '0.97 0.98 1.00'} rg 0.7 w`);
            commands.push(`${num(mapped[0].x)} ${num(mapped[0].y)} m ${mapped.slice(1).map(p => `${num(p.x)} ${num(p.y)} l`).join(' ')} h ${options.painted ? 'S' : 'B'}`);
            const label = { x: Math.min(...mapped.map(point => point.x)), y: Math.min(...mapped.map(point => point.y)) - 7 };
            commands.push(`0.29 0.33 0.43 rg BT /F1 6 Tf ${num(label.x)} ${num(label.y)} Td (${pdfText(part.name)}) Tj ET`);
        }
        holeMm.forEach(point => {
            const center = toPdf(point);
            const radius = Math.max(1.2, layout.holeRadiusMm * pageScale);
            commands.push('0.10 0.16 0.28 RG 1 1 1 rg 0.5 w');
            commands.push(`${circlePath(center.x, center.y, radius)} B`);
        });
        });
        commands.push(`0.39 0.45 0.55 rg BT /F1 7 Tf ${num(page.margin)} ${num(30)} Td (${pdfText(`${layout.parts.filter(item => item.pageIndex === pageIndex).length} parts / page ${pageIndex + 1} of ${layout.pageCount}`)}) Tj ET`);
        return commands.join('\n');
    });
    return pageContents;
};

export const makeCharacterTemplatePdfFromBuildPlan = (
    plan: BuildPlanV1,
    sourceProjectFingerprint?: string
) => makePdfDocument(
    makeCharacterTemplatePdfPageContentsFromBuildPlan(plan, sourceProjectFingerprint),
    LETTER_PDF_PAGE,
    { title: `${plan.projectName} / character outlines`, subject: `Source plan ${plan.sourceDigest}; Project ${sourceProjectFingerprint ?? 'unspecified'}` }
);

export const makeCustomPartsPdf = (project: ProjectState) => {
    const outlineIssues = characterFabricationOutlineIssues(project);
    if (outlineIssues.length) throw new Error(outlineIssues.map(issue => issue.message).join('\n'));
    const plan = createCharacterBuildPlanV1(project);
    return makeCharacterTemplatePdfFromBuildPlan(plan, projectContentFingerprint(project));
};
