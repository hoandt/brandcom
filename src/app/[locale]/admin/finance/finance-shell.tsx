"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const sections = [
  { path: "casso-transactions", label: "statements" },
  { path: "reconciliation", label: "reconciliation" },
  { path: "bank-returns", label: "bankReturns" },
] as const;

export function FinanceShell({ children, configured, expiresAt, locale }: {
  children: React.ReactNode; configured: boolean; expiresAt: number | null; locale: string;
}) {
  const t = useTranslations("AdminFinance");
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [lockedExpiry, setLockedExpiry] = useState<number | null>(null);
  const submittedPin = useRef("");
  const unlocked = Boolean(expiresAt && expiresAt !== lockedExpiry);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setTimeout(() => {
      setLockedExpiry(expiresAt);
      queryClient.removeQueries({ queryKey: ["admin", "finance"] });
      router.refresh();
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt, queryClient, router]);

  const access = useMutation({
    mutationFn: async (method: "POST" | "DELETE") => {
      const body = method === "POST" ? JSON.stringify({ pin: submittedPin.current }) : undefined;
      submittedPin.current = "";
      const response = await fetch("/api/admin/finance/unlock", { method, ...(body && { body, headers: { "Content-Type": "application/json" } }) });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(typeof error?.error === "string" ? error.error : "unlockFailed");
      }
    },
    networkMode: "always",
    retry: false,
    onSuccess: (_, method) => {
      if (method === "DELETE") {
        setLockedExpiry(expiresAt);
        queryClient.removeQueries({ queryKey: ["admin", "finance"] });
      } else {
        setLockedExpiry(null);
      }
      router.refresh();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pin = new FormData(event.currentTarget).get("pin");
    if (typeof pin !== "string" || !pin || access.isPending) return;
    submittedPin.current = pin;
    event.currentTarget.reset();
    access.mutate("POST");
  }

  const error = `errors.${access.error?.message ?? "unlockFailed"}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
        <nav aria-label={t("title")} className="flex flex-wrap gap-1">
          {sections.map(({ path, label }) => {
            const href = `/${locale}/admin/finance/${path}`;
            const active = pathname === href;
            return <Link key={path} href={href} aria-current={active ? "page" : undefined} className={cn("rounded-sm px-2.5 py-1.5 text-xs font-medium hover:bg-muted", active && "bg-primary/10 text-primary")}>{t(label)}</Link>;
          })}
        </nav>
        {unlocked && <Button type="button" size="xs" variant="outline" disabled={access.isPending} onClick={() => access.mutate("DELETE")}>
          <LockKeyhole className="size-3" aria-hidden="true" /> {t("lock")}
        </Button>}
      </div>
      {access.isError && <p role="alert" className="text-xs text-destructive">{t(t.has(error) ? error : "errors.unlockFailed")}</p>}
      {unlocked ? children : (
        <section className="max-w-sm space-y-2 border p-3">
          <h1 className="text-lg font-semibold">{t("title")}</h1>
          {configured ? <form onSubmit={submit} className="space-y-2">
            <label htmlFor="finance-pin" className="block text-xs font-medium">{t("pin")}</label>
            <Input id="finance-pin" name="pin" type="password" autoComplete="off" maxLength={128} required className="h-9 rounded-sm" />
            <Button type="submit" size="sm" className="rounded-sm" disabled={access.isPending}>{t("unlock")}</Button>
          </form> : <p role="alert" className="text-xs text-destructive">{t("errors.notConfigured")}</p>}
        </section>
      )}
    </div>
  );
}
