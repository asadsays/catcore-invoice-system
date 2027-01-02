import { invoiceLink } from "@/lib/invoice-link";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSql } from "@/lib/db";
import { paymentSchema } from "@/lib/payments";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id))
    return NextResponse.json({ error: "Invalid invoice" }, { status: 400 });
  await paymentSchema();
  const sql = getSql();
  const rows = await sql`SELECT id,status FROM invoices WHERE id=${id}`;
  if (!rows.length)
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  if(rows[0].status==="Cancelled")return NextResponse.json({error:"Cancelled invoices cannot be shared for payment."},{status:409});
  const url=await invoiceLink(id);
  return NextResponse.json({path:new URL(url).pathname,url},{headers:{"Cache-Control":"private, no-store"}});
}
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id))
    return NextResponse.json({ error: "Invalid invoice" }, { status: 400 });
  await paymentSchema();
  await getSql()`DELETE FROM invoice_public_links WHERE invoice_id=${id}`;
  return NextResponse.json({ revoked: true });
}

