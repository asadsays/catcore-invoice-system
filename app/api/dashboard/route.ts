import { NextResponse } from "next/server";
import { ensureSchema,getSql,first } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { financeSchema } from "@/lib/finance";
export const dynamic="force-dynamic";
export async function GET(request: Request){
 try{
  const denied=await requireAuth(request); if(denied)return denied;
  const sql=getSql();
  const [clients,services,invoices,metrics]=await Promise.all([
   sql`SELECT * FROM clients ORDER BY company_name`,
   sql`SELECT * FROM services ORDER BY name`,
   sql`SELECT * FROM invoices ORDER BY issue_date DESC,id DESC LIMIT 1000`,
   sql`SELECT COALESCE(SUM(total) FILTER(WHERE date_trunc('month',issue_date)=date_trunc('month',CURRENT_DATE) AND status NOT IN ('Draft','Cancelled','Review')),0) month_revenue,
   COALESCE(SUM(total-COALESCE((to_jsonb(invoices)->>'paid_amount')::numeric,0)) FILTER(WHERE status IN ('Sent','Overdue','Partially Paid')),0) outstanding,
   COALESCE(SUM(COALESCE((to_jsonb(invoices)->>'paid_amount')::numeric,CASE WHEN status='Paid' THEN total ELSE 0 END)) FILTER(WHERE date_trunc('month',issue_date)=date_trunc('month',CURRENT_DATE)),0) month_paid,
   COUNT(*) invoice_count FROM invoices`
  ]);
  return NextResponse.json({clients,services,invoices,metrics:first(metrics),database:"connected"});
 }catch(error){console.error("[dashboard]",error);return NextResponse.json({error:error instanceof Error?error.message:"Unable to load dashboard"},{status:500});}
}
