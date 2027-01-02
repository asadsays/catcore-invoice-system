import {NextResponse} from "next/server";
import {requireAuth} from "@/lib/auth";
import {getSql} from "@/lib/db";
import {financeSchema,id} from "@/lib/finance";
import {salarySlip} from "@/lib/salary-slip";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
 const denied=await requireAuth(req);if(denied)return denied;
 try{await financeSchema();const payroll=id((await params).id);
 const row=(await getSql()`SELECT p.*,COALESCE(p.employee_name_snapshot,e.name) name,COALESCE(p.designation_snapshot,e.designation) designation FROM finance_payroll p JOIN finance_employees e ON e.id=p.employee_id WHERE p.id=${payroll} AND p.status='Paid' AND p.paid_on IS NOT NULL`)[0];
 if(!row)return NextResponse.json({error:"Salary slip is available after payment is recorded."},{status:404});
 const pdf=salarySlip(row);
 return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="Catcore-Salary-Slip-${row.period}-${payroll}.pdf"`,"Cache-Control":"private, no-store"}});
 }catch(e){console.error("[salary slip]",e);return NextResponse.json({error:"Unable to generate salary slip."},{status:400});}
}
