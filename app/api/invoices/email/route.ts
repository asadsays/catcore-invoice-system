import { NextResponse } from "next/server";
import { Resend } from "resend";
import { invoicePdf } from "@/lib/invoice-pdf";
import { getBanks } from "@/lib/payments";
import { invoiceLink } from "@/lib/invoice-link";
import { getSql } from "@/lib/db";
import { financeSchema } from "@/lib/finance";
import { requireAuth } from "@/lib/auth";

export const runtime="nodejs";
export const maxDuration=60;
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export async function POST(req:Request){
 const denied=await requireAuth(req);if(denied)return denied;
 try{
  const b=await req.json();
  if(b.test===true){
   if(!process.env.RESEND_API_KEY||!process.env.INVOICE_FROM_EMAIL)return fail("Email is not connected. Check Resend.",503);
   const result=await new Resend(process.env.RESEND_API_KEY).emails.send({from:process.env.INVOICE_FROM_EMAIL,to:"info@catcoresolutions.com",replyTo:"info@catcoresolutions.com",subject:"Catcore Finance — email connection test",text:"This is a test message from your Catcore Finance system. No invoice or financial record was sent or changed."});
   return result.error?fail("Mail provider: "+result.error.message,502):NextResponse.json({sent:true,id:result.data?.id,message:"Test email accepted by Resend for info@catcoresolutions.com. Check the inbox or Resend delivery status."});
  }
  const ids=Array.isArray(b.invoice_ids)?Array.from(new Set<string>(b.invoice_ids.map(String))):[];
  if(!ids.length||ids.length>10||ids.some(x=>!/^\d{1,15}$/.test(x)))return fail("Select one to ten invoices.");
  const to=String(b.to||"").trim(),subject=String(b.subject||"").trim(),body=String(b.body||"").trim();
  if(!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)||to.length>254)return fail("Enter a valid recipient email.");
  if(!subject||subject.length>250||!body||body.length>12000)return fail("Enter an email subject and message.");
  if(!process.env.RESEND_API_KEY||!process.env.INVOICE_FROM_EMAIL)return fail("Email is not connected. Open Settings to check Resend.",503);
  await financeSchema();const sql=getSql();
  const rows=await Promise.all(ids.map(id=>sql`SELECT * FROM invoices WHERE id=${id}`));
  const invoices=rows.map(r=>r[0]);
  if(invoices.some(i=>!i))return fail("One selected invoice no longer exists.",404);
  if(invoices.some(i=>i.status==="Cancelled"))return fail("A cancelled invoice cannot be emailed.");
  const flagged=invoices.find(i=>i.status==="Review");if(flagged)return fail(flagged.invoice_number+" needs its invoice details checked first. Open Check invoice and confirm the record.");
  const clientKey=(i:any)=>String(i.client_id||i.client_snapshot?.company_name||"").toLowerCase();
  if(!clientKey(invoices[0])||invoices.some(i=>clientKey(i)!==clientKey(invoices[0])))return fail("Only invoices for the same billing client can be sent together.");
  const original=await Promise.all(ids.map(id=>sql`SELECT content_base64 FROM finance_original_pdfs WHERE invoice_id=${id}`));
  const banks=original.some(r=>!r.length)?await getBanks():null;
  const attachments=await Promise.all(invoices.map(async(i,idx)=>{
   const file=original[idx][0]?.content_base64?Buffer.from(original[idx][0].content_base64,"base64"):await invoicePdf(i,banks!,i.status==="Draft"?undefined:await invoiceLink(String(i.id)));
   return {filename:String(i.invoice_number).replace(/[\r\n/\\]/g,"_")+".pdf",content:Buffer.from(file)};
  }));
  if(attachments.reduce((sum,a)=>sum+a.content.length,0)>18*1024*1024)return fail("Attachments are too large. Send fewer invoices at once.");
  const result=await new Resend(process.env.RESEND_API_KEY).emails.send({
   from:process.env.INVOICE_FROM_EMAIL,to,replyTo:"info@catcoresolutions.com",subject,text:body,
   html:'<div style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.6;color:#20252a">'+escape(body)+'</div>',attachments,
  });
  if(result.error)return fail("Mail provider: "+result.error.message,502);
  try{await sql.transaction(ids.map(id=>sql`UPDATE invoices SET email_status='Sent',status=CASE WHEN status='Draft' THEN 'Sent' ELSE status END,updated_at=NOW() WHERE id=${id}`));}
  catch(e){console.error("[invoice email status]",e);return NextResponse.json({sent:true,id:result.data?.id,count:ids.length,message:"Email accepted by provider; invoice status could not be refreshed. Do not resend just because the status is unchanged."});}
  return NextResponse.json({sent:true,id:result.data?.id,count:ids.length});
 }catch(e){console.error("[invoice email]",e);return fail("Could not prepare or send email. Check the invoice PDF and try again. No successful send was confirmed.",500);}
}
