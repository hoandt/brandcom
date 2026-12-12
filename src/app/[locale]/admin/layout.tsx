import { AppSidebar } from "@/components/admin/app-sidebar"
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { requireAdminPage } from "@/lib/admin-authorization"
import "./admin.css"

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  const user = await requireAdminPage(locale);

  return (
    <SidebarProvider data-admin-ui className="bg-background text-foreground" style={{ "--sidebar-width": "14rem" } as React.CSSProperties}>
      <AppSidebar user={user} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center border-b bg-card px-3 sm:px-5">
          <SidebarTrigger className="size-8 rounded-md" />
        </header>
        <div className="min-w-0 flex-1 p-3 sm:p-5">
          {children}
        </div>
      </main>
    </SidebarProvider>
  )
}
