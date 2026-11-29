import {
  AccountServerMessage,
  CLIENT_PING,
  CLOSE_REVOKED,
  type LeftReason,
  type RevokeReason,
} from '@hamesh/teams-contract';
import type { TeamsConfig } from './config';
import type { TeamsApi } from './api';

/**
 * The realtime link: one socket for the account, carrying pokes only.
 *
 * A frame never contains note text, a name, an email or a URL — just "something
 * changed in this team, here is the sequence". Everything is then read through
 * the ordinary authorized API (see ./sync.ts), so a socket that lingers for a
 * moment after someone's access ends cannot show them anything.
 *
 * One socket, not one per team. Each socket's authorization lease rotates every
 * fifteen minutes and each rotation costs a ticket request, so a socket per team
 * charged a reader for being in teams: twelve requests an hour for three teams,
 * forty for ten. This way it is four, whatever the count.
 *
 * The socket is a convenience, never the source of truth: the worker also pulls
 * on its own schedule, so a dropped connection (or a service worker the browser
 * shut down) delays an update rather than losing it.
 *
 * Runs only in the background service worker.
 */

/** Just enough of `WebSocket` to drive it, so tests can stand in for one. */
export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open', fn: () => void): void;
  addEventListener(type: 'message', fn: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close', fn: (event: { code: number }) => void): void;
  addEventListener(type: 'error', fn: () => void): void;
}

export interface RealtimeDeps {
  config: TeamsConfig;
  api: TeamsApi;
  open: (url: string) => SocketLike;
  /** Notes or folders changed in this team: pull the delta. */
  onChanged: (teamId: string, seq?: number) => void;
  /** Membership or roles changed: ask the server who this account is now. */
  onMembers: (teamId: string) => void;
  /** Comment activity on one note: tell whichever page is showing it. */
  onComments: (teamId: string, noteId: string) => void;
  /**
   * This account's mention inbox may have moved: the server said so, or a socket
   * has just opened and cannot say what was missed while it was down.
   */
  onMentioned: () => void;
  /**
   * This one team has stopped reaching this socket, which stays open for the
   * rest. Nothing of the other teams is affected; what this team left behind on
   * the device is the caller's to drop.
   */
  onLeft: (teamId: string, reason: LeftReason) => void;
  /**
   * The whole connection's authorization ended. `expired` is an ordinary lease
   * rotation and is handled here (a fresh ticket, a new socket); every other
   * reason is the caller's to act on, and nothing reconnects until it says so.
   */
  onRevoked: (reason: RevokeReason) => void;
  setTimeout?: (fn: () => void, ms: number) => number;
  clearTimeout?: (handle: number) => void;
  now?: () => number;
  /** Jitter, injectable so a test gets exact delays. */
  random?: () => number;
}

/** Reconnection delay for attempt `n` (1-based), with jitter. */
export function backoffMs(attempt: number, random = Math.random): number {
  const base = Math.min(1000 * 2 ** Math.max(0, attempt - 1), 60_000);
  return Math.round(base * (0.75 + random() * 0.5));
}

/** A lease ending is expected every few minutes; it is not a failure. */
const RELEASE_DELAY_MS = 250;
/**
 * Under the 30 seconds an MV3 service worker sits idle before Chrome shuts it
 * down, and with it the socket: traffic on a WebSocket is what resets that timer
 * (Chrome 116+). The server answers from a canned reply without waking anything.
 */
const PING_MS = 20_000;
/**
 * How long the account is left alone after the server ended its authorization
 * for a reason that is not a lease rotation. Long enough not to hammer a
 * connection that is locked or not entitled, short enough that access coming
 * back is picked up without waiting for the browser to restart the worker.
 */
const COOLOFF_MS = 10 * 60_000;

/**
 * The URL the server handed back, but only if it is this build's own API: the
 * right scheme for the configured origin, the same host, and an API path. The
 * server says where to connect; it does not get to say "somewhere else".
 */
export function checkedSocketUrl(url: string, apiOrigin: string): string | null {
  let parsed: URL;
  let api: URL;
  try {
    parsed = new URL(url);
    api = new URL(apiOrigin);
  } catch {
    return null;
  }
  if (parsed.protocol !== (api.protocol === 'https:' ? 'wss:' : 'ws:')) return null;
  if (parsed.host !== api.host) return null;
  if (!parsed.pathname.startsWith('/v1/') || parsed.pathname.includes('..')) return null;
  return parsed.toString();
}

