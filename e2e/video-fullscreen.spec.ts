import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { launchExtension, type ExtensionProfile } from './support/profile';

/**
 * Video notes in fullscreen. A player that fullscreens its own container (Udemy, most custom
 * players) draws only that container, so Hamesh's layer has to move inside it or the note box
 * never shows. Requires `pnpm build` first.
 */

const VIDEO = fs.readFileSync(path.resolve(import.meta.dirname, 'fixtures', 'test-video.mp4'));

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Player</title>
<style>#player{position:relative;width:480px;background:#000}video{display:block;width:100%}
#player:fullscreen{width:100vw;height:100vh}#player:fullscreen video{height:100%}</style></head>
<body><div id="player"><video data-testid="v" src="/v.mp4" muted></video>
<button id="fs" style="position:absolute;right:8px;bottom:8px">Fullscreen</button></div>
<script>document.getElementById('fs').onclick=()=>document.getElementById('player').requestFullscreen()</script>
</body></html>`;

function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url?.startsWith('/v.mp4')) {
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Length', VIDEO.length);
        res.end(VIDEO);
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(PAGE);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}/player`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

async function openPage(profile: ExtensionProfile, url: string): Promise<Page> {
  const page = await profile.context.newPage();
  await page.addInitScript(() => {
    (window as Window & { __ready?: Promise<void> }).__ready = new Promise<void>((resolve) =>
      window.addEventListener('hamesh:ready', () => resolve(), { once: true }),
    );
  });
  await page.goto(url);
  await page.evaluate(() => (window as Window & { __ready?: Promise<void> }).__ready);
  return page;
}

test.describe('Hamesh video notes in fullscreen', () => {
  let profile: ExtensionProfile | undefined;
  let server: Awaited<ReturnType<typeof startServer>>;

  test.beforeEach(async () => {
    server = await startServer();
    profile = await launchExtension('video-fullscreen');
  });
  test.afterEach(async () => {
    await profile?.close();
    await server.close();
  });

  test('the note box is drawn inside the fullscreen player, and back on the page after', async () => {
    const page = await openPage(profile!, server.url);
    await page.locator('#fs').click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('player');

    await page.evaluate(() => window.dispatchEvent(new CustomEvent('hamesh:activate-video')));
    await expect(page.locator('.hm-card textarea')).toBeVisible();
    expect(
      await page.evaluate(() => !!document.fullscreenElement?.querySelector('hamesh-ui')),
    ).toBe(true);

    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    await expect
      .poll(() => page.evaluate(() => document.querySelector('hamesh-ui')?.parentElement?.tagName))
      .toBe('BODY');
  });
});
