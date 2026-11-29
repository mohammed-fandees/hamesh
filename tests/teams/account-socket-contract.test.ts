import { describe, it, expect } from 'vitest';
import {
  AccountServerMessage,
  AccountTicketRequest,
  AccountTicketResponse,
  LEFT_REASONS,
  REVOKE_REASONS,
  RealtimeTicketRequest,
  ServerMessage,
} from '@hamesh/teams-contract';

const TEAM = '01J0000000000000000000000A';
const OTHER = '01J0000000000000000000000B';
const NOTE = '01J0000000000000000000000N';

/**
 * One socket for the account instead of one per team. Every frame has to name
 * its team, which no shipped build can be told — so the frames are a union of
 * their own, and these tests are what keep the two apart.
 */
describe('asking for the account socket', () => {
  it('names no team, because the socket belongs to the account', () => {
    expect(AccountTicketRequest.safeParse({}).success).toBe(true);
    expect(AccountTicketRequest.safeParse({ teamId: TEAM }).success).toBe(false);
  });

  it('still refuses a body with no team on the per-team ticket', () => {
    expect(RealtimeTicketRequest.safeParse({ teamId: TEAM }).success).toBe(true);
    expect(RealtimeTicketRequest.safeParse({}).success).toBe(false);
  });

  it('answers with a url to open and when the ticket dies', () => {
    const answer = AccountTicketResponse.parse({
      ticket: 't',
      url: 'wss://api.example.test/v1/realtime?ticket=t',
      expiresAt: 1,
    });
    expect(answer.expiresAt).toBe(1);
  });
});

describe('the first frame of an account socket', () => {
  it('carries every team and where each one stands', () => {
    const parsed = AccountServerMessage.parse({
      t: 'hello',
      teams: [
        { id: TEAM, seq: 7 },
        { id: OTHER, seq: 0 },
      ],
    });
    expect(parsed.t === 'hello' && parsed.teams.map((team) => team.seq)).toEqual([7, 0]);
  });

  it('is an account with no teams at all, which is a signed-in user', () => {
    expect(AccountServerMessage.safeParse({ t: 'hello', teams: [] }).success).toBe(true);
  });

  it('counts from zero and never backwards', () => {
    const hello = (seq: number) => ({ t: 'hello', teams: [{ id: TEAM, seq }] });
    expect(AccountServerMessage.safeParse(hello(0)).success).toBe(true);
    expect(AccountServerMessage.safeParse(hello(-1)).success).toBe(false);
    expect(AccountServerMessage.safeParse(hello(1.5)).success).toBe(false);
  });
});

describe('every poke on an account socket', () => {
  it('says which team it is about', () => {
    const changed = AccountServerMessage.parse({ t: 'changed', teamId: TEAM, seq: 3 });
    expect(changed.t === 'changed' && changed.teamId).toBe(TEAM);
    const members = AccountServerMessage.parse({ t: 'members', teamId: TEAM });
    expect(members.t === 'members' && members.teamId).toBe(TEAM);
    const comments = AccountServerMessage.parse({ t: 'comments', teamId: TEAM, noteId: NOTE });
    expect(comments.t === 'comments' && comments.noteId).toBe(NOTE);
  });

  it('is refused without one, so a reader never has to guess the team', () => {
    expect(AccountServerMessage.safeParse({ t: 'changed', seq: 3 }).success).toBe(false);
    expect(AccountServerMessage.safeParse({ t: 'members' }).success).toBe(false);
    expect(AccountServerMessage.safeParse({ t: 'comments', noteId: NOTE }).success).toBe(false);
  });

  it('is as strict as the old union about a field it does not know', () => {
    expect(
      AccountServerMessage.safeParse({ t: 'changed', teamId: TEAM, seq: 3, extra: 1 }).success,
    ).toBe(false);
  });

  it('leaves the mention inbox without a team, because that inbox has none', () => {
    expect(AccountServerMessage.safeParse({ t: 'mentioned' }).success).toBe(true);
  });
});

