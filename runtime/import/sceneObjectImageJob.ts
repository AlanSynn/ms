import type { Point, ProjectState, SceneObject } from "../../types";
import { createPortableProjectBlob } from "../persistence/projectDownloadJob";
import type { Job } from "../workerOrHere";
import { dataUrl, importedPictureUrl, pictureOnly, pictureOrientation, storedJpeg } from "./importedPicture";
import {
  assertLocalSceneObjectSvg,
  fitSceneObjectImageDimensions,
  importedObjectName,
  PHOTO_TOO_LARGE,
  rasterImageDimensions,
  SCENE_OBJECT_IMAGE_LIMITS,
  sceneObjectSvgDimensions,
  validateSceneObjectImageDimensions,
  validateSceneObjectImageFile,
  type ImageDimensions,
} from "./sceneObjectImagePolicy";

export type SceneObjectImageWorkerRequest = {
  type: "create-object";
  generationId: number;
  file: File;
  objectId: string;
  project?: ProjectState;
};

export type SceneObjectImageWorkerResponse =
  | {
      type: "result";
      generationId: number;
      object: SceneObject;
    }
  | { type: "error"; generationId: number; message: string };

type DecodedImage = {
  image: CanvasImageSource;
  close: () => void;
};

const readDimensions = async (file: File, mimeType: string) => {
  const header = new Uint8Array(
    await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer(),
  );
  const dimensions = rasterImageDimensions(header, mimeType);
  if (!dimensions) throw new Error("Object image dimensions could not be read.");
  return dimensions;
};

/**
 * A JPEG decoder can leave out pixels while it reads, in steps of an eighth. A whole photo of 48 megapixels takes 190 MB.
 * Undefined where the browser has no such decoder (Safari), or for a photo that it does not take.
 */
const decodeSmaller = async (file: File, stored: ImageDimensions, scale: number) => {
  const eighths = Math.ceil(scale * 8);
  if (eighths > 7 || typeof ImageDecoder === "undefined") return undefined;
  const decoder = new ImageDecoder({
    data: await storedJpeg(file),
    type: "image/jpeg",
    desiredWidth: Math.ceil(stored.width * eighths / 8),
    desiredHeight: Math.ceil(stored.height * eighths / 8),
  });
  return decoder.decode().then(({ image }) => image, () => undefined).finally(() => decoder.close());
};

/** Where right and down in the stored picture point once it is upright, for each orientation from 1 to 8. */
const TURNS = [[1, 0, 0, 1], [-1, 0, 0, 1], [-1, 0, 0, -1], [1, 0, 0, -1], [0, 1, 1, 0], [0, 1, -1, 0], [0, -1, -1, 0], [0, -1, 1, 0]];

/**
 * A phone photo: larger than a project keeps, or stored lying on its side. It is drawn once, upright
 * and at a size that fits, and the drawing has nothing else of the file in it.
 */
