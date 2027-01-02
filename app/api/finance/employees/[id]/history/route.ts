import {NextResponse} from "next/server";
import {requireAuth} from "@/lib/auth";
import {getSql} from "@/lib/db";
import {financeSchema,id} from "@/lib/finance";
export const dynamic="force-dynamic";
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
 const denied=await requireAuth(req);if(denied)return denied;
 try{await financeSchema();const employee=id((await params).id),sql=getSql();
 const [events,payroll]=await Promise.all([
 sql`SELECT id,period,event,before_snapshot AS "previous",after_snapshot AS "next",reason,created_at FROM finance_employee_history WHERE employee_id=${employee} ORDER BY id DESC LIMIT 250`,
 sql`SELECT id,period,basic,bonus,commission,deduction,bond_deduction,(basic+bonus+commission-deduction-bond_deduction) net,status,paid_on,note FROM finance_payroll WHERE employee_id=${employee} ORDER BY period DESC LIMIT 120`]);
 return NextResponse.json({events,payroll},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){console.error("[employee history]",e);return NextResponse.json({error:"Unable to load employee history."},{status:400});}
}
