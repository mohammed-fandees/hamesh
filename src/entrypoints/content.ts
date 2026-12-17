import { defineContentScript } from 'wxt/utils/define-content-script';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { browser } from 'wxt/browser';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { HameshMessage, ShortcutsResponse } from '@/messaging/types';
import { createNotesRepository } from '@/storage/notes-repository';
import { createPreferencesRepository } from '@/storage/preferences-repository';
import { createFoldersRepository } from '@/storage/folders-repository';
import { createAnchorHealthRepository } from '@/storage/anchor-health-repository';
import { generatePageKey } from '@/domain/page-key';
import { HameshApp } from '@/content/HameshApp';
import { followFullscreen } from '@/content/fullscreen-host';
import { resolveLang } from '@/ui/i18n';
import { matchesShortcut } from '@/domain/shortcut';
import { createTeamNotesSource } from '@/teams/page-notes';
import { handOverJoinLink, joinPageDeps } from '@/teams/join-page';
import { countUse } from '@/usage/count';
import '@/ui/tokens.css';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  cssInjectionMode: 'ui',
  async main(ctx) {
    const repo = createNotesRepository();
    const prefsRepo = createPreferencesRepository();
    const foldersRepo = createFoldersRepository();
    const healthRepo = createAnchorHealthRepository();
    // Only in a build that has Teams — a build-time constant, so every other
    // build drops this and the module behind it. Even here it reaches nothing
    // but the notes the background worker already cached for this page: no
    // session, no request, and no message to the worker (which refuses a
    // content script anyway).
    const teamNotes = import.meta.env.WXT_TEAMS_API_ORIGIN ? createTeamNotesSource() : undefined;
    // On Hamesh's own join page only, the invitation in its link goes to the
    // worker, which opens it in the Teams page (see @/teams/join-page).
    if (import.meta.env.WXT_TEAMS_API_ORIGIN) void handOverJoinLink(joinPageDeps());
    // Resolved once, synchronously, from the browser's UI language — the
    // initial paint before the (async) stored preference loads, and exactly
    // today's behavior for users who never open Settings. HameshApp takes it
    // from here and stays subscribed to preference changes.
    const initialLang = resolveLang(browser.i18n?.getUILanguage?.());

    // Exposed by the React app so the toolbar/shortcut can start selection mode,
    // and so the Notes Library's "open note" flow can restore a specific note
    // once this tab is ready (see registerRestoreNote below).
    let activate: (() => void) | null = null;
    let activateVideo: (() => void) | null = null;
    let activateText: (() => void) | null = null;
    let restoreNote: ((noteId: string) => void) | null = null;

    const ui = await createShadowRootUi<Root>(ctx, {
      name: 'hamesh-ui',
      position: 'overlay',
      anchor: 'body',
      append: 'last',
      // Max 32-bit z-index so the whole Hamesh layer out-ranks any host stacking
      // context. Internal ordering (marker < overlay < composer) is handled by
      // the z-index tokens within the shadow root.
      zIndex: 2147483647,
      isolateEvents: true,
      onMount(uiContainer) {
        // Host stacking (position + max z-index) is enforced by a `:host` rule
        // in tokens.css — it's injected after WXT's `:host{all:initial}` reset,
        // so it wins the cascade, which an outer inline style cannot.
        uiContainer.style.pointerEvents = 'none';
        const root = createRoot(uiContainer);
        root.render(
          createElement(HameshApp, {
            repo,
            prefsRepo,
            foldersRepo,
            healthRepo,
            initialLang,
            registerActivate: (fn: () => void) => {
              activate = fn;
              // Signals that the activation hook below is now wired up. React
              // mounts and wires `activate` via a `useEffect`, which fires a
              // tick after the shadow root attaches — dispatching
              // `hamesh:activate` before this point is silently dropped.
              // `dispatchEvent` crosses the content-script isolated-world
              // boundary for listeners (unlike a plain property assignment,
              // which would only be visible inside this isolated world).
              window.dispatchEvent(new CustomEvent('hamesh:ready'));
              // Same milestone, broadcast as a runtime message instead of a DOM
              // event: the Notes Library's "open note" flow (a different
              // extension context, in a different tab, with no access to this
              // page's `window`) listens for this to know precisely when it's
              // safe to send `RESTORE_NOTE` — no polling or fixed delay. If
              // nothing is listening (the overwhelmingly common case — a
              // normal page load with no pending open-note request), Chrome
              // rejects with "Could not establish connection", which is
              // expected and harmless here.
              browser.runtime.sendMessage({ type: 'CONTENT_READY' }).catch(() => {});
            },
            registerActivateVideo: (fn: () => void) => {
              activateVideo = fn;
            },
            registerActivateText: (fn: () => void) => {
              activateText = fn;
            },
            registerRestoreNote: (fn: (noteId: string) => void) => {
              restoreNote = fn;
            },
            teamNotes,
          }),
        );
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });

    ui.mount();
    followFullscreen(ui.shadowHost);

    // Deterministic activation hooks for E2E automation. Dispatching a custom
    // DOM event is far more reliable in headless Chrome than simulating the
    // toolbar click or OS-level command. `hamesh:activate` only *starts
    // selection mode*, `hamesh:activate-video` only *opens the video
    // quick-note*, and `hamesh:activate-text` only *opens the composer for
    // text the user has already selected* — the same things the toolbar/
    // shortcuts do — so none of them grants a capability the user doesn't
    // already have, and none carries a payload. Production activation remains the toolbar icon and the
    // Alt+H / Alt+V / Alt+T shortcuts (all customizable from Chrome's own
    // shortcuts page, linked from the Notes Library's Settings view).
    window.addEventListener('hamesh:activate', () => activate?.());
    window.addEventListener('hamesh:activate-video', () => activateVideo?.());
    window.addEventListener('hamesh:activate-text', () => activateText?.());

    // Primary keyboard-shortcut path. `chrome.commands.onCommand` (handled in
    // background.ts) is the "official" mechanism, but it has a well-documented,
    // still-open Chromium reliability gap: delivering the event to the
    // extension's MV3 service worker is not guaranteed, and in practice can
    // fail to fire at all regardless of which key combo is bound — confirmed
    // by direct testing (chrome.commands.getAll() shows the shortcut correctly
    // registered, yet no onCommand event is ever received). A page-level
    // `keydown` listener sidesteps the service worker entirely: it runs in the
    // content script, which is already alive on every page, so there is no
    // browser-to-worker delivery step that can fail. The background listener
    // is kept as a secondary path (e.g. for pages where no content script
    // runs), but this is what real usage should rely on.
    let addNoteShortcut = 'Alt+H';
    let videoNoteShortcut = 'Alt+V';
    let textNoteShortcut = 'Alt+T';
    // `chrome.commands` itself is not available in a content script's
    // execution context (Chrome restricts it to background/extension pages)
    // — asking the background for the actual bindings instead. This message
    // still reaches the background reliably even if it's currently dormant:
    // `runtime.onMessage` (unlike `commands.onCommand`) is the standard,
    // well-supported wake path for an MV3 service worker, and is exactly
    // what already carries ENABLE_SELECTION/ENABLE_VIDEO_NOTE the other way.
    // A failure here (or an unset custom shortcut) just keeps the
    // Alt+H/Alt+V/Alt+T defaults above, which match this extension's actual
    // manifest defaults.
    browser.runtime
      .sendMessage({ type: 'GET_SHORTCUTS' })
      .then((res: ShortcutsResponse | undefined) => {
        if (res?.addNote) addNoteShortcut = res.addNote;
        if (res?.addVideoNote) videoNoteShortcut = res.addVideoNote;
        if (res?.addTextNote) textNoteShortcut = res.addTextNote;
      })
      .catch(() => {});

    window.addEventListener(
      'keydown',
      (e) => {
        if (matchesShortcut(e, addNoteShortcut)) {
          e.preventDefault();
          activate?.();
          countUse('open.shortcut.h');
        } else if (matchesShortcut(e, videoNoteShortcut)) {
          e.preventDefault();
          activateVideo?.();
          countUse('open.shortcut.v');
        } else if (matchesShortcut(e, textNoteShortcut)) {
          // Deliberately not preventDefault-ed up front: `activateText` is a
          // no-op unless there's a valid text selection right now (and the
          // feature is on), and swallowing the key for a page that binds it
          // to something of its own would be wrong when Hamesh isn't going
          // to act. `HameshApp` reads the live selection itself — see
          // `captureTextSelection`.
          activateText?.();
          countUse('open.shortcut.t');
        }
      },
      true,
    );

    browser.runtime.onMessage.addListener(
      (message: HameshMessage, _sender, sendResponse): boolean | undefined => {
        switch (message.type) {
          case 'ENABLE_SELECTION':
            activate?.();
            return undefined;
          case 'ENABLE_VIDEO_NOTE':
            activateVideo?.();
            return undefined;
          case 'ENABLE_TEXT_NOTE':
            activateText?.();
            return undefined;
          case 'GET_PAGE_STATE': {
            const pageKey = generatePageKey(location.href);
            repo
              .getForPage(pageKey)
              .then((notes) => sendResponse({ type: 'PAGE_STATE', count: notes.length }))
              .catch(() => sendResponse({ type: 'PAGE_STATE', count: 0 }));
            return true; // async response
          }
          case 'RESTORE_NOTE':
            restoreNote?.(message.noteId);
            return undefined;
          default:
            return undefined;
        }
      },
    );
  },
});
