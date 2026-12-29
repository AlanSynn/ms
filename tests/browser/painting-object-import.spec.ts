import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { assertProjectRoundTrip } from '../../utils/projectSerialization';
import { dismissStartupAnnouncement } from './startupHarness';
import { APP_PATH, drawMark, paintHead, pixel, saveFile } from './paintingHarness';

test.use({ viewport: { width: 1366, height: 768 }, trace: 'on' });

declare global {
  interface Window {
    __objectOriginalGate: { hold: boolean; waiting: Array<() => void>; release(): void };
  }
}

const originalSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768" viewBox="0 0 1024 768">\n  <path d="M0 0H1024V768H0Z" fill="#2389da"/>\n</svg>';
type ImageFile = { name: string; mimeType: string; buffer: Buffer };
const importObject = async (page: Page, file: ImageFile) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('character-add-scene-object').click();
  await (await chooser).setFiles(file);
  await expect(page.getByTestId('scene-object-image-input')).toHaveValue('');
};
const objectNamed = (page: Page, name: string) => page.locator('[data-testid^="scene-object-item-"]')
  .filter({ hasText: name });
const fileMenu = async (page: Page) => {
  const button = page.getByTestId('command-menu-file');
  if (!await button.evaluate(element => (element.parentElement as HTMLDetailsElement).open)) await button.click();
};

test('Import object keeps original PNG JPEG and SVG bytes through painting and file-only continuation', async ({ page, browser, baseURL }, info) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open starter rig', exact: true }).click();
  // Browser encoders produce real native-size sources. No screenshot or worker
  // derivative is used as expected source data.
  const rasters = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 768;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#2389da'; context.fillRect(0, 0, 1024, 768);
    context.fillStyle = '#ffd166'; context.fillRect(700, 500, 160, 160);
    const values = ['image/png', 'image/jpeg'].map(mimeType => ({ mimeType, data: canvas.toDataURL(mimeType, 0.93) }));
    canvas.width = 0; canvas.height = 0;
    return values;
  });
  const originals = [...rasters.map(({ mimeType, data }, index) => ({
    name: index === 0 ? 'Original PNG.png' : 'Original JPEG.jpg', mimeType,
    buffer: Buffer.from(data.split(',')[1], 'base64'), data,
  })), { name: 'Original SVG.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(originalSvg),
    data: `data:image/svg+xml;base64,${Buffer.from(originalSvg).toString('base64')}` }];
  for (const original of originals) {
    await importObject(page, original);
    await expect(objectNamed(page, original.name.replace(/\.[^.]+$/, ''))).toHaveCount(1);
  }
  const imported = await saveFile(page, info, 'three-original-assets');
  expect(imported.project.sceneObjectOrder).toHaveLength(3);
  for (const [index, id] of imported.project.sceneObjectOrder.entries()) {
    const object = imported.project.sceneObjects[id];
    expect(object.textureUrl).toBe(originals[index].data);
    expect(object.bounds).toEqual({ width: 118, height: 88.5 });
    expect(await page.evaluate(async source => {
      const image = new Image(); image.src = source; await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, object.textureUrl!)).toEqual([1024, 768]);
  }
  const id = imported.project.sceneObjectOrder[0];
  await page.getByTestId(`scene-object-item-${id}`).click();
  await page.getByTestId('character-draw-paint').click();
  await expect.poll(() => pixel(page, { x: -15, y: 0 })).toEqual([35, 137, 218, 255]);
  await drawMark(page, [{ x: -24, y: 0 }, { x: 24, y: 0 }]);
  await page.getByRole('button', { name: 'Eraser', exact: true }).click();
  await drawMark(page, [{ x: 0, y: 8 }, { x: 0, y: -8 }]);
  await expect.poll(() => pixel(page, { x: -15, y: 0 })).toEqual([239, 71, 111, 255]);
  await expect.poll(() => pixel(page, { x: 0, y: 0 })).not.toEqual([239, 71, 111, 255]);
  const painted = await saveFile(page, info, 'original-painted-class-one');
  expect(painted.project.sceneObjects[id].textureUrl).toBe(originals[0].data);
  expect(painted.project.sceneObjects[id].contourPoints).toEqual(imported.project.sceneObjects[id].contourPoints);
  expect(painted.project.sceneObjects[id].artwork!.operations.map(operation => operation.kind)).toEqual(['brush', 'erase']);

  const clean = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    const next = await clean.newPage();
    await next.goto(APP_PATH); await dismissStartupAnnouncement(next);
    const chooser = next.waitForEvent('filechooser');
    await next.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open Project', exact: true }).click();
    await (await chooser).setFiles(painted.file);
    await expect(next.getByTestId('status-bar')).toContainText('Loaded project');
    assertProjectRoundTrip(painted.project, (await saveFile(next, info, 'original-reopened')).project);
    await next.getByTestId('workflow-stage-character').click();
    await next.getByTestId(`scene-object-item-${id}`).click();
    await next.getByTestId('character-draw-paint').click();
    await expect.poll(() => pixel(next, { x: -15, y: 0 })).toEqual([239, 71, 111, 255]);
    await next.getByRole('button', { name: 'Brush', exact: true }).click();
    await next.getByRole('button', { name: 'Paint color #06a77d', exact: true }).click();
    await drawMark(next, [{ x: 0, y: 0 }]);
    await expect.poll(() => pixel(next, { x: 0, y: 0 })).toEqual([6, 167, 125, 255]);
    const continued = await saveFile(next, info, 'original-painted-class-two');
    expect(continued.project.sceneObjects[id].textureUrl).toBe(originals[0].data);
    expect(continued.project.sceneObjects[id].artwork!.operations.slice(0, 2)).toEqual(painted.project.sceneObjects[id].artwork!.operations);
    expect(continued.project.sceneObjects[id].artwork!.operations).toHaveLength(3);
    expect(continued.project.sceneObjects[id].artwork!.frame).toEqual(painted.project.sceneObjects[id].artwork!.frame);
  } finally { await clean.close(); }
});

