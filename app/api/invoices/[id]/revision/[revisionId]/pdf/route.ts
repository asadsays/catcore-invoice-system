import {NextResponse} from "next/server";
import {requireAuth} from "@/lib/auth";
import {financeSchema,id} from "@/lib/finance";
import {getSql} from "@/lib/db";
import {getBanks} from "@/lib/payments";
import {invoicePdf} from "@/lib/invoice-pdf";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req:Request,{params}:{params:Promise<{id:string;revisionId:string}>}){
 const denied=await requireAuth(req);if(denied)return denied;
 try{await financeSchema();const values=await params;
 const row=(await getSql()`SELECT previous_snapshot FROM finance_invoice_revisions WHERE invoice_id=${id(values.id)} AND id=${id(values.revisionId)}`)[0];
 if(!row)return NextResponse.json({error:"Revision not found."},{status:404});
 // Re-render stored earlier data without a live payment link and explicitly mark it superseded.
 const pdf=await invoicePdf({...row.previous_snapshot,superseded:true},await getBanks());
 return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":'inline; filename="Superseded-invoice.pdf"',"Cache-Control":"private, no-store"}});
 }catch(e){console.error("[revision archive PDF]",e);return NextResponse.json({error:"Unable to open previous invoice."},{status:500});}
}
