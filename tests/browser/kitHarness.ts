// Shared steps for the kit browser specs (docs/kit-pilot.md): opening guides and project files,
// device kits, and kit definitions written the way the kit reader expects them.
import { expect, type Page, type TestInfo } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import type { ProjectState } from '../../types';
import type { KitDefinition } from '../../utils/kitDefinition';
import { SCENE_PX_PER_MM } from '../../utils/coordinates';
import { createGuideProject } from '../../utils/guideFigures';
import { applyProjectAction, createDefaultMechanism, serializeProject } from '../../utils/project';
import { writeAutosaveSnapshot } from '../../utils/projectAutosaveTransactions';
import { dismissStartupAnnouncement } from './startupHarness';

export const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
export const KIT_PILOT = process.env.KIT_PILOT_E2E !== '0';
export const DEVICE_KITS_KEY = 'motionsmith.kits.v1';

export const pageErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
};

export const openLesson = async (page: Page, lesson = 'waving-arm') => {
  await page.goto(`${APP_PATH}?lesson=${lesson}`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
};

/** Saves the project as a file and opens it from Getting Started, as a student does at the next class. */
export const openProjectFile = async (page: Page, testInfo: TestInfo, name: string, project: ProjectState) => {
  const file = testInfo.outputPath(`${name}.motioncraft`);
  await writeFile(file, serializeProject(project));
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open Project', exact: true }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByTestId('status-bar')).toContainText('Loaded project');
};

/**
 * Leaves the project as this browser's autosave and recovers it from Getting Started. Recovery checks
 * a kit's envelope only (utils/kitEnvelope.ts), unlike Open Project, which reads every field.
 */
export const recoverBrowserBackup = async (page: Page, project: ProjectState) => {
  const values = new Map<string, string>();
  const result = writeAutosaveSnapshot(project, {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  });
  expect(result.status).toBe('saved');
  await page.addInitScript(entries => {
    if (sessionStorage.getItem('kit-backup-seeded')) return;
    for (const [key, value] of entries) localStorage.setItem(key, value);
    sessionStorage.setItem('kit-backup-seeded', 'yes');
  }, [...values]);
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('recover-browser-backup').click();
  await expect(page.getByTestId('status-bar')).toHaveText('Recovered browser backup');
};

export const withKit = (project: ProjectState, kit: KitDefinition) => applyProjectAction(project, { type: 'set_build_kit', kit });

/** A guide that somebody made their own: it stays as it is when the kit changes, so a kit can be wrong for it. */
export const ownProject = (id: Parameters<typeof createGuideProject>[0]): ProjectState => {
  const project = createGuideProject(id);
  return { ...project, metadata: { ...project.metadata, classroomLessonId: undefined } };
};

/** The waving arm driven by a gear crank, whose links share one kind of pin. One hole up, its pins miss the body. */
export const gearCrankArm = (): ProjectState => {
  const project = createGuideProject('waving-arm');
  const [old] = project.mechanisms;
  const { targetPartId, targetPathId, targetAnchorJointId, outputs, visible, enabled } = old;
  const crank = { ...createDefaultMechanism('gear_linkage', old.id), targetPartId, targetPathId, targetAnchorJointId, outputs, visible, enabled };
  const anchorY = crank.anchorY! + project.settings.physicalKit.gridPitchMm * SCENE_PX_PER_MM;
  return { ...project, mechanisms: [{ ...crank, anchorY }] };
};

/** A teacher kit of punched strips, in the reader's key order. */
export const teacherKit = (
  id: string,
  revision: number,
  name: string,
  holes: { pitchMm: number; longestStripMm: number },
  extra: Partial<Pick<KitDefinition, 'board' | 'gears'>> = {},
): KitDefinition => ({
  format: 'motioncraft-kit',
  version: 1,
  id,
  revision,
  name,
  holes: { made: 'punch', ...holes },
  joint: { kind: 'fastener', widthMm: 3, partsPerPin: 4 },
  fixedOnAxle: false,
  gears: extra.gears ?? null,
  board: extra.board ?? null,
  printing: true,
});

export const setDeviceKits = (page: Page, kits: readonly KitDefinition[]) =>
  page.evaluate(([key, value]) => localStorage.setItem(key, value), [DEVICE_KITS_KEY, JSON.stringify(kits)] as const);

export const buildWith = (page: Page) => page.getByLabel('Build with');

/** Options, with Build with read again from this device. */
export const goOptions = async (page: Page) => {
  await page.getByTestId('workflow-stage-options').click();
  await expect(page.getByTestId('build-with')).toBeVisible();
};

/** Leaves Options and comes back, so Build with reads the device list again. */
export const reopenOptions = async (page: Page) => {
  await page.getByTestId('workflow-stage-project').click();
  await goOptions(page);
};
