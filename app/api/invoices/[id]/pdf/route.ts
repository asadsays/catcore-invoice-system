import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSql, ensureSchema } from "@/lib/db";
import { getBanks } from "@/lib/payments";
import {invoiceFilename} from "@/lib/invoice-revision";
import { invoicePdf } from "@/lib/invoice-pdf";
import { invoiceLink, existingInvoiceLink } from "@/lib/invoice-link";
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
    const query=new URL(req.url).searchParams;
    const originalRequested=query.get("original")==="1";
    const preview=query.get("preview")==="1";
    const historicalOnly=["Review","Cancelled"].includes(rows[0].status);
    const originals=originalRequested||historicalOnly?await getSql()`SELECT content_base64 FROM finance_original_pdfs WHERE invoice_id=${id}`:[];
    if(originalRequested&&!originals.length)return NextResponse.json({error:"No original PDF is archived for this invoice."},{status:404});
    const pdf = originals.length ? Buffer.from(originals[0].content_base64,"base64") : await invoicePdf(
      rows[0],
      await getBanks(),
      historicalOnly ? undefined : preview ? await existingInvoiceLink(id) : await invoiceLink(id),
    );
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${preview?"inline":"attachment"}; filename="${originalRequested?String(rows[0].invoice_number).replace(/[\r\n/\\]/g,"_")+"-original.pdf":invoiceFilename(rows[0])}"`,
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
