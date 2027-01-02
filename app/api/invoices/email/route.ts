import { NextResponse } from "next/server";
import { Resend } from "resend";
import { jsPDF } from "jspdf";
import {invoiceFilename} from "@/lib/invoice-revision";
import { invoicePdf } from "@/lib/invoice-pdf";
import { getBanks } from "@/lib/payments";
import { invoiceLink } from "@/lib/invoice-link";
import { getSql } from "@/lib/db";
import { financeSchema } from "@/lib/finance";
import { requireAuth } from "@/lib/auth";
import {emailRecipients,emailValid} from "@/lib/client-contacts";

export const runtime="nodejs";
export const maxDuration=60;
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
// Use the same PDF validation and explicit Base64 serialization for tests and invoices.
function pdfAttachment(filename:string, bytes:Buffer){
 if(!bytes.length||!bytes.subarray(0,1024).includes(Buffer.from("%PDF-")))throw new Error("Invalid PDF: "+filename);
 return {filename,content:bytes.toString("base64"),contentType:"application/pdf"};
}
function samplePdf(){
 const doc=new jsPDF({format:"a4",compress:true});
 doc.setFontSize(22);doc.text("Catcore Finance - Attachment Test",20,30);
 doc.setFontSize(12);doc.text("This PDF verifies that email attachments are working.",20,48);
 doc.text("TEST ONLY - No invoice, payment or client data.",20,58);
 return Buffer.from(doc.output("arraybuffer"));
}
export async function POST(req:Request){
 const denied=await requireAuth(req);if(denied)return denied;
 try{
  const b=await req.json();
  if(b.test===true){
   if(!process.env.RESEND_API_KEY||!process.env.INVOICE_FROM_EMAIL)return fail("Email is not connected. Check Resend.",503);
   const attachment=pdfAttachment("Catcore-Finance-Attachment-Test.pdf",samplePdf());
   const result=await new Resend(process.env.RESEND_API_KEY).emails.send({from:process.env.INVOICE_FROM_EMAIL,to:"info@catcoresolutions.com",replyTo:"info@catcoresolutions.com",subject:"Catcore Finance — PDF attachment test",text:"Please find the sample PDF attached. This is an attachment test only; no actual invoice, client data or financial record was sent or changed.",attachments:[attachment]});
   return result.error?fail("Mail provider: "+result.error.message,502):NextResponse.json({sent:true,id:result.data?.id,attachments:[attachment.filename],message:"Test email with the sample PDF accepted by Resend. Check info@catcoresolutions.com or Resend for delivery."});
  }
  const ids=Array.isArray(b.invoice_ids)?Array.from(new Set<string>(b.invoice_ids.map(String))):[];
  if(!ids.length||ids.length>10||ids.some(x=>!/^\d{1,15}$/.test(x)))return fail("Select one to ten invoices.");
  const to=emailRecipients(b.to),subject=String(b.subject||"").trim(),body=String(b.body||"").trim();
  if(!to.length||to.length>10||to.some(x=>!emailValid(x)))return fail("Enter 1–10 valid recipient email addresses.");
  if(!subject||subject.length>250||!body||body.length>12000)return fail("Enter an email subject and message.");
  if(!process.env.RESEND_API_KEY||!process.env.INVOICE_FROM_EMAIL)return fail("Email is not connected. Open Settings to check Resend.",503);
  await financeSchema();const sql=getSql();
  const rows=await Promise.all(ids.map(id=>sql`SELECT *,updated_at::text edit_version FROM invoices WHERE id=${id}`));
  const invoices=rows.map(r=>r[0]);
  if(invoices.some(i=>!i))return fail("One selected invoice no longer exists.",404);
  if(b.expected_versions&&invoices.some(i=>b.expected_versions[String(i.id)]!==i.edit_version))return fail("An invoice has been revised or changed. Reopen the email preview to review the latest PDF and amount.",409);
  if(invoices.some(i=>i.status==="Cancelled"))return fail("A cancelled invoice cannot be emailed.");
  const flagged=invoices.find(i=>i.status==="Review");if(flagged)return fail(flagged.invoice_number+" needs its invoice details checked first. Open Check invoice and confirm the record.");
  const clientKey=(i:any)=>String(i.client_id||i.client_snapshot?.company_name||"").toLowerCase();
  if(!clientKey(invoices[0])||invoices.some(i=>clientKey(i)!==clientKey(invoices[0])))return fail("Only invoices for the same billing client can be sent together.");
  const banks=await getBanks();
  // Every approved invoice uses the same current PDF layout; archived source files remain downloadable separately.
  const files=await Promise.all(invoices.map(async(i)=>{
   const file=await invoicePdf(i,banks,await invoiceLink(String(i.id)));
   return {filename:invoiceFilename(i),bytes:Buffer.from(file)};
  }));
  if(files.reduce((sum,a)=>sum+a.bytes.length,0)>18*1024*1024)return fail("Attachments are too large. Send fewer invoices at once.");
  const invalid=files.find(f=>!f.bytes.length||!f.bytes.subarray(0,1024).includes(Buffer.from("%PDF-")));
  if(invalid)return fail("PDF attachment is invalid: "+invalid.filename+". No email was sent. Check the invoice PDF.",422);
  const attachments=files.map(f=>pdfAttachment(f.filename,f.bytes));
  const result=await new Resend(process.env.RESEND_API_KEY).emails.send({
   from:process.env.INVOICE_FROM_EMAIL,to,replyTo:"info@catcoresolutions.com",subject,text:body,
   html:'<div style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.6;color:#20252a">'+escape(body)+'</div>',attachments,
  });
  if(result.error)return fail("Mail provider: "+result.error.message,502);
  try{const updated=await sql.transaction(invoices.map(i=>sql`UPDATE invoices SET email_status='Sent',status=CASE WHEN status='Draft' THEN 'Sent' ELSE status END,updated_at=NOW() WHERE id=${i.id} AND updated_at::text=${i.edit_version} RETURNING id`));if(updated.some(r=>!r.length))return NextResponse.json({sent:true,id:result.data?.id,count:ids.length,attachments:attachments.map(a=>a.filename),message:'Email accepted, but at least one invoice changed during sending. Check its latest version before resending.'});}
  catch(e){console.error("[invoice email status]",e);return NextResponse.json({sent:true,id:result.data?.id,count:ids.length,attachments:attachments.map(a=>a.filename),message:"Email with "+attachments.length+" PDF attachment(s) accepted by provider; invoice status could not be refreshed. Do not resend just because the status is unchanged."});}
  return NextResponse.json({sent:true,id:result.data?.id,count:ids.length,attachments:attachments.map(a=>a.filename)});
 }catch(e){console.error("[invoice email]",e);return fail("Could not prepare or send email. Check the invoice PDF and try again. No successful send was confirmed.",500);}
}
