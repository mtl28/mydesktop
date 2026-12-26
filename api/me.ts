import { getIdentity } from "../cursor/identity.js";

export async function GET(request: Request) {
  const identity = await getIdentity(request);
  if (!identity.verified) {
    return Response.json({ error: "未登录" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  }
  if (identity.simulated && (process.env.NODE_ENV ?? "").trim() === "production") {
    return Response.json({ error: "未登录" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  }
  const supabaseConfigured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  return Response.json(
    {
      user: {
        id: identity.sub,
        email: identity.email,
        displayName: identity.name.trim() || identity.email.trim() || "演示用户",
      },
      demoMode: !supabaseConfigured,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
