/**
 * A page in fullscreen draws only the fullscreen element and what is inside it; everything else,
 * Hamesh's layer included, is out of the picture. Players that fullscreen their own container
 * (Udemy, most custom players) would hide the note box and the markers, so while something is
 * fullscreen the host moves inside it, and goes back when it exits.
 *
 * A `<video>` can't hold children: when the page fullscreens the bare video there is nowhere to go.
 */

const CANNOT_HOLD_CHILDREN = new Set(['VIDEO', 'AUDIO', 'IMG', 'CANVAS', 'IFRAME', 'EMBED']);

export function followFullscreen(host: HTMLElement, doc: Document = document): () => void {
  const home = () => doc.body ?? doc.documentElement;

  const place = () => {
    const full = doc.fullscreenElement;
    if (full && !CANNOT_HOLD_CHILDREN.has(full.tagName) && full !== host) {
      if (host.parentNode !== full) full.append(host);
      return;
    }
    if (host.parentNode !== home()) home().append(host);
  };

  doc.addEventListener('fullscreenchange', place);
  return () => doc.removeEventListener('fullscreenchange', place);
}
