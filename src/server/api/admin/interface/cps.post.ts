import z from 'zod';

import { CPS_PROFILES, genCpsProfile } from '#utils/cps';

const CpsRequestSchema = z.object({
  profile: z.enum(CPS_PROFILES),
  intensity: z.enum(['low', 'medium', 'high']).default('medium'),
  // only the host length feeds the decoy templates; keep it hostname-shaped
  host: z
    .string()
    .max(253)
    .regex(
      /^$|^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/,
      'not a hostname'
    )
    .default(''),
  mimicAll: z.boolean().default(false),
});

/**
 * Generate a coherent CPS obfuscation parameter set (profile mimicking
 * QUIC/TLS/DTLS/SIP/DNS traffic). Nothing is applied here — the admin form
 * fills its fields with the result and the normal save flow persists and
 * restarts the interface (which also stamps params_changed_at, see AGENTS).
 */
export default definePermissionEventHandler(
  'admin',
  'any',
  async ({ event }) => {
    const body = await readValidatedBody(event, CpsRequestSchema.parse);

    return {
      success: true,
      params: genCpsProfile(body.profile, {
        intensity: body.intensity,
        host: body.host,
        mimicAll: body.mimicAll,
      }),
    };
  }
);
