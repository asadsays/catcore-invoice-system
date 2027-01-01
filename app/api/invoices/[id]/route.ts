import { NextResponse } from "next/server";
import { ensureSchema, getSql, first } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { financeSchema } from "@/lib/finance";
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
    const allowed = ["Draft", "Sent", "Overdue", "Cancelled", "Imported", "Review"];
    if (!allowed.includes(b.status))
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    await financeSchema();
    if(b.approve_review===true){
      const checked=await getSql()`UPDATE invoices SET status='Imported',updated_at=NOW() WHERE id=${id} AND status='Review' AND paid_amount=0 RETURNING *`;
      return checked.length?NextResponse.json(checked[0]):NextResponse.json({error:"This invoice is no longer awaiting review."},{status:409});
    }
    const r =
      await getSql()`UPDATE invoices SET status=${b.status},updated_at=NOW() WHERE id=${id} AND paid_amount=0 AND (status<>'Review' OR ${b.status}='Cancelled' OR ${b.status}='Review') RETURNING *`;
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

