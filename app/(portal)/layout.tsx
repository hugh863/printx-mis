import Sidebar from "@/components/Sidebar";
import Providers from "@/components/Providers";
import { requireUser } from "@/lib/auth";
import { DEMO, LINKS } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const external = [
    { label: "Machine Schedule", href: LINKS.machineSchedule },
    ...(user.role !== "operator" ? [{ label: "Customer Portal", href: LINKS.customerPortal }] : []),
    ...(LINKS.maintenanceApp ? [{ label: "Maintenance App", href: LINKS.maintenanceApp }] : []),
    ...(LINKS.pressIssuesApp ? [{ label: "HP Issues Log App", href: LINKS.pressIssuesApp }] : []),
    ...(LINKS.qualityApp && user.role !== "operator" ? [{ label: "Quality App", href: LINKS.qualityApp }] : []),
  ];
  return (
    <Providers>
      <Sidebar role={user.role} name={user.name} external={external} demo={DEMO} allowed={user.pages} />
      <main className="lg:pl-60">
        {DEMO && (
          <div className="bg-amber-100 px-6 py-2 text-center text-xs text-amber-800">
            Demo data — connect the Google service account to show live Print X data.
          </div>
        )}
        <div className="mx-auto max-w-[1500px] p-4 sm:p-6">{children}</div>
      </main>
    </Providers>
  );
}
