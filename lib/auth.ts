import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { ALLOWED_DOMAIN, pagesFor, type PageKey, type Role } from "./access";
import { resolveAccess, touchUser } from "./users";
import { DEMO } from "./config";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "missing",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "missing",
      authorization: { params: { hd: ALLOWED_DOMAIN, prompt: "select_account" } },
    }),
  ],
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    async signIn({ profile, user }) {
      const email = (profile as any)?.email || user?.email;
      const hd = (profile as any)?.hd;
      if (!email || hd !== ALLOWED_DOMAIN) return false;
      const ok = !!(await resolveAccess(email));
      if (ok) await touchUser(email, (profile as any)?.name || user?.name || "");
      return ok;
    },
    async jwt({ token }) {
      token.role = (await resolveAccess(token.email))?.role || null;
      return token;
    },
    async session({ session, token }) {
      (session as any).role = token.role;
      return session;
    },
  },
};

export type PortalUser = { email: string; name: string; role: Role; pages: PageKey[] };

/** Server-side guard: returns the user or redirects. */
export async function requireUser(page?: PageKey): Promise<PortalUser> {
  // Local preview without Google credentials: act as admin.
  if (DEMO && !process.env.GOOGLE_CLIENT_ID) {
    return { email: "demo@printx.net", name: "Demo (admin)", role: "admin", pages: pagesFor("admin") };
  }
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  const access = await resolveAccess(email);
  if (!email || !access) redirect("/login");
  const { role, pages } = access;
  if (page && !pages.includes(page)) redirect("/?denied=" + page);
  return { email, name: session?.user?.name || email, role, pages };
}