test('Import object keeps the picture of a photo and drops where and when it was taken', async ({ page }, info) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open starter rig', exact: true }).click();
  const picture = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 96; canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#2389da'; context.fillRect(0, 0, 96, 64);
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  }), 'base64');
  // The Exif block a phone adds: a date and a place. Only its text matters here;
  // `tests/imported-picture.test.ts` covers real blocks in every format.
  const taken = Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0\0\0\0\x002026:12:25 10:30:15 GPS 33.7756 N', 'latin1');
  const photo = Buffer.concat([picture.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, taken.length + 2]), taken, picture.subarray(2),
    Buffer.from('ftypmp42 motion video')]);
  await importObject(page, { name: 'IMG_20261225_103015.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(objectNamed(page, 'Photo')).toHaveCount(1);
  const { file, project } = await saveFile(page, info, 'photo');
  const [object] = Object.values(project.sceneObjects);
  expect(object.name).toBe('Photo');
  expect(object.textureUrl).toBe(`data:image/jpeg;base64,${picture.toString('base64')}`);
  expect(await readFile(file, 'utf8')).not.toMatch(/IMG_|20261225|103015/);
});

test('late object import cannot cross same-project edits lesson reset or New Project', async ({ page }, info) => {
  // Delay a real named worker result, including a callback already queued before
  // worker termination. Validation, source bytes, and object creation stay real.
  await page.addInitScript(() => {
    const gate = { hold: false, waiting: [] as Array<() => void>,
      release() { this.hold = false; for (const deliver of this.waiting.splice(0)) deliver(); },
    };
    window.__objectOriginalGate = gate;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (options?.name !== 'motionsmith-scene-object-image') return;
        let listener: Worker['onmessage'] = null;
        Object.defineProperty(this, 'onmessage', { get: () => listener, set: next => { listener = next; } });
        this.addEventListener('message', event => {
          const captured = listener;
          if (!captured) return;
          const deliver = () => captured.call(this, event);
          if (gate.hold) gate.waiting.push(deliver); else deliver();
        });
      }
    };
  });
  await page.goto(APP_PATH); await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-card-guided').click();
  await page.getByTestId('guided-project-card-waving-arm').click();
  await paintHead(page);
  await drawMark(page, [{ x: -20, y: 12 }, { x: 20, y: 12 }]);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const before = await saveFile(page, info, 'before-late-object');
  const pendingFile = { name: 'Late object.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(originalSvg) };
  const holdImport = async () => {
    await page.evaluate(() => { window.__objectOriginalGate.hold = true; });
    await importObject(page, pendingFile);
    await expect.poll(() => page.evaluate(() => window.__objectOriginalGate.waiting.length)).toBe(1);
  };
  await holdImport();
  await paintHead(page);
  await expect(page.getByTestId('character-status-dock')).toContainText('Project changed. Import object again.');
  await page.getByRole('button', { name: 'Paint color #06a77d', exact: true }).click();
  await drawMark(page, [{ x: 0, y: -12 }]);
  const edited = await saveFile(page, info, 'paint-during-object-import');
  expect(edited.project.metadata.id).toBe(before.project.metadata.id);
  expect(edited.project.parts.head.artwork!.operations).toHaveLength(2);
  await page.evaluate(() => window.__objectOriginalGate.release());
  assertProjectRoundTrip(edited.project, (await saveFile(page, info, 'after-late-object-edit')).project);
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  // Retrying against the current aggregate works and clears the retry message.
  await importObject(page, { ...pendingFile, name: 'Current object.svg' });
  await expect(objectNamed(page, 'Current object')).toHaveCount(1);
  await expect(page.getByTestId('character-status-dock')).toHaveCount(0);
  const retried = await saveFile(page, info, 'current-object-retry');
  expect(retried.project.sceneObjectOrder).toHaveLength(1);
  expect(retried.project.parts.head.artwork).toEqual(edited.project.parts.head.artwork);

  // Reset replaces the aggregate while Character stays mounted.
  await holdImport();
  page.once('dialog', dialog => dialog.accept());
  await fileMenu(page); await page.getByTestId('command-reset-lesson').click();
  await expect(page.getByTestId('status-bar')).toContainText('Lesson reset');
  const reset = await saveFile(page, info, 'reset-before-late-object');
  expect(reset.project.metadata.classroomLessonId).toBe(before.project.metadata.classroomLessonId);
  expect(reset.project.parts.head.artwork).toBeUndefined();
  expect(reset.project.sceneObjectOrder).toHaveLength(0);
  await page.evaluate(() => window.__objectOriginalGate.release());
  assertProjectRoundTrip(reset.project, (await saveFile(page, info, 'reset-after-late-object')).project);

  await holdImport();
  page.once('dialog', dialog => dialog.accept());
  await fileMenu(page); await page.locator('[data-command-id="project.new"]').click();
  await expect(page.getByTestId('status-bar')).toContainText('New project');
  await expect(page.getByTestId('character-part-item-head')).toHaveCount(0);
  const empty = await saveFile(page, info, 'new-before-late-object');
  await page.evaluate(() => window.__objectOriginalGate.release());
  const afterNew = await saveFile(page, info, 'new-after-late-object');
  assertProjectRoundTrip(empty.project, afterNew.project);
  expect(afterNew.project.sceneObjectOrder).toHaveLength(0);
  expect(afterNew.project.metadata.id).not.toBe(before.project.metadata.id);
});

