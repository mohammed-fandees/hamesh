import { browser } from 'wxt/browser';
import { generatePageKey } from '@/domain/page-key';
import { teamsPermissions, type TeamsConfig } from './config';
import { createIdbSessionStore } from './session-store';
import { createTeamsApi } from './api';
import { createTeamsService, type TeamsService } from './service';
import type { TeamsEvent } from './messages';
import { clearAllPages, readPageBucket, writePageBucket, writeTeamIndex } from './page-cache';
import { createSyncStore } from './sync-store';
import { createTeamSync } from './sync';
import { createRealtime } from './realtime';
import { createPeople } from './people';
import { clearPeople, readPeople, writePeople } from './people-cache';

/**
 * The Teams service, wired to the browser.
 *
 * Kept apart from `./background.ts` and reached only through `import()`,
 * because everything under here leads to the contract's schemas and to zod.
 * A build without Teams folds its guard away and never mentions this module,
 * so none of that weight ships to someone who has no Teams to use — while the
 * message listener itself stays where a service worker needs it, registered
 * the moment the worker starts.
 */
/**
 * Tells Hamesh's own pages that something moved on. Ids only: the page reads the
 * rest itself through the authorized path, as it would anyway.
 *
 * `runtime.sendMessage` reaches the extension's own pages and never a content
 * script. It rejects when nothing is listening, which is the ordinary case: no
 * page of Hamesh's is open. That is not an error.
 */
function notifyPages(event: TeamsEvent): void {
  void browser.runtime.sendMessage(event).catch(() => {});
}

export function createService(config: TeamsConfig): TeamsService {
  const sessions = createIdbSessionStore();
  const api = createTeamsApi({ config, sessions });

  const sync = createTeamSync({
    api,
    store: createSyncStore(),
    readBucket: readPageBucket,
    writeBucket: writePageBucket,
    // The same page key the content script asks for its own page with, so a
    // note the server stored and the page it belongs to always agree.
    pageKeyOf: generatePageKey,
    now: Date.now,
  });

  // The service is what acts on a poke, and the socket is created before it
  // exists — so the handlers reach it through this, set just below.
  let service: TeamsService | null = null;
  const realtime = createRealtime({
    config,
    api,
    open: (url) => new WebSocket(url),
    onChanged: (teamId, seq) => void service?.changed(teamId, seq),
    onMembers: (teamId) => void service?.accountChanged(teamId),
    onComments: (teamId, noteId) =>
      notifyPages({ type: 'TEAMS_EVENT', event: 'comments', teamId, noteId }),
    onMentioned: () => notifyPages({ type: 'TEAMS_EVENT', event: 'mentions' }),
    onLeft: (teamId) => void service?.left(teamId),
    onRevoked: (reason) => {
      if (reason === 'signed_out') void service?.revoked();
      else void service?.accountChanged();
    },
  });

  service = createTeamsService({
    config,
    sessions,
    api,
    hasPermissions: async () =>
      !!browser.permissions && (await browser.permissions.contains(teamsPermissions(config))),
    // `identity` is an optional permission, so the API only exists once granted.
    auth: () => ({
      redirectUri: browser.identity?.getRedirectURL() ?? '',
      launchWebAuthFlow: (url) => {
        if (!browser.identity) return Promise.reject(new Error('identity unavailable'));
        return browser.identity.launchWebAuthFlow({ url, interactive: true });
      },
    }),
    shared: {
      sync,
      realtime,
      writeIndex: writeTeamIndex,
      clearCache: async () => {
        await Promise.all([clearAllPages(), clearPeople()]);
      },
      people: createPeople({
        api,
        read: readPeople,
        write: writePeople,
        fetch: (input, init) => fetch(input, init),
        now: Date.now,
      }),
      notify: notifyPages,
      now: Date.now,
    },
  });
  return service;
}
