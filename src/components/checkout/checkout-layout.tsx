import type { ComponentProps, ElementType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const checkoutLayout = "mx-auto w-full max-w-[70rem] px-4 py-5 sm:px-6 sm:py-7";
export const checkoutGrid = "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,22rem)] lg:items-start lg:gap-6";
export const checkoutSectionIcon = "grid size-8 shrink-0 place-items-center rounded-[9px] bg-accent text-accent-foreground";
export const checkoutOutlineAction = "gap-2 rounded-[12px] border-neutral-300 bg-white px-3 text-primary tracking-normal hover:bg-neutral-50 hover:text-primary";

export function CheckoutSection({ className, ...props }: ComponentProps<"section">) {
  return <section {...props} className={cn("overflow-hidden rounded-[14px] border border-border/65 bg-card", className)} />;
}

export function CheckoutSectionHeader({ label, action, className }: {
  icon?: ElementType;
  label: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-2 px-3 pb-1.5 sm:px-4", className)}>
      <h2 className="m-0 font-sans text-xs leading-snug font-medium uppercase tracking-[0.04em] text-muted-foreground/70">
        {label}
      </h2>
      {action}
    </div>
  );
}
