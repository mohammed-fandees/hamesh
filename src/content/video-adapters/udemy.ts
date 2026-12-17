import type { VideoPlayerAdapter } from './types';

/**
 * Udemy draws its own player over the `<video>`: a control bar and a seek slider that sit on top
 * of it, so the bare-`<video>` fallback docks a rail below the frame that Udemy's own chrome
 * hides, and reads the controls as gone whenever the pointer is on them.
 *
 * Udemy's class names are build hashes (`progress-bar-module--slider--MT-9c`), so this reads only
 * what is meant to be stable: the `data-purpose` it puts on the player and the seek bar, the ARIA
 * `slider` role, and the stems of the classes it toggles while the controls are faded.
 *
 * Two players exist: a lecture's (`shaka-video-player`) and the course page's preview
 * (`media-player-container`).
 */
const PLAYER_SELECTOR =
  '[data-purpose="shaka-video-player"], [data-purpose="media-player-container"]';
const SEEK_BAR_SELECTOR = '[data-purpose="video-progress-bar"]';
const FADED_CONTROLS_SELECTOR =
  '[class*="control-bar-inactive"], [class*="control-bar"][class*="user-inactive"]';

function isUdemyHost(): boolean {
  const host = location.hostname.toLowerCase();
  return host === 'udemy.com' || host.endsWith('.udemy.com');
}

function getPlayer(): Element | null {
  return (
    Array.from(document.querySelectorAll(PLAYER_SELECTOR)).find((p) => p.querySelector('video')) ??
    null
  );
}

function getVideo(): HTMLVideoElement | null {
  return getPlayer()?.querySelector('video') ?? null;
}

/** The seek bar is named by its purpose; failing that it is the widest slider in the player (the
 *  volume slider is short). Its label is translated, so it can't be matched on. */
function getSeekBar(player: Element): Element | null {
  const named = player.querySelector(SEEK_BAR_SELECTOR);
  if (named) return named;
  let widest: Element | null = null;
  let widestWidth = 0;
  for (const slider of player.querySelectorAll('[role="slider"]')) {
    const { width } = slider.getBoundingClientRect();
    if (width > widestWidth) {
      widest = slider;
      widestWidth = width;
    }
  }
  return widest;
}

/** A lecture has an id in its address; a course page's preview does not, so it is told apart by
 *  the name of the file the player carries. The video's own source is a blob and means nothing
 *  after a reload. */
function deriveVideoId(): string | null {
  const lecture = location.pathname.match(/\/learn\/lecture\/(\d+)/);
  if (lecture) return `udemy-lecture-${lecture[1]}`;
  const label = getPlayer()?.getAttribute('aria-label');
  return `udemy:${location.pathname}${label ? `#${label}` : ''}`;
}

export const udemyAdapter: VideoPlayerAdapter = {
  id: 'udemy',

  matches(): boolean {
    return isUdemyHost() && getVideo() !== null;
  },

  getActiveVideo(): HTMLVideoElement | null {
    return getVideo();
  },

  getPlayerContainer(): Element | null {
    return getPlayer();
  },

  getVideoId(): string | null {
    return deriveVideoId();
  },

  capabilities: { nativeTimeline: true },

  getTimelineRect(): DOMRect | null {
    const player = getPlayer();
    return (player && getSeekBar(player)?.getBoundingClientRect()) ?? null;
  },

  areControlsVisible(): boolean {
    // Fails open: with no player found, or a build that renames the class, markers stay.
    const player = getPlayer();
    return !player?.querySelector(FADED_CONTROLS_SELECTOR);
  },
};
