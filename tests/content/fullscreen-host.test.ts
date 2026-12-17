// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { followFullscreen } from '@/content/fullscreen-host';

function setFullscreen(el: Element | null): void {
  Object.defineProperty(document, 'fullscreenElement', { value: el, configurable: true });
  document.dispatchEvent(new Event('fullscreenchange'));
}

describe('followFullscreen', () => {
  let host: HTMLElement;
  let stop: () => void;

  beforeEach(() => {
    document.body.innerHTML = '<div id="player"><video></video></div><main></main>';
    host = document.createElement('div');
    document.body.append(host);
    stop = followFullscreen(host);
  });

  afterEach(() => {
    stop();
    setFullscreen(null);
    document.body.innerHTML = '';
  });

  it('moves into the element the page fullscreens, so it is still drawn', () => {
    const player = document.getElementById('player')!;
    setFullscreen(player);
    expect(host.parentElement).toBe(player);
  });

  it('goes back to the page when fullscreen ends', () => {
    setFullscreen(document.getElementById('player'));
    setFullscreen(null);
    expect(host.parentElement).toBe(document.body);
  });

  it('follows from one fullscreen element to another', () => {
    const main = document.querySelector('main')!;
    setFullscreen(document.getElementById('player'));
    setFullscreen(main);
    expect(host.parentElement).toBe(main);
  });

  it('stays put when the page fullscreens the bare video, which cannot hold it', () => {
    setFullscreen(document.querySelector('video'));
    expect(host.parentElement).toBe(document.body);
  });

  it('stops following once stopped', () => {
    stop();
    setFullscreen(document.getElementById('player'));
    expect(host.parentElement).toBe(document.body);
  });
});
