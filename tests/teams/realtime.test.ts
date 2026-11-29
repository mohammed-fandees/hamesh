import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CLOSE_REVOKED } from '@hamesh/teams-contract';
import { backoffMs, checkedSocketUrl, createRealtime, type SocketLike } from '@/teams/realtime';
import { CONFIG } from './support';

const TEAM = '01J0000000000000000000000A';
const OTHER = '01J0000000000000000000000B';
const THIRD = '01J0000000000000000000000C';
const NOTE = '01J0000000000000000000000N';

/** A socket a test drives by hand. */
class FakeSocket implements SocketLike {
  sent: string[] = [];
  closed: number | null = null;
  private readonly handlers = new Map<string, ((event: unknown) => void)[]>();

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(data);
  }
  close(code?: number): void {
    this.closed = code ?? 1000;
  }
  addEventListener(type: string, fn: (event: never) => void): void {
    const list = this.handlers.get(type) ?? [];
    list.push(fn as (event: unknown) => void);
    this.handlers.set(type, list);
  }
  emit(type: string, event?: unknown): void {
    for (const fn of this.handlers.get(type) ?? []) fn(event);
  }
  frame(message: unknown): void {
    this.emit('message', { data: JSON.stringify(message) });
  }
}

/** The frame the server sends the moment it accepts a socket. */
const hello = (...teams: [string, number][]) => ({
  t: 'hello',
  teams: teams.map(([id, seq]) => ({ id, seq })),
});

function setup(opts: { url?: string; failTicket?: boolean } = {}) {
  const sockets: FakeSocket[] = [];
  /** Scheduled work, and cancelling it — the link cancels its own timers. */
  const scheduled = new Map<number, { fn: () => void; ms: number }>();
  let nextHandle = 1;
  const onChanged = vi.fn();
  const onMembers = vi.fn();
  const onComments = vi.fn();
  const onMentioned = vi.fn();
  const onLeft = vi.fn();
  const onRevoked = vi.fn();
  const run = vi.fn(async (name: string) => {
    // The ticket names no team: the server reads every team the account is in
    // when it is redeemed.
    expect(name).toBe('realtime.accountTicket');
    if (opts.failTicket) throw new Error('nope');
    return {
      ticket: 't',
      url: opts.url ?? `wss://api.example.com/v1/realtime?ticket=t`,
      expiresAt: 1,
    };
  });
  const realtime = createRealtime({
    config: CONFIG,
    api: { run } as never,
    open: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    onChanged,
    onMembers,
    onComments,
    onMentioned,
    onLeft,
    onRevoked,
    setTimeout: (fn, ms) => {
      const handle = nextHandle++;
      scheduled.set(handle, { fn, ms });
      return handle;
    },
    clearTimeout: (handle) => void scheduled.delete(handle),
    now: () => 0,
    random: () => 0.5,
  });
  /** Runs whatever was scheduled, as the browser eventually would. */
  const tick = async () => {
    const due = [...scheduled.values()];
    scheduled.clear();
    for (const timer of due) timer.fn();
    await Promise.resolve();
    await Promise.resolve();
  };
  const timers = () => [...scheduled.values()];
  return {
    realtime,
    sockets,
    timers,
    tick,
    onChanged,
    onMembers,
    onComments,
    onMentioned,
    onLeft,
    onRevoked,
    run,
  };
}

beforeEach(() => vi.clearAllMocks());

describe('the URL the server hands back', () => {
  it('is connected to only when it is this build’s own API', () => {
    expect(checkedSocketUrl('wss://api.example.com/v1/realtime?ticket=t', CONFIG.apiOrigin)).toBe(
      'wss://api.example.com/v1/realtime?ticket=t',
    );
    for (const url of [
      'wss://evil.example.com/v1/realtime?ticket=t',
      'ws://api.example.com/v1/realtime?ticket=t',
      'https://api.example.com/v1/realtime?ticket=t',
      'wss://api.example.com/socket',
      'wss://api.example.com/v1/../socket',
      'wss://api.example.com:8443/v1/realtime',
      'not a url',
    ]) {
      expect(checkedSocketUrl(url, CONFIG.apiOrigin), url).toBeNull();
    }
  });

  it('is ws:// for a local server, and only for one', () => {
    expect(checkedSocketUrl('ws://localhost:8787/v1/realtime', 'http://localhost:8787')).toBe(
      'ws://localhost:8787/v1/realtime',
    );
    expect(
      checkedSocketUrl('wss://localhost:8787/v1/realtime', 'http://localhost:8787'),
    ).toBeNull();
  });
});

