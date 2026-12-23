import type { Doriterm } from "../sdk.ts";
import { op } from "../vendor/surface/surface.ts";
import { s } from "../vendor/surface/schema.ts";

/** Agent-native mesh operations. Tokens are write-only secrets and are redacted by the surface boundary. */
export const meshOps = (dt: Doriterm) => ({
  status: op({
    description: "Read this host's current mesh roster and pending join count.",
    input: s.object({}),
    annotations: { readOnly: true, openWorld: true },
    run: () => dt.mesh.status(),
  }),
  invite: op({
    description:
      "Mint a single-use mesh invite and return the complete one-line `doriterm join …` command. It expires after ten minutes.",
    input: s.object({
      ttl: s.optional(
        s.integer({ description: "Optional lifetime in milliseconds, at most 600000." }),
      ),
      scope: s.optional(s.string({ description: "Optional short capability label." })),
    }),
    output: s.json({
      type: "object",
      properties: {
        token: { type: "string", writeOnly: true },
        command: { type: "string", writeOnly: true },
        fingerprint: { type: "string" },
        expires: { type: "string" },
        expiresAt: { type: "integer" },
        link: { type: "string", writeOnly: true },
      },
      required: ["token", "command", "fingerprint", "expires", "expiresAt", "link"],
      additionalProperties: false,
    }),
    annotations: { openWorld: true, destructive: true },
    run: ({ ttl, scope }) =>
      dt.mesh.invite({
        ...(ttl === undefined ? {} : { ttl }),
        ...(scope === undefined ? {} : { scope }),
      }),
  }),
  join: op({
    description:
      "Join this host to a mesh from a one-line invite token; the token is spent by the first successful join.",
    input: s.object({
      token: s.string({ description: "The complete token from mesh_invite.", secret: false }),
    }),
    annotations: { openWorld: true, destructive: true },
    run: ({ token }) => dt.mesh.join(token),
  }),
});
