import debug from 'debug';
import { isIPv6 } from 'is-ip';
import { parseCidr } from 'cidr-tools';
import { stringifyIp } from 'ip-bigint';

import type { ClientType } from '#db/repositories/client/types';
import type { InterfaceType } from '#db/repositories/interface/types';
import type { UserConfigType } from '#db/repositories/userConfig/types';

const FW_DEBUG = debug('firewall');

const CHAIN_NAME = 'WG_CLIENTS';

// Track rebuild state to prevent concurrent rebuilds
let rebuildInProgress = false;
let rebuildQueued = false;

// Cache iptables availability check result
let iptablesAvailable: boolean | null = null;

interface ParsedEntry {
  ip: string;
  destPort?: number;
  protocol?: 'tcp' | 'udp' | 'both';
}

/**
 * Parse a firewall entry like "10.10.0.3", "10.10.0.0/24",
 * "192.168.1.5:443", "192.168.1.5:443/tcp" or "[2001:db8::1]:443".
 */
export function parseFirewallEntry(entry: string): ParsedEntry {
  const trimmed = entry.trim();
  let remaining = trimmed;
  let protocol: 'tcp' | 'udp' | 'both' = 'both';

  // Extract protocol if present
  const protoMatch = remaining.match(/\/(tcp|udp)$/i);
  if (protoMatch) {
    protocol = protoMatch[1]!.toLowerCase() as 'tcp' | 'udp';
    remaining = remaining.replace(/\/(tcp|udp)$/i, '');
  }

  // Extract port if present: "ip:port" or "[ipv6]:port"
  let destPort: number | undefined;
  const bracketedPortMatch = remaining.match(/^\[(.+)\]:(\d+)$/);
  const portMatch = remaining.match(/^(.+):(\d+)$/);

  if (bracketedPortMatch) {
    remaining = bracketedPortMatch[1]!;
    destPort = parseInt(bracketedPortMatch[2]!, 10);
  } else if (portMatch && !remaining.includes(']')) {
    remaining = portMatch[1]!;
    destPort = parseInt(portMatch[2]!, 10);
  }

  // Strip brackets from bare IPv6: [::1]
  const bareBracketMatch = remaining.match(/^\[(.+)\]$/);
  if (bareBracketMatch) {
    remaining = bareBracketMatch[1]!;
  }

  return { ip: remaining, destPort, protocol };
}

/**
 * Build the iptables rule arguments (-s/-d/-p/--dport/-j) for one entry.
 * Exported for testing.
 */
export function generateRuleArgs(
  sourceIp: string,
  parsed: ParsedEntry,
  comment?: string
): string[] {
  const rules: string[] = [];
  const protocols: Array<'tcp' | 'udp'> =
    parsed.protocol === 'both' ? ['tcp', 'udp'] : [parsed.protocol!];

  for (const proto of protocols) {
    let rule = `-s ${sourceIp} -d ${parsed.ip} -p ${proto}`;
    if (parsed.destPort) {
      rule += ` --dport ${parsed.destPort}`;
    }
    if (comment) {
      rule += ` -m comment --comment "${comment}"`;
    }
    rule += ' -j ACCEPT';
    rules.push(rule);
  }

  return rules;
}

/**
 * Sanitize a client identifier for use in an iptables comment.
 * Strips all characters except ASCII alphanumeric, space, underscore,
 * hyphen, and dot. Limits to 64 chars.
 * Exported for testing.
 */
export function sanitizeComment(id: number, name: string): string {
  const raw = `awg-easy:${id}:${name}`;
  return raw
    .replace(/[^a-zA-Z0-9 _.\-]/g, '')
    .slice(0, 64)
    .trim();
}

/** Canonical network form for iptables (-s/-d reject host bits in CIDRs). */
export function normalizePrefix(entry: string): string {
  const value = entry.trim();
  if (!value.includes('/')) {
    return value;
  }
  const parsed = parseCidr(value);
  return `${stringifyIp({
    number: parsed.start,
    version: parsed.version,
  })}/${parsed.prefix}`;
}

// Upstream wg-easy #2940: reply packets for site-to-site flows originate
// from the routed subnet (not the peer tunnel IP) and would hit the final
// DROP without this explicit ESTABLISHED/REPLY allowance.
const replyMatch = '-m conntrack --ctstate ESTABLISHED --ctdir REPLY';

type AddressFamily = 'IPv4' | 'IPv6';

