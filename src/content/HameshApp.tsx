import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NotesRepository } from '@/storage/notes-repository';
import type { PreferencesRepository } from '@/storage/preferences-repository';
import type { FoldersRepository } from '@/storage/folders-repository';
import type { AnchorHealthRepository } from '@/storage/anchor-health-repository';
import { isLost, isPlaceless } from '@/domain/anchor-health';
import { anchorOutcomes, elementFound, isCheckedForPlace } from '@/content/anchor-outcomes';
import { useAnchorHealth } from '@/content/useAnchorHealth';
import type { UsageEvent } from '@/domain/usage';
import { countUse } from '@/usage/count';
import { LostNotesPill } from '@/ui/lost/LostNotesPill';
import { LostNotesList } from '@/ui/lost/LostNotesList';
import { ReattachBar } from '@/ui/lost/ReattachBar';
import type { Folder } from '@/domain/folder';
import type { Anchor, Note, ElementAnchor, TextAnchor, VideoAnchor } from '@/domain/note';
import { buildElementAnchor } from '@/domain/anchor';
import { buildVideoAnchor } from '@/domain/video-anchor';
import { buildTextAnchor } from '@/domain/text-anchor';
import { resolveTextAnchors } from '@/domain/text-anchor-resolution';
import { resolveAnchor, resolveVideoAnchor, ResolutionQuality } from '@/domain/anchor-resolution';
import {
  computeMarkerX,
  clusterMarkers,
  formatVideoTimestamp,
  firstLineOf,
  type RailPlacement,
} from '@/domain/video-markers';
import { generatePageKey } from '@/domain/page-key';
import {
  elementAtPoint,
  getDeepestEligibleElement,
  revealElement,
  RESTORE_FLASH_MS,
} from '@/utils/dom';
import { onNavigationChange } from '@/content/navigation';
import { sectionHeadingFor } from '@/content/capture-context';
import { detectHostTheme, type HostTheme } from '@/content/theme';
import {
  DEFAULT_FOLDER_DEFAULT_PREFERENCES,
  DEFAULT_TEXT_NOTE_PREFERENCES,
  resolveDefaultFolderId,
  resolveTheme,
} from '@/domain/preferences';
import {
  captureTextSelection,
  rectsContainPoint,
  visibleRangeRects,
  type TextSelectionCapture,
} from '@/content/text-selection';
import {
  clearTextHighlights,
  ensureHighlightStyles,
  paintTextHighlights,
  setTextHoverCursor,
} from '@/content/text-highlights';
import { useFloating, type AnchorRect } from '@/content/useFloating';
import { holdPlayback } from '@/content/video-playback';
import { getVideoAdapters, getActiveAdapterMatch } from '@/content/video-adapters/registry';
import type { VideoPlayerAdapter } from '@/content/video-adapters/types';
import type { AdapterVideoMatch } from '@/content/video-adapters/registry';
import { Composer, type ComposerProps } from '@/ui/Composer';
import type { FolderPickerSource } from '@/ui/FolderPicker';
import { NoteViewer } from '@/ui/NoteViewer';
import { browser } from 'wxt/browser';
import type { HameshMessage } from '@/messaging/types';
import { Marker } from '@/ui/Marker';
import { SelectionHint } from '@/ui/SelectionHint';
import { TextSelectionAction } from '@/ui/TextSelectionAction';
import { TextNotePopup } from '@/ui/TextNotePopup';
import { VideoQuickNote } from '@/ui/video/VideoQuickNote';
import { VideoMarker } from '@/ui/video/VideoMarker';
import { VideoMarkerPreview } from '@/ui/video/VideoMarkerPreview';
import { VideoMarkerCluster } from '@/ui/video/VideoMarkerCluster';
import {
  VideoMarkerClusterList,
  type VideoMarkerClusterItem,
} from '@/ui/video/VideoMarkerClusterList';
import { getStrings, dirForLang, type Lang, type Strings } from '@/ui/i18n';
import type { TeamNotesSource } from '@/teams/page-notes';
import { ComposerDestination, type NoteDestination } from '@/ui/teams/ComposerDestination';
import { ShareConsent } from '@/ui/teams/ShareConsent';
import { TeamPin, TeamPinCluster, TeamPinStyles } from '@/ui/teams/TeamPin';
import { TeamPinList } from '@/ui/teams/TeamPinList';
import { SharedNotePopup } from '@/ui/teams/SharedNotePopup';
import type { PeopleDirectory } from '@/teams/people-cache';
import { getTeamsStrings } from '@/ui/teams/strings';
import type { Destination } from '@/teams/page-channel';
import { usePreferences } from '@/ui/hooks/usePreferences';
import { useFolders } from '@/ui/hooks/useFolders';
import { useNoteMutations } from '@/ui/hooks/useNoteMutations';

const SIGNAL_ATTRIBUTES = new Set(['id', 'href', 'src', 'alt', 'role', 'aria-label']);

/** An attribute can't be filtered by a prefix, so every change arrives and `data-*` is sorted here. */
function mattersToNotes(record: MutationRecord): boolean {
  if (record.type !== 'attributes') return true;
  const name = record.attributeName ?? '';
  return name.startsWith('data-') || SIGNAL_ATTRIBUTES.has(name);
}

interface Resolved {
  note: Note;
  element: Element | null;
  quality: ResolutionQuality;
}

interface VideoResolved {
  note: Note;
  video: HTMLVideoElement | null;
  quality: ResolutionQuality;
}

/** A contextual text note plus wherever (if anywhere) its text currently
 *  lives on this page. `range === null` is a perfectly normal state — the
 *  note is intact, the page just doesn't hold its text right now — and is
 *  never allowed to mean "so highlight something else". */
interface TextResolved {
  note: Note;
  anchor: TextAnchor;
  range: Range | null;
  quality: ResolutionQuality;
}

/** How long the hover popup survives the pointer leaving the highlighted
 *  text, so the gap between the words and the card can be crossed without
 *  the card vanishing mid-reach. */
const TEXT_POPUP_GRACE_MS = 220;

/** How long the Open Note flow keeps waiting for a contextual note's text to
 *  turn up before opening the note anyway with its "couldn't find this text"
 *  state. Content loaded after `document_idle` (an SPA route, a lazy
 *  section) resolves well inside this; a page that genuinely no longer has
 *  the text shouldn't leave the user staring at nothing. */
const TEXT_RESTORE_GRACE_MS = 3000;

/** Until folders have loaded, there are none to offer — the same empty list
 *  every time, so nothing downstream sees a change that isn't one. */
const NO_FOLDERS: Folder[] = [];

interface VideoMarkerItem {
  note: Note;
  anchor: VideoAnchor;
  top: number;
  left: number;
}

/** Half-width/height (px) of the click/hover-detection zone around a
 *  marker's center — generous relative to the 8px dot itself, since
 *  markers are `pointer-events: none` (see the click handler below for
 *  why) and so aren't hit-tested by the browser at all; this radius is
 *  the only "clickable/hoverable size" they have. */
const VIDEO_MARKER_HIT_RADIUS = 10;

/** Markers within this many px of each other (chained — see
 *  `clusterMarkers`) render as one cluster instead of overlapping dots. */
const VIDEO_CLUSTER_THRESHOLD_PX = 16;

/** One or more video notes at (roughly) the same rail position. `key` is
 *  stable for a given set of member notes (their ids, joined) — used both
 *  as the React list key and to match hover/open state against whichever
 *  group is currently under the pointer or expanded. */
interface VideoMarkerGroup {
  key: string;
  items: VideoMarkerItem[];
  top: number;
  left: number;
}

/** What the composer is currently attached to. Both shapes carry a
 *  ready-built anchor, so saving is anchor-kind-agnostic — see `handleSave`. */
type ComposerTarget =
  | { kind: 'element'; element: Element; anchor: ElementAnchor }
  | { kind: 'text'; anchor: TextAnchor; range: Range };

interface HameshAppProps {
  repo: NotesRepository;
  prefsRepo: PreferencesRepository;
  /** Read for the composer's folder selector, and written to only when the
   *  user creates a folder from it. */
  foldersRepo: FoldersRepository;
  /** Where this device remembers which notes lost their place on their page. Without it, the
   *  page neither checks nor says. */
  healthRepo?: AnchorHealthRepository;
  /** Counts one use of a feature, with the reader's consent (see `countUse`). Tests pass their own. */
  count?: (event: UsageEvent) => void;
  /** The language to render before the stored preference (if any) has
   *  loaded — already resolved from the browser's UI language, so this is
   *  exactly today's behavior for users with no saved choice. */
  initialLang: Lang;
  /** Imperatively toggles selection mode; wired to the content-script controller. */
  registerActivate: (fn: () => void) => void;
  /** Imperatively opens the video quick-note for the page's current video, if
   *  any; wired to the content-script controller's dedicated video shortcut. */
  registerActivateVideo: (fn: () => void) => void;
  /** Imperatively opens the composer for the page's current text selection —
   *  the keyboard half of the contextual-note entry points, wired to the
   *  content-script controller's dedicated text shortcut. A no-op when
   *  nothing anchorable is selected. */
  registerActivateText: (fn: () => void) => void;
  /** Imperatively restores (scrolls to, highlights, opens) a specific note by
   *  id — wired to the content-script controller's `RESTORE_NOTE` handler,
   *  which fires from the Notes Library's Open Note flow. */
  registerRestoreNote: (fn: (noteId: string) => void) => void;
  /** The notes this page's teams have shared, read from what the background
   *  worker cached for it. Absent in builds without Teams, and in those builds
   *  nothing under it is bundled at all. Read-only here: a team note lives on
   *  the server, and only Hamesh's own pages may ask the worker to change one. */
  teamNotes?: TeamNotesSource;
}

function toAnchorRect(el: Element): AnchorRect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** Whether an event landed on Hamesh's own UI — a card (composer, viewer,
 *  quick note, cluster list) or an element marker — rather than on the
 *  page. Reads `composedPath()`, since a window listener only ever sees the
 *  target retargeted to the shadow host. */
function isOnHameshUi(e: Event): boolean {
  return e.composedPath().some(
    (n) =>
      n instanceof HTMLElement &&
      (n.classList?.contains('hm-card') ||
        n.classList?.contains('hm-marker') ||
        // A shared note's popup's menu, drawn apart from the popup itself.
        n.classList?.contains('hm-menu__panel') ||
        // A choice's list (`Select`), portaled out of the card it belongs to.
        n.classList?.contains('hm-select__panel') ||
        // The consent asked before a note goes to a team: answering it is
        // not a click on the page.
        n.classList?.contains('hm-consent') ||
        // Notes that lost their place: the pill, its list, and the bar shown
        // while one is put back.
        n.classList?.contains('hm-lost') ||
        n.classList?.contains('hm-reattach-bar')),
  );
}

/** A live rect for a text range — recomputed on every scroll/resize by
 *  `useFloating`, the same way an element anchor's rect is. */
function rangeAnchorRect(range: Range): AnchorRect {
  const r = range.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** Where to draw the timeline rail: a native-timeline adapter (YouTube)
 *  aligns to the site's own progress-bar rect; otherwise Hamesh's own rail
 *  overlaps the video element's own bottom edge (a few px *inside* it, not
 *  below) — see PR3's plan for why a generic `<video>` can never get
 *  pixel-perfect native placement (browsers don't expose native
 *  `<video controls>` scrubber DOM at all). Placing it below the video
 *  instead would put every marker's hoverable area outside the video's own
 *  hover region — moving the pointer down to click one would cross that
 *  boundary and trigger `areControlsVisible`'s hide-on-mouseleave before
 *  the click lands. Overlapping the frame keeps markers inside the same
 *  hover region the whole approach, which also happens to match how most
 *  custom players place their own control bar. */
function getRailPlacement(
  adapter: VideoPlayerAdapter,
  video: HTMLVideoElement,
): RailPlacement | null {
  if (adapter.capabilities.nativeTimeline) {
    const rect = adapter.getTimelineRect(video);
    if (!rect || rect.width === 0) return null;
    return { left: rect.left, width: rect.width, top: rect.top + rect.height / 2 };
  }
  const rect = video.getBoundingClientRect();
  if (rect.width === 0) return null;
  // Docked just *below* the video's bottom edge, not overlapping it.
  // An earlier attempt placed this a few px *inside* the edge instead, to
  // keep markers within the video's own real-DOM hover region — but that
  // region is exactly where a native `<video controls>` scrubber lives,
  // and clicks landing there get consumed by the browser's own native
  // seek before a page-level `pointerdown` listener (any of them, capture
  // phase included) ever sees the event — confirmed with a throwaway
  // repro: clicks up to 70px above the video's bottom edge were silently
  // swallowed, only clicks in roughly the upper half of the video frame
  // reached `window`. Markers being briefly hard to "hover" via real
  // `:hover` because they now sit outside the video's box is mitigated
  // separately (see `effectiveVideoControlsVisible` below), and is a far
  // smaller problem than clicks not working at all.
  return { left: rect.left, width: rect.width, top: rect.bottom + 8 };
}

