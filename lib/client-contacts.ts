// Client billing contacts are private. Only the client's own NTN belongs to the client.
export const CATCORE_NTN="5270818-4";
export const isCompanyNtn=(v:unknown)=>String(v??"").replace(/\D/g,"")===CATCORE_NTN.replace(/\D/g,"");
export const clientNtn=(v:unknown)=>isCompanyNtn(v)?"":String(v??"").trim();
const extras=(v:unknown):string[]=>Array.isArray(v)?v.filter(x=>typeof x==="string"):[]; 
export const emailValid=(v:string)=>v.length<=254&&/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(v);
export const normalizeWhatsApp=(v:unknown)=>{let s=String(v??"").replace(/\D/g,"");if(s.startsWith("00"))s=s.slice(2);else if(s.startsWith("0"))s="92"+s.slice(1);else if(/^3\d{9}$/.test(s))s="92"+s;return s;};
export const phoneValid=(v:string)=>/^\d{7,15}$/.test(normalizeWhatsApp(v))&&/^[+\d()\s.-]+$/.test(v);
function unique(values:unknown[],key:(s:string)=>string){const seen=new Set<string>();const out:string[]=[];for(const v of values){const s=String(v??"").trim();if(!s)continue;const k=key(s);if(!k||seen.has(k))continue;seen.add(k);out.push(s);}return out;}
export const emailRecipients=(v:unknown)=>unique(Array.isArray(v)?v:String(v??"").split(/[,;\n]/),s=>s.toLowerCase());
export const contactEmails=(c:{email?:unknown;additional_emails?:unknown})=>unique([c.email,...extras(c.additional_emails)],s=>s.toLowerCase());
export const contactPhones=(c:{phone?:unknown;additional_phones?:unknown})=>unique([c.phone,...extras(c.additional_phones)],normalizeWhatsApp);
export function publicClient(c:any){return {contact_name:c?.contact_name||"",company_name:c?.company_name||"",address:c?.address||"",ntn:clientNtn(c?.ntn)};}
