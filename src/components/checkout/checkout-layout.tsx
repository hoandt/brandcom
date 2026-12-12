import type { ComponentProps, ElementType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const checkoutLayout = "mx-auto w-full max-w-[70rem] px-4 py-5 sm:px-6 sm:py-7";
export const checkoutGrid = "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,22rem)] lg:items-start lg:gap-6";
export const checkoutSectionIcon = "grid size-8 shrink-0 place-items-center rounded-[9px] bg-accent text-accent-foreground";
export const checkoutOutlineAction = "gap-2 rounded-[12px] border-neutral-300 bg-white px-3 text-primary tracking-normal hover:bg-neutral-50 hover:text-primary";

export function CheckoutSection({ className, ...props }: ComponentProps<"section">) {
  return <section {...props} className={cn("overflow-hidden rounded-[14px] border border-border/80 bg-card", className)} />;
}

export function CheckoutSectionHeader({ icon: Icon, label, action }: {
  icon: ElementType;
  label: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={checkoutSectionIcon}><Icon className="size-4" aria-hidden="true" /></span>
        <h2 className="m-0 font-sans text-[15px] leading-snug font-semibold tracking-normal text-foreground">{label}</h2>
      </div>
      {action}
    </div>
  );
}
