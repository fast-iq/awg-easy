import z from 'zod';

const FirewallToggleSchema = z.object({
  enabled: z.boolean(),
});

export default definePermissionEventHandler(
  'admin',
  'any',
  async ({ event, user }) => {
    const body = await readValidatedBody(
      event,
      validateZod(FirewallToggleSchema, event)
    );
    const enableIpv6 = !WG_ENV.DISABLE_IPV6;

    if (body.enabled) {
      // fail the toggle with a clear message instead of silently
      // self-disabling on the next restart
      if (!(await firewall.isAvailable(enableIpv6))) {
        throw createError({
          status: 422,
          message:
            'iptables (and ip6tables for IPv6) are not available in this environment, so per-client firewall filtering cannot be enabled.',
        });
      }
      // site-to-site reply allowance needs a working conntrack REPLY match
      const clients = await Database.clients.getAll();
      const families = routedReplyFamilies(clients, enableIpv6);
      if (families.size > 0) {
        await checkRoutedReplySupport(families);
      }
    }

    await Database.interfaces.setFirewallEnabled(body.enabled);
    const wgInterface = await Database.interfaces.get();
    // rebuild (or tear down) the WG_CLIENTS chain
    await WireGuard.saveConfig();
    logAudit(event, user, 'admin.interface_updated', '', {
      fields: ['firewallEnabled'],
      enabled: body.enabled,
    });

    return { enabled: wgInterface.firewallEnabled };
  }
);
