import {NextResponse} from "next/server";
import {Resend} from "resend";
import {generateRecurring,pkDate,monthEnd,financeSchema} from "@/lib/finance";
import {getSql} from "@/lib/db";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=60;
async function sendMonthEndReminder(period:string){
 await financeSchema();
 if(!process.env.RESEND_API_KEY||!process.env.INVOICE_FROM_EMAIL)throw Error("Reminder email is not configured.");
 const sql=getSql();
 const lease=await sql`INSERT INTO finance_month_end_reminders(period) VALUES(${period})
 ON CONFLICT(period) DO UPDATE SET attempted_at=NOW(),error=NULL WHERE finance_month_end_reminders.sent_at IS NULL AND finance_month_end_reminders.attempted_at<NOW()-INTERVAL '15 minutes' RETURNING period`;
 if(!lease.length)return "already sent or in progress";
 try{
  const subject="Catcore Finance — month-end invoice reminder ("+period+")";
  const url="https://catcore-invoice-system.vercel.app/";
  const result=await new Resend(process.env.RESEND_API_KEY).emails.send({
   from:process.env.INVOICE_FROM_EMAIL,to:"info@catcoresolutions.com",replyTo:"info@catcoresolutions.com",subject,
   text:"Month-end billing reminder. Open Catcore Finance, review the monthly invoice drafts, and send each client the correct invoice by email or WhatsApp. Mark invoices issued after sending them, and record actual payments as they arrive.\n\nOpen dashboard: "+url+"\n\nNo client invoices have been sent automatically."
  },{idempotencyKey:"catcore-month-end/"+period});
  if(result.error||!result.data?.id)throw Error(result.error?.message||"No email ID received");
  await sql`UPDATE finance_month_end_reminders SET sent_at=NOW(),provider_id=${result.data.id},error=NULL WHERE period=${period}`;
  return "accepted by Resend";
 }catch(e){await sql`UPDATE finance_month_end_reminders SET error='Delivery request failed' WHERE period=${period}`;throw e;}
}
export async function GET(req:Request){
 if(!process.env.CRON_SECRET||req.headers.get("authorization")!=="Bearer "+process.env.CRON_SECRET)return NextResponse.json({error:"Unauthorized"},{status:401});
 const today=pkDate(),period=today.slice(0,7);
 let created=0,reminder="not due",failed=false;
 // A draft-generation error must not suppress the owner's billing reminder.
 try{created=(await generateRecurring(period,true)).length;}catch(e){console.error("[finance cron drafts]",e);failed=true;}
 if(today===monthEnd(period)){
  try{reminder=await sendMonthEndReminder(period);}catch(e){console.error("[finance cron reminder]",e);reminder="failed";failed=true;}
 }
 return NextResponse.json({created,reminder,...(failed?{error:"One scheduled billing task failed."}:{})},{status:failed?500:200});
}
