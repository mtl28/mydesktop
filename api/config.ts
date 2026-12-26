export async function GET() {
  const supabaseUrl = process.env.SUPABASE_URL ?? "";
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY ?? "";
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return Response.json(
    {
      supabaseUrl,
      supabaseAnonKey,
      demoMode: !(supabaseUrl && serviceRole),
      publicOrigin: process.env.PUBLIC_ORIGIN ?? "",
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
