import { getAuth } from "@/features/auth/server"

/**
 * Better Auth's endpoints (sign-up, sign-in by username, sign-out, session; everything else answers 404, see
 * create-auth.ts). Dynamic: every answer depends on the request's cookies. `/` stays static: the client asks here.
 */
export const dynamic = "force-dynamic"

async function handle(request: Request): Promise<Response> {
  const auth = getAuth()
  if (!auth) return Response.json({ code: "AUTH_UNAVAILABLE", message: "Accounts are not available." }, { status: 503 })
  return auth.handler(request)
}

export const GET = handle
export const POST = handle
