import { requireUser } from "@/lib/auth";
import MaintFrame from "@/components/MaintFrame";

// Spare parts inventory from the Machine Maintenance app (same data and backend as Dies & Tooling).
export default async function SpareParts() {
  await requireUser("spare-parts");
  return <MaintFrame view="tooling" defaultHash="parts" />;
}
