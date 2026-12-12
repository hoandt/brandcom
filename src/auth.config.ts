import type { NextAuthConfig } from "next-auth";
import { getAdminApiDenial, isAdminApiPath, isAdminEmail } from "@/lib/admin-access";

export const authConfig = {
  pages: {
    signIn: "/admin/login",
  },
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const pathname = nextUrl.pathname;
      if (isAdminApiPath(pathname)) return getAdminApiDenial(auth?.user) ?? true;

      const localeMatch = pathname.match(/^\/(en|vi|th)(?=\/|$)/);
      const localePrefix = localeMatch ? localeMatch[0] : "";
      const localPath = pathname.slice(localePrefix.length);
      const adminPath = `${localePrefix || "/vi"}/admin`;

      const isAdminRoute = /^\/admin(?:\/|$)/.test(localPath);
      const isAdminAuthPage = /^\/admin\/login\/?$/.test(localPath);
      const isUnauthorizedPage = /^\/admin\/unauthorized\/?$/.test(localPath);
      const isStoreAuthPage = /^\/(en|vi|th)?\/?(login|register)/.test(pathname);

      if (isUnauthorizedPage) {
        return true;
      }

      if (isAdminAuthPage) {
        if (isLoggedIn) {
          if (isAdminEmail(auth?.user?.email)) {
            return Response.redirect(new URL(adminPath, nextUrl));
          } else {
            return Response.redirect(new URL(`${adminPath}/unauthorized`, nextUrl));
          }
        }
        return true;
      }

      if (isStoreAuthPage) {
        if (isLoggedIn) {
          return Response.redirect(new URL(`${localePrefix || '/en'}/account`, nextUrl));
        }
        return true;
      }

      if (isAdminRoute) {
        if (!isLoggedIn) {
          const login = new URL(`${adminPath}/login`, nextUrl);
          login.searchParams.set("callbackUrl", pathname + nextUrl.search);
          return Response.redirect(login);
        }
        if (!isAdminEmail(auth?.user?.email)) {
          return Response.redirect(new URL(`${adminPath}/unauthorized`, nextUrl));
        }
      }

      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
      }
      return token;
    },
    session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string;
      }
      return session;
    }
  },
  providers: [], // Add providers in auth.ts as they are not edge-compatible
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24 * 365,
    updateAge: 60 * 60 * 24,
  },
  jwt: {
    maxAge: 60 * 60 * 24 * 365,
  },
} satisfies NextAuthConfig;
