import type { ArtworkDocument, ArtworkOperation, Bounds, Point } from '../../types';

export type ArtworkCanvas = HTMLCanvasElement | OffscreenCanvas;
type ArtworkContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type ArtworkClip =
  | { kind: 'none' }
  | { kind: 'contour'; points: readonly Readonly<Point>[]; holes?: readonly { center: Readonly<Point>; radius: number }[] };
export type ArtworkResolution = { width: number; height: number };
export type ArtworkCompositeInput = {
  document: ArtworkDocument;
  assets: { texture?: CanvasImageSource };
  targetFrame: Bounds;
  clip: ArtworkClip;
  resolution: ArtworkResolution;
  baseColor?: string;
  createCanvas?: (width: number, height: number) => ArtworkCanvas;
};

// At most 32 MiB for the two RGBA surfaces used by one composite. Print callers
// report an oversized result instead of silently lowering the requested DPI.
export const ARTWORK_RASTER_LIMITS = Object.freeze({ edge: 4096, pixels: 4_000_000 });

export const createArtworkCanvas = (width: number, height: number): ArtworkCanvas => {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  throw new Error('A Canvas 2D surface is required to render artwork.');
};

export const disposeArtworkCanvas = (canvas: ArtworkCanvas) => {
  canvas.width = 0;
  canvas.height = 0;
};

const contextFor = (canvas: ArtworkCanvas): ArtworkContext => {
  const context = canvas.getContext('2d') as ArtworkContext | null;
  if (!context) throw new Error('Artwork preview could not start. Try opening the editor again.');
  return context;
};

const stroke = (context: ArtworkContext, points: readonly Readonly<Point>[], width: number) => {
  if (!points.length) return;
  context.lineWidth = width;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  if (points.length === 1 || points.every(point => point.x === points[0].x && point.y === points[0].y)) {
    context.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }
  context.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) context.lineTo(point.x, point.y);
  context.stroke();
};

