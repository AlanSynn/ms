import type { BodyPartLayer, ProjectState, SceneObject } from '../types';
import type { PDFOperator } from 'pdf-lib';
import { artworkCanvasPixels, disposeArtworkCanvas, rasterizeOwnerArtwork } from '../runtime/artwork/artworkRaster';
import { buildPlanSourceDigest, type BuildPlanV1 } from './buildPlan';
import { buildPlanArtworkSourceDigest, buildTargetArtworkRevision } from './buildPlanArtwork';
import {
    buildPlanCharacterPrintLayout,
    makeCharacterTemplatePdfPageContentsFromBuildPlan,
    type BuildPlanPrintPart,
} from './fabricationCustomParts';
import {
    buildPartLocalToPdf,
    buildPartPrintLocalHoles,
    buildPartPrintRasterFrame,
    buildPartPrintResolution,
    buildPartSceneToLocal,
    PAINT_PRINT_PPI,
} from './fabricationArtworkPlacement';
import { LETTER_PDF_PAGE, makePdfDocument, PDF_POINTS_PER_MM } from './simplePdf';

type PaintRasterRequest = Parameters<typeof rasterizeOwnerArtwork>[0];
export type PrintArtworkRasterizer = (request: PaintRasterRequest) => Promise<Pick<ImageData, 'width' | 'height' | 'data'>>;

const rasterizePrintArtwork: PrintArtworkRasterizer = async request => {
    const canvas = await rasterizeOwnerArtwork(request);
    try { return artworkCanvasPixels(canvas); }
    finally { disposeArtworkCanvas(canvas); }
};

/** The browser compresses faster than the PDF library, and piece by piece, so the page answers in between. */
const deflate = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(
    new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate')),
).arrayBuffer());

const assertActive = (signal?: AbortSignal) => {
    if (signal?.aborted) throw new DOMException('Build canceled.', 'AbortError');
};

