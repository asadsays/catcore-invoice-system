import { calculateInvoice } from "@/lib/calculations";
import { NextResponse } from "next/server";
import { ensureSchema, getSql, first } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { financeSchema } from "@/lib/finance";
import {clientNtn} from "@/lib/client-contacts";
import {singleBillingMonth} from "@/lib/billing";
export async function POST(req: Request) {
  try {
    const denied = await requireAuth(req);
    if (denied) return denied;
    const b = await req.json();
    const validDate=(value:unknown)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
    if(!validDate(b.issue_date)||(b.due_date&&!validDate(b.due_date))||!['Draft','Sent'].includes(b.status||'Draft')||String(b.notes||'').length>3000)return NextResponse.json({error:'Check invoice dates, status and notes (maximum 3,000 characters).'},{status:400});
    if (!b.client?.id || !Array.isArray(b.line_items))
      return NextResponse.json(
        { error: "Client and items are required." },
        { status: 400 },
      );
    let calculated;
    try {
      calculated = calculateInvoice(b);
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Invalid amounts" },
        { status: 400 },
      );
    }
    const items = calculated.items;
    if (!items.length || items.some((x) => !x.description || x.quantity <= 0))
      return NextResponse.json(
        { error: "Each item needs a description and positive quantity." },
        { status: 400 },
      );
    const {
      sub: subtotal,
      taxRate,
      tax: taxAmount,
      discount,
      delivery,
      total,
    } = calculated;
    await financeSchema();
    const sql = getSql();
    const out = await sql`WITH selected_client AS (SELECT id FROM clients WHERE id=${b.client.id} AND archived_at IS NULL FOR SHARE), allocated AS (UPDATE finance_invoice_counter SET last_number=GREATEST(last_number,COALESCE((SELECT MAX(legacy_number) FROM invoices),0),COALESCE((SELECT MAX(CASE WHEN invoice_number ~* '^Catcore invoice [0-9]{1,9}$' THEN substring(invoice_number from '[0-9]+$')::integer END) FROM invoices),0))+1 WHERE id=1 AND EXISTS(SELECT 1 FROM selected_client) RETURNING last_number) INSERT INTO invoices(invoice_number,legacy_number,client_id,client_snapshot,issue_date,due_date,status,line_items,subtotal,tax_rate,tax_amount,discount,delivery,total,notes,billing_period) SELECT 'Catcore invoice '||last_number,last_number,${b.client.id},${JSON.stringify({...b.client,ntn:clientNtn(b.client.ntn),additional_emails:undefined,additional_phones:undefined})}::jsonb,${b.issue_date}::date,${b.due_date||null}::date,${b.status||'Draft'},${JSON.stringify(items)}::jsonb,${subtotal},${taxRate},${taxAmount},${discount},${delivery},${total},${b.notes||''},${singleBillingMonth(items)} FROM allocated RETURNING *`;
    if(!out.length)return NextResponse.json({error:"This client is archived or no longer exists. Restore the client before creating an invoice."},{status:409});
    return NextResponse.json(first(out), { status: 201 });
  } catch (e) {
    console.error("[invoices]", e);
    return NextResponse.json(
      { error: "Unable to create invoice. Please try again." },
      { status: 500 },
    );
  }
}

