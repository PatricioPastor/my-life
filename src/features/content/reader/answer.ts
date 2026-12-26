/** An answer that depends on who asks and on what an entry is right now: nobody keeps it, and no other site reads it. */
export function answerReader(result: { ok: boolean }): Response {
  return Response.json(result, {
    status: result.ok ? 200 : 503,
    headers: { "Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin" },
  })
}
