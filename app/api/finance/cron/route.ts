import {NextResponse} from "next/server";
import {generateRecurring,pkDate} from "@/lib/finance";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(!process.env.CRON_SECRET||req.headers.get("authorization")!=="Bearer "+process.env.CRON_SECRET)return NextResponse.json({error:"Unauthorized"},{status:401});
 try{const rows=await generateRecurring(pkDate().slice(0,7),true);return NextResponse.json({created:rows.length});}catch(e){console.error("[finance cron]",e);return NextResponse.json({error:"Scheduled drafts failed."},{status:500});}
}
