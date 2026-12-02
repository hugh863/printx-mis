import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { pagesFor, roleFor } from "./access";
import { DEMO } from "./config";

export async function requireApiUser() {
  if (DEMO && !process.env.GOOGLE_CLIENT_ID) return { email: "demo@printx.net", role: "admin" as const, pages: pagesFor("admin") };
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  const role = roleFor(email);
  if (!email || !role) return null;
  return { email, role, pages: pagesFor(role, email) };
}
