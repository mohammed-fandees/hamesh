// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { udemyAdapter } from '@/content/video-adapters/udemy';
import { getMatchingAdapter } from '@/content/video-adapters/registry';

function setLocation(href: string): void {
  Object.defineProperty(window, 'location', {
    value: new URL(href),
    writable: true,
    configurable: true,
  });
}

/** The shape Udemy's player has: a container marked `data-purpose`, the video, and a control bar
 *  holding a seek slider. Class names are the build-hashed ones the real page carries. */
function mountPlayer(opts: { controls?: 'shown' | 'faded'; label?: string } = {}): void {
  const wrapper =
    opts.controls === 'faded'
      ? '_control-bar-wrapper_16d8l_28 _control-bar-inactive_16d8l_56'
      : '_control-bar-wrapper_16d8l_28';
  document.body.innerHTML = `
    <div class="_media-player_1kbii_22" role="region" aria-label="${opts.label ?? 'C03v2-promo.mp4'}"
         data-purpose="media-player-container">
      <video class="_video_1kbii_50"></video>
      <div class="_controls-container_16d8l_17">
        <div class="${wrapper}">
          <div id="volume" role="slider" aria-label="Volume"></div>
          <div id="seek" role="slider" aria-label="Seek"></div>
        </div>
      </div>
    </div>`;
  const rect = (width: number) => () => ({ width, height: 8, top: 300, left: 10 }) as DOMRect;
  document.getElementById('seek')!.getBoundingClientRect = rect(456);
  document.getElementById('volume')!.getBoundingClientRect = rect(60);
}

/** The lecture player as it is on a real lecture page: `shaka-video-player`, the seek bar named by
 *  its purpose, and the control bar marked `user-inactive` when it fades. */
function mountLecturePlayer(opts: { controls?: 'shown' | 'faded' } = {}): void {
  const container =
    opts.controls === 'faded'
      ? 'shaka-control-bar-module--control-bar-container--xTkMB shaka-control-bar-module--user-inactive--9fQ'
      : 'shaka-control-bar-module--control-bar-container--xTkMB';
  document.body.innerHTML = `
    <div data-purpose="shaka-video-player" class="video-player-module--video-player--ZGjpj">
      <div class="video-player-module--video-container--dsN0B"><video></video></div>
      <div data-purpose="video-control-bar">
        <div class="${container}">
          <div id="seek" data-purpose="video-progress-bar" role="slider"></div>
          <div id="volume" data-purpose="volume-control-bar" role="slider"></div>
        </div>
      </div>
    </div>`;
  const rect = (width: number) => () => ({ width, height: 24, top: 715, left: 12 }) as DOMRect;
  document.getElementById('seek')!.getBoundingClientRect = rect(1630);
  document.getElementById('volume')!.getBoundingClientRect = rect(64);
}

describe('udemyAdapter on a lecture', () => {
  const originalLocation = window.location;

  afterEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    });
  });

  it('matches the lecture player and wins over the bare-video fallback', () => {
    setLocation('https://www.udemy.com/course/architecture/learn/lecture/48000771');
    mountLecturePlayer();
    expect(udemyAdapter.matches()).toBe(true);
    expect(getMatchingAdapter()?.id).toBe('udemy');
  });

  it('places markers on the seek bar named by its purpose', () => {
    setLocation('https://www.udemy.com/course/architecture/learn/lecture/48000771');
    mountLecturePlayer();
    expect(udemyAdapter.getTimelineRect(document.querySelector('video')!)?.width).toBe(1630);
  });

  it('hides markers once the control bar is user-inactive, and shows them again', () => {
    setLocation('https://www.udemy.com/course/architecture/learn/lecture/48000771');
    mountLecturePlayer();
    expect(udemyAdapter.areControlsVisible(document.querySelector('video')!)).toBe(true);
    mountLecturePlayer({ controls: 'faded' });
    expect(udemyAdapter.areControlsVisible(document.querySelector('video')!)).toBe(false);
  });

  it('identifies the video by its lecture', () => {
    setLocation('https://www.udemy.com/course/architecture/learn/lecture/48000771');
    mountLecturePlayer();
    expect(udemyAdapter.getVideoId(document.querySelector('video')!)).toBe(
      'udemy-lecture-48000771',
    );
  });
});

describe('udemyAdapter', () => {
  const originalLocation = window.location;

  afterEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    });
  });

  describe('matches', () => {
    it('matches a Udemy page with its player, and wins over the bare-video fallback', () => {
      setLocation('https://www.udemy.com/course/js/learn/lecture/123');
      mountPlayer();
      expect(udemyAdapter.matches()).toBe(true);
      expect(getMatchingAdapter()?.id).toBe('udemy');
    });

    it('matches a company subdomain', () => {
      setLocation('https://acme.udemy.com/course/js/learn/lecture/123');
      mountPlayer();
      expect(udemyAdapter.matches()).toBe(true);
    });

    it('is false on another host even with the same markup', () => {
      setLocation('https://example.com/course/js');
      mountPlayer();
      expect(udemyAdapter.matches()).toBe(false);
    });

    it('is false on a lookalike host', () => {
      setLocation('https://notudemy.com/');
      mountPlayer();
      expect(udemyAdapter.matches()).toBe(false);
    });

    it('is false on Udemy with no player', () => {
      setLocation('https://www.udemy.com/');
      expect(udemyAdapter.matches()).toBe(false);
    });
  });

  describe('timeline', () => {
    it('is the widest slider, whatever the language of its label', () => {
      setLocation('https://www.udemy.com/course/js/learn/lecture/123');
      mountPlayer();
      expect(udemyAdapter.getTimelineRect(document.querySelector('video')!)?.width).toBe(456);
      expect(udemyAdapter.capabilities.nativeTimeline).toBe(true);
    });

    it('is null while the player has no slider', () => {
      setLocation('https://www.udemy.com/course/js/learn/lecture/123');
      mountPlayer();
      document.querySelectorAll('[role="slider"]').forEach((s) => s.remove());
      expect(udemyAdapter.getTimelineRect(document.querySelector('video')!)).toBeNull();
    });
  });

  describe('controls', () => {
    it('are visible until Udemy marks its control bar inactive', () => {
      setLocation('https://www.udemy.com/course/js/learn/lecture/123');
      mountPlayer();
      const video = document.querySelector('video')!;
      expect(udemyAdapter.areControlsVisible(video)).toBe(true);
      mountPlayer({ controls: 'faded' });
      expect(udemyAdapter.areControlsVisible(document.querySelector('video')!)).toBe(false);
    });
  });

  describe('getVideoId', () => {
    it('is the lecture in the address, which survives a reload', () => {
      setLocation('https://www.udemy.com/course/js/learn/lecture/45678#overview');
      mountPlayer();
      expect(udemyAdapter.getVideoId(document.querySelector('video')!)).toBe('udemy-lecture-45678');
    });

    it('tells two previews of one course page apart by the file the player names', () => {
      setLocation('https://www.udemy.com/course/js/');
      mountPlayer({ label: 'a.mp4' });
      const a = udemyAdapter.getVideoId(document.querySelector('video')!);
      mountPlayer({ label: 'b.mp4' });
      const b = udemyAdapter.getVideoId(document.querySelector('video')!);
      expect(a).not.toBe(b);
    });
  });
});
