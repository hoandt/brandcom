import { signIn } from "@/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { AuthError } from "next-auth"
import { redirect } from "next/navigation"

function adminReturnPath(value: unknown, locale: string) {
  const fallback = `/${locale}/admin`
  if (typeof value !== "string") return fallback

  try {
    const destination = new URL(value, "https://admin.local")
    if (!destination.pathname.startsWith(`${fallback}/`)) return fallback
    if (destination.pathname.startsWith(`${fallback}/login`)) return fallback

    return `${destination.pathname}${destination.search}`
  } catch {
    return fallback
  }
}

export default async function LoginPage(props: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>
  params: Promise<{ locale: string }>
}) {
  const searchParams = await props.searchParams;
  const { locale } = await props.params;
  const redirectTo = adminReturnPath(searchParams.callbackUrl, locale)

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">Login</CardTitle>
          <CardDescription>
            Enter your email below to login to your account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {searchParams.error === "CredentialsSignin" && (
            <div className="bg-destructive/15 text-destructive text-xs p-3 rounded-md mb-4 text-center border border-destructive/20 font-medium">
              Invalid email or password
            </div>
          )}
          <form
            action={async (formData) => {
              "use server"
              formData.set("redirectTo", redirectTo)
              try {
                await signIn("admin-credentials", formData)
              } catch (err) {
                if (err instanceof AuthError) {
                  const error = err.type === "CredentialsSignin" ? err.type : "Default"
                  const query = new URLSearchParams({ error, callbackUrl: redirectTo })
                  redirect(`/${locale}/admin/login?${query}`)
                }
                throw err
              }
            }}
            className="grid gap-4"
          >
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder="m@example.com"
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" name="password" type="password" required />
            </div>
            <Button type="submit" className="w-full">
              Login
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
