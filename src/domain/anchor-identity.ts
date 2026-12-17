import type { ElementAnchor } from './note';

type Signals = ElementAnchor['signals'];

/** Mirrors how `collectAnchorSignals` cut the snippet, so both sides are the same slice. */
const SNIPPET_LENGTH = 200;

/** Below this share of shared words, two texts are different content in the same slot. */
const SAME_TEXT_OVERLAP = 0.5;

/** A heading or a label with one word changed ("Order 1042", "Order 2210") is another record, so
 *  only text this long is given any slack. */
const SLACK_FROM_WORDS = 6;

const TEST_ID_ATTRIBUTES = ['data-testid', 'data-test-id', 'data-test'];

/** UI libraries flip these as the same content opens, closes or gets focus. */
const STATE_ATTRIBUTE =
  /^data-(state|active|selected|open|opened|expanded|checked|disabled|loading|focus(-visible)?|focused|hover(ed)?|highlighted|pressed|orientation|status|side|align|placement|motion|animation)$/;

export function normalizeText(text: string): string {
  return text
    .trim()
    .slice(0, SNIPPET_LENGTH)
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function words(text: string): Set<string> {
  return new Set(text.split(' ').filter(Boolean));
}

export function sameText(captured: string, current: string): boolean {
  const a = normalizeText(captured);
  const b = normalizeText(current);
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;

  const wa = words(a);
  const wb = words(b);
  if (Math.max(wa.size, wb.size) < SLACK_FROM_WORDS) return false;
  let shared = 0;
  for (const word of wa) if (wb.has(word)) shared++;
  return shared / Math.max(wa.size, wb.size) >= SAME_TEXT_OVERLAP;
}

function currentTestId(el: Element): string | null {
  for (const name of TEST_ID_ATTRIBUTES) {
    const value = el.getAttribute(name);
    if (value !== null) return value;
  }
  return null;
}

/**
 * Whether `el` is still the thing the note was written on, judged by what was captured then.
 *
 * A positional selector keeps matching after an app re-renders the same slot with other data: a
 * list row, a tab panel, a card. Only a conflict counts as a change: a signal that was captured
 * and now reads differently. A signal that was never captured proves nothing, and classes are
 * ignored since they toggle with state (active, hover, loading) without the content changing.
 */
export function stillTheSameElement(el: Element, signals: Signals): boolean {
  if (el.tagName.toLowerCase() !== signals.tagName.toLowerCase()) return false;

  if (signals.id && el.getAttribute('id') !== signals.id) return false;
  if (signals.testId && currentTestId(el) !== signals.testId) return false;
  if (signals.ariaLabel && el.getAttribute('aria-label') !== signals.ariaLabel) return false;
  if (signals.href && el.getAttribute('href') !== signals.href) return false;
  if (signals.src && el.getAttribute('src') !== signals.src) return false;
  if (signals.alt && el.getAttribute('alt') !== signals.alt) return false;
  if (signals.role && el.getAttribute('role') !== signals.role) return false;

  let keyed = false;
  for (const [name, value] of Object.entries(signals.dataAttributes ?? {})) {
    if (STATE_ATTRIBUTE.test(name)) continue;
    if (el.getAttribute(name) !== value) return false;
    keyed = true;
  }

  // A data key says which record this is, so its label may change as it works ("Save" to "Saving"). An id or
  // test id names the slot, which an app reuses for the next record.
  if (keyed) return true;

  if (signals.textSnippet && !sameText(signals.textSnippet, el.textContent ?? '')) return false;

  return true;
}
