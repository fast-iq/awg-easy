import fs from 'node:fs/promises';
import debug from 'debug';
import { maybeNotify, notifyGate } from './notifier';
import { pickQrPayload, stripDecoys, tryEncodeQrSvg } from './qr';
import type { InterfaceType } from '#db/repositories/interface/types';

const WG_DEBUG = debug('WireGuard');

// audit retention runs once a day inside the 60s cron job
let lastAuditPruneAt = 0;

/**
 * Presence tracking for client.connected / client.disconnected notifications.
 * The panel's "online" rule (handshake within 10 minutes) evaluated once per
 * cron minute; the first pass after start only seeds the map so a server
 * restart never produces a notification flood.
 */
const peerOnline = new Map<string, boolean>();
let peerOnlineSeeded = false;

/**
 * Presence detection window: a peer counts as offline once its last
 * handshake is older than this. Deliberately SHORTER than the 10-minute
 * isPeerConnected display threshold in the panel: AmneziaWG re-handshakes
 * every ~2-3 min while up, so 5 min flags a real drop within one cron tick
 * plus one missed rekey, while a 6-minute outage (field case 12-08) used to
 * flip nothing at 10 min and produced no notifications at all.
 */
export const PRESENCE_ONLINE_WINDOW_MS = 5 * 60_000;

/**
 * Presence diagnostics counters, exposed via GET /notify/presence (report-key
 * gated). The field case 12-08: a 8m47s laptop outage produced no push —
 * counters make each stage (cron alive / dump ok / edge fired / gate reason)
 * separately observable without shell access.
 */
export const presenceCounters = {
  ticks: 0,
  lastTickAt: 0,
  edges: 0,
  lastEdge: '',
  lastDumpError: null as string | null,
};

/**
 * Diff wg dump against the tracked presence and push
 * client.connected / client.disconnected notifications on edges.
 * Fire-and-forget: delivery problems must never break the cron job.
 */
function trackClientPresence(
  clients: { publicKey: string; name: string }[],
  dump: DumpEntry[]
) {
  const byKey = new Map(dump.map((e) => [e.publicKey, e]));
  for (const client of clients) {
    const entry = byKey.get(client.publicKey);
    const online =
      entry?.latestHandshakeAt !== undefined &&
      entry?.latestHandshakeAt !== null &&
      Date.now() - entry.latestHandshakeAt.getTime() <
        PRESENCE_ONLINE_WINDOW_MS;
    const prev = peerOnline.get(client.publicKey);
    if (prev === undefined) {
      // first sighting (boot seed or brand-new client): record, and notify
      // only for clients that appear after the initial seeding pass
      peerOnline.set(client.publicKey, online);
      if (!peerOnlineSeeded || !online) continue;
    } else if (prev === online) {
      continue;
    } else {
      peerOnline.set(client.publicKey, online);
    }
    // a real edge: always leave a log line + counter, and if the notify
    // config would swallow it, say WHY (the whole point of /notify/presence)
    presenceCounters.edges += 1;
    presenceCounters.lastEdge = `${client.name} -> ${
      online ? 'online' : 'offline'
    } ${new Date().toISOString()}`;
    console.log(
      `presence: ${client.name} -> ${online ? 'online' : 'offline'} ` +
        `(handshake ${
          entry?.latestHandshakeAt
            ? Math.round(
                (Date.now() - entry.latestHandshakeAt.getTime()) / 1000
              ) + 's'
            : 'never'
        } ago)`
    );
    void notifyGate(online ? 'client.connected' : 'client.disconnected')
      .then((gate: { deliver: boolean; reason: string }) => {
        if (!gate.deliver)
          console.warn(
            `presence edge NOT notified (${gate.reason}): ${client.name}`
          );
      })
      .catch(() => undefined);
    void maybeNotify({
      action: online ? 'client.connected' : 'client.disconnected',
      username: 'system',
      target: client.name,
      ip: online ? (entry?.endpoint ?? '') : '',
      ts: new Date().toISOString().replace('T', ' ').slice(0, 19),
    }).catch((err: unknown) =>
      console.warn('Presence notification failed:', err)
    );
  }
  peerOnlineSeeded = true;
}

type DumpEntry = Awaited<ReturnType<typeof wg.dump>>[number];

