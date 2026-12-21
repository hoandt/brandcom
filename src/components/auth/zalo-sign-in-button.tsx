import Image from "next/image"
import type { ComponentProps } from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function ZaloSignInButton({
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant">) {
  return (
    <Button
      {...props}
      className={cn(
        "h-auto min-h-12 w-full gap-3 rounded-lg bg-[#0068ff] px-4 py-2.5 text-base font-semibold tracking-normal text-white shadow-sm hover:bg-[#0057d6] focus-visible:ring-[#0068ff]/45",
        className,
      )}
    >
      <Image src="/zalo-sign-in.png" alt="" width={30} height={30} className="shrink-0" unoptimized />
      <span>{children}</span>
    </Button>
  )
}
