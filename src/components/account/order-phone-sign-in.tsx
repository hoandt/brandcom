"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ZaloLoginDialog } from "@/components/auth/zalo-login-dialog";
import { Button } from "@/components/ui/button";

export function OrderPhoneSignIn({ hasZaloWebLogin }: { hasZaloWebLogin: boolean }) {
  const t = useTranslations("Account");
  const login = useTranslations("Login");
  const locale = useLocale();
  const [open, setOpen] = useState(true);

  function signInWithZaloWeb() {
    const { pathname, search, hash } = window.location;
    const params = new URLSearchParams({ locale, redirectTo: pathname + search + hash });
    window.location.assign(`/api/auth/zalo/start?${params}`);
  }

  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-sm border bg-card px-4 py-6 text-center">
      <p className="text-sm text-muted-foreground">{t("ordersSignInRequired")}</p>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        {login("continueWithZaloOtp")}
      </Button>
      <ZaloLoginDialog
        open={open}
        onOpenChange={setOpen}
        onSuccess={() => window.location.reload()}
        onZaloWebSignIn={hasZaloWebLogin ? signInWithZaloWeb : undefined}
      />
    </div>
  );
}
