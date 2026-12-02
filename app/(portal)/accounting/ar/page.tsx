import { requireUser } from "@/lib/auth";
import { Ledger } from "../ledger";

export default async function AR() {
  await requireUser("ar");
  return <Ledger kind="ar" />;
}
