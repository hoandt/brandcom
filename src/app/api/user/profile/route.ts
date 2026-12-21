import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { zaloOAuthProviderId } from "@/lib/auth/zalo-oauth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        name: true,
        email: true,
        phone: true,
        password: true,
        accounts: { where: { provider: zaloOAuthProviderId }, select: { id: true }, take: 1 },
      }
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const hasZaloAccount = user.accounts.length > 0;
    return NextResponse.json({
      user: {
        name: user.name,
        email: user.email,
        phone: user.phone,
        password: user.password ? "exists" : null,
        canVerifyZaloPhone: !user.phone && hasZaloAccount,
        canChangeZaloPhone: Boolean(user.phone) && hasZaloAccount,
      }
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Error fetching profile:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