interface Link {
  socket: SocketLike | null;
  /** Set while a ticket is being fetched or a socket is opening. */
  starting: boolean;
  attempt: number;
  reconnect: number | null;
  ping: number | null;
  /** When something other than a lease ending stopped this account; null if not. */
  stoppedAt: number | null;
  /**
   * Set when the server ended this connection's authorization lease, which it
   * does on a timer, or when a team has turned up that this socket was not
   * given. Either way the close that follows reconnects instead of standing
   * down.
   */
  releasing: boolean;
  /**
   * The teams this socket was actually authorized to hear, as its own `hello`
   * said. What the server granted, not what this device believes it is in — the
   * difference between the two is what says a socket needs renewing.
   */
  heard: Set<string>;
}

export function createRealtime(deps: RealtimeDeps) {
  const later = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms) as unknown as number);
  const cancel = deps.clearTimeout ?? ((handle) => clearTimeout(handle));
  const now = deps.now ?? Date.now;

  const link: Link = {
    socket: null,
    starting: false,
    attempt: 0,
    reconnect: null,
    ping: null,
    stoppedAt: null,
    releasing: false,
    heard: new Set(),
  };
  /** The teams the last answer to "who am I" listed. Empty until one arrives. */
  let wanted: string[] = [];

  function clearTimers(): void {
    if (link.reconnect !== null) cancel(link.reconnect);
    if (link.ping !== null) cancel(link.ping);
    link.reconnect = null;
    link.ping = null;
  }

  function schedule(delayMs: number): void {
    if (link.stoppedAt !== null || link.reconnect !== null) return;
    link.reconnect = later(() => {
      link.reconnect = null;
      void start();
    }, delayMs);
  }

  function keepPinging(): void {
    if (link.ping !== null) cancel(link.ping);
    link.ping = later(() => {
      link.ping = null;
      if (link.socket) {
        try {
          link.socket.send(CLIENT_PING);
        } catch {
          return; // the close handler will deal with it
        }
        keepPinging();
      }
    }, PING_MS);
  }

  function handle(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const message = AccountServerMessage.safeParse(parsed);
    // Anything that is not a frame this version knows is ignored, never guessed
    // at: the socket only ever says "pull", and pulling is always safe.
    if (!message.success) return;
    switch (message.data.t) {
      case 'hello':
        // One frame for every team, each with where it stands. The sequence is
        // what lets the worker skip a pull it has already made, so a team that
        // has not moved since this device last read it costs no request at all.
        link.heard = new Set(message.data.teams.map((team) => team.id));
        for (const team of message.data.teams) deps.onChanged(team.id, team.seq);
        return;
      case 'changed':
        deps.onChanged(message.data.teamId, message.data.seq);
        return;
      case 'members':
        deps.onMembers(message.data.teamId);
        return;
      case 'comments':
        deps.onComments(message.data.teamId, message.data.noteId);
        return;
      case 'mentioned':
        deps.onMentioned();
        return;
      case 'left':
        // One team, not the connection. The socket keeps the rest, so there is
        // nothing to reconnect and nothing to stand down from.
        link.heard.delete(message.data.teamId);
        deps.onLeft(message.data.teamId, message.data.reason);
        return;
      case 'revoked':
        if (message.data.reason === 'expired') {
          // The authorization lease ran out, which happens on a timer. The
          // close that follows this frame is what reconnects: scheduling it
          // here instead would be cancelled by that very close.
          link.attempt = 0;
          link.releasing = true;
        } else {
          link.stoppedAt = now();
          deps.onRevoked(message.data.reason);
        }
    }
  }

  async function start(): Promise<void> {
    if (link.stoppedAt !== null || link.starting || link.socket) return;
    // Nothing to listen for yet: the server refuses a ticket for an account
    // with no team it can hear, and asking for one would be a request a second.
    if (wanted.length === 0) return;
    link.starting = true;
    let socket: SocketLike;
    try {
      const ticket = await deps.api.run('realtime.accountTicket', {});
      const url = checkedSocketUrl(ticket.url, deps.config.apiOrigin);
      // A URL that is not this build's own API is not connected to, and not
      // retried either: nothing about waiting will make it ours.
      if (!url) {
        link.stoppedAt = now();
        return;
      }
      // Signing out (or losing access) while the ticket was in flight: there is
      // nothing to connect for any more, and an opened socket would be left
      // behind with nobody holding it.
      if (link.stoppedAt !== null) return;
      socket = deps.open(url);
    } catch {
      link.attempt += 1;
      schedule(backoffMs(link.attempt, deps.random));
      return;
    } finally {
      link.starting = false;
    }

    link.socket = socket;
    socket.addEventListener('open', () => {
      link.attempt = 0;
      keepPinging();
      // What was missed while the socket was down is in the `hello` the server
      // sends the moment it accepts this socket: it carries every team's current
      // sequence, which is the one thing that says whether a pull is needed.
      // Pulling here as well would ask for the same changes a second time. The
      // mention inbox has no such sequence, so it is read once on connect.
      deps.onMentioned();
    });
    socket.addEventListener('message', (event) => handle(event.data));
    socket.addEventListener('error', () => {
      /* a close always follows; nothing to do here */
    });
    socket.addEventListener('close', (event) => {
      link.socket = null;
      link.heard = new Set();
      clearTimers();
      if (link.stoppedAt !== null) return;
      if (link.releasing) {
        link.releasing = false;
        link.attempt = 0;
        schedule(RELEASE_DELAY_MS);
        return;
      }
      // 4003 is the server ending this connection's authorization. It always
      // follows a `revoked` frame, which has already said which of the two this
      // is: a lease that ran out, or access that ended.
      if (event.code === CLOSE_REVOKED) return;
      link.attempt += 1;
      schedule(backoffMs(link.attempt, deps.random));
    });
  }

  /** Closes the connection and forgets what it was hearing. */
  function hangUp(): void {
    clearTimers();
    link.socket?.close(1000, 'done');
    link.socket = null;
    link.heard = new Set();
    link.releasing = false;
  }

  /**
   * Nothing to hear: no team, so no connection. Deliberately **not** a stand
   * down — `stoppedAt` is for the server having ended this account's
   * authorization, and holding no team is the ordinary state of a reader who
   * has just signed in and not made a team yet. Treating the two the same left
   * the first team anyone created unreachable for ten minutes.
   */
  function idle(): void {
    hangUp();
    wanted = [];
  }

  /** Signed out, or Teams turned off: nothing comes back until told. */
  function stop(): void {
    link.stoppedAt = now();
    hangUp();
    wanted = [];
  }

  return {
    /**
     * The teams this account is in, as the last answer to "who am I" listed
     * them.
     *
     * With one socket there is nothing to open or close per team: the server
     * decides what a connection hears when it issues its ticket. So this list
     * does two things. It opens the socket if there is not one. And if a team
     * has turned up that the open socket was never given, it renews the socket
     * at once rather than waiting up to fifteen minutes for the lease to
     * rotate — a team joined on another device would otherwise be silent for
     * that long.
     *
     * An account with nothing to hear holds no socket: the server refuses a
     * ticket for one, and a reader whose teams have all gone read-only is in
     * exactly that position.
     */
    async follow(teamIds: readonly string[]): Promise<void> {
      wanted = [...teamIds];
      if (wanted.length === 0) {
        idle();
        return;
      }
      if (link.stoppedAt !== null && now() - link.stoppedAt >= COOLOFF_MS) {
        link.stoppedAt = null;
      }
      if (link.socket) {
        if (wanted.every((teamId) => link.heard.has(teamId))) return;
        // A team this socket was not authorized for. Renewing is one request,
        // and it is the only way the server will grant it.
        link.releasing = true;
        link.socket.close(1000, 'renew');
        return;
      }
      await start();
    },
    stop,
    stopAll: stop,
    /** Which teams the open socket is authorized to hear — tests and diagnostics. */
    connected(): string[] {
      return link.socket ? [...link.heard] : [];
    },
  };
}

export type Realtime = ReturnType<typeof createRealtime>;
