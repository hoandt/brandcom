"use client";

import { Globe } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

export const storefrontLanguages = [
  { code: "vi", name: "Tiếng Việt" },
  { code: "en", name: "English" },
  { code: "th", name: "ไทย" },
] as const;

type StorefrontLanguage = (typeof storefrontLanguages)[number]["code"];

export function useStorefrontLanguage() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  function switchLanguage(language: StorefrontLanguage) {
    if (language === locale) return;
    const path = pathname.replace(/^\/(?:vi|en|th)(?=\/|$)/, "");
    router.push(`/${language}${path}${window.location.search}${window.location.hash}`);
  }

  return { locale, switchLanguage };
}

export function LanguageSwitcher({ compact, className, onNavigate }: {
  compact?: boolean;
  className?: string;
  onNavigate?: () => void;
}) {
  const t = useTranslations("Navbar");
  const { locale, switchLanguage } = useStorefrontLanguage();

  return (
    <div
      role="group"
      aria-label={t("languageAction")}
      className={cn(
        "inline-flex flex-wrap items-center justify-center gap-1 rounded-full border border-border/75 bg-background p-1",
        className,
      )}
    >
      <Globe className="ml-2 mr-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      {storefrontLanguages.map(({ code, name }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-label={name}
          aria-pressed={locale === code}
          onClick={() => {
            if (code === locale) return;
            switchLanguage(code);
            onNavigate?.();
          }}
          className={cn(
            "min-h-8 rounded-full px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
            locale === code
              ? "bg-primary/[0.08] font-semibold text-primary"
              : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
          )}
        >
          {compact ? code.toUpperCase() : name}
        </button>
      ))}
    </div>
  );
}
