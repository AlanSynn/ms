// Devices of a class for browser tests: the local class Worker (scripts/class-dev-server.ts) and its seeded class.
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

export const classRequests = (page: Page) => {
  const seen: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.includes('/api/')) seen.push(request.url()); });
  return seen;
};

type Seed = { classId: string; teacherToken: string };
export const readSeed = () => JSON.parse(readFileSync(process.env.CLASS_SPACE_SEED!, 'utf8')) as Seed;
/**
 * A new group in the seeded class for each run, so parallel runs and repeats never
 * see each other's projects (a class holds at most 40 groups).
 */
export const newGroup = async (request: APIRequestContext, name = 'Table') => {
  const { classId, teacherToken } = readSeed();
  const run = test.info();
  const response = await request.post(`${process.env.MOTIONCRAFT_CLASS_API}/api/teacher/classes/${classId}/groups`, {
    headers: { 'X-MotionCraft-Class': '1', Cookie: `mc_teacher=${teacherToken}` },
    data: { name: `${name} ${run.parallelIndex + 1}-${run.repeatEachIndex + 1}-${run.retry + 1}` },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json() as { group: { id: string; name: string; code: string } }).group;
};
/** The group's projects, as the teacher page reads them. */
export const projectsOf = async (request: APIRequestContext, groupId: string) => {
  const { classId, teacherToken } = readSeed();
  const response = await request.get(`${process.env.MOTIONCRAFT_CLASS_API}/api/teacher/classes/${classId}`, {
    headers: { 'X-MotionCraft-Class': '1', Cookie: `mc_teacher=${teacherToken}` },
  });
  const { groups } = await response.json() as { groups: { id: string; projects: { id: string; name: string; rev: number; head: { versionId: string } | null }[] }[] };
  return groups.find(group => group.id === groupId)!.projects;
};

export const classDevice = async (browser: Browser, baseURL: string | undefined, userAgent?: string, serviceWorkers: 'allow' | 'block' = 'block') => {
  const context: BrowserContext = await browser.newContext({
    baseURL, userAgent, serviceWorkers, acceptDownloads: true, viewport: { width: 1366, height: 768 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  // The replacement safeguard asks before current work is replaced; the student agrees.
  const asked: string[] = [];
  page.on('dialog', dialog => { asked.push(dialog.message()); void dialog.accept(); });
  return { context, page, asked, requests: classRequests(page) };
};
