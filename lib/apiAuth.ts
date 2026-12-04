import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { pagesFor } from "./access";
import { DEMO } from "./config";
import { resolveAccess } from "./users";

export async function requireApiUser() {
  if (DEMO && !process.env.GOOGLE_CLIENT_ID) return { email: "demo@printx.net", role: "admin" as const, pages: pagesFor("admin") };
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  const access = await resolveAccess(email);
  if (!email || !access) return null;
  return { email, role: access.role, pages: access.pages };
}
