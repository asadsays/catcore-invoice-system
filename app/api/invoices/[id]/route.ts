import { NextResponse } from "next/server";
import { ensureSchema, getSql, first } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { financeSchema } from "@/lib/finance";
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

