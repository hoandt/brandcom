export function isAdminEmail(email?: string | null) {
  if (!email) return false;
  const configured = process.env.ADMIN_EMAILS || "sph.auria@gmail.com";
  return configured.split(",").some((candidate) => candidate.trim().toLowerCase() === email.toLowerCase());
}

export function isAdminApiPath(pathname: string) {
  return /^\/(?:(?:en|vi|th)\/)?api\/admin(?:\/|$)/.test(pathname);
}

export function getAdminApiDenial(user?: { email?: string | null } | null) {
  if (isAdminEmail(user?.email)) return null;
  return Response.json(
    { error: user ? "Forbidden" : "Unauthorized" },
    { status: user ? 403 : 401, headers: { "Cache-Control": "private, no-store" } },
  );
}