const replayArtworkOperation = (context: ArtworkContext, operation: ArtworkOperation) => {
  context.save();
  context.globalCompositeOperation = operation.kind === 'erase' ? 'destination-out' : 'source-over';
  context.fillStyle = context.strokeStyle = 'color' in operation ? operation.color : '#000000';
  if (operation.kind === 'brush' || operation.kind === 'erase') stroke(context, operation.points, operation.width);
  else if (operation.kind === 'line') stroke(context, [operation.from, operation.to], operation.width);
  else {
    const x = Math.min(operation.from.x, operation.to.x), y = Math.min(operation.from.y, operation.to.y);
    const width = Math.abs(operation.to.x - operation.from.x), height = Math.abs(operation.to.y - operation.from.y);
    if (operation.kind === 'rectangle') context.fillRect(x, y, width, height);
    else if (width > 0 && height > 0) {
      context.beginPath();
      context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.restore();
};

const setOwnerTransform = (context: ArtworkContext, target: Bounds, resolution: ArtworkResolution) => {
  const sx = resolution.width / target.width, sy = resolution.height / target.height;
  context.setTransform(sx, 0, 0, -sy, -target.x * sx, (target.y + target.height) * sy);
};

const applyClip = (context: ArtworkContext, clip: ArtworkClip) => {
  if (clip.kind === 'none') return;
  if (clip.points.length < 3) throw new Error('Artwork needs a valid cut outline.');
  context.beginPath();
  context.moveTo(clip.points[0].x, clip.points[0].y);
  for (const point of clip.points.slice(1)) context.lineTo(point.x, point.y);
  context.closePath();
  for (const hole of clip.holes ?? []) {
    context.moveTo(hole.center.x + hole.radius, hole.center.y);
    context.arc(hole.center.x, hole.center.y, hole.radius, 0, Math.PI * 2);
    context.closePath();
  }
  context.clip('evenodd');
};

type ArtworkInk = Pick<ArtworkCompositeInput, 'document' | 'assets' | 'targetFrame' | 'resolution'>;

/** Paints the original picture and then every stroke on an empty surface of their own. */
const paintInk = (context: ArtworkContext, { document, assets, targetFrame, resolution }: ArtworkInk) => {
  if (document.sourceImage && !assets.texture) throw new Error('Original artwork could not be loaded. Your painting is unchanged.');
  context.save();
  setOwnerTransform(context, targetFrame, resolution);
  if (document.sourceImage && assets.texture) {
    const source = document.sourceImage.frame;
    context.save();
    // Image row 0 belongs at the owner's top (positive Y), with no mirrored back.
    context.translate(source.x, source.y + source.height);
    context.scale(1, -1);
    context.drawImage(assets.texture, 0, 0, source.width, source.height);
    context.restore();
  }
  for (const operation of document.operations) replayArtworkOperation(context, operation);
  context.restore();
};

/** Cuts ink out along the outline and puts the base color behind it, on an empty surface. */
export const cutOutInk = (
  context: ArtworkContext,
  ink: ArtworkCanvas,
  { targetFrame, clip, resolution, baseColor }: Pick<ArtworkCompositeInput, 'targetFrame' | 'clip' | 'resolution' | 'baseColor'>,
) => {
  context.save();
  setOwnerTransform(context, targetFrame, resolution);
  applyClip(context, clip);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(ink, 0, 0);
  if (baseColor) {
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = baseColor;
    context.fillRect(0, 0, resolution.width, resolution.height);
  }
  context.restore();
};

/**
 * The ink in the editor. What is finished is kept, and a stroke in progress goes on a copy of it, so that each of its
 * pictures costs one stroke and not the original picture and every stroke before.
 */
export const createInkLayer = () => {
  let kept: ArtworkCanvas | undefined;
  let copy: ArtworkCanvas | undefined;
  let painted: readonly unknown[] = [];
  return {
    of: (ink: ArtworkInk, strokeInProgress?: ArtworkOperation): ArtworkCanvas => {
      const { document, assets, targetFrame, resolution } = ink;
      const { x, y, width, height } = targetFrame;
      const wanted = [document, assets.texture, x, y, width, height, resolution.width, resolution.height];
      if (!kept || wanted.some((value, index) => value !== painted[index])) {
        kept ??= createArtworkCanvas(resolution.width, resolution.height);
        Object.assign(kept, resolution); // Which empties it, too.
        painted = [];
        paintInk(contextFor(kept), ink);
        painted = wanted;
      }
      if (!strokeInProgress) return kept;
      copy ??= createArtworkCanvas(resolution.width, resolution.height);
      if (copy.width !== resolution.width || copy.height !== resolution.height) Object.assign(copy, resolution);
      const context = contextFor(copy);
      context.save();
      context.globalCompositeOperation = 'copy';
      context.drawImage(kept, 0, 0);
      setOwnerTransform(context, targetFrame, resolution);
      replayArtworkOperation(context, strokeInProgress);
      context.restore();
      return copy;
    },
    dispose: () => {
      for (const canvas of [kept, copy]) if (canvas) disposeArtworkCanvas(canvas);
      kept = copy = undefined;
    },
  };
};

/**
 * One front-side compositor for editing, Three textures and print. Ink replays on
 * an isolated transparent surface. Erase affects only earlier ink; the substrate
 * is placed beneath the completed ink, and physical clipping never edits source.
 */
export const compositeArtwork = (input: ArtworkCompositeInput): ArtworkCanvas => {
  const { targetFrame, resolution: { width, height } } = input;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
      || width > ARTWORK_RASTER_LIMITS.edge || height > ARTWORK_RASTER_LIMITS.edge
      || width * height > ARTWORK_RASTER_LIMITS.pixels) {
    throw new Error('Artwork is too large at this resolution. Use a smaller physical piece.');
  }
  if (![targetFrame.x, targetFrame.y, targetFrame.width, targetFrame.height].every(Number.isFinite)
      || targetFrame.width <= 0 || targetFrame.height <= 0) throw new Error('Artwork target frame is invalid.');
  const createCanvas = input.createCanvas ?? createArtworkCanvas;
  const ink = createCanvas(width, height);
  let result: ArtworkCanvas | undefined;
  try {
    paintInk(contextFor(ink), input);
    result = createCanvas(width, height);
    cutOutInk(contextFor(result), ink, input);
    return result;
  } catch (error) {
    if (result) disposeArtworkCanvas(result);
    throw error;
  } finally {
    disposeArtworkCanvas(ink);
  }
};