describe('reconnection delay', () => {
  it('grows, and stops growing', () => {
    const exact = (attempt: number) => backoffMs(attempt, () => 0.5);
    expect(exact(1)).toBe(1000);
    expect(exact(2)).toBe(2000);
    expect(exact(5)).toBe(16_000);
    expect(exact(20)).toBe(60_000);
    // Jitter stays inside a quarter either side, so a crowd does not return at once.
    expect(backoffMs(3, () => 0)).toBe(3000);
    expect(backoffMs(3, () => 1)).toBe(5000);
  });
});

describe('one socket for the account', () => {
  it('holds one connection however many teams the account is in', async () => {
    const { realtime, sockets } = setup();
    await realtime.follow([TEAM, OTHER, THIRD]);
    expect(sockets).toHaveLength(1);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1], [OTHER, 2], [THIRD, 3]));
    expect(realtime.connected().sort()).toEqual([TEAM, OTHER, THIRD].sort());

    // Asking again for the same teams does not open a second one.
    await realtime.follow([THIRD, TEAM, OTHER]);
    expect(sockets).toHaveLength(1);
  });

  it('holds none at all for an account with nothing to hear', async () => {
    const { realtime, sockets, run } = setup();
    await realtime.follow([]);
    // The server refuses a ticket for an account with no team it can hear, so
    // asking for one would be a request a second for nothing.
    expect(run).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(0);
  });

  it('connects once a team turns up, having had none to begin with', async () => {
    // The ordinary first run: signed in, no team yet, then one is made. Having
    // nothing to hear is not the server refusing this account, so it must not
    // stand the connection down the way a revocation does.
    const { realtime, sockets } = setup();
    await realtime.follow([]);
    await realtime.follow([TEAM]);
    expect(sockets).toHaveLength(1);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 0]));
    expect(realtime.connected()).toEqual([TEAM]);
  });

  it('comes back after the last team goes and another arrives', async () => {
    const { realtime, sockets } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1]));

    await realtime.follow([]);
    expect(sockets[0].closed).toBe(1000);

    await realtime.follow([OTHER]);
    expect(sockets).toHaveLength(2);
  });

  it('learns where every team stands from one frame', async () => {
    const { realtime, sockets, onChanged } = setup();
    await realtime.follow([TEAM, OTHER]);
    sockets[0].emit('open');
    // Opening says nothing about what changed; the server's hello does, for
    // every team at once — so a team that has not moved costs no request.
    expect(onChanged).not.toHaveBeenCalled();

    sockets[0].frame(hello([TEAM, 7], [OTHER, 0]));
    expect(onChanged.mock.calls).toEqual([
      [TEAM, 7],
      [OTHER, 0],
    ]);
  });

  it('closes the connection when the last team goes', async () => {
    const { realtime, sockets } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1]));

    await realtime.follow([]);
    expect(sockets[0].closed).toBe(1000);
    expect(realtime.connected()).toEqual([]);
  });
});

