import { notFound } from "next/navigation";
import { getSql } from "@/lib/db";
import { getBanks, paymentSchema } from "@/lib/payments";
import OnlineInvoice from "@/components/online-invoice";
import {financeSchema} from "@/lib/finance";
import {publicClient} from "@/lib/client-contacts";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Invoice | Catcore Solutions",
  robots: { index: false, follow: false },
};
export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) notFound();
  await financeSchema();
  await paymentSchema();
  const rows =
    await getSql()`SELECT i.invoice_number,i.client_snapshot,i.issue_date,i.due_date,i.line_items,i.subtotal,i.discount,i.tax_rate,i.tax_amount,i.delivery,i.total,i.notes,i.revision_discount,i.issued_revision,i.revised_at FROM invoices i JOIN invoice_public_links l ON i.id=l.invoice_id WHERE l.short_token=${token} AND i.status<>'Cancelled'`;
  if (!rows.length) notFound();
  const invoice = JSON.parse(JSON.stringify(rows[0]));
  invoice.client_snapshot=publicClient(invoice.client_snapshot);
  const banks = await getBanks();
  return <OnlineInvoice invoice={invoice} banks={banks} />;
}

