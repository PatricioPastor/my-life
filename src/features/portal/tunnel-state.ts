/**
 * What drives the tunnel's pace and heartbeat: `idle` drifts and `granted` is the warp through it. The other states (a
 * lurch, a slump, a slow wait) are part of the renderer's range, kept so its rhythm stays tuned as a whole.
 */
export type TunnelState = "idle" | "invalid" | "checking" | "denied" | "requested" | "granted"