/** Fixed position for the hover preview/cluster hint, centered above a
 *  marker group's rail position and clamped into the viewport. Simpler
 *  than `useFloating`'s own-size-measuring approach — these are small,
 *  roughly fixed-size bubbles, so a static estimate is enough and avoids
 *  needing a forwarded ref through `VideoMarkerPreview`/`SelectionHint`. */
function videoHoverInfoStyle(group: VideoMarkerGroup): React.CSSProperties {
  const ESTIMATED_WIDTH = 200;
  const vw = window.innerWidth;
  const left = Math.max(8, Math.min(group.left - ESTIMATED_WIDTH / 2, vw - ESTIMATED_WIDTH - 8));
  return { position: 'fixed', top: group.top - 34, left };
}

/** Coalesced viewport frame counter — bumps on scroll/resize while `active`. */
function useViewportFrame(active: boolean): number {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const onChange = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setFrame((f) => f + 1);
      });
    };
    window.addEventListener('scroll', onChange, { passive: true, capture: true });
    window.addEventListener('resize', onChange, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onChange, {
        capture: true,
      } as EventListenerOptions);
      window.removeEventListener('resize', onChange);
    };
  }, [active]);
  return frame;
}

/** The page marks' sizes, as tokens.css and teams/pin.css draw them. */
const MARK = {
  own: { width: 24, height: 28 },
  pin: { width: 30, height: 30 },
  /** Two faces, overlapping. */
  cluster: { width: 50, height: 30 },
  /** Two faces and "+n". */
  clusterMore: { width: 66, height: 30 },
} as const;

/** One mark beside an element: a note's, or several shared notes' together. */
interface MarkerItem {
  notes: Note[];
  element: Element;
  top: number;
  left: number;
}

const NO_PEOPLE: PeopleDirectory = { people: {}, me: null, teamIds: [], syncedAt: 0 };