/** Generated from retained owner-local commands at physical print size, never a viewport. */
export const makePaintedPartsPdfFromBuildPlan = async (
    plan: BuildPlanV1,
    source: ProjectState,
    sourceProjectFingerprint: string,
    options: { signal?: AbortSignal; rasterize?: PrintArtworkRasterizer } = {},
) => {
    if (plan.sourceDigest !== buildPlanSourceDigest(source, plan.scope, plan.lane) ||
        plan.artworkSourceDigest !== buildPlanArtworkSourceDigest(source, plan.scope)) {
        throw new Error('Project changed. Build the current artwork again.');
    }
    assertActive(options.signal);
    const pdf = await import('./pdfLibrary');
    const document = await pdf.PDFDocument.create();
    const layout = buildPlanCharacterPrintLayout(plan);
    const overlayBytes = new TextEncoder().encode(makePdfDocument(
        makeCharacterTemplatePdfPageContentsFromBuildPlan(plan, sourceProjectFingerprint, { painted: true }),
    ));
    // embedPdf defaults to page 0; every packed sheet needs its own vector layer.
    const overlays = await document.embedPdf(overlayBytes, Array.from({ length: layout.pageCount }, (_, index) => index));
    const placementRecords: Array<Record<string, unknown>> = [];

    /** The pixels go in as they are. The library's own way opens a PNG again and compresses all pictures at once. */
    const embedPixels = async ({ width, height, data }: Awaited<ReturnType<PrintArtworkRasterizer>>) => {
        const colors = new Uint8Array(width * height * 3);
        const opacity = new Uint8Array(width * height);
        for (let pixel = 0; pixel < opacity.length; pixel += 1) {
            colors[pixel * 3] = data[pixel * 4];
            colors[pixel * 3 + 1] = data[pixel * 4 + 1];
            colors[pixel * 3 + 2] = data[pixel * 4 + 2];
            opacity[pixel] = data[pixel * 4 + 3];
        }
        const register = async (bytes: Uint8Array<ArrayBuffer>, dictionary: object) => {
            const image = { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, BitsPerComponent: 8, ...dictionary };
            return document.context.register(typeof CompressionStream === 'undefined'
                ? document.context.flateStream(bytes, image)
                : document.context.stream(await deflate(bytes), { ...image, Filter: 'FlateDecode' }));
        };
        return register(colors, { ColorSpace: 'DeviceRGB', SMask: await register(opacity, { ColorSpace: 'DeviceGray' }) });
    };

    const pageClip = (item: BuildPlanPrintPart): PDFOperator[] => {
        const point = (p: { x: number; y: number }) => ({ x: p.x * PDF_POINTS_PER_MM, y: LETTER_PDF_PAGE.height - p.y * PDF_POINTS_PER_MM });
        const outline = item.outlineMm.map(point);
        const operations = [pdf.moveTo(outline[0].x, outline[0].y), ...outline.slice(1).map(p => pdf.lineTo(p.x, p.y)), pdf.closePath()];
        const r = layout.holeRadiusMm * PDF_POINTS_PER_MM;
        const k = r * 0.5522847498;
        for (const hole of item.holeMm) {
            const { x, y } = point(hole);
            operations.push(pdf.moveTo(x + r, y),
                pdf.appendBezierCurve(x + r, y + k, x + k, y + r, x, y + r),
                pdf.appendBezierCurve(x - k, y + r, x - r, y + k, x - r, y),
                pdf.appendBezierCurve(x - r, y - k, x - k, y - r, x, y - r),
                pdf.appendBezierCurve(x + k, y - r, x + r, y - k, x + r, y), pdf.closePath());
        }
        operations.push(pdf.clipEvenOdd(), pdf.endPath());
        return operations;
    };

    for (let pageIndex = 0; pageIndex < layout.pageCount; pageIndex += 1) {
        const page = document.addPage([LETTER_PDF_PAGE.width, LETTER_PDF_PAGE.height]);
        for (const item of layout.parts.filter(part => part.pageIndex === pageIndex)) {
            assertActive(options.signal);
            const reference = item.part.artwork;
            const owner: BodyPartLayer | SceneObject = reference.ownerKind === 'part'
                ? source.parts[reference.ownerId] : source.sceneObjects[reference.ownerId];
            if (!owner || buildTargetArtworkRevision(owner) !== reference.revision) {
                throw new Error(`${item.part.name}: artwork changed. Build again.`);
            }
            const targetFrame = buildPartPrintRasterFrame(item);
            const resolution = buildPartPrintResolution(item, targetFrame);
            const matrix = buildPartLocalToPdf(item);
            const pixels = await (options.rasterize ?? rasterizePrintArtwork)({
                owner, targetFrame,
                clip: {
                    kind: 'contour',
                    points: item.part.outline.map(point => buildPartSceneToLocal(item, point)),
                    holes: buildPartPrintLocalHoles(item, layout.holeRadiusMm),
                },
                resolution, baseColor: owner.fillColor, signal: options.signal,
            });
            assertActive(options.signal);
            const picture = page.node.newXObject('Image', await embedPixels(pixels));
            page.pushOperators(pdf.pushGraphicsState(), ...pageClip(item),
                pdf.concatTransformationMatrix(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f),
                pdf.concatTransformationMatrix(targetFrame.width, 0, 0, targetFrame.height, targetFrame.x, targetFrame.y),
                pdf.drawObject(picture), pdf.popGraphicsState());
            placementRecords.push({ ownerKind: reference.ownerKind, ownerId: reference.ownerId, revision: reference.revision, pageIndex, localToPage: matrix, frame: targetFrame, resolution });
        }
        // Vector strokes, true physical holes and labels follow the artwork.
        page.drawPage(overlays[pageIndex], { x: 0, y: 0 });
    }
    document.setTitle(`${plan.projectName} / painted cut sheets`);
    document.setSubject(JSON.stringify({ sourceDigest: plan.sourceDigest, artworkSourceDigest: plan.artworkSourceDigest, sourceProjectFingerprint, ppi: PAINT_PRINT_PPI, frontSide: true }));
    assertActive(options.signal);
    return {
        pdf: await document.saveAsBase64({ dataUri: true }),
        placements: placementRecords,
        pageCount: layout.pageCount,
    };
};
