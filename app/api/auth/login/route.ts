import { NextResponse } from "next/server";
import { authConfigured,setSession } from "@/lib/auth";
export async function POST(request:Request){
 try{
  if(!authConfigured())return NextResponse.json({error:"Admin login is not configured in Vercel yet."},{status:503});
  const b=await request.json();
  if(String(b.email||"").trim().toLowerCase()!==process.env.ADMIN_EMAIL?.toLowerCase()||String(b.password||"")!==process.env.ADMIN_PASSWORD)return NextResponse.json({error:"The email or password is incorrect."},{status:401});
  return setSession(NextResponse.json({ok:true}),b.remember!==false);
 }catch{return NextResponse.json({error:"Unable to sign in. Please try again."},{status:500});}
}
