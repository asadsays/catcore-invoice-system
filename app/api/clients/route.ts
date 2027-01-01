import {NextResponse} from "next/server";
import {ensureSchema,getSql,num,first} from "@/lib/db";
import {requireAuth} from "@/lib/auth";
import {clientNtn,isCompanyNtn,contactEmails,contactPhones,emailValid,phoneValid} from "@/lib/client-contacts";
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
async function save(req:Request,edit:boolean){
 try{
  const denied=await requireAuth(req);if(denied)return denied;
  const b=await req.json();if((edit&&!/^\d+$/.test(String(b.id)))||!b.contact_name?.trim()||!b.company_name?.trim())return fail("Contact and company are required.");
  if(isCompanyNtn(b.ntn))return fail("That is Catcore Solutions’ NTN. Leave client NTN blank or enter the client’s own NTN.");
  await ensureSchema();const sql=getSql(),existing=edit?(await sql`SELECT * FROM clients WHERE id=${b.id}`)[0]:null;
  if(edit&&!existing)return fail("Client not found.",404);
  const emails=contactEmails({email:b.email,additional_emails:b.additional_emails??existing?.additional_emails}),phones=contactPhones({phone:b.phone,additional_phones:b.additional_phones??existing?.additional_phones});
  if(emails.length>10||emails.some(x=>!emailValid(x)))return fail("Enter up to 10 valid email addresses.");
  if(phones.length>10||phones.some(x=>!phoneValid(x)))return fail("Enter up to 10 valid WhatsApp numbers.");
  const contact=b.contact_name.trim(),company=b.company_name.trim(),address=String(b.address||"").trim(),ntn=clientNtn(b.ntn),tax=num(b.default_tax),email=emails[0]||"",phone=phones[0]||"",moreEmails=JSON.stringify(emails.slice(1)),morePhones=JSON.stringify(phones.slice(1));
  const r=edit?await sql`UPDATE clients SET contact_name=${contact},company_name=${company},email=${email},phone=${phone},additional_emails=${moreEmails}::jsonb,additional_phones=${morePhones}::jsonb,address=${address},ntn=${ntn},default_tax=${tax} WHERE id=${b.id} RETURNING *`:await sql`INSERT INTO clients(contact_name,company_name,email,phone,additional_emails,additional_phones,address,ntn,default_tax) VALUES(${contact},${company},${email},${phone},${moreEmails}::jsonb,${morePhones}::jsonb,${address},${ntn},${tax}) RETURNING *`;
  return NextResponse.json(first(r),{status:edit?200:201});
 }catch(e){console.error("[clients]",e);return fail("Unable to save client.",500);}
}
export async function POST(req:Request){return save(req,false);}
export async function PATCH(req:Request){return save(req,true);}