const redrawnPhoto = async (file: File, mimeType: string, stored: ImageDimensions) => {
  const orientation = await pictureOrientation(file);
  const upright = orientation >= 5 ? { width: stored.height, height: stored.width } : stored;
  const { compressedBytes, maxSourceEdge, maxSourcePixels, maxDecodedPixels, redrawnEdge } = SCENE_OBJECT_IMAGE_LIMITS;
  const pixels = upright.width * upright.height;
  const tooLarge = file.size > compressedBytes || Math.max(upright.width, upright.height) > maxSourceEdge || pixels > maxSourcePixels;
  if (!tooLarge && orientation === 1) return undefined;
  if (pixels > maxDecodedPixels) throw new Error(PHOTO_TOO_LARGE);
  const size = tooLarge ? fitSceneObjectImageDimensions(upright, redrawnEdge) : upright;
  const smaller = mimeType === "image/jpeg" ? await decodeSmaller(file, stored, size.width / upright.width) : undefined;
  const image = smaller ?? await createImageBitmap(file, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high" });
  const canvas = new OffscreenCanvas(size.width, size.height);
  try {
    // Drawn once and read once: on the graphics chip that would only be another copy.
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Photo could not be drawn.");
    if (smaller) {
      const [a, b, c, d] = TURNS[orientation - 1];
      context.setTransform(a, b, c, d, a + c < 0 ? size.width : 0, b + d < 0 ? size.height : 0);
      context.imageSmoothingQuality = "high";
    }
    context.drawImage(image, 0, 0, ...(smaller && orientation >= 5 ? [size.height, size.width] : [size.width, size.height]) as [number, number]);
    const type = mimeType === "image/jpeg" ? "image/jpeg" : "image/png";
    const blob = await canvas.convertToBlob({ type, quality: 0.9 });
    return { file: new File([blob], file.name, { type }), mimeType: type, size, url: dataUrl(pictureOnly(new Uint8Array(await blob.arrayBuffer())), type) };
  } finally {
    image.close();
    canvas.width = 0; canvas.height = 0;
  }
};

const decodeImage = async (
  file: File,
  mimeType: string,
  output: ImageDimensions,
): Promise<DecodedImage> => {
  if (
    mimeType !== "image/svg+xml" &&
    typeof ImageDecoder !== "undefined" &&
    await ImageDecoder.isTypeSupported(mimeType)
  ) {
    const decoder = new ImageDecoder({
      data: file.stream(),
      type: mimeType,
      desiredWidth: output.width,
      desiredHeight: output.height,
    });
    try {
      await decoder.tracks.ready;
      const result = await decoder.decode({ frameIndex: 0, completeFramesOnly: true });
      return {
        image: result.image,
        close: () => {
          result.image.close();
          decoder.close();
        },
      };
    } catch (error) {
      decoder.close();
      throw error;
    }
  }
  const bitmap = await createImageBitmap(file, {
    resizeWidth: output.width,
    resizeHeight: output.height,
    resizeQuality: "medium",
  });
  return { image: bitmap, close: () => bitmap.close() };
};

const fallbackContour = (width: number, height: number): Point[] => [
  { x: -width / 2, y: -height / 2 },
  { x: width / 2, y: -height / 2 },
  { x: width / 2, y: height / 2 },
  { x: -width / 2, y: height / 2 },
];

const imageContour = (
  pixels: Uint8ClampedArray,
  pixelWidth: number,
  pixelHeight: number,
  width: number,
  height: number,
) => {
  let alphaVariance = 0;
  for (let index = 3; index < pixels.length; index += 4) {
    alphaVariance += Math.abs(pixels[index] - 255);
  }
  const alphaDriven = alphaVariance > pixels.length * 0.002;
  let minX = pixelWidth;
  let minY = pixelHeight;
  let maxX = -1;
  let maxY = -1;
  const isForeground = (x: number, y: number) => {
    const index = (y * pixelWidth + x) * 4;
    const luma =
      0.299 * pixels[index] +
      0.587 * pixels[index + 1] +
      0.114 * pixels[index + 2];
    return alphaDriven
      ? pixels[index + 3] > 12
      : pixels[index + 3] > 12 && luma < 246;
  };
  for (let y = 0; y < pixelHeight; y += 1) {
    for (let x = 0; x < pixelWidth; x += 1) {
      if (!isForeground(x, y)) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return fallbackContour(width, height);
  const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const bins: Array<{ x: number; y: number; d2: number } | null> = Array(48).fill(null);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (!isForeground(x, y)) continue;
      const dx = x - center.x;
      const dy = y - center.y;
      const angle = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
      const index = Math.min(
        bins.length - 1,
        Math.floor((angle / (Math.PI * 2)) * bins.length),
      );
      const d2 = dx * dx + dy * dy;
      if (!bins[index] || d2 > bins[index]!.d2) bins[index] = { x, y, d2 };
    }
  }
  const points = bins.flatMap((point) =>
    point
      ? [{
          x: (point.x / pixelWidth - 0.5) * width,
          y: (0.5 - point.y / pixelHeight) * height,
        }]
      : [],
  );
  return points.length >= 3 ? points : fallbackContour(width, height);
};

const buildSceneObject = (
  file: File,
  mimeType: string,
  objectId: string,
  sourceDimensions: ImageDimensions,
  textureUrl: string,
  contourPoints?: Point[],
): SceneObject => {
  const size = 118;
  const ratio = sourceDimensions.width / sourceDimensions.height;
  const bounds = ratio >= 1
    ? { width: size, height: size / ratio }
    : { width: size * ratio, height: size };
  return {
    id: objectId,
    ...importedObjectName(file.name, mimeType),
    shape: "block",
    fabrication: "decoration",
    fasteners: 2,
    textureUrl,
    contourPoints: contourPoints ?? fallbackContour(bounds.width, bounds.height),
    contourSource: "imported",
    transform: { x: 112, y: 142, rotation: 0, scale: 1 },
    bounds,
    fillColor: "#c4b5fd",
    opacity: 0.96,
    visible: true,
    locked: false,
    zIndex: 20,
  };
};

export const runSceneObjectImageJob = async (
  file: File,
  objectId: string,
  project?: ProjectState,
): Promise<SceneObject> => {
  const mimeType = validateSceneObjectImageFile(file);
  const finish = (object: SceneObject) => {
    if (project) {
      // A preserved original may be larger than a preview. Reuse the Save/Open
      // byte, aggregate-image and round-trip gates before committing the owner.
      try {
        createPortableProjectBlob({ ...project,
          sceneObjects: { ...project.sceneObjects, [object.id]: object },
          sceneObjectOrder: project.sceneObjectOrder.includes(object.id)
            ? project.sceneObjectOrder : [...project.sceneObjectOrder, object.id],
        });
      } catch (error) {
        // The project was fine until this picture came, so a full project is what the student can act on.
        const full = error instanceof Error && /combined 8 megapixel|classroom file limit/.test(error.message);
        throw full ? new Error("Too many pictures. Remove one.") : error;
      }
    }
    return object;
  };
  if (mimeType === "image/svg+xml") {
    const svgText = await file.text();
    assertLocalSceneObjectSvg(svgText);
    const sourceDimensions = validateSceneObjectImageDimensions(
      sceneObjectSvgDimensions(svgText),
    );
    return finish(buildSceneObject(
      file,
      mimeType,
      objectId,
      sourceDimensions,
      await importedPictureUrl(file, mimeType),
    ));
  }
  const stored = await readDimensions(file, mimeType);
  const photo = await redrawnPhoto(file, mimeType, stored);
  const sourceDimensions = validateSceneObjectImageDimensions(photo?.size ?? stored);
  const textureDimensions = fitSceneObjectImageDimensions(
    sourceDimensions,
    SCENE_OBJECT_IMAGE_LIMITS.textureEdge,
  );
  const decoded = await decodeImage(photo?.file ?? file, photo?.mimeType ?? mimeType, textureDimensions);
  let contourCanvas: OffscreenCanvas | undefined;
  try {
    // The source at its own size; preview and contour resolution never become it.
    const textureUrl = photo?.url ?? await importedPictureUrl(file, mimeType);

    const size = 118;
    const ratio = sourceDimensions.width / sourceDimensions.height;
    const bounds = ratio >= 1
      ? { width: size, height: size / ratio }
      : { width: size * ratio, height: size };
    const contourDimensions = fitSceneObjectImageDimensions(
      sourceDimensions,
      SCENE_OBJECT_IMAGE_LIMITS.contourEdge,
    );
    contourCanvas = new OffscreenCanvas(
      contourDimensions.width,
      contourDimensions.height,
    );
    const contourContext = contourCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    let contourPoints = fallbackContour(bounds.width, bounds.height);
    if (contourContext) {
      contourContext.drawImage(
        decoded.image,
        0,
        0,
        contourCanvas.width,
        contourCanvas.height,
      );
      const pixels = contourContext.getImageData(
        0,
        0,
        contourCanvas.width,
        contourCanvas.height,
      ).data;
      contourPoints = imageContour(
        pixels,
        contourCanvas.width,
        contourCanvas.height,
        bounds.width,
        bounds.height,
      );
    }
    return finish(buildSceneObject(
      file,
      mimeType,
      objectId,
      sourceDimensions,
      textureUrl,
      contourPoints,
    ));
  } finally {
    decoded.close();
    if (contourCanvas) { contourCanvas.width = 0; contourCanvas.height = 0; }
  }
};

/** Answers one request, in the worker or in the app itself (`runtime/workerOrHere.ts`). */
export const answerSceneObjectImage: Job<SceneObjectImageWorkerRequest, SceneObjectImageWorkerResponse> = async (data, post) => {
  try {
    post({
      type: "result",
      generationId: data.generationId,
      object: await runSceneObjectImageJob(data.file, data.objectId, data.project),
    });
  } catch (error) {
    post({
      type: "error",
      generationId: data.generationId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
