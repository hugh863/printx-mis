import { requireUser } from "@/lib/auth";
import { Ledger } from "../ledger";

export default async function AP() {
  await requireUser("ap");
  return <Ledger kind="ap" />;
}