describe('every poke names its team', () => {
  it('carries the sequence, so a pull already made is skipped', async () => {
    const { realtime, sockets, onChanged, onMembers } = setup();
    await realtime.follow([TEAM, OTHER]);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1], [OTHER, 1]));
    onChanged.mockClear();

    sockets[0].frame({ t: 'changed', teamId: OTHER, seq: 7 });
    sockets[0].frame({ t: 'changed', teamId: TEAM, seq: 8 });
    expect(onChanged.mock.calls).toEqual([
      [OTHER, 7],
      [TEAM, 8],
    ]);

    sockets[0].frame({ t: 'members', teamId: OTHER });
    expect(onMembers).toHaveBeenCalledWith(OTHER);
  });

  it('carries a note’s comment activity by id, which is all the frame holds', async () => {
    const { realtime, sockets, onComments } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');

    sockets[0].frame({ t: 'comments', teamId: TEAM, noteId: NOTE });
    expect(onComments).toHaveBeenCalledWith(TEAM, NOTE);
  });

  it('moves the mention inbox only for a frame that says this account was named', async () => {
    const { realtime, sockets, onMentioned } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    onMentioned.mockClear();

    sockets[0].frame({ t: 'comments', teamId: TEAM, noteId: NOTE });
    expect(onMentioned).not.toHaveBeenCalled();

    sockets[0].frame({ t: 'mentioned' });
    expect(onMentioned).toHaveBeenCalledTimes(1);
  });

  it('asks about mentions again once a socket opens, for what it missed', async () => {
    const { realtime, sockets, onMentioned } = setup();
    await realtime.follow([TEAM]);
    expect(onMentioned).not.toHaveBeenCalled();

    sockets[0].emit('open');
    // The inbox has no sequence to compare, so it is read once on connect —
    // unlike the teams, which `hello` settles without a request.
    expect(onMentioned).toHaveBeenCalledTimes(1);
  });

  it('ignores a frame it cannot recognise instead of guessing at it', async () => {
    const { realtime, sockets, onChanged, onMembers, onComments, onLeft, onRevoked } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    onChanged.mockClear();

    sockets[0].emit('message', { data: 'not json' });
    sockets[0].emit('message', { data: new ArrayBuffer(4) });
    sockets[0].frame({ t: 'changed', seq: 1 }); // the old per-team shape
    sockets[0].frame({ t: 'changed', teamId: TEAM }); // no sequence
    sockets[0].frame({ t: 'changed', teamId: TEAM, seq: 1, extra: true });
    sockets[0].frame({ t: 'members' }); // the old per-team shape
    sockets[0].frame({ t: 'nonsense' });
    sockets[0].frame({ t: 'left', teamId: TEAM, reason: 'expired' }); // not a per-team reason
    sockets[0].frame({ t: 'revoked', reason: 'because' });
    sockets[0].frame({ t: 'comments', teamId: TEAM, noteId: 'not-a-ulid' });

    expect(onChanged).not.toHaveBeenCalled();
    expect(onMembers).not.toHaveBeenCalled();
    expect(onComments).not.toHaveBeenCalled();
    expect(onLeft).not.toHaveBeenCalled();
    expect(onRevoked).not.toHaveBeenCalled();
  });
});

describe('losing one team', () => {
  it('keeps the connection, and the other teams on it', async () => {
    const { realtime, sockets, onLeft, onRevoked } = setup();
    await realtime.follow([TEAM, OTHER]);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1], [OTHER, 1]));

    sockets[0].frame({ t: 'left', teamId: TEAM, reason: 'removed' });
    expect(onLeft).toHaveBeenCalledWith(TEAM, 'removed');
    expect(onRevoked, 'the connection itself is fine').not.toHaveBeenCalled();
    expect(sockets[0].closed, 'and still open').toBeNull();
    expect(realtime.connected()).toEqual([OTHER]);
  });

  it('is not what the whole connection ending looks like', async () => {
    const { realtime, sockets, tick, onLeft, onRevoked } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');

    sockets[0].frame({ t: 'revoked', reason: 'removed' });
    expect(onRevoked).toHaveBeenCalledWith('removed');
    expect(onLeft).not.toHaveBeenCalled();
    sockets[0].emit('close', { code: CLOSE_REVOKED });
    await tick();
    await realtime.follow([TEAM]);

    expect(sockets, 'and it does not come back on its own').toHaveLength(1);
  });
});

describe('a team this connection was never given', () => {
  it('renews the socket at once rather than waiting for the lease', async () => {
    const { realtime, sockets, run, tick } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1]));
    expect(run).toHaveBeenCalledTimes(1);

    // A team joined on another device, which "who am I" has just reported. The
    // open socket was never authorized for it, and only a fresh ticket will be.
    await realtime.follow([TEAM, OTHER]);
    expect(sockets[0].closed).toBe(1000);
    sockets[0].emit('close', { code: 1000 });
    await tick();

    expect(run, 'one more ticket, not one per team').toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(2);
    sockets[1].emit('open');
    sockets[1].frame(hello([TEAM, 1], [OTHER, 0]));
    expect(realtime.connected().sort()).toEqual([TEAM, OTHER].sort());
  });

  it('is the case a device knowing too few teams would otherwise sit in', async () => {
    // The fault the measurement caught once already: a device in three teams
    // that only ever heard about one. The socket says which teams it was given,
    // so the two can be compared instead of assumed.
    const { realtime, sockets } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1]));
    expect(realtime.connected()).toEqual([TEAM]);

    await realtime.follow([TEAM, OTHER, THIRD]);
    expect(sockets[0].closed, 'renewed, not left as it was').toBe(1000);
  });
});