/** What a camera adds to a JPEG that lies on its side: Exif with an orientation, and the place it was taken. */
const cameraFile = (jpeg: Buffer, orientation: number) => {
  const exif = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0', 'latin1'), Buffer.from([orientation, 0, 0, 0, 0, 0, 0]), Buffer.from('GPS 33.7756')]);
  const length = Buffer.alloc(2); length.writeUInt16BE(exif.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, exif, jpeg.subarray(2)]);
};

test('Import object takes a phone photo and a tablet screen capture, upright and at a size a project keeps', async ({ page }, info) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open starter rig', exact: true }).click();
  // The left half of the stored picture is red. Held sideways (6), that half is the top.
  const drawn = await page.evaluate(() => [[4032, 3024, 'image/jpeg'], [2360, 1640, 'image/png']].map(([width, height, type]) => {
    const canvas = document.createElement('canvas');
    canvas.width = width as number; canvas.height = height as number;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#0000ff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#ff0000'; context.fillRect(0, 0, canvas.width / 2, canvas.height);
    return canvas.toDataURL(type as string, 0.9).split(',')[1];
  }));
  const [photo, capture] = drawn.map(data => Buffer.from(data, 'base64'));
  await importObject(page, { name: 'Sideways.jpg', mimeType: 'image/jpeg', buffer: cameraFile(photo, 6) });
  await expect(objectNamed(page, 'Sideways')).toHaveCount(1);
  await importObject(page, { name: 'Capture.png', mimeType: 'image/png', buffer: capture });
  await expect(objectNamed(page, 'Capture')).toHaveCount(1);

  const { project } = await saveFile(page, info, 'phone-photo');
  const kept = await Promise.all(project.sceneObjectOrder.map(async id => {
    const object = project.sceneObjects[id];
    const picture = await page.evaluate(async url => {
      const image = await createImageBitmap(await (await fetch(url)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const at = (x: number, y: number) => { const [red, , blue] = context.getImageData(x, y, 1, 1).data; return red > blue ? 'red' : 'blue'; };
      return { width: image.width, height: image.height, topRight: at(image.width - 9, 9), bottomLeft: at(9, image.height - 9) };
    }, object.textureUrl!);
    return { name: object.name, ...picture, shape: object.bounds.width / object.bounds.height, type: object.textureUrl!.slice(5, 15), clean: !Buffer.from(object.textureUrl!.split(',')[1], 'base64').includes('GPS') };
  }));
  expect(kept).toEqual([
    { name: 'Sideways', width: 1200, height: 1600, topRight: 'red', bottomLeft: 'blue', shape: expect.closeTo(3 / 4, 2), type: 'image/jpeg', clean: true },
    { name: 'Capture', width: 1600, height: 1112, topRight: 'blue', bottomLeft: 'red', shape: expect.closeTo(2360 / 1640, 2), type: 'image/png;', clean: true },
  ]);
});

// A project takes four such photos.
for (const turns of [[1, 2, 3, 4], [5, 6, 7, 8]]) {
  test(`a large photo is the right way up, however the camera was held (${turns[0]} to ${turns[3]})`, async ({ page }, info) => {
    await page.goto(APP_PATH);
    await dismissStartupAnnouncement(page);
    await page.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open starter rig', exact: true }).click();
    const taken = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 3000; canvas.height = 2000;
      const context = canvas.getContext('2d')!;
      ['#2389da', '#ffd166', '#ef476f', '#06a77d'].forEach((color, index) => {
        context.fillStyle = color; context.fillRect(index % 2 * 1500, index > 1 ? 1000 : 0, 1500, 1000);
      });
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
    }), 'base64');
    for (const turn of turns) {
      await importObject(page, { name: `Held ${turn}.jpg`, mimeType: 'image/jpeg', buffer: cameraFile(taken, turn) });
      await expect(objectNamed(page, `Held ${turn}`)).toHaveCount(1);
    }
    const { project } = await saveFile(page, info, 'held');
    const look = (address: string) => page.evaluate(async source => {
      const picture = new Image(); picture.src = source; await picture.decode();
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40;
      const context = canvas.getContext('2d')!; context.drawImage(picture, 0, 0, 40, 40);
      return { size: [picture.naturalWidth, picture.naturalHeight], corners: [10, 30].flatMap(y => [10, 30].flatMap(x => [...context.getImageData(x, y, 1, 1).data])) };
    }, address);
    for (const [index, turn] of turns.entries()) {
      const kept = await look(project.sceneObjects[project.sceneObjectOrder[index]].textureUrl!);
      // An <img> turns the camera's own file, so it shows what is right.
      const right = await look(`data:image/jpeg;base64,${cameraFile(taken, turn).toString('base64')}`);
      expect(kept.size, `held ${turn}`).toEqual(turn < 5 ? [1600, 1067] : [1067, 1600]);
      expect(Math.max(...kept.corners.map((value, at) => Math.abs(value - right.corners[at]))), `held ${turn}: ${kept.corners} for ${right.corners}`).toBeLessThan(8);
    }
  });
}
