import { requireUser } from "@/lib/auth";
import MaintFrame from "@/components/MaintFrame";

// The Print X Machine Maintenance app (PM, issues, part orders, cases, machine docs). Its page and
// Apps Script backend run inside the MIS — see gas/ and lib/gas/. Dies & Spare Parts live on /dies.
export default async function Maintenance() {
  await requireUser("maintenance");
  return <MaintFrame view="maint" defaultHash="" />;
}
