import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-access";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function ReelsLayout({ children, params }: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const [{ locale }, session] = await Promise.all([params, auth()]);
  if (!session?.user) redirect(`/${locale}/admin/login`);
  if (!isAdminEmail(session.user.email)) redirect(`/${locale}/admin/unauthorized`);
  return children;
}