type ClientWithDump = {
  publicKey: string;
  latestHandshakeAt: Date | null;
  endpoint: string | null;
  transferRx: number | null;
  transferTx: number | null;
};

/**
 * Merge `wg show dump` data into client objects.
 * Uses a Map by publicKey to keep this O(clients + dump) instead of O(n^2).
 */
function applyDumpToClients(clients: ClientWithDump[], dump: DumpEntry[]) {
  const byPublicKey = new Map<string, ClientWithDump>();
  for (const client of clients) {
    byPublicKey.set(client.publicKey, client);
  }

  for (const entry of dump) {
    const client = byPublicKey.get(entry.publicKey);
    if (!client) {
      continue;
    }

    client.latestHandshakeAt = entry.latestHandshakeAt;
    client.endpoint = entry.endpoint;
    client.transferRx = entry.transferRx;
    client.transferTx = entry.transferTx;
  }
}

// QR helpers live in server/utils/qr.ts (pure, unit-tested):
// pickQrPayload (scan-reliability cascade for raw configs), tryEncodeQrSvg
// (legacy ECC cascade for the Amnezia container), stripDecoys.

class WireGuard {
  /**
   * UI saves, the cron job, and CLI operations can legitimately
   * call saveConfig concurrently; without serialization their file writes
   * and `syncconf` runs interleave and a partially written config can be
   * applied. Every saveConfig appends to this chain and awaits its own link.
   */
  #saveConfigLock: Promise<void> = Promise.resolve();
  /** Transitions-only logging for the once-a-minute traffic sampler. */
  #trafficSampleHealthy = true;

