import { ErrorCard, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getVendors, VENDOR_CATEGORIES } from "@/lib/data/vendors";
import VendorsBoard from "@/components/acct/VendorsBoard";

export const dynamic = "force-dynamic";

export default async function Vendors() {
  const user = await requireUser("vendors");
  const { data, error } = await safe(() => getVendors(user.email));
  return (
    <div className="space-y-4">
      <PageHeader title="Vendors" subtitle="Who we buy from, what we pay per MSI / lb, and how current each quote is — click any item to edit" />
      {data ? <VendorsBoard vendors={data.vendors as any} categories={[...VENDOR_CATEGORIES]} today={data.today} /> : <ErrorCard what="vendors" error={error} />}
    </div>
  );
}
