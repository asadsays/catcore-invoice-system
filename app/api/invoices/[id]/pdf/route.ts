import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSql, ensureSchema } from "@/lib/db";
import { getBanks } from "@/lib/payments";
import { invoicePdf } from "@/lib/invoice-pdf";
import { invoiceLink } from "@/lib/invoice-link";
import { financeSchema } from "@/lib/finance";
export const runtime = "nodejs";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const denied = await requireAuth(req);
    if (denied) return denied;
    const { id } = await params;
    if (!/^\d+$/.test(id))
      return NextResponse.json({ error: "Invalid invoice" }, { status: 400 });
    await financeSchema();
    const rows = await getSql()`SELECT * FROM invoices WHERE id=${id}`;
    if (!rows[0])
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    const originals=await getSql()`SELECT content_base64 FROM finance_original_pdfs WHERE invoice_id=${id}`;
    const pdf = originals.length ? Buffer.from(originals[0].content_base64,"base64") : await invoicePdf(
      rows[0],
      await getBanks(),
      rows[0].status === "Draft" || rows[0].status === "Review" ? undefined : await invoiceLink(id),
    );
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${rows[0].invoice_number}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("[invoice pdf]", e);
    return NextResponse.json(
      { error: "Unable to generate PDF." },
      { status: 500 },
    );
  }
}


// Native download links avoid blocked JavaScript popups and blob downloads.
export const GET = POST;
