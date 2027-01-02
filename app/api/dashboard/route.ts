import { NextResponse } from "next/server";
import { ensureSchema,getSql,first } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { financeSchema,pkDate } from "@/lib/finance";
export const dynamic="force-dynamic";
export async function GET(request: Request){
 try{
  const denied=await requireAuth(request); if(denied)return denied;
  await financeSchema();const sql=getSql(),period=pkDate().slice(0,7);
  const [clients,services,invoices,metrics,series]=await Promise.all([
   sql`SELECT * FROM clients ORDER BY company_name`,
   sql`SELECT * FROM services ORDER BY name`,
   sql`SELECT i.*,i.updated_at::text edit_version,EXISTS(SELECT 1 FROM finance_original_pdfs p WHERE p.invoice_id=i.id) has_original_pdf,
   (SELECT COUNT(*)::int FROM finance_invoice_revisions v WHERE v.invoice_id=i.id) revision_count,
   (i.paid_amount=0 AND i.issued_revision=0 AND COALESCE(i.email_status,'')='' AND
      ((i.status='Draft' AND i.source_key IS NULL AND NOT EXISTS(SELECT 1 FROM finance_original_pdfs p WHERE p.invoice_id=i.id)) OR
       (i.status='Imported' AND i.source_key IS NOT NULL AND i.issue_date=DATE '2026-12-31')) AND
      NOT EXISTS(SELECT 1 FROM finance_receipts r WHERE r.invoice_id=i.id) AND
      NOT EXISTS(SELECT 1 FROM finance_commissions fc WHERE fc.invoice_id=i.id AND fc.paid>0) AND
      EXISTS(SELECT 1 FROM clients c WHERE c.id=i.client_id AND c.archived_at IS NULL)) can_edit
,(i.paid_amount=0 AND i.total>0 AND i.tax_rate=0 AND i.tax_amount=0
      AND (i.status IN ('Sent','Overdue') OR (i.status='Imported' AND LOWER(COALESCE(i.email_status,'')) IN ('sent','delivered','opened','clicked','revision pending')))
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(i.line_items) item WHERE COALESCE(item->>'card_tax_rate','0')::numeric>0 OR COALESCE(item->>'card_tax_amount','0')::numeric>0)
      AND NOT EXISTS(SELECT 1 FROM finance_receipts r WHERE r.invoice_id=i.id)
      AND NOT EXISTS(SELECT 1 FROM finance_commissions fc WHERE fc.invoice_id=i.id AND fc.paid>0)
      AND EXISTS(SELECT 1 FROM clients c WHERE c.id=i.client_id AND c.archived_at IS NULL)) can_revise_discount
   FROM invoices i ORDER BY i.issue_date DESC,i.id DESC LIMIT 1000`,
   sql`SELECT
   COALESCE(SUM(total) FILTER(WHERE to_char(issue_date,'YYYY-MM')=${period} AND status NOT IN ('Draft','Cancelled','Review')),0) month_revenue,
   COALESCE(SUM(total-paid_amount) FILTER(WHERE issue_date>=DATE '2026-12-31' AND status IN ('Sent','Overdue','Partially Paid','Imported')),0) outstanding,
   (SELECT COALESCE(SUM(amount),0) FROM finance_receipts WHERE to_char(received_on,'YYYY-MM')=${period}) month_paid,
   COUNT(*) FILTER(WHERE issue_date>=DATE '2026-12-31') invoice_count FROM invoices`,
   sql`SELECT GREATEST(last_number,COALESCE((SELECT MAX(legacy_number) FROM invoices),0),COALESCE((SELECT MAX(CASE WHEN invoice_number ~* '^Catcore invoice [0-9]{1,9}$' THEN substring(invoice_number from '[0-9]+$')::integer END) FROM invoices),0))+1 next_number FROM finance_invoice_counter WHERE id=1`
  ]);
  return NextResponse.json({clients,services,invoices,metrics:first(metrics),next_invoice_number:Number(series[0]?.next_number||0),database:"connected"});
 }catch(error){console.error("[dashboard]",error);return NextResponse.json({error:error instanceof Error?error.message:"Unable to load dashboard"},{status:500});}
}

