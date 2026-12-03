import { requireUser } from "@/lib/auth";
import MaintFrame from "@/components/MaintFrame";

// Dies, die orders and spare parts from the Machine Maintenance app (same data and backend).
export default async function Dies() {
  await requireUser("dies");
  return <MaintFrame view="tooling" defaultHash="dies" />;
}
