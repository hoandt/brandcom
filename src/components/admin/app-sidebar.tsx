"use client"

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar"
import { Package, LayoutDashboard, ShoppingCart, Users, Tag, Settings, FileText, LogOut, ChevronUp, Warehouse, FolderTree, MessageSquareText, Truck, Component, Palette, ExternalLink, Film, Webhook, Link2, Landmark } from "lucide-react"
import { signOutAndClearCart } from "@/lib/auth/client-sign-out"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { useLocale, useTranslations } from "next-intl"

const items = [
  {
    title: "Dashboard",
    url: "/admin",
    icon: LayoutDashboard,
  },
  {
    title: "Products",
    url: "/admin/products",
    icon: Package,
  },
  {
    title: "",
    url: "/admin/categories",
    icon: FolderTree,
  },
  {
    title: "Orders",
    url: "/admin/orders",
    icon: ShoppingCart,
  },
  {
    title: "",
    url: "/admin/finance",
    icon: Landmark,
  },
  {
    title: "Pages",
    url: "/admin/pages",
    icon: FileText,
  },
  {
    title: "Reels",
    url: "/admin/reels",
    icon: Film,
  },
  {
    title: "Customers",
    url: "/admin/customers",
    icon: Users,
  },
  {
    title: "Discounts",
    url: "/admin/discounts",
    icon: Tag,
  },
  {
    title: "Reviews",
    url: "/admin/reviews",
    icon: MessageSquareText,
  },
  {
    title: "Carriers",
    url: "/admin/carriers",
    icon: Truck,
  },
  {
    title: "Warehouses",
    url: "/admin/warehouses",
    icon: Warehouse,
  },
  {
    title: "Settings",
    url: "/admin/settings",
    icon: Settings,
  },
  {
    title: "Webhooks",
    url: "/admin/webhooks",
    icon: Webhook,
  },
  {
    title: "Integrations",
    url: "/admin/integrations",
    icon: Link2,
  },
  {
    title: "Components",
    url: "/admin/components",
    icon: Component,
  },
  {
    title: "Theme Settings",
    url: "/admin/components/theme-settings",
    icon: Palette,
  },
]

export function AppSidebar({ user }: { user?: { name?: string | null; email?: string | null; image?: string | null } }) {
  const locale = useLocale();
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const categoryT = useTranslations("AdminCategories");
  const financeT = useTranslations("AdminFinance");
  const { data } = useQuery<{ settings: { storeName: string } }>({
    queryKey: ["store-settings"],
    queryFn: async () => {
      const response = await fetch("/api/settings");
      if (!response.ok) throw new Error("Failed to load store settings");
      return response.json();
    },
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const storeName = data?.settings.storeName || "Store";
  const activeItem = items.findLast(({ url }) => {
    const href = `/${locale}${url}`;
    if (url === "/admin/integrations" && pathname === `/${locale}/admin/pancake-products`) return true;
    return pathname === href || (url !== "/admin" && pathname.startsWith(`${href}/`));
  });

  return (
    <Sidebar className="border-border">
      <SidebarContent>
        <SidebarGroup>
          <div className="mb-2 flex min-h-10 items-center justify-between gap-2 border-b px-2 pb-2">
            <SidebarGroupLabel className="h-auto min-w-0 px-0 text-xs font-semibold text-foreground"><span className="truncate">{storeName} Admin</span></SidebarGroupLabel>
            <Link href={`/${locale}`} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1 text-xs text-primary hover:underline">
              Storefront <ExternalLink className="size-3" aria-hidden="true" />
            </Link>
          </div>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {items.map((item) => {
                const active = activeItem === item;
                return (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton
                      isActive={active}
                      render={<Link href={`/${locale}${item.url}`} aria-current={active ? "page" : undefined} onClick={() => setOpenMobile(false)} />}
                      className="h-9 gap-2.5 rounded-md px-2.5 text-[0.8125rem]"
                    >
                      <item.icon aria-hidden="true" />
                      <span>{item.url === "/admin/categories" ? categoryT("title") : item.url === "/admin/finance" ? financeT("title") : item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-border p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <SidebarMenuButton render={<DropdownMenuTrigger />} className="h-11 w-full cursor-pointer justify-start gap-2 rounded-md px-2">
                  <Avatar className="h-7 w-7 rounded-md border border-border">
                    <AvatarImage src={user?.image || ""} alt={user?.name || "Admin"} />
                    <AvatarFallback className="rounded-md bg-primary text-primary-foreground text-[10px] font-semibold uppercase">
                      {user?.name?.[0] || user?.email?.[0] || "A"}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col items-start text-left flex-1 overflow-hidden">
                    <span className="text-[11px] font-bold leading-none truncate w-full">
                      {user?.name || `${storeName} Admin`}
                    </span>
                    <span className="mt-0.5 w-full truncate text-[11px] text-muted-foreground">
                      {user?.email || "admin@store.com"}
                    </span>
                  </div>
                  <ChevronUp className="h-3 w-3 text-muted-foreground ml-auto" />
                </SidebarMenuButton>
              <DropdownMenuContent
                side="top"
                className="w-(--anchor-width) rounded-md"
              >
                <DropdownMenuItem
                  onClick={() => void signOutAndClearCart({ callbackUrl: `/${locale}` })}
                  variant="destructive"
                  className="cursor-pointer text-xs"
                >
                  <LogOut className="mr-2 h-3.5 w-3.5" />
                  <span>Log Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
