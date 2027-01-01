// Several computers in one project at the same time (docs/class-space.md, "Working together"), in the production preview with
// a local class Worker and real WebSockets, and with plain requests where a network lets none through. Each browser context is
// one computer.
import { expect, test, type Browser, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { ProjectState } from '../../types';
import { editsBetween } from '../../utils/sharedEdits';
import { classDevice, newGroup, projectsOf } from './classHarness';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const step = (page: Page, id: string) => page.getByTestId(`workflow-stage-${id}`).click();
const people = (page: Page) => page.getByTestId('live-people').getByRole('listitem');
const rotation = (page: Page) => page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
const choosePart = async (page: Page, part: string) => {
  await step(page, 'character');
  await page.getByTestId(`character-part-item-${part}`).click();
};
const turn = async (page: Page, part: string, degrees: number) => {
  await choosePart(page, part);
  await rotation(page).fill(String(degrees));
};
const openGuide = async (page: Page) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-card-guided').click();
  await page.getByTestId('guided-project-card-waving-arm').click();
};
const invite = async (page: Page) => {
  await step(page, 'project');
  await page.getByTestId('live-invite').click();
  await page.getByTestId('live-copy').click();
  return new URL(await page.evaluate(() => navigator.clipboard.readText()));
};
/** What a school's network does to a WebSocket: it refuses it, or opens it and lets nothing through. */
const refuse = (context: BrowserContext) => context.routeWebSocket(/\/api\/live\//, line => line.close());
const swallow = (context: BrowserContext) => context.routeWebSocket(/\/api\/live\//, () => undefined);
/** The project as Save Project writes it. */
const saved = async (page: Page) => {
  await page.getByTestId('command-menu-file').click();
  const pending = page.waitForEvent('download');
  await page.getByTestId('command-download-snapshot').click();
  return JSON.parse(await readFile((await (await pending).path())!, 'utf8')).project as ProjectState;
};
const expectAlike = (pages: Page[]) => expect.poll(async () => {
  const [first, ...others] = await Promise.all(pages.map(saved));
  return others.flatMap(other => editsBetween(first, other).map(({ key }) => key));
}, 'every computer has the same project').toEqual([]);

test.skip(process.env.CLASS_SPACE_E2E !== '1', 'needs a VITE_CLASS_SPACE=1 build and the local class Worker (bun run test:browser:class)');

test('three computers change one project: a link, a code, a stroke that nobody disturbs, and Undo of what was done here', async ({ browser, baseURL }) => {
  const [a, b, c] = [await classDevice(browser, baseURL), await classDevice(browser, baseURL), await classDevice(browser, baseURL)];
  const loaded: string[] = [];
  a.page.on('request', request => loaded.push(request.url()));
  await openGuide(a.page);
  await step(a.page, 'project');
  await expect(a.page.getByTestId('work-together')).toContainText('Everyone with the code can change this project.');
  expect(loaded.filter(url => /liveSpace|\/api\//.test(url)), 'nothing of it loads before somebody uses it').toEqual([]);
  const link = await invite(a.page);
  const code = link.hash.replace('#with=', '');
  await expect(a.page.getByTestId('live-code-shown')).toHaveText(code);

  // The link works on a first visit, and the code does not stay in the address.
  await b.page.goto(`${link.pathname}${link.hash}`);
  await expect(people(b.page)).toHaveCount(2);
  await expect(b.page.getByTestId('getting-started-dialog')).toHaveCount(0);
  expect(new URL(b.page.url()).hash).toBe('');
  expect(b.asked, 'nothing was open').toEqual([]);

  // Somebody with work of their own is asked, and it is kept.
  await openGuide(c.page);
  await turn(c.page, 'head', 33);
  await step(c.page, 'project');
  await c.page.getByTestId('live-code').fill('zzz zzz');
  await c.page.getByTestId('live-join').click();
  await expect(c.page.getByTestId('live-note')).toHaveText('Check the code. Nobody works with this one now.');
  await c.page.getByTestId('live-code').fill(`${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase());
  const recovery = c.page.waitForEvent('download');
  await c.page.getByTestId('live-join').click();
  expect((await recovery).suggestedFilename()).toMatch(/^Waving-arm-recovery-\d+\.motioncraft$/);
  expect(c.asked).toEqual(['Join Waving arm? Current work will be kept in Earlier versions and a recovery copy.']);
  await expect(people(c.page)).toHaveCount(3);
  await expect(people(a.page)).toHaveCount(3);
  await expect(people(a.page).first()).toHaveAttribute('title', 'Orange, you');
  await choosePart(c.page, 'head');
  await expect(rotation(c.page), 'the project of the others').toHaveValue('0');
  await expect(people(a.page).last(), 'where somebody is stands in words too').toHaveText('Green, in Character');

  // One draws a path, and meanwhile the others change parts. The stroke goes on, and nothing moves under the hand.
  await step(a.page, 'path');
  const path = a.page.getByTestId('path-three-puppet-state');
  await expect(path).toHaveAttribute('data-three-renderer', 'webgl');
  await a.page.getByTestId('novice-path-panel').getByRole('button', { name: 'Draw free path', exact: true }).click();
  await expect(path).toHaveAttribute('data-camera-preset', 'front');
  const box = (await a.page.getByTestId('path-three-puppet-canvas').boundingBox())!;
  const [x, y] = [box.x + box.width * 0.65, box.y + box.height * 0.42];
  await a.page.mouse.move(x, y);
  await a.page.mouse.down();
  await a.page.mouse.move(x + 32, y - 22, { steps: 4 });
  await turn(b.page, 'left_foot_part', 14);
  await turn(c.page, 'head', 25);
  await a.page.mouse.move(x + 56, y + 12, { steps: 4 });
  await expect(path).toHaveAttribute('data-path-gesture-draft', 'active');
  await a.page.mouse.move(x + 12, y + 35, { steps: 4 });
  await a.page.mouse.up();
  await expect(a.page.getByTestId('free-draw-status')).toContainText('Path ready');
  await expectAlike([a.page, b.page, c.page]);
  const together = await saved(a.page);
  expect([together.parts.left_foot_part.transform.rotation, together.parts.head.transform.rotation]).toEqual([14, 25]);
  expect(Object.values(together.paths)[0].points.length).toBeGreaterThan(5);

  // What somebody else has chosen has their color and its word around it.
  await choosePart(a.page, 'head');
  await choosePart(b.page, 'left_foot_part');
  await expect.poll(() => a.page.getByTestId('character-part-item-left_foot_part').evaluate(item => getComputedStyle(item, '::after').content)).toBe('"Purple"');

  // Undo goes back only over what was done on this computer.
  await b.page.keyboard.press('ControlOrMeta+z');
  await expect(rotation(b.page)).toHaveValue('-8');
  await expectAlike([a.page, b.page, c.page]);
  expect((await saved(c.page)).parts.head.transform.rotation).toBe(25);

  // Everybody can leave, and each has the whole project.
  await step(b.page, 'project');
  await b.page.getByTestId('live-leave').click();
  await expect(b.page.getByTestId('live-invite')).toBeVisible();
  await expect(people(a.page)).toHaveCount(2);
  await turn(b.page, 'head', 3);
  await a.page.waitForTimeout(500);
  expect((await saved(a.page)).parts.head.transform.rotation).toBe(25);
  await Promise.all([a, b, c].map(({ context }) => context.close()));
});

test('a lost connection: work goes on, and two versions are never put together without asking', async ({ browser, baseURL }) => {
  const [a, b] = [await classDevice(browser, baseURL), await classDevice(browser, baseURL)];
  await openGuide(a.page);
  const link = await invite(a.page);
  await b.page.goto(`${link.pathname}${link.hash}`);
  await expect(people(a.page)).toHaveCount(2);
  await expect(b.page.getByTestId('workflow-stage-path'), 'the project of the others is open').toHaveAttribute('aria-current', 'step');
  await choosePart(b.page, 'head');
  await expect(rotation(b.page)).toBeVisible();
  await b.context.setOffline(true);
  await expect(b.page.getByTestId('live-lost')).toHaveText('No connection. Keep working.', { timeout: 20_000 });
  await turn(b.page, 'head', 40);
  await b.context.setOffline(false);
  await expect(b.page.getByTestId('live-lost')).toHaveCount(0);
  await expectAlike([a.page, b.page]);
  expect((await saved(a.page)).parts.head.transform.rotation, 'only one side changed something').toBe(40);

  await b.context.setOffline(true);
  await expect(b.page.getByTestId('live-lost')).toBeVisible({ timeout: 20_000 });
  await turn(b.page, 'head', 50);
  await turn(a.page, 'head', 60);
  await a.page.waitForTimeout(500);
  await b.context.setOffline(false);
  const question = b.page.getByTestId('live-choose-dialog');
  await expect(question).toBeVisible();
  await question.getByTestId('live-decide-later').click();
  await expect(b.page.getByTestId('live-choose')).toContainText('Choose a version');
  await expect(rotation(b.page)).toHaveValue('50');
  await b.page.getByTestId('live-choose').getByRole('button').click();
  await question.getByTestId('live-use-theirs').click();
  await expect(people(b.page)).toHaveCount(2);
  await expect(rotation(b.page)).toHaveValue('60');
  // The version that lost is there to go back to.
  await step(b.page, 'project');
  await b.page.getByTestId('project-earlier-versions').click();
  await expect(b.page.getByText('Before replacing project')).toBeVisible();
  await Promise.all([a, b].map(({ context }) => context.close()));
});

test('schools that let no WebSocket through: the same work together, without a question, from the start and in the middle', async ({ browser, baseURL }) => {
  const [a, b, c] = [await classDevice(browser, baseURL), await classDevice(browser, baseURL), await classDevice(browser, baseURL)];
  await swallow(a.context);
  await refuse(b.context);
  // This one worked at first.
  const lines: WebSocketRoute[] = [];
  let blocked = false;
  await c.context.routeWebSocket(/\/api\/live\//, line => { if (blocked) void line.close(); else { line.connectToServer(); lines.push(line); } });
  await openGuide(a.page);
  await step(a.page, 'project');
  await a.page.getByTestId('live-invite').click();
  await expect(a.page.getByTestId('live-code-shown'), 'a WebSocket that says nothing costs three seconds, once').toBeVisible({ timeout: 5_000 });
  await a.page.getByTestId('live-copy').click();
  const link = new URL(await a.page.evaluate(() => navigator.clipboard.readText()));
  for (const { page } of [b, c]) await page.goto(`${link.pathname}${link.hash}`);
  for (const { page } of [a, b, c]) await expect(people(page)).toHaveCount(3);

  await Promise.all([turn(a.page, 'head', 11), turn(b.page, 'left_foot_part', 12), turn(c.page, 'right_foot_part', 13)]);
  await expectAlike([a.page, b.page, c.page]);
  blocked = true;
  await Promise.all(lines.map(line => line.close()));
  await turn(c.page, 'head', 21);
  await turn(a.page, 'right_foot_part', 23);
  await expectAlike([a.page, b.page, c.page]);
  const { parts } = await saved(b.page);
  expect([parts.head, parts.left_foot_part, parts.right_foot_part].map(({ transform }) => transform.rotation)).toEqual([21, 12, 23]);
  await a.context.setOffline(true);
  await expect(a.page.getByTestId('live-lost')).toBeVisible({ timeout: 20_000 });
  await turn(a.page, 'head', 31);
  await a.context.setOffline(false);
  await expect(a.page.getByTestId('live-lost')).toHaveCount(0);
  await expectAlike([a.page, b.page, c.page]);

  // A page that closes just after a change. The others get it, and see at once that somebody left.
  await turn(a.page, 'head', 41);
  await a.page.goto('about:blank');
  await expect(people(b.page)).toHaveCount(2);
  await choosePart(b.page, 'head');
  await expect(rotation(b.page)).toHaveValue('41');
  for (const { page } of [b, c]) await expect(page.getByTestId('live-lost')).toHaveCount(0);
  await Promise.all([a, b, c].map(({ context }) => context.close()));
});

for (const network of ['open', 'without WebSockets']) test(`a group at two computers, network ${network}: nobody waits for the other, one of them saves, and the class has everything`, async ({ browser, baseURL, request }) => {
  const group = await newGroup(request, `Together ${network}`);
  const join = async (of: Browser) => {
    const device = await classDevice(of, baseURL);
    if (network !== 'open') await refuse(device.context);
    await device.page.goto(`${APP_PATH}?lesson=waving-arm#join=${group.code}`);
    await dismissStartupAnnouncement(device.page);
    await device.page.getByTestId('class-join').click();
    return device;
  };
  const chip = (page: Page) => page.getByTestId('status-bar').getByTestId('class-status');
  const versions = (requests: string[]) => requests.filter(url => /\/projects\/[^/]+\/versions$/.test(url)).length;
  const a = await join(browser);
  await a.page.getByTestId('class-start').click();
  await expect(chip(a.page)).toHaveAttribute('data-class-status', 'saved');
  const b = await join(browser);
  await b.page.getByTestId('class-project-option').click();
  await expect(people(b.page)).toHaveCount(2);
  await expect(b.page.getByTestId('class-lease-dialog'), 'nobody hears that somebody else is editing').toHaveCount(0);
  await expect(chip(b.page)).toHaveText('Saved to class');

  await step(b.page, 'project');
  await expect(b.page.getByTestId('live-names')).toContainText('Orange');
  await expect(b.page.getByTestId('live-invite'), 'the group has its card').toHaveCount(0);
  await expect(b.page.getByTestId('live-code-shown')).toHaveCount(0);

  await Promise.all([turn(a.page, 'head', 21), turn(b.page, 'left_foot_part', 22)]);
  await expectAlike([a.page, b.page]);
  await expect(chip(b.page)).toHaveAttribute('data-class-status', 'saving');
  // A change of the step saves at once, on the computer that saves.
  await step(b.page, 'path');
  await step(a.page, 'path');
  for (const { page } of [a, b]) await expect(chip(page)).toHaveAttribute('data-class-status', 'saved');
  expect([versions(a.requests), versions(b.requests)], 'exactly one computer saves').toEqual([2, 0]);
  expect((await projectsOf(request, group.id)).map(({ rev }) => rev)).toEqual([2]);

  // The one that saved closes the page, and the other one saves now.
  await a.page.goto('about:blank');
  await turn(b.page, 'head', 77);
  await step(b.page, 'path');
  await expect(chip(b.page)).toHaveAttribute('data-class-status', 'saved');
  expect((await projectsOf(request, group.id)).map(({ rev }) => rev)).toEqual([3]);

  // A page that closes at once after a change has no time to save. The room has it, and the next one saves it.
  await turn(b.page, 'head', 78);
  await b.page.waitForTimeout(100);
  await b.page.goto('about:blank');
  const c = await join(browser);
  await c.page.getByTestId('class-project-option').click();
  await choosePart(c.page, 'head');
  await expect(rotation(c.page)).toHaveValue('78');
  await step(c.page, 'path');
  await expect(chip(c.page)).toHaveAttribute('data-class-status', 'saved');
  expect((await projectsOf(request, group.id)).map(({ rev }) => rev)).toEqual([4]);
  expect([...a.asked, ...b.asked, ...c.asked]).toEqual([]);
  await Promise.all([a, b, c].map(({ context }) => context.close()));
});