describe('keeping the connection alive', () => {
  it('takes a lease running out as a reconnection, not as a refusal', async () => {
    const { realtime, sockets, tick, onRevoked } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');

    sockets[0].frame({ t: 'revoked', reason: 'expired' });
    sockets[0].emit('close', { code: CLOSE_REVOKED });
    expect(onRevoked, 'nothing for the caller to act on').not.toHaveBeenCalled();

    await tick();
    expect(sockets, 'a fresh ticket, and a new socket').toHaveLength(2);
  });

  it('backs off after an ordinary close, and after a ticket it could not get', async () => {
    const { realtime, sockets, timers, tick } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    sockets[0].emit('close', { code: 1006 });
    expect(
      timers().map((t) => t.ms),
      'the keep-alive is cancelled with it',
    ).toEqual([1000]);
    await tick();
    expect(sockets).toHaveLength(2);

    const failing = setup({ failTicket: true });
    await failing.realtime.follow([TEAM]);
    expect(failing.sockets).toHaveLength(0);
    expect(failing.timers()[0].ms).toBe(1000);
  });

  it('never connects to a URL that is not this build’s API, and does not retry it', async () => {
    const { realtime, sockets, timers } = setup({ url: 'wss://evil.example.com/v1/realtime' });
    await realtime.follow([TEAM]);
    expect(sockets).toHaveLength(0);
    expect(timers()).toHaveLength(0);
  });

  it('keeps the connection warm with the one frame a client may send', async () => {
    const { realtime, sockets, tick } = setup();
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    await tick();
    expect(sockets[0].sent).toEqual(['ping']);
  });

  it('pings within the 30 seconds an idle service worker has before Chrome stops it', async () => {
    const delays: number[] = [];
    const sockets: { emit: (t: 'open') => void }[] = [];
    const realtime = createRealtime({
      config: { apiOrigin: 'https://api.example.test', googleClientId: 'x' },
      api: {
        run: vi.fn(async () => ({
          ticket: 't',
          url: 'wss://api.example.test/v1/realtime?t=t',
          expiresAt: 1,
        })),
      } as never,
      open: () => {
        const handlers = new Map<string, () => void>();
        const socket = {
          send: vi.fn(),
          close: vi.fn(),
          addEventListener: (type: string, fn: () => void) => handlers.set(type, fn),
          emit: (type: 'open') => handlers.get(type)?.(),
        };
        sockets.push(socket);
        return socket as never;
      },
      onChanged: vi.fn(),
      onMembers: vi.fn(),
      onComments: vi.fn(),
      onMentioned: vi.fn(),
      onLeft: vi.fn(),
      onRevoked: vi.fn(),
      setTimeout: (_fn, ms) => {
        delays.push(ms);
        return 1;
      },
      clearTimeout: () => {},
    });
    await realtime.follow([TEAM]);
    sockets[0].emit('open');
    expect(delays[delays.length - 1]).toBeLessThan(30_000);
  });

  it('opens nothing after being told to stand down while the ticket was in flight', async () => {
    const { realtime, sockets } = setup();
    const following = realtime.follow([TEAM]);
    realtime.stopAll();
    await following;
    expect(sockets).toHaveLength(0);
  });

  it('closes the connection when the account signs out', async () => {
    const { realtime, sockets } = setup();
    await realtime.follow([TEAM, OTHER]);
    sockets[0].emit('open');
    sockets[0].frame(hello([TEAM, 1], [OTHER, 1]));
    realtime.stopAll();
    expect(sockets[0].closed).toBe(1000);
    expect(realtime.connected()).toEqual([]);
  });
});