function* routedSites(client: FirewallClient, enableIpv6: boolean) {
  for (const site of client.serverAllowedIps ?? []) {
    const ipv6 = site.includes(':');
    if (ipv6 && !enableIpv6) {
      continue;
    }
    const source = normalizePrefix(site);
    // the client's own tunnel address is not a routed site
    if (
      source === normalizePrefix(ipv6 ? client.ipv6Address : client.ipv4Address)
    ) {
      continue;
    }
    yield { source, ipv6 };
  }
}

export function routedReplyFamilies(
  gateways: FirewallClient[],
  enableIpv6: boolean
): Set<AddressFamily> {
  const families = new Set<AddressFamily>();
  for (const client of gateways) {
    for (const { ipv6 } of routedSites(client, enableIpv6)) {
      families.add(ipv6 ? 'IPv6' : 'IPv4');
    }
  }
  return families;
}

/**
 * Probe that the kernel conntrack REPLY match actually works in the
 * iptables backend (some nft/legacy mixes load the module but fail to
 * match). Throws on failure so the caller can surface a 422.
 */
export async function checkRoutedReplySupport(
  families: Set<AddressFamily>
): Promise<void> {
  for (const family of families) {
    const command = family === 'IPv6' ? 'ip6tables' : 'iptables';
    // Exercise the kernel match in a chain that no traffic traverses.
    const chain = `WG_CT_${crypto.randomUUID().replace(/-/g, '')}`;
    try {
      await exec(`${command} -N ${chain}`);
      try {
        await exec(`${command} -A ${chain} ${replyMatch} -j ACCEPT`);
      } finally {
        await exec(`${command} -F ${chain} 2>/dev/null || true`);
        await exec(`${command} -X ${chain} 2>/dev/null || true`);
      }
    } catch (cause) {
      throw createError({
        status: 422,
        message: `Could not verify ${family} conntrack support with ${command}. Check the host's netfilter conntrack support and firewall permissions before enabling the per-client firewall with site-to-site routes.`,
        cause,
      });
    }
  }
}

type FirewallClient = Pick<
  ClientType,
  | 'id'
  | 'name'
  | 'ipv4Address'
  | 'ipv6Address'
  | 'allowedIps'
  | 'serverAllowedIps'
  | 'firewallIps'
  | 'enabled'
>;

