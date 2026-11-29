import { z } from 'zod';

/**
 * Realtime. Poke-and-pull: the socket
 * carries only sequence numbers and ids, never note or comment text, names,
 * emails or URLs. Clients fetch content through the authorized REST API, so a
 * socket that lingers for a moment after access is revoked leaks nothing.
 */

const Ulid = z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);

/** POST /v1/realtime/tickets — a single-use, 60-second ticket for one team. */
export const RealtimeTicketRequest = z.strictObject({ teamId: Ulid });
export type RealtimeTicketRequest = z.infer<typeof RealtimeTicketRequest>;

export const RealtimeTicketResponse = z.strictObject({
  ticket: z.string(),
  /** Absolute wss:// URL to open, ticket already included. */
  url: z.string(),
  expiresAt: z.number().int(),
});
export type RealtimeTicketResponse = z.infer<typeof RealtimeTicketResponse>;

/**
 * POST /v1/realtime/tickets?v=2 — a ticket for the account's single socket.
 *
 * It names no team on purpose: the socket hears every team the account is in,
 * as the server reads them when the ticket is redeemed. An empty body rather
 * than no body, so a request that still carries a `teamId` is refused instead
 * of silently answering an account ticket to a caller asking for a team's.
 */
export const AccountTicketRequest = z.strictObject({});
export type AccountTicketRequest = z.infer<typeof AccountTicketRequest>;

export const AccountTicketResponse = z.strictObject({
  ticket: z.string(),
  /** Absolute wss:// URL to open, ticket already included. */
  url: z.string(),
  expiresAt: z.number().int(),
});
export type AccountTicketResponse = z.infer<typeof AccountTicketResponse>;

/** Why the server ended a connection's authorization. */
export const REVOKE_REASONS = [
  'removed',
  'team_deleted',
  'not_entitled',
  'expired',
  'signed_out',
] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

/**
 * Why one team stopped reaching a socket that stays open — only on an account
 * socket, where losing a team is not losing the connection.
 *
 * A strict subset of the reasons above: `expired` is the lease running out and
 * `signed_out` is the account going, and neither leaves teams to keep
 * listening to, so neither can mean "one team".
 */
export const LEFT_REASONS = ['removed', 'team_deleted', 'not_entitled'] as const;
export type LeftReason = (typeof LEFT_REASONS)[number];

/** Close codes the client sees. 4003 = authorization ended; reconnect only after a new ticket. */
export const CLOSE_REVOKED = 4003;
export const CLOSE_PROTOCOL = 1008;

const Seq = z.number().int().min(0);

/**
 * Every frame the server may send, as a schema rather than a bare type: a
 * socket frame is server input like any other, so a client parses it strictly
 * and ignores anything that does not match, instead of trusting the shape.
 */
export const ServerMessage = z.discriminatedUnion('t', [
  /** Sent once on connect: the team's current sequence, so the client knows whether to pull. */
  z.strictObject({ t: z.literal('hello'), teamId: Ulid, seq: Seq }),
  /** Notes or folders changed; pull `/changes?since=<cursor>`. */
  z.strictObject({ t: z.literal('changed'), seq: Seq }),
  /** Membership or roles changed; refetch the member list. */
  z.strictObject({ t: z.literal('members') }),
  /** Comment activity on one note; refetch that note's comments if it is open. */
  z.strictObject({ t: z.literal('comments'), noteId: Ulid }),
  /**
   * A comment that names this account changed, or stopped naming it: its mention
   * inbox moved. Sent only to the people concerned, beside `comments`, so nobody
   * else asks for theirs. A frame of its own because a client that predates it
   * ignores an unknown frame, but would refuse a `comments` with a new field.
   */
  z.strictObject({ t: z.literal('mentioned') }),
  /** Access ended; the socket closes with 4003 right after. */
  z.strictObject({ t: z.literal('revoked'), reason: z.enum(REVOKE_REASONS) }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

/**
 * Every frame the server may send on an **account** socket: one connection for
 * the whole account instead of one per team.
 *
 * A union of its own rather than extra fields on the one above. Each frame
 * there is a `strictObject`, so a build already on someone's machine does not
 * ignore a `teamId` it has never heard of — it rejects the frame. Which version
 * a socket speaks is settled once, when its ticket is asked for (`?v=2`), and
 * never repeated on a frame.
 *
 * `mentioned` and `revoked` are deliberately identical in both: the mention
 * inbox belongs to the account and has no team, and a revocation ends the whole
 * connection either way.
 */
export const AccountServerMessage = z.discriminatedUnion('t', [
  /**
   * Sent once on connect: every team this socket is authorized to hear, and
   * where each one stands. One frame, so a device learns in a single message
   * which teams moved while it was away and which cost it nothing.
   */
  z.strictObject({
    t: z.literal('hello'),
    teams: z.array(z.strictObject({ id: Ulid, seq: Seq })),
  }),
  /** Notes or folders changed in one team; pull `/changes?since=<cursor>`. */
  z.strictObject({ t: z.literal('changed'), teamId: Ulid, seq: Seq }),
  /** Membership or roles changed in one team; refetch that team's members. */
  z.strictObject({ t: z.literal('members'), teamId: Ulid }),
  /** Comment activity on one note; refetch that note's comments if it is open. */
  z.strictObject({ t: z.literal('comments'), teamId: Ulid, noteId: Ulid }),
  /** This account's mention inbox moved. Account-wide, so it names no team. */
  z.strictObject({ t: z.literal('mentioned') }),
  /**
   * This team reaches this socket from now on, and here is where it stands.
   *
   * Two things cause it: the account was added to the team, and a team whose
   * owner's access had lapsed becoming live again — the socket had dropped it
   * with `left`, and this is the same thing in reverse. Either way the client
   * starts hearing it without a new ticket.
   *
   * It is what lets the timer slow down. "Who am I" every five minutes exists
   * because a team joined on another device reaches a device no other way; this
   * is that way. The timer cannot go altogether: an account whose teams have
   * all lapsed holds no socket at all, and only a timer can tell it access came
   * back.
   */
  z.strictObject({ t: z.literal('joined'), teamId: Ulid, seq: Seq }),
  /**
   * One team has stopped reaching this socket, which stays open for the rest.
   * The socket closes with `revoked` instead when no team is left.
   */
  z.strictObject({ t: z.literal('left'), teamId: Ulid, reason: z.enum(LEFT_REASONS) }),
  /** Access ended for the whole socket; it closes with 4003 right after. */
  z.strictObject({ t: z.literal('revoked'), reason: z.enum(REVOKE_REASONS) }),
]);
export type AccountServerMessage = z.infer<typeof AccountServerMessage>;

/** The only frame a client may send. The server auto-responds "pong". */
export const CLIENT_PING = 'ping';