export function HameshApp({
  repo,
  prefsRepo,
  foldersRepo,
  healthRepo,
  count = countUse,
  initialLang,
  registerActivate,
  registerActivateVideo,
  registerActivateText,
  registerRestoreNote,
  teamNotes,
}: HameshAppProps) {
  // The reader's preferences and folders, kept live — a choice made in the
  // popup, the Library or another tab reaches this page through storage's own
  // change events, with no messaging of its own.
  const preferences = usePreferences(prefsRepo);
  const prefs = preferences.prefs;
  const lang: Lang = prefs?.language ?? initialLang;
  const appearance = prefs?.appearance ?? 'match-website';
  const textNotes = prefs?.textNotes ?? DEFAULT_TEXT_NOTE_PREFERENCES;
  const folderDefaults = prefs?.folderDefaults ?? DEFAULT_FOLDER_DEFAULT_PREFERENCES;
  const { folders: loadedFolders, create: createFolder } = useFolders(foldersRepo);
  const folders = loadedFolders ?? NO_FOLDERS;
  const strings = getStrings(lang);
  const dir = dirForLang(lang);

  // `hostTheme` is always kept up to date regardless of `appearance`, so
  // switching back to "Match website" is instant rather than needing a
  // fresh detection pass.
  const [hostTheme, setHostTheme] = useState<HostTheme>(() => detectHostTheme());
  const theme: HostTheme = resolveTheme(appearance, hostTheme);

  // Re-detect on host-side theme changes while "Match website" is active:
  // a class/style change on <html>/<body> (dark-mode toggles, theme CSS that
  // loads asynchronously) or an OS-level scheme change (for pages that key
  // off prefers-color-scheme with no explicit background of their own).
  // Scoped to attribute changes only — cheap, and doesn't fire on ordinary
  // content mutations (that's the separate anchor-resolution observer below).
  useEffect(() => {
    if (appearance !== 'match-website') return;
    let timer = 0;
    const recheck = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => setHostTheme(detectHostTheme()), 200);
    };
    const observer = new MutationObserver(recheck);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    media?.addEventListener('change', recheck);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      media?.removeEventListener('change', recheck);
    };
  }, [appearance]);

  const [pageKey, setPageKey] = useState(() => generatePageKey(location.href));
  const [notes, setNotes] = useState<Note[]>([]);
  const [resolved, setResolved] = useState<Resolved[]>([]);

  const [selecting, setSelecting] = useState(false);
  const [hover, setHover] = useState<{ rect: AnchorRect; x: number; y: number } | null>(null);

  // One composer for both kinds of note, so there is exactly one save path
  // (`handleSave`) rather than a parallel one per anchor kind. The anchor is
  // built at the moment the composer opens — from the preserved range for a
  // text note — never at save time, so a page that changes while the user is
  // typing can't silently re-point the note at different text.
  const [composer, setComposer] = useState<ComposerTarget | null>(null);
  /** Teams only: the teams a new note can go to (null until asked, or none). */
  const [destinations, setDestinations] = useState<Destination[] | null>(null);
  /** Teams only: where the open composer's note goes — null for this device. */
  const [destination, setDestination] = useState<NoteDestination>(null);
  /** A share from the composer waiting on the reader's consent. */
  const [consent, setConsent] = useState<{
    teamName: string;
    answer: (share: boolean) => void;
  } | null>(null);
  // A new composer starts on this device, whatever the last one was set to.
  // Adjusted during render: a reset is not a side effect.
  const [destinationFor, setDestinationFor] = useState<ComposerTarget | null>(null);
  if (destinationFor !== composer) {
    setDestinationFor(composer);
    setDestination(null);
  }
  const [viewerId, setViewerId] = useState<string | null>(null);
  /** Set when the viewer is opened straight into edit mode (the hover
   *  popup's Edit button) — see the `key` on `FloatingViewer` below. */
  const [viewerEditing, setViewerEditing] = useState(false);
  /** What the open card has to say about a failure — one card is open at a
   *  time, so one line, cleared whenever a card opens. */
  const [error, setError] = useState<string | null>(null);

  // ---- Video notes ----
  const [videoResolved, setVideoResolved] = useState<VideoResolved[]>([]);
  // The page's currently-matched adapter + active video, if any — checked
  // once synchronously at mount via a lazy initializer (same pattern as
  // `hostTheme` above: the DOM is already present by the time this content
  // script runs, so there's nothing to wait for), then refreshed on
  // navigation and as the DOM settles (below) — "which video is active"
  // changes far less often than scroll position.
  const [videoMatch, setVideoMatch] = useState<AdapterVideoMatch | null>(() =>
    getActiveAdapterMatch(),
  );
  const [videoComposer, setVideoComposer] = useState<AdapterVideoMatch | null>(null);
  // Bumped by the active video's loadedmetadata/durationchange — its
  // duration is frequently unknown at mount time, so marker x-positions
  // need a reason to recompute once it becomes available.
  const [videoTick, setVideoTick] = useState(0);
  // Whether the active video's own controls (native or the site's) are
  // currently visible — timeline markers hide when this is false, so they
  // don't linger over a video whose own chrome has faded away. See each
  // adapter's `areControlsVisible` for how this is actually determined.
  const [videoControlsVisible, setVideoControlsVisible] = useState(true);
  // Tracks which `videoMatch` `videoControlsVisible` was last computed for,
  // so a change in the active video re-seeds it synchronously during render
  // (React's documented "adjust state when a prop changes" pattern — see
  // `pendingRestoreId`/`restoredFor` below for the same technique) rather
  // than via a direct setState call in an effect body.
  const [controlsVisibleFor, setControlsVisibleFor] = useState<AdapterVideoMatch | null>(null);
  if (videoMatch !== controlsVisibleFor) {
    setControlsVisibleFor(videoMatch);
    setVideoControlsVisible(
      videoMatch ? videoMatch.adapter.areControlsVisible(videoMatch.video) : true,
    );
  }
  // Which marker/cluster group (by `VideoMarkerGroup.key`) the pointer is
  // currently near, and which cluster (if any) is expanded into a list.
  // Both are coordinate-proximity driven, not real DOM :hover/click — see
  // the tracking/click effects further down for why.
  const [videoHoverGroupKey, setVideoHoverGroupKey] = useState<string | null>(null);
  const [videoOpenClusterKey, setVideoOpenClusterKey] = useState<string | null>(null);

  // ---- Contextual text notes ----
  const [textResolved, setTextResolved] = useState<TextResolved[]>([]);
  /** The finished, still-valid selection the action chip is offering itself
   *  for. Holding the captured range here (rather than reading
   *  `window.getSelection()` when the chip is clicked) is what guarantees the
   *  note attaches to the text the user actually selected — clicking any
   *  external UI can collapse or move the live selection. */
  const [pendingSelection, setPendingSelection] = useState<TextSelectionCapture | null>(null);
  const [hoverTextId, setHoverTextId] = useState<string | null>(null);
  /** Briefly painted more strongly by the Open Note flow — "here it is". */
  const [flashTextId, setFlashTextId] = useState<string | null>(null);
  const [scrollToTextId, setScrollToTextId] = useState<string | null>(null);

  // ---- Open Note flow: restore a specific note by id once it resolves ----
  const [pendingRestoreId, setPendingRestoreId] = useState<string | null>(null);
  /** True once a pending contextual-note restore has waited long enough (see
   *  `TEXT_RESTORE_GRACE_MS`); the note then opens with its "couldn't find
   *  this text" state instead of waiting forever. */
  const [restoreExpired, setRestoreExpired] = useState(false);
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [highlightElement, setHighlightElement] = useState<Element | null>(null);

  const captureRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef<HTMLDivElement>(null);
  const notesRef = useRef<Note[]>([]);
  /** The team notes currently drawn on this page. Kept apart from the personal
   *  ones so either side can be reloaded without the other: `notesRef` holds
   *  both (that is what resolves and renders), and a note carrying `team` is
   *  never one this device stored. */
  const teamNotesRef = useRef<Note[]>([]);
  /** Who wrote the shared notes: the faces on their pins. Teams only. */
  const [people, setPeople] = useState<PeopleDirectory>(NO_PEOPLE);
  /** The cluster pin whose list of shared notes is open, by its first note. */
  const [openCluster, setOpenCluster] = useState<string | null>(null);
  /** Last pass's resolved ranges, keyed by note id. Feeding these back into
   *  the next pass turns the common case into one string compare per note —
   *  no DOM walk, no page-text index. Rebuilt every pass, never a cache with
   *  its own lifetime. */
  const previousTextRangesRef = useRef<Map<string, Range>>(new Map());
  /** Viewport rects of every currently-resolved highlight, for the
   *  coordinate hit-testing that stands in for the hover/click a
   *  Custom-Highlight range can't receive itself. */
  const textHitTargetsRef = useRef<{ id: string; rects: DOMRect[] }[]>([]);
  const textResolvedRef = useRef<TextResolved[]>([]);
  const textPopupHoveredRef = useRef(false);
  const textPopupTimerRef = useRef(0);
  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  // Read by the coordinate-based click/hover handlers below (registered
  // once, not per-render) so they always see current marker positions/the
  // active video without needing to re-subscribe on every scroll-driven
  // recompute. Two separate refs, deliberately gated differently:
  // `videoMarkerGroupsRef` is *un*gated (every group, regardless of
  // current visibility) and drives hover *detection* — hovering near
  // where a currently-hidden marker would be is what reveals it (see
  // `effectiveVideoControlsVisible` below), so gating this one on
  // visibility would be circular (nothing could ever become hoverable
  // once hidden). `visibleClickTargetsRef` mirrors only what's actually
  // shown right now, since a click shouldn't be able to hit an invisible
  // marker.
  const videoMarkerGroupsRef = useRef<VideoMarkerGroup[]>([]);
  const visibleClickTargetsRef = useRef<VideoMarkerGroup[]>([]);
  const videoMatchRef = useRef<AdapterVideoMatch | null>(null);
  useEffect(() => {
    videoMatchRef.current = videoMatch;
  }, [videoMatch]);
  /** Whether a note is being written (composer or video quick note) — read
   *  by the once-registered double-click listener below. */
  const writingOpenRef = useRef(false);
  useEffect(() => {
    writingOpenRef.current = composer !== null || videoComposer !== null;
  }, [composer, videoComposer]);

  const hasFloating =
    notes.length > 0 || composer !== null || viewerId !== null || videoComposer !== null;
  const frame = useViewportFrame(hasFloating || selecting);

  // ---- Load + resolve notes for the current page ----
  const resolveAll = useCallback((list: Note[]) => {
    setResolved(
      list.map((note) => {
        const r = resolveAnchor(note);
        return { note, element: r.element, quality: r.quality };
      }),
    );
  }, []);

  // Runs across the same unified `notes` list as `resolveAll` — element
  // notes just resolve Unresolved here (and vice versa in `resolveAll`),
  // rather than filtering the list twice by anchor type.
  const resolveAllVideo = useCallback((list: Note[]) => {
    const adapters = getVideoAdapters();
    setVideoResolved(
      list.map((note) => {
        const r = resolveVideoAnchor(note, adapters);
        return { note, video: r.element as HTMLVideoElement | null, quality: r.quality };
      }),
    );
  }, []);

  // Runs across the same unified `notes` list as the other two resolvers.
  // Batched deliberately: `resolveTextAnchors` revalidates last pass's
  // ranges and tries the stored DOM paths first, and only builds a
  // normalized index of the page's text if something actually needs
  // recovering — and then builds it once for all of them.
  const resolveAllText = useCallback((list: Note[], enabled: boolean) => {
    const requests = [];
    for (const note of list) {
      if (note.anchor.type !== 'text') continue;
      requests.push({
        id: note.id,
        anchor: note.anchor,
        previous: previousTextRangesRef.current.get(note.id) ?? null,
      });
    }

    // Disabling the feature stops it resolving and painting. It does not
    // touch a single stored note or anchor — turning it back on simply
    // resolves them again.
    if (!enabled || requests.length === 0) {
      previousTextRangesRef.current = new Map();
      setTextResolved([]);
      return;
    }

    const results = resolveTextAnchors(requests);
    const nextRanges = new Map<string, Range>();
    const next: TextResolved[] = [];
    for (const note of list) {
      if (note.anchor.type !== 'text') continue;
      const result = results.get(note.id);
      const range = result?.range ?? null;
      if (range) nextRanges.set(note.id, range);
      next.push({
        note,
        anchor: note.anchor,
        range,
        quality: result?.quality ?? ResolutionQuality.Unresolved,
      });
    }
    previousTextRangesRef.current = nextRanges;
    setTextResolved(next);
  }, []);

  const refreshVideoMatch = useCallback(() => {
    setVideoMatch(getActiveAdapterMatch());
  }, []);

  /** Commit a new notes list to both state slices (avoids nested setState). */
  // `textNotesEnabled` is a real dependency, not incidental: turning the
  // feature on or off changes this callback's identity, which re-runs the
  // load effect below and so re-resolves (or drops) every contextual note's
  // highlight — no separate "the setting changed" trigger needed, and no
  // stored note touched either way.
  const textNotesEnabled = textNotes.enabled;
  const commitNotes = useCallback(
    (next: Note[]) => {
      notesRef.current = next;
      setNotes(next);
      resolveAll(next);
      resolveAllVideo(next);
      resolveAllText(next, textNotesEnabled);
    },
    [resolveAll, resolveAllVideo, resolveAllText, textNotesEnabled],
  );

  // ---- Notes that lost their place ----
  // Each visit ends with one verdict per note, taken after the page has settled (see
  // `watchVisit`); two visits that miss a note make it lost.
  const anchorHealth = useAnchorHealth(healthRepo, pageKey, () =>
    anchorOutcomes(notesRef.current, textNotesEnabled),
  );
  const health = anchorHealth.health;
  const { keep: keepHealth, clear: clearHealth } = anchorHealth;
  const [lostOpen, setLostOpen] = useState(false);
  /** Said in the list when putting a note back or keeping it could not be saved. */
  const [lostError, setLostError] = useState<string | null>(null);
  /** The note being put back, and whether on words or on an element. */
  const [reattach, setReattach] = useState<{ noteId: string; kind: 'element' | 'text' } | null>(
    null,
  );
  const reattachingText = reattach?.kind === 'text';
  /** Read by handlers declared before the put-back flow they hand off to. */
  const reattachRef = useRef(reattach);
  useEffect(() => {
    reattachRef.current = reattach;
  }, [reattach]);
  const putBackOnTextRef = useRef<(capture: TextSelectionCapture) => void>(() => {});
  const putBackOnElementRef = useRef<(element: Element) => void>(() => {});

  const loadNotes = useCallback(async () => {
    // pageKey state is seeded by the initializer and updated by the nav handler;
    // here we just read the live URL so a load always fetches the current page.
    const key = generatePageKey(location.href);
    try {
      const list = await repo.getForPage(key);
      commitNotes([...list, ...teamNotesRef.current]);
    } catch {
      commitNotes([...teamNotesRef.current]);
    }
  }, [repo, commitNotes]);

  // Initial load. The fetch is awaited inline so state is only set afterwards.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await repo.getForPage(generatePageKey(location.href));
        if (!cancelled) commitNotes([...list, ...teamNotesRef.current]);
      } catch {
        if (!cancelled) commitNotes([...teamNotesRef.current]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repo, commitNotes]);

  // A note edited or deleted in the Library, or in another tab on this page, is
  // drawn as it now is, without a reload. Written here too, which is harmless:
  // re-reading what was just saved changes nothing.
  useEffect(() => repo.watchPage(pageKey, () => void loadNotes()), [repo, pageKey, loadNotes]);

  /** Replaces the team half of the list, leaving the personal half as it is. */
  const commitTeamNotes = useCallback(
    (next: Note[]) => {
      teamNotesRef.current = next;
      commitNotes([...notesRef.current.filter((n) => !n.team), ...next]);
    },
    [commitNotes],
  );

  // ---- Team notes: whatever the worker cached for this page ----
  // Nothing is fetched here. The background worker pulls a team's notes once
  // and files them by page, so this reads its own page's shelf and redraws
  // when the worker writes to it. No request is made for the page the reader
  // is on, so the server never learns which pages they visit.
  useEffect(() => {
    // The build-time constant as well as the source: with it folded away there
    // is nothing left in here, so a build without Teams carries none of this.
    const source = import.meta.env.WXT_TEAMS_API_ORIGIN ? teamNotes : undefined;
    if (!source) return;
    let cancelled = false;
    const load = async () => {
      try {
        const list = await source.read(pageKey);
        if (!cancelled) commitTeamNotes(list);
      } catch {
        if (!cancelled) commitTeamNotes([]);
      }
    };
    void load();
    // A note shared from here or from the Library leaves this device as it
    // arrives in the team's shelf: read both halves again, so it is never drawn
    // twice — once as a personal note, once as the team's.
    const unwatch = source.watch(pageKey, () => {
      void load();
      void loadNotes();
    });
    return () => {
      cancelled = true;
      unwatch();
    };
  }, [teamNotes, pageKey, commitTeamNotes, loadNotes]);

  // The faces for the pins, again from what the worker keeps — no request.
  useEffect(() => {
    const source = import.meta.env.WXT_TEAMS_API_ORIGIN ? teamNotes : undefined;
    if (!source) return;
    let cancelled = false;
    void source.people().then(
      (directory) => {
        if (!cancelled) setPeople(directory);
      },
      () => {},
    );
    const unwatch = source.watchPeople(setPeople);
    return () => {
      cancelled = true;
      unwatch();
    };
  }, [teamNotes]);

  // ---- SPA navigation: reload for the new effective page ----
  useEffect(() => {
    return onNavigationChange(() => {
      const key = generatePageKey(location.href);
      setPageKey((prev) => {
        if (prev !== key) {
          setComposer(null);
          setViewerId(null);
          setVideoComposer(null);
          setVideoOpenClusterKey(null);
          setReattach(null);
          setLostOpen(false);
          // The previous page's team notes belong to the previous page. The
          // effect keyed on `pageKey` refills this with the new one's.
          teamNotesRef.current = [];
        }
        return key;
      });
      setHostTheme(detectHostTheme());
      refreshVideoMatch();
      loadNotes();
    });
  }, [loadNotes, refreshVideoMatch]);

  // ---- Debounced re-resolution as the DOM settles (dynamic content) ----
  // Also re-checks the active video-adapter match — a heavy SPA (YouTube)
  // can swap its player DOM (a different <video>, or one that didn't exist
  // yet at mount) without a `popstate`/`hashchange`/pushState navigation
  // this content script would otherwise notice. Kept unconditional (not
  // gated on `notes.length`, unlike before video notes existed) since
  // detecting "is there a video here now" doesn't depend on any notes
  // already existing on the page.
  useEffect(() => {
    let timer = 0;
    const hasElementNotes = notes.some(
      (n) => n.anchor.type !== 'video' && n.anchor.type !== 'text',
    );
    const observer = new MutationObserver((records) => {
      if (!records.some(mattersToNotes)) return;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        resolveAll(notes);
        resolveAllVideo(notes);
        resolveAllText(notes, textNotesEnabled);
        refreshVideoMatch();
      }, 400);
    });
    // An app re-rendering a slot with other data rewrites text and attributes in place, with no
    // node added or removed; an element note must notice that to let go of, or find, its element.
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      ...(hasElementNotes && { characterData: true, attributes: true }),
    });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [notes, resolveAll, resolveAllVideo, resolveAllText, textNotesEnabled, refreshVideoMatch]);

  // Re-place markers once the active video's duration becomes known
  // (frequently unavailable at mount — `loadedmetadata`/`durationchange`
  // fire asynchronously) or changes (a fresh video swapped in by the site).
  useEffect(() => {
    const video = videoMatch?.video;
    if (!video) return;
    const bump = () => setVideoTick((t) => t + 1);
    video.addEventListener('loadedmetadata', bump);
    video.addEventListener('durationchange', bump);
    return () => {
      video.removeEventListener('loadedmetadata', bump);
      video.removeEventListener('durationchange', bump);
    };
  }, [videoMatch]);

  // Keeps `videoControlsVisible` current after the initial value seeded
  // above: recomputes on the handful of real signals that actually drive
  // it — pointer entering/leaving/moving over the video (the html5-generic
  // heuristic) and play/pause (both adapters), plus a MutationObserver on
  // the player container's chrome-visibility attributes: `class` (YouTube
  // toggles `.ytp-autohide` there — see youtube.ts) and `data-hamesh-controls`
  // (an opt-in custom player toggles it as its chrome fades — see
  // custom-timeline.ts). A custom player's own overlays sit on top of the
  // `<video>`, so the pointer events above rarely reach it; the attribute
  // observer is what actually keeps its markers in sync. Some of these are
  // no-ops for a given adapter; cheap enough not to bother branching here.
  useEffect(() => {
    if (!videoMatch) return;
    const { adapter, video } = videoMatch;
    const recompute = () => setVideoControlsVisible(adapter.areControlsVisible(video));

    video.addEventListener('mouseenter', recompute);
    video.addEventListener('mouseleave', recompute);
    video.addEventListener('mousemove', recompute);
    video.addEventListener('play', recompute);
    video.addEventListener('pause', recompute);

    const container = adapter.getPlayerContainer(video);
    const observer = new MutationObserver(recompute);
    if (container) {
      observer.observe(container, {
        attributes: true,
        // Some players fade their chrome by a class deep inside the container (Udemy's control bar).
        subtree: true,
        attributeFilter: ['class', 'data-hamesh-controls'],
      });
    }

    return () => {
      video.removeEventListener('mouseenter', recompute);
      video.removeEventListener('mouseleave', recompute);
      video.removeEventListener('mousemove', recompute);
      video.removeEventListener('play', recompute);
      video.removeEventListener('pause', recompute);
      observer.disconnect();
    };
  }, [videoMatch]);

  // ---- Selection mode ----
  const stopSelecting = useCallback(() => {
    setSelecting(false);
    setHover(null);
    setReattach(null);
  }, []);

  // Alt+H always opens element selection — the same thing it did before
  // video notes existed. An earlier version made this context-aware
  // (hovering/focusing the video opened a video note instead), but that
  // heuristic proved unreliable on real sites: real players layer overlay
  // UI (play buttons, ad chrome, custom controls) that defeats both DOM-
  // containment and pointer-coordinate hover checks often enough to cause
  // real confusion between "this made an element note" and "this made a
  // video note." `activateVideo` below is the deterministic replacement.
  const activate = useCallback(() => {
    setViewerId(null);
    setComposer(null);
    setVideoComposer(null);
    setReattach(null);
    setSelecting(true);
  }, []);

  // Alt+V (default; customizable in the Notes Library's Settings) — a
  // dedicated shortcut for video notes, so there's no hover/focus guess:
  // it always targets whichever video the page's adapter currently
  // considers active, regardless of pointer position. A no-op if the page
  // has no video right now.
  const activateVideo = useCallback(() => {
    if (!videoMatch) return;
    setViewerId(null);
    setComposer(null);
    setSelecting(false);
    setReattach(null);
    setVideoComposer(videoMatch);
  }, [videoMatch]);

  // The video waits while its note is written: paused as the quick note
  // opens, and resumed however it closes — saved, cancelled, double-clicked
  // away, or replaced by another Hamesh action — if it was playing to begin
  // with (see `holdPlayback` for exactly what is and isn't resumed). Keyed
  // on the element, not the match object, so re-pressing the shortcut over
  // an open note doesn't resume and re-pause the same video.
  //
  // It also makes the note's timestamp the moment it was opened on: the
  // anchor is read from `currentTime` at save, and the video no longer runs
  // on while the note is typed.
  const videoComposerVideo = videoComposer?.video ?? null;
  useEffect(() => {
    if (!videoComposerVideo) return;
    return holdPlayback(videoComposerVideo);
  }, [videoComposerVideo]);

  // ---- Contextual text notes: one creation flow, two entry points ----

  /** The Hamesh shadow host, so a selection made inside Hamesh's own UI (or
   *  a click on it) is never mistaken for a selection in the page. */
  const hameshHost = useCallback((): Element | null => {
    const root = scopeRef.current?.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  }, []);

  /**
   * The single contextual-note creation flow. The selection action chip and
   * the keyboard shortcut both land here — same validation, same anchor
   * generation, same composer, and (via `handleSave`) the same note creation
   * and persistence as every other Hamesh note. Neither entry point has any
   * note logic of its own.
   */
  const startTextNote = useCallback((capture: TextSelectionCapture) => {
    setPendingSelection(null);
    // Built from the preserved range, right now — before any of the state
    // changes below can move focus or collapse what's selected.
    const built = buildTextAnchor(capture.range);
    if (!built) return;
    setSelecting(false);
    setHover(null);
    setViewerId(null);
    setVideoComposer(null);
    setError(null);
    setComposer({ kind: 'text', anchor: built.anchor, range: built.range });
  }, []);

  // Alt+T (default; rebindable in Chrome's own shortcuts page, linked from
  // Settings). Reads the live selection itself, so it works identically
  // whether or not the selection action chip is switched on — and does
  // nothing at all when there's no valid selection, rather than creating an
  // empty contextual note.
  const activateText = useCallback(() => {
    if (!textNotes.enabled) return;
    const capture = captureTextSelection(hameshHost());
    if (!capture) return;
    if (reattachRef.current?.kind === 'text') {
      putBackOnTextRef.current(capture);
      return;
    }
    startTextNote(capture);
  }, [textNotes.enabled, hameshHost, startTextNote]);

  useEffect(() => registerActivate(activate), [registerActivate, activate]);
  useEffect(() => registerActivateVideo(activateVideo), [registerActivateVideo, activateVideo]);
  useEffect(() => registerActivateText(activateText), [registerActivateText, activateText]);

  useEffect(
    () =>
      registerRestoreNote((noteId) => {
        setRestoreExpired(false);
        setPendingRestoreId(noteId);
      }),
    [registerRestoreNote],
  );

  /** The single way the note viewer is opened. `editing` is part of opening
   *  it, not sticky state — without this, using the hover popup's Edit and
   *  then opening some other note by its marker would open *that* note in
   *  edit mode too. */
  const openViewer = useCallback((noteId: string, editing = false) => {
    setComposer(null);
    setError(null);
    setViewerEditing(editing);
    setViewerId(noteId);
  }, []);

  // Seeking the active video from a JSX-triggered handler (marker/cluster
  // click, or the Open Note restore flow below) is declared here and
  // *performed* in the effect below — mutating
  // `videoMatchRef.current.video.currentTime` directly from a plain
  // callback (even a `useCallback`) trips this codebase's immutability
  // lint rule, which only recognizes the mutation as safe once it happens
  // inside a `useEffect` body (the same reason the coordinate-based
  // pointerdown handler further down does its own seeking inline rather
  // than calling out to a shared helper). `nonce` forces the effect to
  // re-fire even for two requests with the identical timestamp (e.g.
  // clicking the same marker twice), since object identity alone
  // wouldn't otherwise change for equal values. Declared before the
  // restore-flow logic below, which is also a producer of seek requests.
  const [videoSeekRequest, setVideoSeekRequest] = useState<{
    timestamp: number;
    // A number for marker/cluster clicks (a ref counter, incremented in an
    // event handler); a string for the Open Note restore flow below, which
    // has no ref access available (that logic runs during render) but
    // doesn't need one anyway — `restoredFor` already limits it to firing
    // once per distinct note id, so the id itself is a sufficiently unique
    // nonce.
    nonce: number | string;
  } | null>(null);
  const videoSeekNonceRef = useRef(0);
  useEffect(() => {
    if (!videoSeekRequest) return;
    // Deferred to a microtask — same reason the coordinate-based
    // pointerdown handler's mutation (which the immutability lint rule
    // does accept) lives inside an event-listener callback rather than an
    // effect's own synchronous body: the rule only recognizes a ref-held
    // DOM mutation as safe once it's decoupled from the effect's direct,
    // synchronous execution. Negligible real delay for a video seek.
    queueMicrotask(() => {
      const video = videoMatchRef.current?.video;
      // Jump to the stored timestamp only — never call play()/pause(), so
      // a playing video keeps playing and a paused one stays paused
      // (spec: "Never unexpectedly autoplay").
      if (video) video.currentTime = videoSeekRequest.timestamp;
    });
  }, [videoSeekRequest]);

  /** This page's notes with no place on it that still aren't found, lost and kept apart: a note
   *  the page finds again leaves the list at once, before the visit's verdict clears it. A note
   *  kept without a place stays here as the page's own note, said quietly, never as a warning. */
  const placeless = useMemo(() => {
    const foundNow = new Set<string>();
    for (const r of resolved) if (elementFound(r.quality)) foundNow.add(r.note.id);
    for (const t of textResolved) if (t.range) foundNow.add(t.note.id);
    const without = notes.filter(
      (n) =>
        isPlaceless(health[n.id]) && isCheckedForPlace(n, textNotesEnabled) && !foundNow.has(n.id),
    );
    return {
      all: without,
      lost: without.filter((n) => isLost(health[n.id])),
      kept: without.filter((n) => !isLost(health[n.id])),
    };
  }, [notes, resolved, textResolved, health, textNotesEnabled]);

  /** Where an element note sits on the page, or null when it has no place there any more: a
   *  note lost or kept without a place is never shown on the x/y fallback's guess. */
  const placedElement = useCallback(
    (r: Resolved): Element | null =>
      isPlaceless(health[r.note.id]) && !elementFound(r.quality) ? null : r.element,
    [health],
  );

  // Adjusts state as soon as the pending restore target appears resolved
  // — React's documented pattern for reacting to a dependency change
  // during render rather than in an Effect (see "You Might Not Need an
  // Effect"). `pendingRestoreId !== restoredFor` makes this self-limiting:
  // it only fires once per restore request, and if the note hasn't loaded
  // yet (RESTORE_NOTE can arrive before the initial notes fetch finishes,
  // or — for a video note on a heavy SPA like YouTube — before the
  // `<video>` element even exists yet) it simply re-checks on the next
  // render that `resolved`/`videoResolved` changes on (the latter already
  // gets re-run by the debounced DOM-settle effect above) — no polling,
  // no fixed delay.
  if (pendingRestoreId && pendingRestoreId !== restoredFor) {
    const pendingNote = notes.find((n) => n.id === pendingRestoreId);
    if (pendingNote && placeless.all.some((n) => n.id === pendingNote.id)) {
      // A note with no place gets the same wait as any other (the page may still be loading
      // it), then opens the list it is in rather than a viewer pointing nowhere.
      if (restoreExpired) {
        setRestoredFor(pendingRestoreId);
        setComposer(null);
        setViewerId(null);
        setLostOpen(true);
      }
    } else if (healthRepo && !anchorHealth.loaded && pendingNote?.anchor.type !== 'video') {
      // Until the health store is read, a lost note can't be told from one that just moved.
    } else if (pendingNote?.anchor.type === 'video') {
      const videoAnchor = pendingNote.anchor;
      const target = videoResolved.find((r) => r.note.id === pendingRestoreId);
      if (target?.quality === ResolutionQuality.Exact) {
        setRestoredFor(pendingRestoreId);
        // Seeks and opens the viewer — same as clicking the note's
        // on-page marker (see handleVideoMarkerOpen). Never calls
        // play()/pause() (spec: "Never unexpectedly autoplay"); a fresh
        // tab's video is simply left in whatever state it loaded in.
        setComposer(null);
        setError(null);
        setViewerId(pendingRestoreId);
        setVideoSeekRequest({ timestamp: videoAnchor.timestamp, nonce: pendingRestoreId });
      }
    } else if (pendingNote?.anchor.type === 'text') {
      // Waits for the text to turn up (content can still be loading), but
      // only for `TEXT_RESTORE_GRACE_MS` — after that the note opens anyway,
      // honestly showing that its text couldn't be found rather than
      // pretending the navigation worked.
      const target = textResolved.find((r) => r.note.id === pendingRestoreId);
      const resolvedNow = !!target && target.quality !== ResolutionQuality.Unresolved;
      if (target && (resolvedNow || restoreExpired)) {
        setRestoredFor(pendingRestoreId);
        setComposer(null);
        setError(null);
        setViewerEditing(false);
        setViewerId(pendingRestoreId);
        if (target.range) {
          setFlashTextId(pendingRestoreId);
          setScrollToTextId(pendingRestoreId);
        }
      }
    } else {
      const target = resolved.find((r) => r.note.id === pendingRestoreId);
      if (target) {
        setRestoredFor(pendingRestoreId);
        setComposer(null);
        setError(null);
        setViewerId(pendingRestoreId);
        const element = placedElement(target);
        if (element) {
          setHighlightId(pendingRestoreId);
          setHighlightElement(element);
        }
      }
    }
  }

  // The actual imperative side effect (scrolling), kept separate from the
  // state adjustment above and keyed on `highlightElement` specifically —
  // not `resolved`, which changes on every re-resolution pass (e.g. the
  // debounced MutationObserver below) and would otherwise re-trigger the
  // scroll and keep extending the highlight for as long as the page keeps
  // mutating.
  useEffect(() => {
    if (!highlightElement) return;
    revealElement(highlightElement);
    // The ring's own animation lasts exactly this long (it reads the same
    // constant), so this unmounts it as it finishes — not a timing guess.
    const timer = window.setTimeout(() => {
      setHighlightId(null);
      setHighlightElement(null);
    }, RESTORE_FLASH_MS);
    return () => clearTimeout(timer);
  }, [highlightElement]);

  // ---- Selection watching: show the action chip, and only the chip ----
  // A completed selection is detected on mouseup/keyup, never on
  // `selectionchange` — that fires continuously while the pointer is still
  // dragging, and a chip appearing mid-drag would be exactly the
  // "interfering with normal selection" this must not do. `selectionchange`
  // is used only to take the chip *away* again.
  useEffect(() => {
    // Putting a note back on words needs the chip even when the reader turned it off.
    if (!textNotes.enabled || (!textNotes.selectionAction && !reattachingText)) return;

    const host = hameshHost();
    let raf = 0;

    const insideHamesh = (event: Event): boolean =>
      event
        .composedPath()
        .some(
          (node) =>
            node instanceof HTMLElement &&
            (node === host ||
              node.classList?.contains('hm-card') ||
              node.classList?.contains('hm-marker')),
        );

    const offerSelection = () => {
      if (raf) cancelAnimationFrame(raf);
      // One frame later: the browser finalizes the selection after mouseup,
      // and a same-tick read can still see the previous one.
      raf = requestAnimationFrame(() => {
        raf = 0;
        setPendingSelection(captureTextSelection(host));
      });
    };

    const onMouseUp = (e: MouseEvent) => {
      if (insideHamesh(e)) return;
      offerSelection();
    };

    const onMouseDown = (e: MouseEvent) => {
      // A new press means a new selection is starting (or the user is
      // dismissing this one) — the chip goes away either way, unless the
      // press *is* the chip.
      if (insideHamesh(e)) return;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      setPendingSelection(null);
    };

    const SELECTION_KEYS = new Set([
      'Shift',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'PageUp',
      'PageDown',
      'a',
      'A',
    ]);
    const onKeyUp = (e: KeyboardEvent) => {
      if (!SELECTION_KEYS.has(e.key)) return;
      offerSelection();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingSelection(null);
    };

    const onSelectionChange = () => {
      const selection = window.getSelection?.();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        setPendingSelection(null);
      }
    };

    document.addEventListener('mouseup', onMouseUp, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('mouseup', onMouseUp, true);
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [textNotes.enabled, textNotes.selectionAction, reattachingText, hameshHost]);

  // ---- Painting the highlights ----
  // Rebuilt from the current resolution each time rather than diffed, so a
  // repaint can't leave a stale highlight behind (see `paintTextHighlights`).
  useEffect(() => {
    if (!textNotes.enabled) {
      clearTextHighlights();
      return;
    }
    ensureHighlightStyles(theme);
    const ranges: Range[] = [];
    const flash: Range[] = [];
    for (const item of textResolved) {
      if (!item.range) continue;
      if (item.note.id === flashTextId) flash.push(item.range);
      else ranges.push(item.range);
    }
    paintTextHighlights(ranges, flash);
  }, [textResolved, textNotes.enabled, theme, flashTextId]);

  // Leave the page exactly as found when the content script UI goes away.
  useEffect(() => () => clearTextHighlights(), []);

  // Escape exits selection mode
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopSelecting();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [selecting, stopSelecting]);

  const elementUnderCursor = useCallback((x: number, y: number): Element | null => {
    const capture = captureRef.current;
    const host = capture ? (capture.getRootNode() as ShadowRoot).host : null;
    // Make the capture overlay transparent to hit-testing for this probe so
    // `elementFromPoint` returns the underlying host-page element. The shadow
    // host's own box is 0×0 (overlay), so with the overlay ignored the probe
    // sees straight through to the page.
    if (capture) capture.style.pointerEvents = 'none';
    const raw = elementAtPoint(x, y);
    if (capture) capture.style.pointerEvents = 'auto';
    if (!raw || raw === host) return null;
    return getDeepestEligibleElement(raw);
  }, []);

  const onCaptureMove = useCallback(
    (e: React.MouseEvent) => {
      const el = elementUnderCursor(e.clientX, e.clientY);
      if (!el) {
        setHover(null);
        return;
      }
      setHover({ rect: toAnchorRect(el), x: e.clientX, y: e.clientY });
    },
    [elementUnderCursor],
  );

  const onCaptureClick = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const el = elementUnderCursor(e.clientX, e.clientY);
      if (!el) return;
      setSelecting(false);
      setHover(null);
      if (reattachRef.current?.kind === 'element') {
        putBackOnElementRef.current(el);
        return;
      }
      setError(null);
      setComposer({ kind: 'element', element: el, anchor: buildElementAnchor(el) });
    },
    [elementUnderCursor],
  );

  // ---- Folders for new notes ----
  const defaultFolderId = useMemo(
    () => resolveDefaultFolderId(folderDefaults, pageKey, new Set(folders.map((f) => f.id))),
    [folderDefaults, pageKey, folders],
  );

  // A default that could not be written is put back by `usePreferences`
  // (to what storage really holds), and said on the card.
  const folderPicker = useMemo((): FolderPickerSource => {
    const report = (write: Promise<boolean>) =>
      void write.then((ok) => {
        if (!ok) setError(strings.saveError);
      });
    return {
      folders,
      pageDefaultId: folderDefaults.pages[pageKey] ?? null,
      globalDefaultId: folderDefaults.global,
      onSetPageDefault: (folderId) => report(preferences.setPageDefaultFolder(pageKey, folderId)),
      onSetGlobalDefault: (folderId) => report(preferences.setGlobalDefaultFolder(folderId)),
      onCreateFolder: async (name) => (await createFolder({ name })).id,
    };
  }, [folders, folderDefaults, pageKey, preferences, createFolder, strings.saveError]);

  // ---- Persistence ----
  // Every change to a note goes through the same mutations the Library uses:
  // find it, refuse a team's (`mayMutateNote`), write it, commit the result.
  // A failure is said on the one open card.
  const mutations = useNoteMutations(
    repo,
    useMemo(() => ({ current: () => notesRef.current, commit: commitNotes }), [commitNotes]),
    { onFailure: () => setError(strings.saveError) },
  );

  // One create path for element and contextual text notes alike — same
  // repository, same `CreateNoteInput`, same page key. The only difference
  // between them by this point is which anchor the composer is carrying.
  // The teams a note can go to, asked for when a composer opens — what the
  // worker last pulled, so it is quick and needs no server round trip.
  const composing = composer !== null;
  useEffect(() => {
    if (!import.meta.env.WXT_TEAMS_API_ORIGIN || !teamNotes || !composing) return;
    let cancelled = false;
    void (async () => {
      const result = await teamNotes.destinations();
      if (!cancelled) setDestinations(result.ok && result.data.length > 0 ? result.data : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [teamNotes, composing]);

  const handleSave = useCallback(
    async (content: string, folderId: string | undefined) => {
      if (!composer) return;
      setError(null);
      // To a team: asked first (unless the reader said not to), then saved here
      // and handed to the worker, which shares it and lets the local copy go.
      const toTeam = import.meta.env.WXT_TEAMS_API_ORIGIN && teamNotes ? destination : null;
      if (toTeam && !prefs?.teams.skipShareConsent) {
        const teamName = destinations?.find((d) => d.id === toTeam.teamId)?.name ?? '';
        const agreed = await new Promise<boolean>((answer) => setConsent({ teamName, answer }));
        if (!agreed) return;
      }
      const note = await mutations.create({
        content,
        pageKey,
        originalUrl: location.href,
        anchor: composer.anchor,
        pageContext: document.title ? { title: document.title } : undefined,
        folderId: toTeam ? undefined : folderId,
        capture: {
          section: sectionHeadingFor(
            composer.kind === 'text' ? composer.range.startContainer : composer.element,
          ),
        },
      });
      if (!note) return;
      if (toTeam && teamNotes) {
        const shared = await teamNotes.share(note.id, toTeam.teamId, toTeam.folderId);
        if (!shared.ok) {
          // Kept on this device — nothing is lost — and said so on the note.
          const teamStrings = getTeamsStrings(lang);
          setComposer(null);
          setPendingSelection(null);
          setViewerId(note.id);
          setError(teamStrings.shareFailedKept(teamStrings.error(shared.error)));
          return;
        }
        // Shared, the note has moved: the worker let this device's copy go, so
        // the page does too, and draws the team's copy alone once it arrives.
        commitNotes(notesRef.current.filter((n) => n.id !== note.id));
        setComposer(null);
        setPendingSelection(null);
        return;
      }
      // Seeds the new note's range so its highlight appears immediately and
      // exactly over the captured text, instead of waiting for the resolution
      // pass below to re-derive it.
      if (composer.kind === 'text') {
        previousTextRangesRef.current.set(note.id, composer.range);
      }
      setComposer(null);
      setPendingSelection(null);
    },
    [composer, mutations, pageKey, destination, destinations, teamNotes, prefs, lang, commitNotes],
  );

  // No busy or error on screen, unlike `handleSave` — the quick-note popup has
  // none (spec: "extremely lightweight, never interrupt watching"). A failed
  // save is dropped like a cancel; a lasting storage failure would already
  // show on element notes.
  const handleSaveVideoNote = useCallback(
    async (content: string) => {
      if (!videoComposer) return;
      const anchor = buildVideoAnchor(videoComposer.video, videoComposer.adapter);
      const chapter = videoComposer.adapter.getChapterTitle?.(videoComposer.video) ?? undefined;
      setVideoComposer(null);
      if (!anchor) return;
      await mutations.create({
        content,
        pageKey,
        originalUrl: location.href,
        anchor,
        pageContext: document.title ? { title: document.title } : undefined,
        // No selector here — the quick note stays a bare textarea — but a
        // page or global default still applies, so a video note lands
        // where every other new note on this page does.
        folderId: defaultFolderId ?? undefined,
        capture: { chapter },
      });
    },
    [videoComposer, mutations, pageKey, defaultFolderId],
  );

  // Clicking a marker both seeks *and* opens the note's viewer — the only
  // way to read/edit/delete/pin a video note, since there's no separate
  // "view" affordance beyond the marker itself (the hover preview is
  // read-only, by design: it has to stay passive so it doesn't itself
  // become another hover-stealing overlay).
  const handleVideoMarkerOpen = useCallback((noteId: string, timestamp: number) => {
    setVideoOpenClusterKey(null);
    setViewerEditing(false);
    setViewerId(noteId);
    videoSeekNonceRef.current += 1;
    setVideoSeekRequest({ timestamp, nonce: videoSeekNonceRef.current });
  }, []);

  const handleVideoClusterToggle = useCallback((key: string) => {
    setVideoOpenClusterKey((prev) => (prev === key ? null : key));
  }, []);

  const handleVideoClusterSelect = useCallback((item: VideoMarkerClusterItem) => {
    setVideoOpenClusterKey(null);
    setViewerEditing(false);
    setViewerId(item.note.id);
    videoSeekNonceRef.current += 1;
    setVideoSeekRequest({ timestamp: item.anchor.timestamp, nonce: videoSeekNonceRef.current });
  }, []);

  const handleUpdate = useCallback(
    async (noteId: string, content: string) => {
      setError(null);
      return (await mutations.update(noteId, content)) !== null;
    },
    [mutations],
  );

  const handleTogglePin = useCallback(
    (noteId: string) => {
      setError(null);
      void mutations.togglePin(noteId);
    },
    [mutations],
  );

  const handleDelete = useCallback(
    async (noteId: string) => {
      setError(null);
      if (!(await mutations.remove(noteId))) return;
      setViewerId(null);
      previousTextRangesRef.current.delete(noteId);
    },
    [mutations],
  );

  // ---- Notes that lost their place: put back, or kept without one ----
  const putBack = useCallback(
    async (noteId: string, anchor: Anchor, place: { element: Element } | { range: Range }) => {
      const onWords = 'range' in place;
      setReattach(null);
      setLostError(null);
      // Seeded first, so the highlight lands on exactly the selected words.
      if (onWords) previousTextRangesRef.current.set(noteId, place.range);
      const section = sectionHeadingFor(onWords ? place.range.startContainer : place.element);
      const shared = notesRef.current.find((n) => n.id === noteId)?.team;
      // A team's note is moved by the server, through the worker; the page redraws it when the
      // worker's copy of the team's notes changes.
      const updated =
        import.meta.env.WXT_TEAMS_API_ORIGIN && shared && teamNotes
          ? (await teamNotes.reanchor(shared.id, noteId, anchor)).ok
          : (await mutations.reanchor(noteId, anchor, { section })) !== null;
      if (!updated) {
        previousTextRangesRef.current.delete(noteId);
        setLostError(strings.lostNotes.failed);
        setLostOpen(true);
        return;
      }
      count(onWords ? 'lost.reattached.text' : 'lost.reattached.element');
      void clearHealth(noteId);
      if (onWords) {
        setFlashTextId(noteId);
        setScrollToTextId(noteId);
      } else {
        setHighlightId(noteId);
        setHighlightElement(place.element);
      }
    },
    [mutations, teamNotes, count, clearHealth, strings.lostNotes.failed],
  );

  const putBackOnText = useCallback(
    (capture: TextSelectionCapture) => {
      const target = reattachRef.current;
      if (target?.kind !== 'text') return;
      const built = buildTextAnchor(capture.range);
      if (!built) return;
      setPendingSelection(null);
      window.getSelection?.()?.removeAllRanges();
      void putBack(target.noteId, built.anchor, { range: built.range });
    },
    [putBack],
  );

  const putBackOnElement = useCallback(
    (element: Element) => {
      const target = reattachRef.current;
      if (target?.kind !== 'element') return;
      void putBack(target.noteId, buildElementAnchor(element), { element });
    },
    [putBack],
  );

  useEffect(() => {
    putBackOnTextRef.current = putBackOnText;
    putBackOnElementRef.current = putBackOnElement;
  }, [putBackOnText, putBackOnElement]);

  const startPutBack = useCallback((note: Note) => {
    const kind = note.anchor.type === 'text' ? 'text' : 'element';
    setLostOpen(false);
    setLostError(null);
    setViewerId(null);
    setComposer(null);
    setVideoComposer(null);
    setPendingSelection(null);
    setReattach({ noteId: note.id, kind });
    setSelecting(kind === 'element');
  }, []);

  const cancelPutBack = useCallback(() => {
    setReattach(null);
    setSelecting(false);
    setHover(null);
    setPendingSelection(null);
  }, []);

  const handleKeep = useCallback(
    async (note: Note) => {
      setLostError(null);
      if (await keepHealth(note.id, note.pageKey)) count('lost.kept');
      else setLostError(strings.lostNotes.failed);
    },
    [keepHealth, count, strings.lostNotes.failed],
  );

  /** A team's note is its author's to put back; keeping one without a place is not offered for
   *  a team's note in this release (see docs/plans/lost-notes/07-owner-followups.md). */
  const lostActionsFor = useCallback(
    (note: Note) => {
      if (!note.team) return { putBack: true, keep: true };
      const author = note.team.authorId;
      const mine = author !== null && author === people.me;
      return {
        putBack: mine,
        keep: false,
        whyNot: strings.lostNotes.onlyAuthor(author ? (people.people[author]?.name ?? null) : null),
      };
    },
    [people, strings.lostNotes],
  );

  // Escape backs out of putting a note back on words (on an element, selection mode's own
  // Escape does it).
  useEffect(() => {
    if (!reattachingText) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      cancelPutBack();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [reattachingText, cancelPutBack]);

  // ---- Derived: marker placements ----
  const markerItems = useMemo(() => {
    void frame; // recompute positions each viewport frame
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Each element's notes, in order: its own first, then the team's — which
    // share one pin between them when there are several.
    const byElement = new Map<Element, { own: Note[]; team: Note[] }>();
    for (const r of resolved) {
      const element = placedElement(r);
      if (!element) continue;
      const group = byElement.get(element) ?? { own: [], team: [] };
      (r.note.team ? group.team : group.own).push(r.note);
      byElement.set(element, group);
    }
    const items: MarkerItem[] = [];
    for (const [element, group] of byElement) {
      const rect = element.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
      const marks: { notes: Note[]; size: { width: number; height: number } }[] = [
        ...group.own.map((note) => ({ notes: [note], size: MARK.own })),
      ];
      if (group.team.length === 1) marks.push({ notes: group.team, size: MARK.pin });
      if (group.team.length > 1) {
        marks.push({
          notes: group.team,
          size: group.team.length > 2 ? MARK.clusterMore : MARK.cluster,
        });
      }
      // Marks on one element stack down its edge.
      let below = 0;
      for (const mark of marks) {
        const top = Math.max(2, rect.top + below);
        below += mark.size.height + 2;
        const reach = mark.size.width + 2;
        let left =
          dir === 'rtl'
            ? Math.min(vw - reach, rect.right + 2)
            : rect.left - reach < 2
              ? rect.left + 2
              : rect.left - reach;
        left = Math.max(2, left);
        items.push({ notes: mark.notes, element, top, left });
      }
    }
    return items;
  }, [resolved, placedElement, dir, frame]);
  // The cluster pin whose list is open, while it is still on the screen.
  const openClusterItem = openCluster
    ? markerItems.find((m) => m.notes.length > 1 && m.notes[0].id === openCluster)
    : undefined;

  // ---- Derived: video marker placements ----
  const videoMarkerItems = useMemo(() => {
    void frame; // recompute the rail's position each viewport frame
    void videoTick; // recompute once duration is known/changes
    if (!videoMatch) return [];
    const placement = getRailPlacement(videoMatch.adapter, videoMatch.video);
    if (!placement) return [];
    const liveDuration = videoMatch.video.duration;
    const items: VideoMarkerItem[] = [];
    for (const r of videoResolved) {
      if (r.quality !== ResolutionQuality.Exact) continue;
      if (r.note.anchor.type !== 'video') continue;
      const anchor = r.note.anchor;
      const duration =
        Number.isFinite(liveDuration) && liveDuration > 0 ? liveDuration : (anchor.duration ?? 0);
      const left = computeMarkerX(anchor.timestamp, duration, {
        left: placement.left,
        width: placement.width,
      });
      items.push({ note: r.note, anchor, top: placement.top, left });
    }
    return items;
  }, [videoMatch, videoResolved, frame, videoTick]);

  // ---- Derived: video marker items grouped into clusters ----
  // Notes close enough together on the rail (`VIDEO_CLUSTER_THRESHOLD_PX`)
  // render as one cluster instead of overlapping dots — see
  // `domain/video-markers.ts`'s `clusterMarkers` for the grouping rule.
  const videoMarkerGroups = useMemo((): VideoMarkerGroup[] => {
    if (videoMarkerItems.length === 0) return [];
    const clusters = clusterMarkers(
      videoMarkerItems.map((item) => ({ item, x: item.left })),
      VIDEO_CLUSTER_THRESHOLD_PX,
    );
    return clusters.map((c) => ({
      key: c.items.map((i) => i.note.id).join(','),
      items: c.items,
      top: c.items[0].top,
      left: c.x,
    }));
  }, [videoMarkerItems]);

  // Markers are also revealed while the pointer is near one, even if
  // `videoControlsVisible` itself says hidden — the fallback rail now sits
  // just outside the video's own box (see `getRailPlacement`), so it isn't
  // covered by the video's real `:hover` state the way `areControlsVisible`
  // assumes; without this, a marker the user is actively pointing at could
  // stay (or become) invisible right as they try to interact with it.
  const effectiveVideoControlsVisible = videoControlsVisible || videoHoverGroupKey !== null;

  // `videoMarkerGroupsRef` stays *un*gated (every group, always) — hover
  // detection below needs to find markers that aren't visible yet in order
  // to reveal them; gating it here would make that impossible. Only the
  // click-target ref is gated, since a click shouldn't be able to hit a
  // marker that isn't actually shown.
  useEffect(() => {
    videoMarkerGroupsRef.current = videoMarkerGroups;
    visibleClickTargetsRef.current = effectiveVideoControlsVisible ? videoMarkerGroups : [];
  }, [videoMarkerGroups, effectiveVideoControlsVisible]);

  // ---- Video marker hover: coordinate-based, not real DOM :hover ----
  // Same reasoning as the click handler below — a hit-testable overlay
  // sitting on top of the player would steal hover from it. Pointer
  // position is stored in a ref on every move (cheap) and the actual state
  // update is rAF-coalesced, the same pattern `useViewportFrame` already
  // uses for scroll/resize.
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    let raf = 0;
    const recompute = () => {
      raf = 0;
      const pos = lastPointerPosRef.current;
      const groups = videoMarkerGroupsRef.current;
      if (!pos || groups.length === 0) {
        setVideoHoverGroupKey(null);
        return;
      }
      let closestKey: string | null = null;
      let closestDist = Infinity;
      for (const g of groups) {
        const dist = Math.hypot(pos.x - g.left, pos.y - g.top);
        if (dist <= VIDEO_MARKER_HIT_RADIUS && dist < closestDist) {
          closestKey = g.key;
          closestDist = dist;
        }
      }
      setVideoHoverGroupKey(closestKey);
    };
    const onPointerMove = (e: PointerEvent) => {
      lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(recompute);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  // ---- Global pointerdown: video marker clicks + outside-click-closes ----
  // Combined into one listener rather than two separate ones: the video
  // marker hit-test and "click outside closes composer/viewer/cluster
  // list" both need to run on the same pointerdown, and as two independent
  // `window` listeners their relative order (i.e. which state update
  // "wins") was an accident of registration order — which mattered for,
  // e.g., a second click toggling an already-open cluster closed racing
  // against a separate "outside click" listener that would otherwise
  // already have cleared it first.
  //
  // Video marker/cluster hit-testing is coordinate-based, not real DOM
  // hit-testing: markers render with `pointer-events: none` (see the
  // render below). A real, on-top, pointer-events:auto marker sitting
  // over a video steals mouse hover from the actual player element
  // beneath it — from YouTube's own perspective (or a native
  // `<video controls>` scrubber's) the pointer has left the player
  // entirely the instant it's over a marker, hiding *their* controls too
  // (a real flicker bug, not just cosmetic — it also broke
  // `html5-generic.ts`'s own hover-based `areControlsVisible` heuristic
  // the same way). Detecting clicks by coordinate proximity instead lets
  // real pointer events pass straight through to the player underneath.
  //
  // Registered once (not per-render) and reads current state from refs,
  // since marker positions change on every scroll-driven recompute and
  // this shouldn't re-subscribe that often.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const groups = visibleClickTargetsRef.current;
      let closest: VideoMarkerGroup | null = null;
      let closestDist = Infinity;
      for (const g of groups) {
        const dist = Math.hypot(e.clientX - g.left, e.clientY - g.top);
        if (dist <= VIDEO_MARKER_HIT_RADIUS && dist < closestDist) {
          closest = g;
          closestDist = dist;
        }
      }

      if (closest) {
        // Preempt the underlying player's own click-to-seek (YouTube's
        // scrubber, or a native <video controls> scrubber) so it doesn't
        // *also* seek — the whole reason markers overlap the player's own
        // hoverable/clickable region is to stay within its hover
        // tracking, which means a real click here also lands on
        // whatever's beneath.
        e.preventDefault();
        e.stopPropagation();
        if (closest.items.length > 1) {
          // A single note among the cluster's own click targets: opening
          // (not seeking) — the cluster list drives the actual seek once
          // a specific note is chosen.
          setVideoOpenClusterKey((prev) => (prev === closest!.key ? null : closest!.key));
        } else {
          setVideoOpenClusterKey(null);
          // Also opens the note's viewer — see handleVideoMarkerOpen's
          // doc comment for why a click needs to do both.
          setViewerId(closest.items[0].note.id);
          const video = videoMatchRef.current?.video;
          // Jump to the stored timestamp only — never call play()/
          // pause(), so a playing video keeps playing and a paused one
          // stays paused (spec: "Never unexpectedly autoplay").
          if (video) video.currentTime = closest.items[0].anchor.timestamp;
        }
        return;
      }

      // No marker/cluster hit: fall through to "click outside closes the
      // viewer/cluster-list." A click inside any .hm-card (composer,
      // viewer, quick-note, or the cluster list — its own row selection is
      // a real DOM click, not this coordinate hack) is exempted, same as it
      // already was before this handler merge.
      //
      // The composer and the video quick note are deliberately *not*
      // closed here: they hold a note that hasn't been saved yet, and a
      // stray click on the page — or a deliberate one, to copy something
      // into the note — must not throw it away. They close on Cancel,
      // Escape, or a double-click outside (below).
      if (!isOnHameshUi(e)) {
        setViewerId(null);
        setVideoOpenClusterKey(null);
        setOpenCluster(null);
        setLostOpen(false);
      }
    };

    // A double-click outside is the deliberate "I'm done here" for the
    // note-writing cards — two clicks don't happen by accident the way one
    // does. Nothing else needs closing: the viewer and cluster list were
    // already closed by the first click.
    const onDoubleClick = (e: MouseEvent) => {
      if (!writingOpenRef.current || isOnHameshUi(e)) return;
      setComposer(null);
      setVideoComposer(null);
      // A double-click also selects the word under it. That word was never
      // what the user meant to select — they were closing the composer —
      // so it's cleared rather than left to summon the selection action.
      window.getSelection?.()?.removeAllRanges();
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('dblclick', onDoubleClick, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('dblclick', onDoubleClick, true);
    };
  }, []);

  // ---- Derived: where each highlight currently is on screen ----
  // Highlights are painted by the Custom Highlight API, which produces no
  // DOM node — so hovering and clicking them is coordinate work against
  // their range rects, recomputed per viewport frame (the same rAF-coalesced
  // `frame` the markers use). Only computed while there is something to
  // compute.
  const textHitTargets = useMemo(() => {
    void frame;
    if (!textNotes.enabled || textResolved.length === 0) return [];
    const targets: { id: string; rects: DOMRect[] }[] = [];
    for (const item of textResolved) {
      if (!item.range) continue;
      const rects = visibleRangeRects(item.range);
      if (rects.length > 0) targets.push({ id: item.note.id, rects });
    }
    return targets;
  }, [textResolved, textNotes.enabled, frame]);

  useEffect(() => {
    textHitTargetsRef.current = textHitTargets;
  }, [textHitTargets]);

  useEffect(() => {
    textResolvedRef.current = textResolved;
  }, [textResolved]);

  // ---- Hover over highlighted text ----
  // Hover *intent*, not raw hover: leaving the text starts a short grace
  // period rather than closing the popup, so the pointer can cross the gap
  // into the card. Entering the card cancels it outright.
  useEffect(() => {
    if (!textNotes.enabled) return;
    let raf = 0;
    let last: { x: number; y: number } | null = null;

    const clearPopupTimer = () => {
      if (textPopupTimerRef.current) {
        clearTimeout(textPopupTimerRef.current);
        textPopupTimerRef.current = 0;
      }
    };

    const recompute = () => {
      raf = 0;
      const pos = last;
      if (!pos) return;
      const hit = textHitTargetsRef.current.find((target) =>
        rectsContainPoint(target.rects, pos.x, pos.y),
      );
      // Highlighted text is clickable, so it should say so. A highlight has
      // no element of its own to put `cursor` on (and `::highlight()` can't
      // carry it), so the page-level stylesheet Hamesh already injects
      // supplies the rule and this toggles the attribute that switches it
      // on — see `setTextHoverCursor`.
      setTextHoverCursor(!!hit);
      if (hit) {
        clearPopupTimer();
        setHoverTextId(hit.id);
        return;
      }
      if (textPopupHoveredRef.current || textPopupTimerRef.current) return;
      textPopupTimerRef.current = window.setTimeout(() => {
        textPopupTimerRef.current = 0;
        if (!textPopupHoveredRef.current) setHoverTextId(null);
      }, TEXT_POPUP_GRACE_MS);
    };

    const onPointerMove = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(recompute);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      clearPopupTimer();
      setTextHoverCursor(false);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [textNotes.enabled]);

  // ---- Click on highlighted text opens its note ----
  // On `click`, not `pointerdown`, and never `preventDefault`-ed: pressing
  // inside highlighted text must still start a normal selection, and a
  // highlight that happens to sit on a link must still let the link win.
  // A click that produced a selection, or that landed on something
  // interactive, is left entirely alone.
  useEffect(() => {
    if (!textNotes.enabled) return;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.defaultPrevented) return;
      const path = e.composedPath();
      const insideHameshUi = path.some(
        (node) =>
          node instanceof HTMLElement &&
          (node.classList?.contains('hm-card') || node.classList?.contains('hm-marker')),
      );
      if (insideHameshUi) return;
      const onInteractive = path.some(
        (node) =>
          node instanceof HTMLElement &&
          ['a', 'button', 'input', 'select', 'textarea', 'label', 'summary'].includes(
            node.tagName.toLowerCase(),
          ),
      );
      if (onInteractive) return;
      const selection = window.getSelection?.();
      if (selection && selection.rangeCount > 0 && !selection.isCollapsed) return;

      const hit = textHitTargetsRef.current.find((target) =>
        rectsContainPoint(target.rects, e.clientX, e.clientY),
      );
      if (!hit) return;
      openViewer(hit.id);
    };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, [textNotes.enabled, openViewer]);

  // ---- Open Note flow: scroll a restored contextual note into view ----
  // Kept separate from the state adjustment that requests it, and keyed on
  // an id that only changes when explicitly set — same reasoning as the
  // element restore's own scroll effect above.
  useEffect(() => {
    if (!scrollToTextId) return;
    const target = textResolvedRef.current.find((item) => item.note.id === scrollToTextId);
    const anchorElement = target?.range?.startContainer.parentElement ?? null;
    if (anchorElement) revealElement(anchorElement);
    const timer = window.setTimeout(() => {
      setFlashTextId(null);
      setScrollToTextId(null);
    }, RESTORE_FLASH_MS);
    return () => clearTimeout(timer);
  }, [scrollToTextId]);

  // A pending contextual restore that hasn't resolved yet gets one bounded
  // wait — see TEXT_RESTORE_GRACE_MS.
  useEffect(() => {
    if (!pendingRestoreId) return;
    const timer = window.setTimeout(() => setRestoreExpired(true), TEXT_RESTORE_GRACE_MS);
    return () => clearTimeout(timer);
  }, [pendingRestoreId]);

  // ---- Derived: transient highlight rect for the Open Note flow ----
  const highlightRect = useMemo(() => {
    void frame; // track the anchor element as the page scrolls into place
    if (!highlightId) return null;
    const target = resolved.find((r) => r.note.id === highlightId);
    if (!target?.element) return null;
    const rect = target.element.getBoundingClientRect();
    return {
      top: rect.top - 4,
      left: rect.left - 4,
      width: rect.width + 8,
      height: rect.height + 8,
    };
  }, [highlightId, resolved, frame]);

  // Placed just past the end of the selection's last line, clamped into the
  // viewport, and re-derived from the live range each frame so it tracks the
  // text while the page scrolls. Never over the selection itself — it must
  // not cover the words the user is still reading.
  const selectionActionStyle = useMemo((): React.CSSProperties | null => {
    void frame;
    if (!pendingSelection) return null;
    const rects = visibleRangeRects(pendingSelection.range);
    const rect = rects[rects.length - 1];
    if (!rect) return null;
    const SIZE = 24;
    const GAP = 6;
    const rawLeft = dir === 'rtl' ? rect.left - SIZE - GAP : rect.right + GAP;
    const left = Math.max(2, Math.min(rawLeft, window.innerWidth - SIZE - 2));
    const top = Math.max(2, Math.min(rect.top - 2, window.innerHeight - 30));
    return { top, left, pointerEvents: 'auto' };
  }, [pendingSelection, dir, frame]);

  // Suppressed while the composer is open (it would sit over the card the
  // user is typing into) and for whichever note's viewer is already open
  // (the viewer is the popup's own destination — showing both is noise).
  const hoveredTextNote =
    hoverTextId && hoverTextId !== viewerId && !composer
      ? textResolved.find((item) => item.note.id === hoverTextId)
      : undefined;

  const viewerNote = viewerId ? notes.find((n) => n.id === viewerId) : null;
  const viewerIsVideo = viewerNote?.anchor.type === 'video';
  const viewerIsText = viewerNote?.anchor.type === 'text';
  const viewerTextResolved =
    viewerId && viewerIsText ? textResolved.find((r) => r.note.id === viewerId) : null;
  const viewerResolved =
    viewerId && !viewerIsVideo && !viewerIsText
      ? resolved.find((r) => r.note.id === viewerId)
      : null;
  const viewerVideoResolved =
    viewerId && viewerIsVideo ? videoResolved.find((r) => r.note.id === viewerId) : null;
  // The viewer's own marker group — so it anchors above the dot on the
  // rail, same as the cluster list, rather than above the whole video
  // element (which for a large player reads as "a fixed spot on screen"
  // unrelated to where the note actually sits on the timeline).
  const viewerVideoGroup = viewerIsVideo
    ? videoMarkerGroups.find((g) => g.items.some((i) => i.note.id === viewerId))
    : undefined;
  // Where the open viewer attaches, most precise first: the highlighted
  // words (not their whole paragraph), the element, the note's own dot on the
  // rail, the video — or the middle of the view, when there is nothing on the
  // page to attach to.
  const viewerRange = viewerTextResolved?.range ?? null;
  const viewerElement = viewerResolved ? placedElement(viewerResolved) : null;
  const viewerVideo = viewerIsVideo
    ? (viewerVideoResolved?.video ?? videoMatch?.video ?? null)
    : null;
  const markerLeft = viewerVideoGroup?.left;
  const markerTop = viewerVideoGroup?.top;
  const viewerRect = useCallback((): AnchorRect | null => {
    if (viewerRange) return rangeAnchorRect(viewerRange);
    if (viewerElement) return toAnchorRect(viewerElement);
    if (markerLeft !== undefined && markerTop !== undefined) {
      return { left: markerLeft, top: markerTop, width: 0, height: 0 };
    }
    if (viewerVideo) return toAnchorRect(viewerVideo);
    return centred();
  }, [viewerRange, viewerElement, markerLeft, markerTop, viewerVideo]);

  // Not gated on visibility — proximity to a group is exactly what
  // (re)reveals it via `effectiveVideoControlsVisible` above; gating this
  // too would mean nothing hidden could ever be discovered by hovering.
  // Also suppressed for whichever note's viewer is already open, so the
  // read-only hover preview doesn't double up with the (now editable)
  // viewer for the same note.
  const hoveredVideoGroup = videoMarkerGroups.find(
    (g) =>
      g.key === videoHoverGroupKey && !(g.items.length === 1 && g.items[0].note.id === viewerId),
  );
  // Also ungated: once a cluster list is explicitly opened, it stays open
  // regardless of ambient hover/controls state — same as the composer or
  // quick-note popup, which aren't tied to video-controls-visibility
  // either. It only closes via an explicit action (outside click, Escape,
  // selecting an item).
  const openVideoCluster = videoMarkerGroups.find(
    (g) => g.key === videoOpenClusterKey && g.items.length > 1,
  );

  return (
    <div className="hm-scope" data-hm-theme={theme} dir={dir} ref={scopeRef}>
      {selecting && (
        <div
          ref={captureRef}
          className="hm-capture"
          onMouseMove={onCaptureMove}
          onClick={onCaptureClick}
        >
          {hover && (
            <div
              className="hm-hover-outline"
              style={{
                top: hover.rect.top - 4,
                left: hover.rect.left - 4,
                width: hover.rect.width + 8,
                height: hover.rect.height + 8,
              }}
            />
          )}
          {hover && (
            <SelectionHint
              text={reattach ? strings.lostNotes.putHere : strings.hint}
              style={{ top: hover.y + 18, left: hover.x + 14 }}
            />
          )}
        </div>
      )}

      {markerItems.map((m) => {
        const style = { top: m.top, left: m.left, pointerEvents: 'auto' } as const;
        const [first] = m.notes;
        if (import.meta.env.WXT_TEAMS_API_ORIGIN && first.team) {
          const personOf = (n: Note) =>
            n.team?.authorId ? people.people[n.team.authorId] : undefined;
          if (m.notes.length > 1) {
            return (
              <TeamPinCluster
                key={`cluster:${first.id}`}
                people={m.notes.map((n) => ({
                  id: n.team?.authorId ?? null,
                  person: personOf(n),
                }))}
                label={getTeamsStrings(lang).clusterPin(m.notes.length)}
                style={style}
                onOpen={() => {
                  setViewerId(null);
                  setOpenCluster((open) => (open === first.id ? null : first.id));
                }}
              />
            );
          }
          const author = personOf(first);
          return (
            <TeamPin
              key={first.id}
              person={author}
              seed={first.team.authorId}
              label={getTeamsStrings(lang).notePin(author?.name ?? null)}
              style={style}
              onOpen={() => {
                setOpenCluster(null);
                openViewer(first.id);
              }}
            />
          );
        }
        return (
          <Marker
            key={first.id}
            label={strings.viewNote}
            flip={dir === 'rtl'}
            style={style}
            onOpen={() => openViewer(first.id)}
          />
        );
      })}
      {import.meta.env.WXT_TEAMS_API_ORIGIN && markerItems.some((m) => m.notes[0].team) && (
        <TeamPinStyles />
      )}
      {import.meta.env.WXT_TEAMS_API_ORIGIN && openClusterItem && (
        <FloatingCard
          getRect={() => ({
            left: openClusterItem.left,
            top: openClusterItem.top,
            width: 0,
            height: MARK.cluster.height,
          })}
          placement="below"
          width={280}
        >
          <TeamPinList
            items={openClusterItem.notes.map((note) => ({
              note,
              person: note.team?.authorId ? people.people[note.team.authorId] : undefined,
            }))}
            lang={lang}
            onSelect={(noteId) => {
              setOpenCluster(null);
              openViewer(noteId);
            }}
            onClose={() => setOpenCluster(null)}
          />
        </FloatingCard>
      )}

      {effectiveVideoControlsVisible &&
        videoMarkerGroups.map((g) =>
          g.items.length === 1 ? (
            <VideoMarker
              key={g.key}
              label={strings.videoMarkerLabel(formatVideoTimestamp(g.items[0].anchor.timestamp))}
              // pointer-events stays 'none' (the .hm-scope default) — real
              // mouse clicks are handled by the coordinate-based listener
              // above, not by this element being hit-tested directly. This
              // still renders a real, focusable <button>, so Tab + Enter/
              // Space (keyboard activation dispatches a trusted click event
              // directly at the focused element, bypassing pointer
              // hit-testing entirely) keeps working.
              style={{ top: g.top, left: g.left }}
              onOpen={() => handleVideoMarkerOpen(g.items[0].note.id, g.items[0].anchor.timestamp)}
            />
          ) : (
            <VideoMarkerCluster
              key={g.key}
              count={g.items.length}
              label={strings.videoClusterLabel(g.items.length)}
              style={{ top: g.top, left: g.left }}
              onOpen={() => handleVideoClusterToggle(g.key)}
            />
          ),
        )}

      {hoveredVideoGroup &&
        hoveredVideoGroup.key !== videoOpenClusterKey &&
        (hoveredVideoGroup.items.length === 1 ? (
          <VideoMarkerPreview
            preview={firstLineOf(hoveredVideoGroup.items[0].note.content)}
            timestamp={formatVideoTimestamp(hoveredVideoGroup.items[0].anchor.timestamp)}
            style={videoHoverInfoStyle(hoveredVideoGroup)}
          />
        ) : (
          <SelectionHint
            text={strings.videoClusterLabel(hoveredVideoGroup.items.length)}
            style={videoHoverInfoStyle(hoveredVideoGroup)}
          />
        ))}

      {openVideoCluster && (
        <FloatingVideoClusterList
          group={openVideoCluster}
          strings={strings}
          onSelect={handleVideoClusterSelect}
          onClose={() => setVideoOpenClusterKey(null)}
        />
      )}

      {textNotes.enabled &&
        (textNotes.selectionAction || reattachingText) &&
        selectionActionStyle && (
          <TextSelectionAction
            label={reattachingText ? strings.lostNotes.putHere : strings.textNoteAction}
            flip={dir === 'rtl'}
            style={selectionActionStyle}
            onActivate={() => {
              if (!pendingSelection) return;
              if (reattachingText) putBackOnText(pendingSelection);
              else startTextNote(pendingSelection);
            }}
          />
        )}

      {reattach && (
        <ReattachBar
          text={
            reattach.kind === 'text'
              ? strings.lostNotes.reattachText
              : strings.lostNotes.reattachElement
          }
          cancelLabel={strings.lostNotes.cancel}
          onCancel={cancelPutBack}
        />
      )}

      {!reattach && placeless.all.length > 0 && (
        <div className="hm-lost">
          {lostOpen && (
            <LostNotesList
              notes={placeless.lost}
              kept={placeless.kept}
              strings={strings.lostNotes}
              error={lostError}
              onPutBack={startPutBack}
              onKeep={(note) => void handleKeep(note)}
              onClose={() => setLostOpen(false)}
              actionsFor={lostActionsFor}
            />
          )}
          <LostNotesPill
            lost={placeless.lost.length}
            kept={placeless.kept.length}
            open={lostOpen}
            strings={strings.lostNotes}
            onToggle={() => {
              setLostError(null);
              setLostOpen((open) => !open);
            }}
          />
        </div>
      )}

      {hoveredTextNote?.range && (
        <FloatingTextPopup
          range={hoveredTextNote.range}
          preview={firstLineOf(hoveredTextNote.note.content)}
          strings={strings}
          onOpen={() => {
            setHoverTextId(null);
            openViewer(hoveredTextNote.note.id);
          }}
          onPointerEnter={() => {
            textPopupHoveredRef.current = true;
          }}
          onPointerLeave={() => {
            textPopupHoveredRef.current = false;
            setHoverTextId(null);
          }}
        />
      )}

      {highlightRect && (
        <div
          className="hm-restore-highlight"
          style={{ ...highlightRect, '--hm-flash': `${RESTORE_FLASH_MS}ms` } as React.CSSProperties}
        />
      )}

      {composer && (
        <FloatingComposer
          target={composer}
          folderPicker={folderPicker}
          initialFolderId={defaultFolderId}
          destination={
            import.meta.env.WXT_TEAMS_API_ORIGIN && destinations
              ? {
                  node: (
                    <ComposerDestination
                      lang={lang}
                      destinations={destinations}
                      value={destination}
                      onChange={setDestination}
                    />
                  ),
                  toTeam: destination !== null,
                  saveLabel: getTeamsStrings(lang).saveAndShare,
                }
              : undefined
          }
          strings={strings}
          busy={mutations.creating}
          error={error}
          onSave={handleSave}
          onCancel={() => setComposer(null)}
        />
      )}

      {/* Consent before a note written here goes to a team — the same dialog
          as the Library's, in this page's shadow root. Teams only. */}
      {import.meta.env.WXT_TEAMS_API_ORIGIN && consent && (
        <ShareConsent
          lang={lang}
          teamName={consent.teamName}
          onAnswer={(share, dontAskAgain) => {
            if (share && dontAskAgain) void prefsRepo.setSkipShareConsent(true);
            consent.answer(share);
            setConsent(null);
          }}
        />
      )}

      {videoComposer && (
        <FloatingVideoQuickNote
          video={videoComposer.video}
          strings={strings}
          onSave={handleSaveVideoNote}
          onCancel={() => setVideoComposer(null)}
        />
      )}

      {viewerNote &&
        // Keyed so the viewer starts from a clean state per note, and so
        // opening an already-open note straight into edit mode (the hover
        // popup's Edit) actually re-initializes it.
        (import.meta.env.WXT_TEAMS_API_ORIGIN && viewerNote.team && teamNotes ? (
          <FloatingCard
            key={viewerNote.id}
            getRect={viewerRect}
            placement={viewerIsVideo ? 'above' : 'below'}
            width={380}
          >
            <SharedNotePopup
              note={viewerNote as Note & { team: NonNullable<Note['team']> }}
              lang={lang}
              source={teamNotes}
              people={people}
              anchorAvailable={
                viewerIsVideo
                  ? viewerVideoResolved?.quality === ResolutionQuality.Exact
                  : viewerIsText
                    ? !!viewerTextResolved?.range
                    : !!viewerElement
              }
              unavailableLabel={
                viewerIsText ? strings.textAnchorUnavailable : strings.anchorUnavailable
              }
              onClose={() => setViewerId(null)}
            />
          </FloatingCard>
        ) : (
          <FloatingViewer
            key={`${viewerNote.id}:${viewerEditing ? 'edit' : 'view'}`}
            getRect={viewerRect}
            placement={viewerIsVideo ? 'above' : 'below'}
            note={viewerNote}
            anchorAvailable={
              viewerIsVideo
                ? viewerVideoResolved?.quality === ResolutionQuality.Exact
                : viewerIsText
                  ? !!viewerTextResolved?.range
                  : !!viewerElement
            }
            unavailableLabel={viewerIsText ? strings.textAnchorUnavailable : undefined}
            attachedText={viewerNote.anchor.type === 'text' ? viewerNote.anchor.exact : undefined}
            initialEditing={viewerEditing}
            strings={strings}
            lang={lang}
            saving={mutations.busy(viewerNote.id)}
            error={error}
            onUpdate={(content) => handleUpdate(viewerNote.id, content)}
            onDelete={() => void handleDelete(viewerNote.id)}
            onTogglePin={() => handleTogglePin(viewerNote.id)}
            onOpenInHamesh={() => {
              // A content script cannot open the Library itself; the worker does.
              const message: HameshMessage = { type: 'OPEN_IN_LIBRARY', noteId: viewerNote.id };
              void browser.runtime.sendMessage(message).catch(() => {});
            }}
            onClose={() => setViewerId(null)}
          />
        ))}
    </div>
  );
}

/** One composer for both anchor kinds — it only differs in what it anchors
 *  to (an element's rect or the selected text's rect) and whether it shows
 *  the attached text above the textarea. */
function FloatingComposer({
  target,
  folderPicker,
  initialFolderId,
  destination,
  strings,
  busy,
  error,
  onSave,
  onCancel,
}: {
  target: ComposerTarget;
  folderPicker: FolderPickerSource;
  initialFolderId: string | null;
  destination?: ComposerProps['destination'];
  strings: Strings;
  busy: boolean;
  error: string | null;
  onSave: (content: string, folderId: string | undefined) => void;
  onCancel: () => void;
}) {
  const getRect = useCallback(
    (): AnchorRect =>
      target.kind === 'element' ? toAnchorRect(target.element) : rangeAnchorRect(target.range),
    [target],
  );
  const { cardRef, style } = useFloating(getRect, { autoFocus: true });
  return (
    <div ref={cardRef} className="hm-floating" style={{ ...style, width: 300 }}>
      <Composer
        strings={strings}
        attachedText={target.kind === 'text' ? target.anchor.exact : undefined}
        folderPicker={{ ...folderPicker, initialFolderId }}
        destination={destination}
        saving={busy}
        error={error}
        onSave={onSave}
        onCancel={onCancel}
      />
    </div>
  );
}

/** The hover preview for highlighted text, anchored above the highlight so
 *  it never covers the words it is about. */
function FloatingTextPopup({
  range,
  preview,
  strings,
  onOpen,
  onPointerEnter,
  onPointerLeave,
}: {
  range: Range;
  preview: string;
  strings: Strings;
  onOpen: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const getRect = useCallback((): AnchorRect => rangeAnchorRect(range), [range]);
  const { cardRef, style } = useFloating(getRect, { placement: 'above' });
  return (
    <div ref={cardRef} className="hm-floating" style={style}>
      <TextNotePopup
        preview={preview}
        strings={strings}
        onOpen={onOpen}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
      />
    </div>
  );
}

function FloatingVideoQuickNote({
  video,
  strings,
  onSave,
  onCancel,
}: {
  video: HTMLVideoElement;
  strings: Strings;
  onSave: (content: string) => void;
  onCancel: () => void;
}) {
  // Anchored above the video (never below/over it — see `placeAbove` in useFloating),
  // not below-first like the element composer: a video can be most of the
  // viewport, so "just below the anchor's top edge" would sit on top of it.
  const getRect = useCallback(() => toAnchorRect(video), [video]);
  const { cardRef, style } = useFloating(getRect, { placement: 'above', autoFocus: true });
  return (
    <div ref={cardRef} className="hm-floating" style={style}>
      <VideoQuickNote
        placeholder={strings.videoQuickNotePlaceholder}
        label={strings.videoQuickNoteLabel}
        onSave={onSave}
        onCancel={onCancel}
      />
    </div>
  );
}

function FloatingVideoClusterList({
  group,
  strings,
  onSelect,
  onClose,
}: {
  group: VideoMarkerGroup;
  strings: Strings;
  onSelect: (item: VideoMarkerClusterItem) => void;
  onClose: () => void;
}) {
  // Anchored to the cluster's own rail position (a synthetic zero-size
  // rect, same technique `FloatingViewer` uses when its note has no
  // resolved element) — above it, same reasoning as the quick-note popup.
  const getRect = useCallback(
    (): AnchorRect => ({ left: group.left, top: group.top, width: 0, height: 0 }),
    [group.left, group.top],
  );
  const { cardRef, style } = useFloating(getRect, { placement: 'above' });
  return (
    <div ref={cardRef} className="hm-floating" style={style}>
      <VideoMarkerClusterList
        items={group.items}
        strings={strings}
        onSelect={onSelect}
        onClose={onClose}
      />
    </div>
  );
}

/** Any card that floats beside what it belongs to, at a width of its own. */
function FloatingCard({
  getRect,
  placement,
  width,
  children,
}: {
  getRect: () => AnchorRect | null;
  placement: 'below' | 'above';
  width: number;
  children: React.ReactNode;
}) {
  const { cardRef, style } = useFloating(getRect, { placement });
  return (
    <div ref={cardRef} className="hm-floating" style={{ ...style, width }}>
      {children}
    </div>
  );
}

/** Where a viewer sits when its note has nothing on the page to attach to. */
const CENTRED: AnchorRect = { left: 0, top: 0, width: 0, height: 0 };
const centred = (): AnchorRect => ({
  ...CENTRED,
  left: window.innerWidth / 2 - 150,
  top: window.innerHeight / 2 - 80,
});

/** The one floating viewer, for every kind of note: beside an element or the
 *  highlighted words (below them), or above a video's marker — a video can be
 *  most of the viewport, and the card must never cover it. */
function FloatingViewer({
  getRect,
  placement,
  ...viewer
}: {
  getRect: () => AnchorRect | null;
  placement: 'below' | 'above';
} & React.ComponentProps<typeof NoteViewer>) {
  const { cardRef, style } = useFloating(getRect, { placement });
  return (
    <div ref={cardRef} className="hm-floating" style={{ ...style, width: 300 }}>
      <NoteViewer {...viewer} />
    </div>
  );
}
