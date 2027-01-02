import { NextResponse } from "next/server";
import { ensureSchema, getSql, first } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { financeSchema } from "@/lib/finance";
import {calculateInvoice} from "@/lib/calculations";
import {singleBillingMonth,validDate} from "@/lib/billing";
import {clientNtn} from "@/lib/client-contacts";
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
 const denied=await requireAuth(req);if(denied)return denied;
 try{await financeSchema();const {id}=await params;if(!/^\d{1,15}$/.test(id))return NextResponse.json({error:"Invalid invoice."},{status:400});
 const sql=getSql(),[invoice,receipts]=await Promise.all([sql`SELECT id,total,paid_amount,status FROM invoices WHERE id=${id}`,sql`SELECT id,amount,received_on::text received_on,method,reference FROM finance_receipts WHERE invoice_id=${id} ORDER BY received_on DESC,id DESC`]);
 if(!invoice.length)return NextResponse.json({error:"Invoice not found."},{status:404});
 return NextResponse.json({invoice:invoice[0],receipts});
 }catch(e){console.error("[invoice receipt history]",e);return NextResponse.json({error:"Unable to load payment history."},{status:500});}
}
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const denied = await requireAuth(req);
    if (denied) return denied;
    const { id } = await params;
    const b = await req.json();
    if(!/^\d{1,15}$/.test(id))return NextResponse.json({error:"Invalid invoice."},{status:400});
    if(b.edit_draft===true||b.edit_opening===true){
      const opening=b.edit_opening===true;
      if(opening&&b.confirm_unissued!==true)return NextResponse.json({error:"Confirm this opening invoice has not already been issued or shared with the client. Otherwise create a corrected replacement."},{status:400});
      if(typeof b.expected_edit_version!=="string"||!b.expected_edit_version||b.expected_edit_version.length>100)return NextResponse.json({error:"Refresh the invoices before editing."},{status:409});
      if(!b.client?.id||!validDate(b.issue_date)||(b.due_date&&!validDate(b.due_date))||String(b.notes||"").length>3000||b.status!=="Draft")return NextResponse.json({error:"Check the draft dates and details."},{status:400});
      let c:ReturnType<typeof calculateInvoice>;
      try{c=calculateInvoice(b);if(!c.items.length||c.items.some(i=>!i.description||i.quantity<=0))throw Error("Complete all invoice lines.");}
      catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Invalid invoice amounts."},{status:400});}
      await financeSchema();const sql=getSql(),period=singleBillingMonth(c.items);
      // Retain the assigned number, original archived PDF and immutable revision snapshots.
      // Percentage commission rules follow the revised unpaid draft; fixed rules are unchanged.
      const snapshot=JSON.stringify({...b.client,ntn:clientNtn(b.client.ntn),additional_emails:undefined,additional_phones:undefined,archived_at:undefined});
      const reason=opening?"Opening invoice corrected; owner confirmed it was not issued or shared.":"Unsent draft edited.";
      const updated=await sql`WITH eligible AS MATERIALIZED (
        SELECT i.* FROM invoices i WHERE i.id=${id} AND i.client_id=${b.client.id} AND i.updated_at::text=${b.expected_edit_version}
        AND i.paid_amount=0 AND i.issued_revision=0 AND COALESCE(i.email_status,'')=''
        AND ((${opening}::boolean AND i.status='Imported' AND i.source_key IS NOT NULL AND i.issue_date=DATE '2026-12-31' AND i.issue_date=${b.issue_date}::date)
         OR (NOT ${opening}::boolean AND i.status='Draft' AND i.source_key IS NULL AND NOT EXISTS(SELECT 1 FROM finance_original_pdfs p WHERE p.invoice_id=i.id)))
        AND NOT EXISTS(SELECT 1 FROM finance_receipts r WHERE r.invoice_id=i.id)
        AND EXISTS(SELECT 1 FROM clients c2 WHERE c2.id=i.client_id AND c2.archived_at IS NULL)
        AND (i.recurring_key IS NULL OR ${period}::text IS NULL OR i.billing_period=${period}::text)
        AND NOT EXISTS(SELECT 1 FROM finance_commissions fc WHERE fc.invoice_id=i.id AND (fc.paid>0 OR (fc.kind='Percent' AND ROUND(${c.total}::numeric*fc.rate/100,2)<=0)))
        FOR UPDATE
      ), revised AS (
        UPDATE invoices i SET client_snapshot=${snapshot}::jsonb,issue_date=${b.issue_date}::date,due_date=${b.due_date||null}::date,
        line_items=${JSON.stringify(c.items)}::jsonb,subtotal=${c.sub},tax_rate=${c.taxRate},tax_amount=${c.tax},discount=${c.discount},delivery=${c.delivery},total=${c.total},notes=${b.notes||""},
        billing_period=COALESCE(${period},i.billing_period),updated_at=NOW()
        FROM eligible e WHERE i.id=e.id RETURNING i.*
      ), audit AS (
        INSERT INTO finance_invoice_revisions(invoice_id,previous_snapshot,revised_snapshot,reason)
        SELECT r.id,to_jsonb(e),to_jsonb(r),${reason} FROM eligible e JOIN revised r ON r.id=e.id RETURNING id
      ), commissions AS (
        UPDATE finance_commissions fc SET amount=ROUND(r.total*fc.rate/100,2)
        FROM revised r WHERE fc.invoice_id=r.id AND fc.kind='Percent' AND fc.paid=0 RETURNING fc.id
      ) SELECT r.* FROM revised r JOIN audit a ON true`;
      return updated.length?NextResponse.json(updated[0]):NextResponse.json({error:"This invoice changed or can no longer be edited safely. Refresh and check its issue/payment status. Issued invoices need a corrected replacement."},{status:409});
    }
    const allowed = ["Draft", "Sent", "Overdue", "Cancelled", "Imported", "Review"];
    if (!allowed.includes(b.status))
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    await financeSchema();
    if(b.approve_review===true){
      const checked=await getSql()`UPDATE invoices SET status='Imported',updated_at=NOW() WHERE id=${id} AND status='Review' AND paid_amount=0 RETURNING *`;
      return checked.length?NextResponse.json(checked[0]):NextResponse.json({error:"This invoice is no longer awaiting review."},{status:409});
    }
    const r =
      await getSql()`UPDATE invoices SET status=${b.status},updated_at=NOW() WHERE id=${id} AND paid_amount=0 AND (${b.status}<>'Draft' OR status='Draft') AND (status<>'Review' OR ${b.status}='Cancelled' OR ${b.status}='Review') RETURNING *`;
    const row = first(r);
    return row
      ? NextResponse.json(row)
      : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    console.error("[invoice status]", e);
    return NextResponse.json(
      { error: "Unable to update invoice" },
      { status: 500 },
    );
  }
}

