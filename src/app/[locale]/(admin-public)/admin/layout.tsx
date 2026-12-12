import "../../admin/admin.css";

export default function PublicAdminLayout({ children }: { children: React.ReactNode }) {
  return <div data-admin-ui>{children}</div>;
}
