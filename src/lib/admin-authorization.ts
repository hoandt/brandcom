import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/auth";
import { getAdminApiDenial, isAdminEmail } from "@/lib/admin-access";

const getSession = cache(() => auth());

export async function requireAdminPage(locale: string) {
  const user = (await getSession())?.user;
  if (!user) redirect(`/${locale}/admin/login`);
  if (!isAdminEmail(user.email)) redirect(`/${locale}/admin/unauthorized`);
  return user;
}

export async function requireAdminApi() {
  return getAdminApiDenial((await auth())?.user);
}
