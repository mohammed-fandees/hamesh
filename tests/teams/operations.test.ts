import { describe, it, expect } from 'vitest';
import { OPERATION_NAMES, isOperationName, newRequestId } from '@/teams/operation-names';
import { operations } from '@/teams/operations';

const TEAM = '01J0000000000000000000000A';
const USER = '01J0000000000000000000000B';
const NOTE = '01J0000000000000000000000D';
const COMMENT = '01J0000000000000000000000E';
const SARA = '01J0000000000000000000000S';

/** A minimal element anchor, as the extension's own notes carry one. */
const ANCHOR = {
  primarySelector: 'main > p:nth-child(2)',
  signals: { tagName: 'p' },
  fallbackDocumentPosition: { x: 10, y: 20 },
};

describe('the operation table', () => {
  it('recognises only the operations it lists', () => {
    for (const name of OPERATION_NAMES) expect(isOperationName(name)).toBe(true);
    for (const other of ['', 'me', 'team.nuke', 'toString', 'constructor', '__proto__']) {
      expect(isOperationName(other), other).toBe(false);
    }
    expect(isOperationName(null)).toBe(false);
  });

  /** Valid params per operation. A new operation must be listed here. */
  const VALID: Record<string, unknown> = {
    'team.get': { teamId: TEAM },
    'team.create': { name: 'Team', requestId: newRequestId() },
    'team.rename': { teamId: TEAM, name: 'Team' },
    'team.delete': { teamId: TEAM },
    'team.transfer': { teamId: TEAM, userId: USER },
    'members.list': { teamId: TEAM },
    'members.setRole': { teamId: TEAM, userId: USER, role: 'admin' },
    'members.remove': { teamId: TEAM, userId: USER },
    'invites.list': { teamId: TEAM },
    'invites.create': { teamId: TEAM, email: 'someone@example.test', role: 'member' },
    'invites.revoke': { teamId: TEAM, invitationId: TEAM },
    'invites.preview': { token: 'a'.repeat(43) },
    'invites.accept': { token: 'a'.repeat(43) },
    'notes.changes': { teamId: TEAM },
    'notes.share': {
      teamId: TEAM,
      requestId: 'a-personal-note-id',
      originalUrl: 'https://example.test/page',
      content: 'A thought',
      anchor: ANCHOR,
    },
    'notes.update': { teamId: TEAM, noteId: NOTE, version: 2, content: 'Changed' },
    'notes.delete': { teamId: TEAM, noteId: NOTE },
    'notes.unshare': { teamId: TEAM, noteId: NOTE },
    'folders.create': { teamId: TEAM, name: 'Reading' },
    'folders.rename': { teamId: TEAM, folderId: NOTE, name: 'Reading' },
    'folders.delete': { teamId: TEAM, folderId: NOTE },
    'comments.list': { teamId: TEAM, noteId: NOTE },
    'comments.replies': { teamId: TEAM, commentId: COMMENT },
    'comments.create': { teamId: TEAM, noteId: NOTE, requestId: newRequestId(), body: 'Well put' },
    'comments.update': { teamId: TEAM, commentId: COMMENT, body: 'Better put' },
    'comments.delete': { teamId: TEAM, commentId: COMMENT },
    'mentions.list': {},
    'realtime.ticket': { teamId: TEAM },
    'realtime.accountTicket': {},
    'billing.plans': {},
    'billing.payments': {},
    'billing.submit': {
      planCode: 'teams',
      method: 'instapay',
      reference: 'REF-1',
      periods: 1,
      termsVersion: '2026-10-01',
    },
  };

  it('has every operation covered by these checks', () => {
    expect(Object.keys(VALID).sort()).toEqual([...OPERATION_NAMES].sort());
    // The list and the built table must not drift apart.
    expect(Object.keys(operations()).sort()).toEqual([...OPERATION_NAMES].sort());
  });

  it('builds every path under /v1/, from params it checked first', () => {
    for (const name of OPERATION_NAMES) {
      const operation = operations()[name];
      const params = operation.params.safeParse(VALID[name]);
      expect(params.success, name).toBe(true);
      const request = operation.request(params.data as never);
      expect(request.path.startsWith('/v1/'), `${name}: ${request.path}`).toBe(true);
      expect(request.path).not.toContain('..');
    }
  });

  it('refuses an id that is not a ULID, so a path cannot be steered', () => {
    for (const teamId of [
      '../../admin',
      '01J0000000000000000000000A/../x',
      'not-a-ulid',
      '',
      '01J0000000000000000000000a', // lowercase is not the ULID alphabet
    ]) {
      expect(operations()['team.get'].params.safeParse({ teamId }).success, teamId).toBe(false);
    }
    expect(operations()['team.get'].params.safeParse({ teamId: TEAM }).success).toBe(true);
  });

  it('refuses anything the operation did not ask for', () => {
    expect(operations()['team.get'].params.safeParse({ teamId: TEAM, role: 'owner' }).success).toBe(
      false,
    );
    expect(
      operations()['members.setRole'].params.safeParse({
        teamId: TEAM,
        userId: USER,
        role: 'owner',
      }).success,
      'ownership moves only through transfer',
    ).toBe(false);
  });

  it('sends the invitation token in the body, never in the URL', () => {
    const token = 'b'.repeat(43);
    for (const name of ['invites.preview', 'invites.accept'] as const) {
      const request = operations()[name].request({ token });
      expect(request.path).not.toContain(token);
      expect(request.body).toEqual({ token });
    }
  });

  it('never names the page anyone is on: a sync asks only for the cursor it holds', () => {
    const changes = operations()['notes.changes'];
    expect(changes.request({ teamId: TEAM }).path).toBe(`/v1/teams/${TEAM}/changes?v=2`);
    expect(changes.request({ teamId: TEAM, since: 'abc-123_XYZ' }).path).toBe(
      `/v1/teams/${TEAM}/changes?v=2&since=abc-123_XYZ`,
    );
    // The cursor is opaque, but it still has to be a cursor before it reaches a
    // URL — nothing else may be smuggled into the query string.
    for (const since of ['a b', 'x?y=1', '../../admin', '&limit=9999', 'a'.repeat(65), '']) {
      expect(changes.params.safeParse({ teamId: TEAM, since }).success, since).toBe(false);
    }
  });

  it('refuses an edit that changes nothing, and one that quotes no version', () => {
    const update = operations()['notes.update'];
    expect(update.params.safeParse({ teamId: TEAM, noteId: NOTE, version: 1 }).success).toBe(false);
    expect(update.params.safeParse({ teamId: TEAM, noteId: NOTE, content: 'x' }).success).toBe(
      false,
    );
    expect(
      update.params.safeParse({ teamId: TEAM, noteId: NOTE, version: 1, folderId: null }).success,
      'unfiling a note is a change',
    ).toBe(true);
  });

  it('reads a team note that carries a field it does not know, and drops the field', () => {
    const changes = operations()['notes.changes'];
    const note = {
      id: NOTE,
      folderId: null,
      authorId: null,
      originalUrl: 'https://maktaba.site/bennabi',
      pageTitle: null,
      content: 'shared',
      anchor: ANCHOR,
      version: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    const parsed = changes.result.safeParse({
      notes: [{ ...note, keptWithoutPlace: true }],
      folders: [],
      cursor: 'c1',
      hasMore: false,
      seq: 4,
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.notes[0]).toEqual(note);
  });

  it('moves a note to a new place on its page, and sends exactly that', () => {
    const update = operations()['notes.update'];
    const params = { teamId: TEAM, noteId: NOTE, version: 3, anchor: ANCHOR };
    expect(update.params.safeParse(params).success, 'a new place is a change').toBe(true);
    expect(update.request(update.params.parse(params))).toEqual({
      method: 'PATCH',
      path: `/v1/teams/${TEAM}/notes/${NOTE}`,
      body: { version: 3, anchor: ANCHOR },
    });
    expect(
      update.params.safeParse({ ...params, anchor: { signals: {} } }).success,
      'an anchor outside the contract',
    ).toBe(false);
  });

  it('refuses a note whose page is not a web page, or whose anchor is not one', () => {
    const share = operations()['notes.share'];
    const base = {
      teamId: TEAM,
      requestId: 'a-personal-note-id',
      content: 'A thought',
      anchor: ANCHOR,
    };
    for (const originalUrl of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'chrome-extension://abc/notes.html',
      'data:text/html,<p>',
    ]) {
      expect(share.params.safeParse({ ...base, originalUrl }).success, originalUrl).toBe(false);
    }
    expect(share.params.safeParse({ ...base, originalUrl: 'https://ok.test/' }).success).toBe(true);
    expect(
      share.params.safeParse({
        ...base,
        originalUrl: 'https://ok.test/',
        anchor: { ...ANCHOR, signals: { tagName: 'p', nope: 1 } },
      }).success,
      'an anchor the contract does not describe is not sent',
    ).toBe(false);
  });

  it('refuses a comment whose mentions are not the ones its text names', () => {
    const create = operations()['comments.create'];
    const base = { teamId: TEAM, noteId: NOTE, requestId: newRequestId() };
    // Naming someone the text never mentioned would notify them out of nowhere.
    expect(create.params.safeParse({ ...base, body: 'hello', mentions: [SARA] }).success).toBe(
      false,
    );
    // And a text that names someone must say so, so the server can check they
    // are in this team.
    expect(create.params.safeParse({ ...base, body: `hi <@${SARA}>` }).success).toBe(false);
    expect(
      create.params.safeParse({ ...base, body: `hi <@${SARA}>`, mentions: [SARA] }).success,
    ).toBe(true);

    const update = operations()['comments.update'];
    expect(
      update.params.safeParse({ teamId: TEAM, commentId: COMMENT, body: 'x', mentions: [SARA] })
        .success,
    ).toBe(false);
  });

  it('puts a paging cursor in the query only after it is an id', () => {
    const list = operations()['comments.list'];
    expect(list.request({ teamId: TEAM, noteId: NOTE }).path).toBe(
      `/v1/teams/${TEAM}/notes/${NOTE}/comments`,
    );
    expect(list.request({ teamId: TEAM, noteId: NOTE, after: COMMENT }).path).toBe(
      `/v1/teams/${TEAM}/notes/${NOTE}/comments?after=${COMMENT}`,
    );
    for (const after of ['../../admin', '1 OR 1=1', 'x&limit=9999', '']) {
      expect(list.params.safeParse({ teamId: TEAM, noteId: NOTE, after }).success, after).toBe(
        false,
      );
    }
    expect(operations()['mentions.list'].params.safeParse({ before: 'nope' }).success).toBe(false);
  });

  it('asks for an invitation in the shape that says whether it was emailed', () => {
    const create = operations()['invites.create'];
    // v2: only a client that can tell the inviter how the email went is mailed for.
    expect(create.request(VALID['invites.create'] as never).path).toBe(
      `/v1/teams/${TEAM}/invitations?v=2`,
    );
    const invitation = {
      id: TEAM,
      email: 'someone@example.test',
      role: 'member',
      createdAt: 1,
      expiresAt: 2,
      expired: false,
    };
    const link = `https://hamesh.fandees.tech/join#${'a'.repeat(43)}`;
    // A server that sends no email yet answers without the field.
    expect(create.result.safeParse({ invitation, link }).success).toBe(true);
    expect(create.result.safeParse({ invitation, link, email: { status: 'sent' } }).success).toBe(
      true,
    );
    // A reason this client does not know yet is still an answer it can show.
    expect(
      create.result.safeParse({
        invitation,
        link,
        email: { status: 'not_sent', reason: 'something_new' },
      }).success,
    ).toBe(true);
    expect(create.result.safeParse({ invitation, link, email: { status: 'maybe' } }).success).toBe(
      false,
    );
  });

  it('asks for the plans in the shape that carries names, discounts and free plans', () => {
    const plans = operations()['billing.plans'];
    // v3: v2 never lists a free plan, so the extension could never show one.
    expect(plans.request({}).path).toBe('/v1/plans?v=3');
    // The old shape, without them, is refused: a v1 answer is not a v2 one.
    const v1 = {
      plans: [
        {
          code: 'teams',
          price: { amountMinor: 45_000, currency: 'EGP', periodDays: 30 },
          limits: { ownedTeams: 3, membersPerTeam: 10, notesPerTeam: 5000 },
        },
      ],
      payment: { accounts: [], confirm: null },
      terms: { version: 'v', termsUrl: 'https://a.test/t', privacyUrl: 'https://a.test/p' },
    };
    expect(plans.result.safeParse(v1).success).toBe(false);
    const v2 = {
      ...v1,
      plans: [
        {
          ...v1.plans[0],
          details: { name: { ar: 'فرق', en: 'Teams' }, description: null },
          discount: null,
        },
      ],
    };
    expect(plans.result.safeParse(v2).success).toBe(true);
    // A free plan is a price of nothing, as the live server sends it.
    const free = {
      ...v2,
      plans: [
        { ...v2.plans[0], code: 'teams-free', price: { ...v1.plans[0]!.price, amountMinor: 0 } },
      ],
    };
    expect(plans.result.safeParse(free).success).toBe(true);
  });

  it('mints a request id the server will accept', () => {
    const ids = new Set(Array.from({ length: 50 }, newRequestId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
});
