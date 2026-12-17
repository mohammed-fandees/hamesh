import type { ElementAnchor, Note } from './note';
import { elementAtPoint } from '@/utils/dom';
import { normalizeText, stillTheSameElement } from './anchor-identity';

export enum ResolutionQuality {
  Exact = 'exact',
  Probable = 'probable',
  Fallback = 'fallback',
  Unresolved = 'unresolved',
}

export interface ResolutionResult {
  quality: ResolutionQuality;
  element: Element | null;
  note: Note;
  /** The note's place is on the page but holds other content right now: an app showing another
   *  record in the same slot. Unresolved, yet not a page that lost the note's place. */
  slotTaken?: boolean;
}

function querySelectorSafe(selector: string): Element | null {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

function querySelectorAllSafe(selector: string): NodeListOf<Element> {
  try {
    return document.querySelectorAll(selector);
  } catch {
    return document.querySelectorAll(':invalid');
  }
}

function findUniqueBySignals(
  anchor: ElementAnchor,
  tagElements: NodeListOf<Element>,
): Element | null {
  const signals = anchor.signals;

  if (signals.testId) {
    for (const el of tagElements) {
      const elTestId =
        el.getAttribute('data-testid') ??
        el.getAttribute('data-test-id') ??
        el.getAttribute('data-test');
      if (elTestId === signals.testId) return el;
    }
  }

  if (signals.id) {
    const byId = document.getElementById(signals.id);
    if (byId && byId.tagName.toLowerCase() === signals.tagName) return byId;
  }

  if (signals.ariaLabel) {
    const candidates: Element[] = [];
    for (const el of tagElements) {
      if (el.getAttribute('aria-label') === signals.ariaLabel) {
        candidates.push(el);
      }
    }
    if (candidates.length === 1) return candidates[0];
  }

  if (signals.href) {
    const candidates: Element[] = [];
    for (const el of tagElements) {
      if (el.getAttribute('href') === signals.href) {
        candidates.push(el);
      }
    }
    if (candidates.length === 1) return candidates[0];
  }

  if (signals.src) {
    const candidates: Element[] = [];
    for (const el of tagElements) {
      if (el.getAttribute('src') === signals.src) {
        candidates.push(el);
      }
    }
    if (candidates.length === 1) return candidates[0];
  }

  if (signals.textSnippet) {
    const normalizedTarget = normalizeText(signals.textSnippet);
    const candidates: Element[] = [];
    for (const el of tagElements) {
      const elText = el.textContent || '';
      if (normalizeText(elText) === normalizedTarget) {
        candidates.push(el);
      }
    }
    if (candidates.length === 1) return candidates[0];
  }

  if (signals.role) {
    const candidates: Element[] = [];
    for (const el of tagElements) {
      if (el.getAttribute('role') === signals.role) {
        candidates.push(el);
      }
    }
    if (candidates.length === 1) return candidates[0];
  }

  return null;
}

function findByDataAttributes(anchor: ElementAnchor): Element | null {
  const dataAttrs = anchor.signals.dataAttributes;
  if (!dataAttrs) return null;

  const entries = Object.entries(dataAttrs);
  if (entries.length === 0) return null;

  let selector = anchor.signals.tagName;
  for (const [key, value] of entries) {
    const safeKey = CSS.escape(key);
    const safeValue = CSS.escape(value);
    selector += `[${safeKey}="${safeValue}"]`;
  }

  const els = querySelectorAllSafe(selector);
  if (els.length === 1) return els[0];
  return null;
}

export function resolveAnchor(note: Note): ResolutionResult {
  if (note.anchor.type === 'video' || note.anchor.type === 'text') {
    // Video anchors resolve via `resolveVideoAnchor` (needs a
    // `VideoPlayerAdapter` registry, which this DOM-only element resolver
    // has no business depending on) and text anchors via
    // `resolveTextAnchors` (`domain/text-anchor-resolution.ts`, which
    // resolves to a `Range`, not an `Element`). Defensive guard, not the
    // real path — HameshApp branches on `anchor.type` before calling any
    // of the three resolvers. Returning Unresolved here is also what keeps
    // a text note from ever drawing a margin marker: its highlight is its
    // on-page presence.
    return { quality: ResolutionQuality.Unresolved, element: null, note };
  }
  const anchor = note.anchor;

  let slotNowHoldsSomethingElse = false;
  if (anchor.primarySelector) {
    const bySelector = querySelectorSafe(anchor.primarySelector);
    if (bySelector) {
      if (stillTheSameElement(bySelector, anchor.signals)) {
        return { quality: ResolutionQuality.Exact, element: bySelector, note };
      }
      slotNowHoldsSomethingElse = true;
    }
  }

  const byDataAttrs = findByDataAttributes(anchor);
  if (byDataAttrs) {
    return { quality: ResolutionQuality.Probable, element: byDataAttrs, note };
  }

  if (anchor.signals.tagName) {
    const tagElements = querySelectorAllSafe(anchor.signals.tagName);
    if (tagElements.length > 0) {
      const unique = findUniqueBySignals(anchor, tagElements);
      if (unique && stillTheSameElement(unique, anchor.signals)) {
        return { quality: ResolutionQuality.Probable, element: unique, note };
      }

      if (anchor.signals.classNames) {
        const classNames = anchor.signals.classNames.split(/\s+/).filter(Boolean);
        if (classNames.length > 0) {
          const selector = classNames.map((c) => `.${CSS.escape(c)}`).join('');
          const byClass = querySelectorAllSafe(selector);
          if (byClass.length === 1 && stillTheSameElement(byClass[0], anchor.signals)) {
            return { quality: ResolutionQuality.Probable, element: byClass[0], note };
          }
        }
      }
    }
  }

  // Guessing from the old x/y would put the note on the new content, which is the mistake.
  if (slotNowHoldsSomethingElse) {
    return { quality: ResolutionQuality.Unresolved, element: null, note, slotTaken: true };
  }

  const pos = anchor.fallbackDocumentPosition;
  const el = elementAtPoint(pos.x - window.scrollX, pos.y - window.scrollY);
  if (el) {
    return { quality: ResolutionQuality.Fallback, element: el, note };
  }

  return { quality: ResolutionQuality.Unresolved, element: null, note };
}

/** The minimal slice of `VideoPlayerAdapter` (`src/content/video-adapters/`)
 *  `resolveVideoAnchor` needs. Kept structural rather than importing the real
 *  content-script type, so this module — like the rest of `domain/` — stays
 *  independently unit-testable with a plain mock, no adapter registry
 *  wiring required. */
export interface VideoResolutionSource {
  id: string;
  getActiveVideo(): HTMLVideoElement | null;
  getVideoId(video: HTMLVideoElement): string | null;
}

/**
 * Resolves a video anchor against the page's current video-adapter matches.
 * Only trusts the adapter whose `id` matches `anchor.platform` (the adapter
 * that produced the anchor) — a page could theoretically have more than one
 * adapter "matching" in a loose sense, and this note's identity was captured
 * relative to one specific adapter's id scheme. Same never-throws,
 * quality-graded contract as `resolveAnchor`: `Exact` when the currently
 * active video's adapter-derived id matches, `Unresolved` otherwise (the
 * right video simply isn't loaded on this page right now — not an error).
 */
export function resolveVideoAnchor(
  note: Note,
  adapters: VideoResolutionSource[],
): ResolutionResult {
  const anchor = note.anchor;
  if (anchor.type !== 'video') {
    return { quality: ResolutionQuality.Unresolved, element: null, note };
  }

  const adapter = adapters.find((a) => a.id === anchor.platform);
  const video = adapter?.getActiveVideo() ?? null;
  if (adapter && video && adapter.getVideoId(video) === anchor.videoId) {
    return { quality: ResolutionQuality.Exact, element: video, note };
  }

  return { quality: ResolutionQuality.Unresolved, element: null, note };
}