export const firewall = {
  /**
   * Initialize the custom chain if it doesn't exist
   */
  async initChain(interfaceName: string, enableIpv6: boolean): Promise<void> {
    FW_DEBUG(
      `Initializing firewall chain ${CHAIN_NAME} for interface ${interfaceName}`
    );

    // Create chain if not exists (iptables errors if it exists, ignore)
    await exec(`iptables -N ${CHAIN_NAME} 2>/dev/null || true`);
    if (enableIpv6) {
      await exec(`ip6tables -N ${CHAIN_NAME} 2>/dev/null || true`);
    }

    // Ensure chain is referenced from FORWARD, before generic ACCEPT rules
    await exec(
      `iptables -C FORWARD -i ${interfaceName} -j ${CHAIN_NAME} 2>/dev/null || iptables -I FORWARD 1 -i ${interfaceName} -j ${CHAIN_NAME}`
    );
    if (enableIpv6) {
      await exec(
        `ip6tables -C FORWARD -i ${interfaceName} -j ${CHAIN_NAME} 2>/dev/null || ip6tables -I FORWARD 1 -i ${interfaceName} -j ${CHAIN_NAME}`
      );
    }
  },

  /**
   * Flush all rules in the custom chain
   */
  async flushChain(enableIpv6: boolean): Promise<void> {
    FW_DEBUG(`Flushing firewall chain ${CHAIN_NAME}`);
    await exec(`iptables -F ${CHAIN_NAME} 2>/dev/null || true`);
    if (enableIpv6) {
      await exec(`ip6tables -F ${CHAIN_NAME} 2>/dev/null || true`);
    }
  },

  /**
   * Apply firewall rules for a single client
   */
  async applyClientRules(
    client: FirewallClient,
    defaultAllowedIps: string[],
    enableIpv6: boolean
  ): Promise<void> {
    // Priority: firewallIps > allowedIps > defaultAllowedIps
    const effectiveIps =
      client.firewallIps && client.firewallIps.length > 0
        ? client.firewallIps
        : (client.allowedIps ?? defaultAllowedIps);

    FW_DEBUG(
      `Applying firewall rules for client ${client.name} (${client.id}): ${effectiveIps.join(', ')}`
    );

    const comment = sanitizeComment(client.id, client.name);

    for (const ipEntry of effectiveIps) {
      const parsed = parseFirewallEntry(ipEntry);
      const baseIp = parsed.ip.split('/')[0] ?? parsed.ip;
      const destIsIpv6 = isIPv6(baseIp);

      if (destIsIpv6) {
        if (enableIpv6) {
          const rules = generateRuleArgs(client.ipv6Address, parsed, comment);
          for (const rule of rules) {
            await exec(`ip6tables ${rule}`);
          }
        }
      } else {
        const rules = generateRuleArgs(client.ipv4Address, parsed, comment);
        for (const rule of rules) {
          await exec(`iptables ${rule}`);
        }
      }
    }
  },

  /**
   * Full rebuild of firewall rules from database state
   */
  async rebuildRules(
    wgInterface: InterfaceType,
    clients: FirewallClient[],
    userConfig: UserConfigType,
    enableIpv6: boolean
  ): Promise<void> {
    if (!wgInterface.firewallEnabled) {
      FW_DEBUG('Firewall filtering disabled, removing any existing rules');
      await this.removeFiltering(wgInterface.name, enableIpv6);
      return;
    }

    if (rebuildInProgress) {
      FW_DEBUG('Rebuild already in progress, queuing');
      rebuildQueued = true;
      return;
    }

    rebuildInProgress = true;

    try {
      FW_DEBUG('Rebuilding firewall rules...');

      await this.initChain(wgInterface.name, enableIpv6);
      await this.flushChain(enableIpv6);

      // site pools for the routed-reply allowances (#2940)
      const pool4 = normalizePrefix(wgInterface.ipv4Cidr);
      const pool6 = normalizePrefix(wgInterface.ipv6Cidr);

      for (const client of clients) {
        if (!client.enabled) continue;
        await this.applyClientRules(
          client,
          userConfig.defaultAllowedIps,
          enableIpv6
        );
        // Allow reply traffic originating inside routed site subnets —
        // without this, site-to-site connections die at the DROP once
        // the firewall is on (the flagman scenario).
        for (const { source, ipv6 } of routedSites(client, enableIpv6)) {
          const command = ipv6 ? 'ip6tables' : 'iptables';
          const pool = ipv6 ? pool6 : pool4;
          await exec(
            `${command} -A ${CHAIN_NAME} -o ${wgInterface.name} -s ${source} -d ${pool} ${replyMatch} -j ACCEPT`
          );
        }
      }

      // Default-deny everything not explicitly allowed above
      await exec(`iptables -A ${CHAIN_NAME} -j DROP`);
      if (enableIpv6) {
        await exec(`ip6tables -A ${CHAIN_NAME} -j DROP`);
      }

      FW_DEBUG('Firewall rules rebuilt successfully');
    } finally {
      rebuildInProgress = false;
      if (rebuildQueued) {
        rebuildQueued = false;
        FW_DEBUG('Processing queued rebuild');
        await this.rebuildRules(wgInterface, clients, userConfig, enableIpv6);
      }
    }
  },

  /**
   * Remove all firewall filtering (when feature is disabled)
   */
  async removeFiltering(
    interfaceName: string,
    enableIpv6: boolean
  ): Promise<void> {
    FW_DEBUG(`Removing firewall filtering for interface ${interfaceName}`);

    await exec(
      `iptables -D FORWARD -i ${interfaceName} -j ${CHAIN_NAME} 2>/dev/null || true`
    );
    if (enableIpv6) {
      await exec(
        `ip6tables -D FORWARD -i ${interfaceName} -j ${CHAIN_NAME} 2>/dev/null || true`
      );
    }

    await exec(`iptables -F ${CHAIN_NAME} 2>/dev/null || true`);
    await exec(`iptables -X ${CHAIN_NAME} 2>/dev/null || true`);
    if (enableIpv6) {
      await exec(`ip6tables -F ${CHAIN_NAME} 2>/dev/null || true`);
      await exec(`ip6tables -X ${CHAIN_NAME} 2>/dev/null || true`);
    }
  },

  /**
   * Check if iptables (and optionally ip6tables) are available.
   */
  async isAvailable(enableIpv6: boolean = true): Promise<boolean> {
    if (iptablesAvailable !== null) {
      return iptablesAvailable;
    }

    try {
      await exec('iptables --version');
      FW_DEBUG('iptables is available');

      if (enableIpv6) {
        await exec('ip6tables --version');
        FW_DEBUG('ip6tables is available');
      } else {
        FW_DEBUG('IPv6 disabled, skipping ip6tables check');
      }

      iptablesAvailable = true;
      return true;
    } catch (error) {
      iptablesAvailable = false;
      FW_DEBUG('iptables/ip6tables is not available:', error);
      return false;
    }
  },

  /**
   * Clear the availability cache to force a re-check
   */
  clearAvailabilityCache(): void {
    iptablesAvailable = null;
  },
};