describe('a team that reaches this socket from now on', () => {
  it('names the team and where it stands, so the client can pull at once', () => {
    const joined = AccountServerMessage.parse({ t: 'joined', teamId: TEAM, seq: 4 });
    expect(joined.t === 'joined' && [joined.teamId, joined.seq]).toEqual([TEAM, 4]);
  });

  it('is refused without a sequence, so a reader never has to guess', () => {
    expect(AccountServerMessage.safeParse({ t: 'joined', teamId: TEAM }).success).toBe(false);
    expect(AccountServerMessage.safeParse({ t: 'joined', seq: 4 }).success).toBe(false);
  });

  it('counts from zero, like every other sequence here', () => {
    expect(AccountServerMessage.safeParse({ t: 'joined', teamId: TEAM, seq: 0 }).success).toBe(
      true,
    );
    expect(AccountServerMessage.safeParse({ t: 'joined', teamId: TEAM, seq: -1 }).success).toBe(
      false,
    );
  });

  it('is the mirror of losing one: the same shape, the other direction', () => {
    // A team dropped by `left` and given back by `joined` leaves the socket
    // where it started, which is what makes an entitlement coming back work
    // without a new ticket.
    const gone = AccountServerMessage.parse({ t: 'left', teamId: TEAM, reason: 'not_entitled' });
    const back = AccountServerMessage.parse({ t: 'joined', teamId: TEAM, seq: 9 });
    expect([gone.t === 'left' && gone.teamId, back.t === 'joined' && back.teamId]).toEqual([
      TEAM,
      TEAM,
    ]);
  });
});

describe('losing one team while the socket stays open', () => {
  it('names the team and why it went', () => {
    const left = AccountServerMessage.parse({ t: 'left', teamId: TEAM, reason: 'removed' });
    expect(left.t === 'left' && [left.teamId, left.reason]).toEqual([TEAM, 'removed']);
  });

  it('refuses a reason that is about the whole socket, not one team', () => {
    // `expired` is the lease running out and `signed_out` is the account going:
    // neither leaves a socket with teams to keep listening to.
    for (const reason of ['expired', 'signed_out']) {
      expect(AccountServerMessage.safeParse({ t: 'left', teamId: TEAM, reason }).success).toBe(
        false,
      );
    }
  });

  it('draws its reasons from the ones the server already had', () => {
    const revoke: readonly string[] = REVOKE_REASONS;
    for (const reason of LEFT_REASONS) expect(revoke).toContain(reason);
  });
});

/**
 * The test this part exists for. A build on someone's machine parses frames
 * with `strictObject`, so a frame that names a team is not ignored by it — it
 * is rejected. Mixing the two unions would show up at a user, not in CI, if
 * this were not here.
 */
describe('keeping the two unions apart', () => {
  const accountOnly = [
    { t: 'hello', teams: [{ id: TEAM, seq: 1 }] },
    { t: 'changed', teamId: TEAM, seq: 1 },
    { t: 'members', teamId: TEAM },
    { t: 'comments', teamId: TEAM, noteId: NOTE },
    { t: 'left', teamId: TEAM, reason: 'removed' },
    { t: 'joined', teamId: TEAM, seq: 1 },
  ];

  it('refuses every team-naming frame on the union shipped builds parse', () => {
    for (const frame of accountOnly) {
      expect(ServerMessage.safeParse(frame).success).toBe(false);
    }
  });

  it('refuses the old per-team frames on the account union', () => {
    const teamOnly = [
      { t: 'hello', teamId: TEAM, seq: 1 },
      { t: 'changed', seq: 1 },
      { t: 'members' },
      { t: 'comments', noteId: NOTE },
    ];
    for (const frame of teamOnly) {
      expect(AccountServerMessage.safeParse(frame).success).toBe(false);
    }
  });

  it('keeps the two frames that mean the same thing on both', () => {
    for (const frame of [{ t: 'mentioned' }, { t: 'revoked', reason: 'expired' }]) {
      expect(ServerMessage.safeParse(frame).success).toBe(true);
      expect(AccountServerMessage.safeParse(frame).success).toBe(true);
    }
  });
});
