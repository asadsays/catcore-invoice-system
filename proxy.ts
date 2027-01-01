import { NextRequest, NextResponse } from "next/server";
import { sessionInfo,setSession } from "@/lib/auth";
const headers={"Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Cache-Control":"private, no-store"};
export async function proxy(request:NextRequest){
 const {pathname}=request.nextUrl;
 if(pathname==="/login"||/^\/invoice\/[a-f0-9]{64}$/.test(pathname)||/^\/i\/[A-Za-z0-9_-]{22}$/.test(pathname)||pathname.startsWith("/api/auth/")||pathname==="/api/health"||pathname==="/api/finance/cron")return NextResponse.next({headers});
 const session=await sessionInfo(request);
 if(session.valid){
  const response=NextResponse.next({headers});
  if(session.renew)return setSession(response,true);
  return response;
 }
 if(pathname.startsWith("/api/"))return NextResponse.json({error:"Your session expired. Sign in again, then retry."},{status:401,headers});
 return NextResponse.redirect(new URL("/login",request.url));
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico).*)"]};
