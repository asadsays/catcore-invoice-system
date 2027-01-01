import { NextResponse } from "next/server";
export const SESSION_COOKIE="catcore_session";
export const REMEMBER_SECONDS=60*60*24*30;
export const SHORT_SECONDS=60*60*12;
export const authConfigured=()=>Boolean(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD);
async function sign(message:string){
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(process.env.ADMIN_PASSWORD||""),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message)));
 return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
function same(a:string,b:string){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
const account=()=>String(process.env.ADMIN_EMAIL||"").toLowerCase();
export async function createSessionToken(_email?:string,remember=true){
 const expiry=Math.floor(Date.now()/1000)+(remember?REMEMBER_SECONDS:SHORT_SECONDS),mode=remember?"r":"s";
 const head=`v2.${mode}.${expiry}`;
 return head+"."+await sign(`catcore:${account()}:${head}`);
}
export async function sessionInfo(request:Request):Promise<{valid:boolean;renew:boolean}>{
 if(!authConfigured())return {valid:false,renew:false};
 const token=(request.headers.get("cookie")||"").split(";").map(p=>p.trim()).find(p=>p.startsWith(SESSION_COOKIE+"="))?.slice(SESSION_COOKIE.length+1);
 if(!token)return {valid:false,renew:false};
 if(/^[a-f0-9]{64}$/.test(token)&&Date.now()<Date.UTC(2027,0,16)){
  const valid=same(token,await sign("catcore:"+account()));
  return {valid,renew:valid};
 }
 const parts=token.split("."),expiry=Number(parts[2]),now=Math.floor(Date.now()/1000);
 if(parts.length!==4||parts[0]!=="v2"||!["r","s"].includes(parts[1])||!Number.isSafeInteger(expiry)||expiry<=now||expiry>now+REMEMBER_SECONDS+60)return {valid:false,renew:false};
 const valid=same(parts[3],await sign(`catcore:${account()}:${parts.slice(0,3).join(".")}`));
 return {valid,renew:valid&&parts[1]==="r"&&expiry-now<REMEMBER_SECONDS-60*60*24*3};
}
export async function isAuthenticated(request:Request){return (await sessionInfo(request)).valid;}
export async function requireAuth(request:Request){return await isAuthenticated(request)?null:NextResponse.json({error:"Your session expired. Sign in again, then retry."},{status:401});}
export async function setSession(response:NextResponse,remember=true){
 response.cookies.set(SESSION_COOKIE,await createSessionToken(undefined,remember),{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:remember?REMEMBER_SECONDS:SHORT_SECONDS});
 return response;
}
