import {NextResponse} from "next/server";
import {requireAuth} from "@/lib/auth";
import {getSql} from "@/lib/db";
import {financeSchema,id,string} from "@/lib/finance";
import {invoiceCents} from "@/lib/invoice-revision";
export const dynamic="force-dynamic";
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
 const denied=await requireAuth(req);if(denied)return denied;
 try{await financeSchema();const invoice=id((await params).id),sql=getSql();
 const history=await sql`SELECT id,created_at,reason,previous_snapshot->>'total' previous_total,revised_snapshot->>'total' revised_total,COALESCE((revised_snapshot->>'issued_revision')::integer,0) issued_revision,COALESCE((revised_snapshot->>'revision_discount')::numeric,0) revision_discount,previous_snapshot->>'email_status' previous_email_status FROM finance_invoice_revisions WHERE invoice_id=${invoice} ORDER BY id DESC`;
 return NextResponse.json({history},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){console.error("[invoice history]",e);return fail("Unable to load revision history.",500);}
}
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){
 const denied=await requireAuth(req);if(denied)return denied;
 try{
  const invoice=id((await params).id),b=await req.json(),version=string(b.expected_edit_version,100),reason=string(b.reason,500);
  if(b.confirm!==true)return fail("Confirm the one-time discount and revision.");
  const cents=invoiceCents(b.final_total);if(cents<=0)return fail("New payable must be greater than zero.");
  const target=cents/100;
  await financeSchema();const sql=getSql();
  // Lock the invoice and its existing commission rows. The current total, payment state and
  // exact edit version must still match. All writes, including the history, are atomic.
  const rows=await sql`WITH locked_invoice AS MATERIALIZED (
   SELECT i.* FROM invoices i WHERE i.id=${invoice} AND i.updated_at::text=${version}
    AND i.paid_amount=0 AND i.total>${target} AND i.tax_rate=0 AND i.tax_amount=0
    AND (i.status IN ('Sent','Overdue') OR (i.status='Imported' AND LOWER(COALESCE(i.email_status,'')) IN ('sent','delivered','opened','clicked','revision pending')))
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(i.line_items) item WHERE COALESCE(item->>'card_tax_rate','0')::numeric>0 OR COALESCE(item->>'card_tax_amount','0')::numeric>0)
    AND NOT EXISTS(SELECT 1 FROM finance_receipts r WHERE r.invoice_id=i.id)
    AND EXISTS(SELECT 1 FROM clients c WHERE c.id=i.client_id AND c.archived_at IS NULL)
    FOR UPDATE
  ), locked_commissions AS MATERIALIZED (
   SELECT fc.* FROM finance_commissions fc JOIN locked_invoice i ON fc.invoice_id=i.id FOR UPDATE OF fc
  ), eligible AS MATERIALIZED (
    SELECT i.* FROM locked_invoice i WHERE NOT EXISTS(SELECT 1 FROM locked_commissions fc WHERE fc.paid>0 OR (fc.kind='Percent' AND ROUND(${target}::numeric*fc.rate/100,2)<=0))
  ), revised AS (
   UPDATE invoices i SET revision_discount=i.revision_discount+i.total-${target}::numeric,
     total=${target},issued_revision=i.issued_revision+1,revised_at=NOW(),email_status='Revision pending',updated_at=NOW()
   FROM eligible e WHERE i.id=e.id RETURNING i.*
  ), audit AS (
   INSERT INTO finance_invoice_revisions(invoice_id,previous_snapshot,revised_snapshot,reason)
   SELECT r.id,to_jsonb(e),to_jsonb(r),${reason} FROM eligible e JOIN revised r ON r.id=e.id RETURNING id
  ), commissions AS (
   UPDATE finance_commissions fc SET amount=ROUND(r.total*fc.rate/100,2)
   FROM revised r WHERE fc.invoice_id=r.id AND fc.kind='Percent' AND fc.paid=0 RETURNING fc.id
  ) SELECT r.id,r.invoice_number,r.total,r.issued_revision,r.revision_discount FROM revised r JOIN audit a ON true`;
  if(!rows.length)return fail("This invoice has changed or is not eligible. Reload it and verify the current amount. Only issued, unpaid, zero-tax invoices with no paid commission can be revised this way.",409);
  return NextResponse.json({invoice:rows[0]});
 }catch(e){console.error("[apply invoice discount]",e);return fail(e instanceof Error&&/^(Enter|Required|Amount|Select)/.test(e.message)?e.message:"Unable to save revision. No change was confirmed.",400);}
}
