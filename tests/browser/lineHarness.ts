import { createServer, request as ask, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, type Page } from '@playwright/test';

import { APP_PATH } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

/**
 * The site at the other end of a line that can be cut. `page.route` would switch the browser's cache off, so this sends
 * the cache headers of the real site, or with `keeps` false what leaves the browser with nothing, like a private tab.
 */
export const openLine = async (site: string, keeps: boolean) => {
  const line = { address: '', cut: (_request: IncomingMessage) => false, gone: (_name: string) => false, lost: 0, close: () => { server.close(); server.closeAllConnections(); } };
  const server = createServer((request, response) => {
    if (line.cut(request)) {
      line.lost += 1;
      request.socket.destroy();
      return;
    }
    if (line.gone(request.url!.split('/').pop()!)) {
      response.writeHead(404).end();
      return;
    }
    ask(new URL(request.url!, site), { method: request.method }, answer => {
      const { vary: _, ...headers } = answer.headers;
      if (request.url!.includes('/assets/')) headers['cache-control'] = keeps ? 'public, max-age=31536000, immutable' : 'no-store';
      response.writeHead(answer.statusCode!, headers);
      answer.pipe(response);
    }).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  line.address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return line;
};

export const openGuide = async (page: Page, address = '') => {
  await page.goto(`${address}${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
};
export const openStep = (page: Page, id: string) => page.getByTestId(`workflow-stage-${id}`).click();
export const notice = (page: Page) => page.locator('[data-part-failed]');
/** The step itself: neither the empty frame of a step that still loads nor a notice in its place. */
export const expectStep = async (page: Page, id: string) => {
  await expect(page.locator(`.editor-stage-frame[data-stage="${id}"]`).first()).toBeVisible();
  await expect(page.getByTestId('stage-transition-frame')).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
};
