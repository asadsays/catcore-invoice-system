import {NextResponse} from "next/server";
import {requireAuth} from "@/lib/auth";
import {getSql} from "@/lib/db";
import {financeSchema,generatePayroll,generateRecurring,recurringCalculation,actualDate,pkDate,monthEnd,money,string,date,month,id} from "@/lib/finance";
export const dynamic="force-dynamic";
const bad=(msg:string,status=400)=>NextResponse.json({error:msg},{status});
export async function GET(req:Request){
 const denied=await requireAuth(req);if(denied)return denied;
 try{await financeSchema();const sql=getSql();const period=month(new URL(req.url).searchParams.get("period")||pkDate().slice(0,7));
 const [employees,payroll,loans,repayments,receipts,expenses,sales,recurring,invoices,commissions,commissionPayments,summary]=await Promise.all([
 sql`SELECT * FROM finance_employees ORDER BY active DESC,name`,
 sql`SELECT p.*,CASE WHEN p.status='Paid' THEN COALESCE(p.employee_name_snapshot,e.name) ELSE e.name END name,CASE WHEN p.status='Paid' THEN COALESCE(p.designation_snapshot,e.designation) ELSE e.designation END designation,(p.basic+p.bonus+p.commission-p.deduction-p.bond_deduction) net,CASE WHEN e.bond_from IS NOT NULL AND e.bond_from<=p.period AND (e.bond_until IS NULL OR e.bond_until>=p.period) THEN e.bond_monthly ELSE 0 END configured_bond FROM finance_payroll p JOIN finance_employees e ON e.id=p.employee_id WHERE p.period=${period} ORDER BY e.name`,
 sql`SELECT l.*,l.principal-l.repaid balance FROM finance_loans l ORDER BY id DESC`,
 sql`SELECT r.*,l.borrower FROM finance_loan_repayments r JOIN finance_loans l ON r.loan_id=l.id ORDER BY received_on DESC,id DESC LIMIT 200`,
 sql`SELECT r.*,i.invoice_number,i.client_snapshot->>'company_name' client FROM finance_receipts r JOIN invoices i ON r.invoice_id=i.id WHERE to_char(received_on,'YYYY-MM')=${period} ORDER BY received_on DESC,id DESC`,
 sql`SELECT * FROM finance_expenses WHERE to_char(spent_on,'YYYY-MM')=${period} ORDER BY spent_on DESC,id DESC`,
 sql`SELECT * FROM finance_sales ORDER BY id DESC`,
 sql`SELECT r.*,i.invoice_number,i.client_snapshot->>'company_name' client,i.total,i.line_items,i.tax_rate,i.discount,i.delivery,(c.archived_at IS NOT NULL) client_archived FROM finance_recurring r JOIN invoices i ON i.id=r.source_invoice_id LEFT JOIN clients c ON c.id=i.client_id ORDER BY r.id DESC`,
 sql`SELECT id,invoice_number,client_snapshot->>'company_name' client,total,paid_amount,status,issue_date,due_date,review_note,source_key,billing_period FROM invoices ORDER BY issue_date DESC,id DESC LIMIT 1000`,
 sql`SELECT c.*,i.invoice_number,i.client_snapshot->>'company_name' client,i.total,i.paid_amount,i.status invoice_status,
 CASE WHEN i.status IN ('Draft','Cancelled','Review') THEN 0 WHEN c.basis='Invoiced' THEN c.amount WHEN i.total>0 THEN ROUND(c.amount*LEAST(i.paid_amount/i.total,1),2) ELSE 0 END eligible
 FROM finance_commissions c JOIN invoices i ON i.id=c.invoice_id ORDER BY c.id DESC`,
 sql`SELECT p.*,c.recipient,i.invoice_number FROM finance_commission_payments p JOIN finance_commissions c ON c.id=p.commission_id JOIN invoices i ON i.id=c.invoice_id WHERE to_char(p.paid_on,'YYYY-MM')=${period} ORDER BY p.paid_on DESC,p.id DESC`,
 sql`SELECT (SELECT coalesce(sum(total),0) FROM invoices WHERE to_char(issue_date,'YYYY-MM')=${period} AND status NOT IN ('Draft','Cancelled','Review')) billed,
 (SELECT coalesce(sum(amount),0) FROM finance_receipts WHERE to_char(received_on,'YYYY-MM')=${period}) received,
 (SELECT coalesce(sum(total-paid_amount),0) FROM invoices WHERE status IN ('Sent','Overdue','Partially Paid')) receivable,
 (SELECT coalesce(sum(total),0) FROM invoices WHERE status IN ('Imported','Review')) unreconciled,
 (SELECT coalesce(sum(amount),0) FROM finance_expenses WHERE to_char(spent_on,'YYYY-MM')=${period}) expenses,
 (SELECT coalesce(sum(basic+bonus+commission-deduction-bond_deduction),0) FROM finance_payroll WHERE to_char(paid_on,'YYYY-MM')=${period} AND status='Paid') salary_paid,
 (SELECT coalesce(sum(principal),0) FROM finance_loans WHERE to_char(disbursed_on,'YYYY-MM')=${period}) loan_out,
 (SELECT coalesce(sum(amount),0) FROM finance_loan_repayments WHERE to_char(received_on,'YYYY-MM')=${period}) loan_in,
 (SELECT coalesce(sum(principal-repaid),0) FROM finance_loans WHERE status='Disbursed') loan_balance,
 (SELECT coalesce(sum(amount),0) FROM finance_commission_payments WHERE to_char(paid_on,'YYYY-MM')=${period}) commission_paid`
 ]);const current=pkDate(),currentMonth=current.slice(0,7),lastDay=monthEnd(currentMonth);
 const reminder=await sql`SELECT sent_at,error FROM finance_month_end_reminders WHERE period=${currentMonth}`;
 return NextResponse.json({employees,payroll,loans,repayments,receipts,expenses,sales,recurring:recurring.map(r=>({...r,monthly_total:recurringCalculation({line_items:r.line_items,tax_rate:r.tax_rate,discount:r.discount,delivery:r.delivery},period).total})),invoices,commissions,commissionPayments,summary:summary[0],period,scheduled:Boolean(process.env.CRON_SECRET),reminder:{date:lastDay,configured:Boolean(process.env.CRON_SECRET&&process.env.RESEND_API_KEY&&process.env.INVOICE_FROM_EMAIL),sent:Boolean(reminder[0]?.sent_at),error:Boolean(reminder[0]?.error),due:current===lastDay}});
 }catch(e){console.error("[finance read]",e);return bad("Unable to load finance workspace.",500);}
}
export async function POST(req:Request){
 const denied=await requireAuth(req);if(denied)return denied;
 try{await financeSchema();const sql=getSql();const b=await req.json();let rows:any[]=[];
 switch(b.action){
 case "employee":{const name=string(b.name),designation=string(b.designation,150,false),salary=money(b.salary,true),joined=b.joined?date(b.joined):null,reason=string(b.salary_change_reason,500,false);
 if(b.id){const current=(await sql`SELECT salary,bond_monthly FROM finance_employees WHERE id=${id(b.id)}`)[0];if(!current)throw Error("Employee does not exist.");if(Number(current.salary)!==salary&&!reason)throw Error("Enter a reason for the salary change.");if(salary<Number(current.bond_monthly))throw Error("Change the configured bond amount before reducing this salary below it.");rows=await sql`UPDATE finance_employees SET name=${name},designation=${designation},salary=${salary},joined=${joined}::date,active=${b.active!==false},note=${string(b.note,1000,false)},change_reason=${reason} WHERE id=${id(b.id)} AND salary=${Number(current.salary)} AND bond_monthly<=${salary} RETURNING id`;}
 else rows=await sql`INSERT INTO finance_employees(name,designation,salary,joined,active,note) VALUES(${name},${designation},${salary},${joined}::date,${b.active!==false},${string(b.note,1000,false)}) RETURNING id`;break;}
 case "employee_bond":{const amount=money(b.bond_monthly,true),from=amount?month(b.bond_from):null,until=amount&&b.bond_until?month(b.bond_until):null;if(from&&until&&until<from)throw Error("Choose an end month on or after the start month.");rows=await sql`UPDATE finance_employees SET bond_monthly=${amount},bond_from=${from},bond_until=${until},change_reason=${string(b.reason,500,false)} WHERE id=${id(b.id)} AND salary>=${amount} RETURNING id`;break;}
 case "employee_status":{if(typeof b.active!=="boolean")throw Error("Choose employee status.");rows=await sql`UPDATE finance_employees SET active=${b.active} WHERE id=${id(b.id)} RETURNING id`;break;}
 case "payroll_remove":rows=await sql`DELETE FROM finance_payroll WHERE id=${id(b.id)} AND status='Draft' RETURNING id`;break;
 case "payroll_generate":return NextResponse.json({count:(await generatePayroll(month(b.period))).length});
 case "payroll_adjust":{const basic=b.basic===undefined?null:money(b.basic,true),bonus=money(b.bonus,true),deduction=money(b.deduction,true),commission=b.commission===undefined?null:money(b.commission,true),bond=b.bond_deduction===undefined?null:money(b.bond_deduction,true),note=string(b.note,1000,false);rows=await sql`UPDATE finance_payroll SET basic=COALESCE(${basic}::numeric,basic),bonus=${bonus},deduction=${deduction},commission=COALESCE(${commission}::numeric,commission),bond_deduction=COALESCE(${bond}::numeric,bond_deduction),note=${note} WHERE id=${id(b.id)} AND status='Draft' AND COALESCE(${basic}::numeric,basic)+${bonus}>=${deduction} AND COALESCE(${basic}::numeric,basic)+${bonus}+COALESCE(${commission}::numeric,commission)>=${deduction}+COALESCE(${bond}::numeric,bond_deduction) RETURNING id`;break;}
 case "payroll_apply_bond":{rows=await sql`UPDATE finance_payroll p SET bond_deduction=CASE WHEN e.bond_from IS NOT NULL AND e.bond_from<=p.period AND (e.bond_until IS NULL OR e.bond_until>=p.period) THEN e.bond_monthly ELSE 0 END FROM finance_employees e WHERE p.employee_id=e.id AND p.id=${id(b.id)} AND p.status='Draft' AND p.basic+p.bonus+p.commission-p.deduction>=CASE WHEN e.bond_from IS NOT NULL AND e.bond_from<=p.period AND (e.bond_until IS NULL OR e.bond_until>=p.period) THEN e.bond_monthly ELSE 0 END RETURNING p.id`;break;}
 case "payroll_paid":rows=await sql`UPDATE finance_payroll p SET status='Paid',paid_on=${actualDate(b.paid_on||pkDate())}::date,employee_name_snapshot=e.name,designation_snapshot=e.designation FROM finance_employees e WHERE p.employee_id=e.id AND p.id=${id(b.id)} AND p.status='Draft' RETURNING p.id`;break;
 case "expense":rows=await sql`INSERT INTO finance_expenses(category,description,amount,spent_on,reference) VALUES(${string(b.category,80)},${string(b.description,500)},${money(b.amount)},${actualDate(b.spent_on)}::date,${string(b.reference,200,false)}) RETURNING id`;break;
 case "receipt":{
  const amount=money(b.amount),invoice=id(b.invoice_id),received=date(b.received_on),method=string(b.method,80),reference=string(b.reference,200,false),key=b.request_key?string(b.request_key,100):null;
  if(received>pkDate())return bad("Payment date cannot be in the future.");
  const mode=b.payment_mode==="full"?"full":b.payment_mode==="partial"?"partial":"any";
  const previous=async()=>key?(await sql`SELECT id,invoice_id,amount,received_on::text received_on,method,reference FROM finance_receipts WHERE request_key=${key}`)[0]:null;
  const replay=(p:any)=>String(p.invoice_id)===invoice&&Number(p.amount)===amount&&p.received_on===received&&p.method===method&&p.reference===reference?NextResponse.json({ok:true,id:p.id,replayed:true}):bad("This payment request was already used. Refresh and check the payment history before recording another payment.",409);
  const prior=await previous();if(prior)return replay(prior);
  try{rows=await sql`WITH updated AS (UPDATE invoices SET paid_amount=paid_amount+${amount},status=CASE WHEN paid_amount+${amount}=total THEN 'Paid' ELSE 'Partially Paid' END,updated_at=NOW() WHERE id=${invoice} AND status IN ('Imported','Sent','Overdue','Partially Paid') AND paid_amount+${amount}<=total AND (${mode}<>'full' OR paid_amount+${amount}=total) AND (${mode}<>'partial' OR paid_amount+${amount}<total) RETURNING id) INSERT INTO finance_receipts(invoice_id,amount,received_on,method,reference,request_key) SELECT id,${amount},${received}::date,${method},${reference},${key} FROM updated RETURNING id`;}
  catch(e){const p=await previous();if(p)return replay(p);throw e;}
  if(!rows.length){const p=await previous();if(p)return replay(p);}break;
 }
 case "loan":{const employee=b.employee_id?id(b.employee_id):null;let borrower=string(b.borrower,200,!employee);if(employee){const e=await sql`SELECT name FROM finance_employees WHERE id=${employee}`;if(!e.length)throw Error("Employee does not exist.");borrower=e[0].name;}const entered=actualDate(b.request_date),given=b.already_disbursed===true;rows=await sql`INSERT INTO finance_loans(employee_id,borrower,principal,request_date,note,status,disbursed_on) VALUES(${employee},${borrower},${money(b.amount)},${entered}::date,${string(b.note,1000,false)},${given?"Disbursed":"Requested"},${given?entered:null}::date) RETURNING id`;break;}
 case "loan_stage":{if(!["Approved","Rejected","Disbursed"].includes(b.status))throw Error("Invalid loan status.");rows=await sql`UPDATE finance_loans SET status=${b.status},disbursed_on=CASE WHEN ${b.status}='Disbursed' THEN ${actualDate(b.disbursed_on||pkDate())}::date ELSE disbursed_on END WHERE id=${id(b.id)} AND ((status='Requested' AND ${b.status} IN ('Approved','Rejected')) OR (status='Approved' AND ${b.status}='Disbursed')) RETURNING id`;break;}
 case "loan_repay":{const amount=money(b.amount);rows=await sql`WITH updated AS (UPDATE finance_loans SET repaid=repaid+${amount},status=CASE WHEN repaid+${amount}=principal THEN 'Repaid' ELSE 'Disbursed' END WHERE id=${id(b.id)} AND status='Disbursed' AND repaid+${amount}<=principal RETURNING id) INSERT INTO finance_loan_repayments(loan_id,amount,received_on,note) SELECT id,${amount},${actualDate(b.received_on)}::date,${string(b.note,500,false)} FROM updated RETURNING id`;break;}
 case "sale":{const stage=string(b.stage,20);if(!["Lead","Proposal","Won","Lost"].includes(stage))throw Error("Invalid sales stage.");rows=await sql`INSERT INTO finance_sales(client,description,amount,stage,expected_on,note) VALUES(${string(b.client,200)},${string(b.description,500)},${money(b.amount,true)},${stage},${b.expected_on?date(b.expected_on):null}::date,${string(b.note,500,false)}) RETURNING id`;break;}
 case "sale_stage":{const stage=string(b.stage,20);if(!["Lead","Proposal","Won","Lost"].includes(stage))throw Error("Invalid stage.");rows=await sql`UPDATE finance_sales SET stage=${stage} WHERE id=${id(b.id)} RETURNING id`;break;}
 case "commission":{const kind=string(b.kind,10),basis=string(b.basis,10),rate=money(b.rate);if(!["Fixed","Percent"].includes(kind)||!["Invoiced","Collected"].includes(basis)||kind==="Percent"&&rate>100)throw Error("Enter a valid commission rate or amount.");rows=await sql`INSERT INTO finance_commissions(invoice_id,recipient,kind,rate,basis,amount,created_on,note,repeat_on_recurring) SELECT id,${string(b.recipient,200)},${kind},${rate},${basis},CASE WHEN ${kind}='Percent' THEN ROUND(total*${rate}/100,2) ELSE ${rate} END,${date(b.created_on||pkDate())}::date,${string(b.note,500,false)},${b.repeat_on_recurring===true} FROM invoices WHERE id=${id(b.invoice_id)} AND total>0 AND status NOT IN ('Cancelled','Review') ON CONFLICT(invoice_id,recipient) DO NOTHING RETURNING id`;break;}
 case "commission_repeat":rows=await sql`UPDATE finance_commissions SET repeat_on_recurring=${b.repeat_on_recurring===true} WHERE id=${id(b.id)} RETURNING id`;break;
 case "commission_pay":{const amount=money(b.amount);rows=await sql`WITH updated AS (UPDATE finance_commissions c SET paid=c.paid+${amount} FROM invoices i WHERE c.invoice_id=i.id AND c.id=${id(b.id)} AND i.status NOT IN ('Draft','Cancelled','Review') AND c.paid+${amount}<=CASE WHEN c.basis='Invoiced' THEN c.amount WHEN i.total>0 THEN ROUND(c.amount*LEAST(i.paid_amount/i.total,1),2) ELSE 0 END RETURNING c.id) INSERT INTO finance_commission_payments(commission_id,amount,paid_on,reference) SELECT id,${amount},${actualDate(b.paid_on)}::date,${string(b.reference,200,false)} FROM updated RETURNING id`;break;}
 case "recurring":{const day=Number(b.day);if(!Number.isInteger(day)||day<1||day>31)throw Error("Choose billing day 1–31.");rows=await sql`INSERT INTO finance_recurring(source_invoice_id,label,active,start_month,day) SELECT id,${string(b.label,160)},${b.active===true},${month(b.start_month)},${day} FROM invoices WHERE id=${id(b.source_invoice_id)} AND status NOT IN ('Cancelled','Review','Draft') ON CONFLICT(source_invoice_id) DO UPDATE SET label=EXCLUDED.label,active=EXCLUDED.active,start_month=EXCLUDED.start_month,day=EXCLUDED.day RETURNING id`;break;}
 case "recurring_toggle":rows=await sql`UPDATE finance_recurring SET active=${b.active===true} WHERE id=${id(b.id)} RETURNING id`;break;
 case "recurring_generate":return NextResponse.json({count:(await generateRecurring(month(b.period))).length});
 default:return bad("Unknown finance action.");
 }
 if(!rows.length)return bad("No record changed. Check its status, amount or remaining balance.",409);
 return NextResponse.json({ok:true,id:rows[0].id});
 }catch(e){console.error("[finance write]",e);return bad(e instanceof Error&&/Enter|Select|valid|Choose|Required|does not exist/.test(e.message)?e.message:"Unable to save record. Check the entered details.");}
}