  /**
   * Save and sync config
   */
  async saveConfig() {
    const run = this.#saveConfigLock.then(async () => {
      const wgInterface = await Database.interfaces.get();
      await this.#saveWireguardConfig(wgInterface);
      await this.#syncWireguardConfig(wgInterface);
      await this.#ensureSiteRoutes(wgInterface);
      await this.#applyFirewallRules(wgInterface);
    });
    this.#saveConfigLock = run.catch(() => {});
    return run;
  }

  /**
   * Rebuild per-client iptables rules from current DB state (upstream #2418).
   * No-op cheap when the feature is off (removeFiltering swallows errors).
   */
  async #applyFirewallRules(wgInterface: InterfaceType) {
    try {
      const clients = await Database.clients.getAll();
      const userConfig = await Database.userConfigs.get();
      await firewall.rebuildRules(
        wgInterface,
        clients,
        userConfig,
        !WG_ENV.DISABLE_IPV6
      );
    } catch (err) {
      // firewall misconfiguration must not fail the config save itself
      console.error('Failed to apply per-client firewall rules:', err);
    }
  }

  /**
   * Install kernel routes for site-to-site subnets (serverAllowedIps).
   *
   * wg-quick adds routes for peer AllowedIPs only on `up`, but saveConfig
   * syncs peers live via syncconf — without this the subnet would be
   * accepted cryptographically yet unroutable until an interface restart.
   */
  async #ensureSiteRoutes(wgInterface: InterfaceType) {
    const clients = await Database.clients.getAll();
    for (const client of clients) {
      if (!client.enabled) {
        continue;
      }
      for (const cidr of client.serverAllowedIps ?? []) {
        try {
          await wg.routeReplace(cidr, wgInterface.name);
        } catch (err) {
          console.warn(
            `Failed to add route ${cidr} for client ${client.id}: ${err}`
          );
        }
      }
    }
  }

  /**
   * Generates and saves WireGuard config from database
   *
   * Make sure to pass an updated InterfaceType object
   */
  async #saveWireguardConfig(wgInterface: InterfaceType) {
    const clients = await Database.clients.getAll();
    const hooks = await Database.hooks.get();

    const result = [];
    result.push(
      wg.generateServerInterface(wgInterface, hooks, {
        enableIpv6: !WG_ENV.DISABLE_IPV6,
      })
    );

    for (const client of clients) {
      if (!client.enabled) {
        continue;
      }
      result.push(
        wg.generateServerPeer(client, {
          enableIpv6: !WG_ENV.DISABLE_IPV6,
        })
      );
    }

    result.push('');

    WG_DEBUG('Saving Config...');
    await fs.writeFile(
      `/etc/wireguard/${wgInterface.name}.conf`,
      result.join('\n\n'),
      {
        mode: 0o600,
      }
    );
    WG_DEBUG('Config saved successfully.');
  }

  async #syncWireguardConfig(wgInterface: InterfaceType) {
    WG_DEBUG('Syncing Config...');
    await wg.sync(wgInterface.name);
    WG_DEBUG('Config synced successfully.');
  }

  async getClientsForUser(userId: ID, filter?: string, sort?: 'asc' | 'desc') {
    const wgInterface = await Database.interfaces.get();

    let dbClients;
    if (filter?.trim()) {
      dbClients = await Database.clients.getForUserFiltered(userId, filter);
    } else {
      dbClients = await Database.clients.getForUser(userId);
    }

    return this.#attachDump(wgInterface, dbClients, sort);
  }

  async dumpByPublicKey(publicKey: string) {
    const wgInterface = await Database.interfaces.get();

    const dump = await wg.dump(wgInterface.name);
    const clientDump = dump.find(
      ({ publicKey: dumpPublicKey }) => dumpPublicKey === publicKey
    );

    return clientDump;
  }

  async getAllClients(filter?: string, sort?: 'asc' | 'desc') {
    const wgInterface = await Database.interfaces.get();

    let dbClients;
    if (filter?.trim()) {
      dbClients = await Database.clients.getAllPublicFiltered(filter);
    } else {
      dbClients = await Database.clients.getAllPublic();
    }

    return this.#attachDump(wgInterface, dbClients, sort);
  }

  /**
   * Merge `wg show dump` data into clients and sort by name.
   */
  async #attachDump<T extends { id: number; name: string; publicKey: string }>(
    wgInterface: InterfaceType,
    dbClients: T[],
    sort?: 'asc' | 'desc'
  ) {
    const clients = dbClients.map((client) => ({
      ...client,
      latestHandshakeAt: null as Date | null,
      endpoint: null as string | null,
      transferRx: null as number | null,
      transferTx: null as number | null,
      transferTodayTx: 0,
      transferTodayRx: 0,
      configStale: false,
    }));

    const dump = await wg.dump(wgInterface.name);
    applyDumpToClients(clients, dump);

    // today's persisted traffic totals (UTC day), merged per client
    const todayDate = new Date().toISOString().slice(0, 10);
    const todayRows = await Database.traffic
      .listByDate(todayDate)
      .catch(() => []);
    const todayMap = new Map(todayRows.map((row) => [row.clientId, row]));
    for (const client of clients) {
      const row = todayMap.get(client.id as number);
      client.transferTodayTx = row?.tx ?? 0;
      client.transferTodayRx = row?.rx ?? 0;
      // "stale config" heuristic: the client has not successfully
      // handshaked since the server's obfuscation params / key pair last
      // changed, so its downloaded copy is from before the rotation
      const changedAt = wgInterface.paramsChangedAt;
      client.configStale =
        changedAt !== null &&
        changedAt !== undefined &&
        (client.latestHandshakeAt === null ||
          client.latestHandshakeAt.getTime() < changedAt);
    }

    clients.sort((a, b) =>
      sort === 'desc'
        ? b.name.localeCompare(a.name)
        : a.name.localeCompare(b.name)
    );

    return clients;
  }

  async getClientConfiguration({ clientId }: { clientId: ID }) {
    const wgInterface = await Database.interfaces.get();
    const userConfig = await Database.userConfigs.get();

    const client = await Database.clients.get(clientId);

    if (!client) {
      throw new Error('Client not found');
    }

    return wg.generateClientConfig(wgInterface, userConfig, client, {
      enableIpv6: !WG_ENV.DISABLE_IPV6,
    });
  }
  async getClientQRCodeSVG({ clientId }: { clientId: ID }) {
    const config = await this.getClientConfiguration({ clientId });

    // Scan-reliability cascade (see server/utils/qr.ts): a full CPS config is
    // ~2.9 KB and lands on QR version 40, which phones misread off a screen —
    // the app then reports a bogus "unknown section in Config". Degrade the
    // payload (compact decoys, then stripped) instead of emitting a QR that
    // cannot be scanned. The .conf download and vpn:// link keep full fidelity.
    const selection = pickQrPayload(config);
    if (selection === null) {
      throw new Error('Client configuration is too large for a QR code');
    }
    return selection.svg;
  }

  async #amneziaContainerParams(clientId: ID) {
    const wgInterface = await Database.interfaces.get();
    const userConfig = await Database.userConfigs.get();
    const client = await Database.clients.get(clientId);

    if (!client) {
      throw new Error('Client not found');
    }

    const config = await this.getClientConfiguration({ clientId });
    const dns = client.dns ?? userConfig.defaultDns;

    return {
      configText: config,
      iface: wgInterface,
      client,
      host: userConfig.host,
      port: userConfig.port,
      dns,
    };
  }

  /**
   * `vpn://` deep link for the Amnezia app (same packed container as the
   * QR, shareable as text — no QR capacity limit, so decoys are kept).
   */
  async getClientAmneziaShareLink({ clientId }: { clientId: ID }) {
    const params = await this.#amneziaContainerParams(clientId);
    return `vpn://${buildAmneziaQrPayload(params)}`;
  }

  async getClientAmneziaQRCodeSVG({ clientId }: { clientId: ID }) {
    const params = await this.#amneziaContainerParams(clientId);
    const config = params.configText;

    // the container embeds the whole .conf twice (top level + last_config);
    // zlib usually brings it under QR capacity, decoy templates are the
    // first thing to drop when it does not (sender-side only, see above)
    const payload =
      tryEncodeQrSvg(buildAmneziaQrPayload(params)) === null
        ? buildAmneziaQrPayload({
            ...params,
            configText: stripDecoys(config),
          })
        : buildAmneziaQrPayload(params);

    const svg = tryEncodeQrSvg(payload);
    if (svg === null) {
      throw new Error('Amnezia container is too large for a QR code');
    }
    return svg;
  }

  cleanClientFilename(name: string): string {
    return name
      .replace(/[^a-zA-Z0-9_=+.-]/g, '-')
      .replace(/(-{2,}|-$)/g, '-')
      .replace(/-$/, '')
      .substring(0, 32);
  }

  async Startup() {
    WG_DEBUG('Starting WireGuard...');
    // let as it has to refetch if keys change
    let wgInterface = await Database.interfaces.get();

    // default interface has no keys
    if (
      wgInterface.privateKey === '---default---' &&
      wgInterface.publicKey === '---default---'
    ) {
      WG_DEBUG('Generating new Wireguard Keys...');
      const privateKey = await wg.generatePrivateKey();
      const publicKey = await wg.getPublicKey(privateKey);

      await Database.interfaces.updateKeyPair(privateKey, publicKey);
      wgInterface = await Database.interfaces.get();
      WG_DEBUG('New Wireguard Keys generated successfully.');
    }
    WG_DEBUG(`Starting Wireguard Interface ${wgInterface.name}...`);
    await this.#saveWireguardConfig(wgInterface);
    await wg.down(wgInterface.name).catch(() => {});
    await wg.up(wgInterface.name).catch((err) => {
      if (
        err &&
        err.message &&
        err.message.includes(`Cannot find device "${wgInterface.name}"`)
      ) {
        throw new Error(
          `WireGuard exited with the error: Cannot find device "${wgInterface.name}"\nThis usually means that your host's kernel does not support WireGuard!`,
          { cause: err.message }
        );
      }

      throw err;
    });
    await this.#syncWireguardConfig(wgInterface);
    WG_DEBUG(`Wireguard Interface ${wgInterface.name} started successfully.`);

    // Per-client firewall: self-disable with a clear log when the kernel
    // tooling is missing, then apply rules from DB state (upstream #2418).
    if (wgInterface.firewallEnabled) {
      const iptablesAvailable = await firewall.isAvailable(
        !WG_ENV.DISABLE_IPV6
      );
      if (!iptablesAvailable) {
        console.warn(
          'Per-Client Firewall is enabled but iptables/ip6tables are not available. Disabling the firewall feature. Install iptables (nf_tables backend is fine) to use it.'
        );
        await Database.interfaces.setFirewallEnabled(false);
        wgInterface.firewallEnabled = false;
      }
    }
    await this.#applyFirewallRules(wgInterface);

    WG_DEBUG('Starting Cron Job...');
    await this.startCronJob();
    WG_DEBUG('Cron Job started successfully.');
  }

  // TODO: handle as worker_thread
  async startCronJob() {
    setIntervalImmediately(() => {
      this.cronJob().catch((err) => {
        WG_DEBUG('Running Cron Job failed.');
        console.error(err);
      });
    }, 60 * 1000);
  }

  // Shutdown wireguard
  async Shutdown() {
    const wgInterface = await Database.interfaces.get();
    await wg.down(wgInterface.name).catch(() => {});
  }

  async Restart() {
    const wgInterface = await Database.interfaces.get();
    await wg.restart(wgInterface.name);
  }

  async cronJob() {
    presenceCounters.ticks += 1;
    presenceCounters.lastTickAt = Date.now();
    const clients = await Database.clients.getAll();
    const { autoDeleteExpiredClients } = await Database.general.getConfig();
    let needsSave = false;
    // Expires Feature
    for (const client of clients) {
      if (client.enabled !== true) continue;
      if (
        client.expiresAt !== null &&
        new Date() > new Date(client.expiresAt)
      ) {
        if (autoDeleteExpiredClients) {
          WG_DEBUG(`Client ${client.id} expired — deleting.`);
          await Database.clients.delete(client.id);
        } else {
          WG_DEBUG(`Client ${client.id} expired — disabling.`);
          await Database.clients.toggle(client.id, false);
        }
        needsSave = true;
      }
    }
    // Audit log retention (once a day; cheap indexed DELETE)
    if (Date.now() - lastAuditPruneAt > 24 * 60 * 60 * 1000) {
      lastAuditPruneAt = Date.now();
      await Database.audit
        .prune(90)
        .catch(() => WG_DEBUG('Audit log prune failed.'));
      await Database.traffic
        .prune(365)
        .catch(() => WG_DEBUG('Traffic history prune failed.'));
      // daily registry block check for the server IP (fire-and-forget)
      blockMonitorDailyTick();
    }
    // Traffic sampling: accumulate kernel counter deltas into traffic_daily
    try {
      const wgInterface = await Database.interfaces.get();
      const dump = await wg.dump(wgInterface.name);
      presenceCounters.lastDumpError = null;
      trackClientPresence(clients, dump);
      const publicKeyToId = new Map(
        clients.map((client) => [client.publicKey, client.id])
      );
      const samples = dump.flatMap((entry) => {
        const clientId = publicKeyToId.get(entry.publicKey);
        return clientId === undefined
          ? []
          : [{ clientId, tx: entry.transferTx, rx: entry.transferRx }];
      });
      await Database.traffic.accumulate(
        samples,
        new Date().toISOString().slice(0, 10)
      );
      if (!this.#trafficSampleHealthy) {
        this.#trafficSampleHealthy = true;
        console.log('Traffic sampling recovered.');
      }
    } catch (err) {
      WG_DEBUG('Traffic sampling failed.');
      // The dump also fails during interface startup/restart windows; a
      // cron fires it every minute, so log the transition only.
      presenceCounters.lastDumpError =
        err instanceof Error ? err.message : String(err);
      if (this.#trafficSampleHealthy) {
        this.#trafficSampleHealthy = false;
        console.error('Traffic sampling failed (repeats suppressed):', err);
      }
    }
    // One Time Link Feature
    for (const client of clients) {
      if (
        client.oneTimeLink !== null &&
        new Date() > new Date(client.oneTimeLink.expiresAt)
      ) {
        WG_DEBUG(`OneTimeLink for Client ${client.id} expired.`);
        await Database.oneTimeLinks.delete(client.id);
        // otl does not need wireguard sync
      }
    }

    if (needsSave) {
      await this.saveConfig();
    }
  }
}

if (OLD_ENV.PASSWORD || OLD_ENV.PASSWORD_HASH) {
  throw new Error(
    `
You are using an invalid Configuration for awg-easy
Please follow the instructions on https://fast-iq.github.io/awg-easy/latest/advanced/migrate/from-14-to-15/ to migrate
`
  );
}

// TODO: make static or object

export default new WireGuard();
