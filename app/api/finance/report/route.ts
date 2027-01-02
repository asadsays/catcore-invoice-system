import {NextResponse} from "next/server";
import {requireAuth} from "@/lib/auth";
import {getSql} from "@/lib/db";
import {financeSchema,pkDate,month,monthEnd} from "@/lib/finance";
import {BUSINESS_START,OPENING_DATE,emailSent,isOpeningInvoice} from "@/lib/report-scope";
export const dynamic="force-dynamic";
const n=(v:unknown)=>Number(v||0);
const sum=(rows:any[],key:string)=>rows.reduce((a,r)=>a+n(r[key]),0);
export async function GET(req:Request){
 const denied=await requireAuth(req);if(denied)return denied;
 try{
  await financeSchema();const sql=getSql(),today=pkDate(),currentMonth=today.slice(0,7),year=today.slice(0,4);
  const params=new URL(req.url).searchParams,range=params.get("range")==="month"?"month":"ytd";
  const period=month(params.get("period")||currentMonth);
  const from=range==="month"?period+"-01":year+"-01-01",through=range==="month"?[monthEnd(period),today].sort()[0]:today;
  if(from<BUSINESS_START||from>today)return NextResponse.json({error:"Select a report period from January 2027 through today."},{status:400});
  const [rows,archive,cash,monthlyPayroll,commissions,clientSummary]=await Promise.all([
   sql`SELECT i.id,i.invoice_number,i.issue_date::text issue_date,i.due_date::text due_date,i.status,i.email_status,i.client_snapshot->>'company_name' client,COALESCE(NULLIF(c.email,''),i.client_snapshot->>'email','') email,i.total,i.paid_amount,
   COALESCE((SELECT sum(r.amount) FROM finance_receipts r WHERE r.invoice_id=i.id AND r.received_on BETWEEN ${from}::date AND ${through}::date),0) period_received
   FROM invoices i LEFT JOIN clients c ON c.id=i.client_id WHERE i.issue_date>=${OPENING_DATE}::date ORDER BY i.issue_date DESC,i.id DESC`,
   sql`SELECT count(*) count FROM invoices WHERE issue_date<${OPENING_DATE}::date`,
   sql`SELECT
    (SELECT COALESCE(sum(total),0) FROM invoices WHERE issue_date BETWEEN ${from}::date AND ${through}::date AND status NOT IN ('Draft','Cancelled','Review')) billed,
    (SELECT COALESCE(sum(amount),0) FROM finance_receipts WHERE received_on BETWEEN ${from}::date AND ${through}::date) received,
    (SELECT COALESCE(sum(r.amount),0) FROM finance_receipts r JOIN invoices i ON i.id=r.invoice_id WHERE r.received_on BETWEEN ${from}::date AND ${through}::date AND i.issue_date<${OPENING_DATE}::date) archived_received,
    (SELECT COALESCE(sum(amount),0) FROM finance_expenses WHERE spent_on BETWEEN ${from}::date AND ${through}::date) expenses,
    (SELECT COALESCE(sum(basic+bonus+commission-deduction-bond_deduction),0) FROM finance_payroll WHERE status='Paid' AND paid_on BETWEEN ${from}::date AND ${through}::date) payroll_paid,
    (SELECT COALESCE(sum(basic+bonus+commission-deduction-bond_deduction),0) FROM finance_payroll WHERE period BETWEEN ${from.slice(0,7)} AND ${through.slice(0,7)}) payroll_prepared,
    (SELECT COALESCE(sum(amount),0) FROM finance_commission_payments WHERE paid_on BETWEEN ${from}::date AND ${through}::date) commission_paid,
    (SELECT COALESCE(sum(principal),0) FROM finance_loans WHERE disbursed_on BETWEEN ${from}::date AND ${through}::date) loan_out,
    (SELECT COALESCE(sum(amount),0) FROM finance_loan_repayments WHERE received_on BETWEEN ${from}::date AND ${through}::date) loan_in,
    (SELECT COALESCE(sum(principal-repaid),0) FROM finance_loans WHERE status='Disbursed') loan_balance`,
   sql`SELECT
    (SELECT count(*) FROM finance_employees WHERE active AND (joined IS NULL OR to_char(joined,'YYYY-MM')<=${currentMonth})) employees,
    (SELECT COALESCE(sum(salary),0) FROM finance_employees WHERE active AND (joined IS NULL OR to_char(joined,'YYYY-MM')<=${currentMonth})) basic,
    (SELECT COALESCE(sum(p.basic+p.bonus+p.commission-p.deduction-p.bond_deduction),0) FROM finance_payroll p WHERE p.period=${currentMonth}) prepared,
    (SELECT COALESCE(sum(p.basic+p.bonus+p.commission-p.deduction-p.bond_deduction),0) FROM finance_payroll p WHERE p.period=${currentMonth} AND p.status='Paid') paid,
    (SELECT COALESCE(sum(e.salary),0) FROM finance_employees e WHERE e.active AND (e.joined IS NULL OR to_char(e.joined,'YYYY-MM')<=${currentMonth}) AND NOT EXISTS(SELECT 1 FROM finance_payroll p WHERE p.employee_id=e.id AND p.period=${currentMonth})) unprepared,
    (SELECT count(*) FROM finance_payroll WHERE period=${currentMonth}) prepared_count`,
   sql`SELECT COALESCE(sum(GREATEST(c.amount-c.paid,0)),0) commitments,
    COALESCE(sum(GREATEST(CASE WHEN c.basis='Invoiced' THEN c.amount WHEN i.total>0 THEN ROUND(c.amount*LEAST(i.paid_amount/i.total,1),2) ELSE 0 END-c.paid,0)),0) payable
    FROM finance_commissions c JOIN invoices i ON i.id=c.invoice_id WHERE i.issue_date>=${OPENING_DATE}::date AND i.status NOT IN ('Draft','Cancelled','Review')`,
   sql`SELECT r.category,COALESCE(sum(r.amount),0) amount FROM finance_expenses r WHERE r.spent_on BETWEEN ${from}::date AND ${through}::date GROUP BY r.category ORDER BY amount DESC`
  ]);
  const active=rows.filter(r=>!["Cancelled","Review","Draft"].includes(r.status)),opening=active.filter(r=>isOpeningInvoice({issue_date:r.issue_date})),newInvoices=active.filter(r=>String(r.issue_date)>=BUSINESS_START),outstanding=active.reduce((a,r)=>a+Math.max(0,n(r.total)-n(r.paid_amount)),0);
  const sendable=rows.filter(r=>!["Cancelled","Review"].includes(r.status)),sent=sendable.filter(r=>emailSent({email_status:r.email_status})),pending=sendable.filter(r=>!emailSent({email_status:r.email_status}));
  const c=cash[0],p=monthlyPayroll[0],co=commissions[0];
  const net=n(c.received)+n(c.loan_in)-n(c.expenses)-n(c.payroll_paid)-n(c.commission_paid)-n(c.loan_out);
  const planned=n(p.prepared)+n(p.unprepared),unpaidPayroll=Math.max(0,planned-n(p.paid));
  const invoiceRows=rows.map(r=>({...r,opening:isOpeningInvoice({issue_date:r.issue_date}),email_sent:emailSent({email_status:r.email_status}),balance:Math.max(0,n(r.total)-n(r.paid_amount))}));
  return NextResponse.json({today,range,from,through,currentMonth,invoices:invoiceRows,archiveCount:n(archive[0]?.count),opening:{count:opening.length,billed:sum(opening,"total"),received:sum(opening,"paid_amount"),balance:opening.reduce((a,r)=>a+Math.max(0,n(r.total)-n(r.paid_amount)),0)},current:{count:newInvoices.length,billed:sum(newInvoices,"total"),drafts:rows.filter(r=>r.status==="Draft").length,trackedBilled:sum(active,"total"),outstanding,received:sum(active,"paid_amount"),emailSent:sent.length,emailPending:pending.length,emailMissing:pending.filter(r=>!r.email).length},
   cash:{...c,net,moneySpent:n(c.expenses)+n(c.payroll_paid)+n(c.commission_paid)+n(c.loan_out)},payroll:{...p,planned,unpaid:unpaidPayroll},commissions:co,expenseCategories:clientSummary});
 }catch(e){console.error("[finance report]",e);return NextResponse.json({error:"Unable to load finance report."},{status:500});}
}
