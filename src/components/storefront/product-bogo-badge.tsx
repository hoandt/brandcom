import { Gift } from "lucide-react";

export function ProductBogoBadge({ label }: { label: string }) {
  return (
    <span data-bogo-badge className="pointer-events-none absolute top-2 left-2 z-10 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-full bg-primary px-2 py-1 font-sans text-[10px] leading-tight font-semibold text-primary-foreground sm:top-3 sm:left-3 sm:max-w-[calc(100%-1.5rem)] sm:text-xs">
      <Gift className="size-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
