import {NextResponse} from "next/server";
import {requireAuth} from "@/lib/auth";
import {getSql} from "@/lib/db";
import {financeSchema,money,string,date,pkDate,month} from "@/lib/finance";
export const dynamic="force-dynamic";
export async function POST(req:Request){
 const denied=await requireAuth(req);if(denied)return denied;
 try{
  await financeSchema();const body=await req.json(),sql=getSql();
  if(body.action==="commission_opening"){
   if(!Array.isArray(body.commissions)||body.commissions.length>100)throw Error("Invalid commission records.");
   const entries=body.commissions.map((c:any)=>({n:Number(c.legacy_number),recipient:string(c.recipient,200),kind:string(c.kind,10),rate:money(c.rate),note:string(c.note,500,false)}));
   if(entries.some((e:any)=>!Number.isInteger(e.n)||!["Fixed","Percent"].includes(e.kind)||e.kind==="Percent"&&e.rate>100))throw Error("Invalid commission fields.");
   const ops=entries.map((e:any)=>sql`INSERT INTO finance_commissions(invoice_id,recipient,kind,rate,basis,amount,created_on,note,repeat_on_recurring) SELECT id,${e.recipient},${e.kind},${e.rate},'Collected',CASE WHEN ${e.kind}='Percent' THEN ROUND(total*${e.rate}/100,2) ELSE ${e.rate} END,issue_date,${e.note},true FROM invoices WHERE source_key=${"sheet:"+e.n} AND status NOT IN ('Cancelled','Review') ON CONFLICT(invoice_id,recipient) DO NOTHING RETURNING id`);
   const rows=ops.length?await sql.transaction(ops):[],imported=rows.reduce((n,r)=>n+r.length,0);
   return NextResponse.json({imported,skipped:ops.length-imported,errors:[]});
  }
  if(body.action==="templates"){
   if(!Array.isArray(body.templates)||body.templates.length>50)throw Error("Invalid recurring templates.");
   const templates=body.templates.map((t:any)=>({n:Number(t.legacy_number),label:string(t.label,160),start:month(t.start_month),day:Number(t.day),active:t.active===true}));
   if(templates.some((t:any)=>!Number.isInteger(t.n)||!Number.isInteger(t.day)||t.day<1||t.day>31))throw Error("Invalid template fields.");
   const q=templates.map((t:any)=>sql`INSERT INTO finance_recurring(source_invoice_id,label,active,start_month,day) SELECT id,${t.label},${t.active},${t.start},${t.day} FROM invoices WHERE source_key=${"sheet:"+t.n} AND status<>'Review' ON CONFLICT(source_invoice_id) DO NOTHING RETURNING id`);
   const results=q.length?await sql.transaction(q):[];
   const imported=results.reduce((sum,r)=>sum+r.length,0);
   return NextResponse.json({imported,skipped:q.length-imported,errors:[]});
  }
  if(body.action==="opening"){
   if(!Array.isArray(body.employees)||!Array.isArray(body.loans)||body.employees.length>100||body.loans.length>100)throw Error("Invalid opening records.");
   const employees=body.employees.map((e:any)=>({name:string(e.name,200),salary:money(e.salary,true),note:string(e.note,1000,false)}));
   const loans=body.loans.map((l:any)=>({name:string(l.name,200),amount:money(l.amount)}));
   const operations=[...employees.map((e:any)=>sql`INSERT INTO finance_employees(name,salary,note,import_key) SELECT ${e.name},${e.salary},${e.note},${"opening-employee:"+e.name.toLowerCase()} WHERE NOT EXISTS(SELECT 1 FROM finance_employees WHERE lower(name)=lower(${e.name})) ON CONFLICT(import_key) DO NOTHING RETURNING id`),
    ...loans.map((l:any)=>sql`INSERT INTO finance_loans(employee_id,borrower,principal,request_date,status,note,import_key) SELECT (SELECT id FROM finance_employees WHERE lower(name)=lower(${l.name}) ORDER BY id LIMIT 1),${l.name},${l.amount},${pkDate()}::date,'Disbursed','Opening balance supplied by owner; actual disbursement date unknown.',${"opening-loan:"+l.name.toLowerCase()} ON CONFLICT(import_key) DO NOTHING RETURNING id`)];
   const rows=operations.length?await sql.transaction(operations):[];
   return NextResponse.json({imported:rows.reduce((sum,r)=>sum+r.length,0),skipped:operations.length-rows.reduce((sum,r)=>sum+r.length,0),errors:[]});
  }
  if(body.action==="attach_batch"){
   if(!Array.isArray(body.documents)||body.documents.length>12)throw Error("Invalid PDF batch.");
   const docs=body.documents.map((d:any)=>({n:Number(d.legacy_number),pdf:String(d.pdf||"")}));
   if(docs.some((d:any)=>!Number.isInteger(d.n)||d.n<1||d.pdf.length>1400000||!/^JVBERi0[A-Za-z0-9+/=]+$/.test(d.pdf)))throw Error("Invalid original PDF.");
   const operations=docs.map((d:any)=>sql`INSERT INTO finance_original_pdfs(invoice_id,content_base64) SELECT id,${d.pdf} FROM invoices WHERE source_key=${"sheet:"+d.n} ON CONFLICT(invoice_id) DO NOTHING RETURNING invoice_id`);
   const rows=operations.length?await sql.transaction(operations):[];
   const imported=rows.reduce((s,r)=>s+r.length,0);
   return NextResponse.json({imported,skipped:operations.length-imported,errors:[]});
  }
  if(body.action==="attach"){
   const n=Number(body.legacy_number),pdf=String(body.pdf||"");
   if(!Number.isInteger(n)||n<1||pdf.length>1400000||!/^JVBERi0[A-Za-z0-9+/=]+$/.test(pdf))throw Error("Invalid original PDF.");
   const rows=await sql`INSERT INTO finance_original_pdfs(invoice_id,content_base64) SELECT id,${pdf} FROM invoices WHERE source_key=${"sheet:"+n} ON CONFLICT(invoice_id) DO NOTHING RETURNING invoice_id`;
   return NextResponse.json({ok:true,attached:rows.length});
  }
  if(!Array.isArray(body.records)||!body.records.length||body.records.length>60)throw Error("Import 1–60 numbered invoice records at a time.");
  const records=body.records.map((b:any)=>{
   const n=Number(b.legacy_number);if(!Number.isInteger(n)||n<1||n>999999)throw Error("Invalid legacy invoice number.");
   const c=b.client||{},snapshot={company_name:string(c.company_name,250),contact_name:string(c.contact_name,200),address:string(c.address,600,false),ntn:string(c.ntn,80,false),email:"",phone:"",default_tax:0};
   if(!Array.isArray(b.line_items)||b.line_items.length<1||b.line_items.length>100)throw Error("Invalid invoice lines.");
   const lines=b.line_items.map((x:any)=>({description:string(x.description,1000),quantity:money(x.quantity),rate:money(x.rate,true),amount:money(x.amount,true),display_quantity:string(x.display_quantity,20,false)}));
   const subtotal=money(b.subtotal,true),tax_amount=money(b.tax_amount,true),discount=money(b.discount,true),delivery=money(b.delivery,true),total=money(b.total,true);
   let review=string(b.review_note,1500,false);
   if(Math.abs(lines.reduce((s:number,x:any)=>s+x.amount,0)-subtotal)>0.011||Math.abs(subtotal+tax_amount+delivery-discount-total)>0.011)review=review||"Source values need reconciliation; original amounts preserved.";
   return {n,snapshot,lines,subtotal,tax_amount,discount,delivery,total,tax_rate:money(b.tax_rate,true),issue:date(b.issue_date),notes:string(b.notes,3000,false),review};
  });
  records.sort((a:any,b:any)=>b.issue.localeCompare(a.issue)||b.n-a.n);
  const ops=records.map((r:any)=>{
    const key="sheet:"+r.n,name=r.snapshot.company_name;
    return sql`WITH existing AS (SELECT * FROM clients WHERE lower(regexp_replace(company_name,'[^a-zA-Z0-9]','','g'))=lower(regexp_replace(${name},'[^a-zA-Z0-9]','','g')) ORDER BY id LIMIT 1),
    fresh AS (INSERT INTO clients(contact_name,company_name,address,ntn) SELECT ${r.snapshot.contact_name},${name},${r.snapshot.address},${r.snapshot.ntn} WHERE NOT EXISTS(SELECT 1 FROM existing) RETURNING *),
    enriched AS (UPDATE clients SET address=CASE WHEN coalesce(clients.address,'')='' THEN ${r.snapshot.address} ELSE clients.address END,ntn=CASE WHEN coalesce(clients.ntn,'')='' THEN ${r.snapshot.ntn} ELSE clients.ntn END WHERE id IN(SELECT id FROM existing) RETURNING clients.*),
    chosen AS (SELECT * FROM enriched UNION ALL SELECT * FROM fresh)
    INSERT INTO invoices(invoice_number,legacy_number,source_key,client_id,client_snapshot,issue_date,status,line_items,subtotal,tax_rate,tax_amount,discount,delivery,total,notes,review_note)
    SELECT ${"Catcore invoice "+r.n},${r.n},${key},id,${JSON.stringify(r.snapshot)}::jsonb || jsonb_build_object('id',id,'email',email,'phone',phone),${r.issue}::date,${r.review?"Review":"Imported"},${JSON.stringify(r.lines)}::jsonb,${r.subtotal},${r.tax_rate},${r.tax_amount},${r.discount},${r.delivery},${r.total},${r.notes},${r.review} FROM chosen ON CONFLICT(source_key) DO NOTHING RETURNING id`;
  });
  const results=await sql.transaction(ops);
  const outcomes=results.map((rows,i)=>({number:records[i].n,imported:rows.length===1,error:undefined as string|undefined}));
  await sql`UPDATE finance_invoice_counter SET last_number=GREATEST(last_number,COALESCE((SELECT MAX(legacy_number) FROM invoices),0)) WHERE id=1`;
  return NextResponse.json({imported:outcomes.filter(x=>x.imported).length,skipped:outcomes.filter(x=>!x.imported&&!x.error).length,errors:outcomes.filter(x=>x.error),outcomes});
 }catch(e){console.error("[finance import]",e);return NextResponse.json({error:e instanceof Error&&/Invalid|Import|Required|Enter/.test(e.message)?e.message:"Import failed."},{status:400});}
}
