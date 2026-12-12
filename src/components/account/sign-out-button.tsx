"use client";

import { signOutAndClearCart } from "@/lib/auth/client-sign-out";

export function AccountSignOutButton({
  label,
  callbackUrl,
}: {
  label: string;
  callbackUrl: string;
}) {
  return (
    <button
      type="button"
      onClick={() => void signOutAndClearCart({ callbackUrl })}
      className="cursor-pointer rounded-lg border border-destructive/25 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-destructive transition-colors hover:bg-destructive/5 hover:underline"
    >
      {label}
    </button>
  );
}
