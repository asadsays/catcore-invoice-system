import {jsPDF} from "jspdf";
import {regularFont,boldFont} from "./pdf-fonts";
import QRCode from "qrcode";
import {logo} from "./brand";
import type {Bank} from "./payments";
import {CATCORE_NTN,clientNtn} from "./client-contacts";
import {invoiceDateLabel as date} from "./invoice-sharing";
import {billingLabel} from "./billing";
const money=(n:unknown)=>"Rs"+Number(n||0).toLocaleString("en-PK",{maximumFractionDigits:2});
export async function invoicePdf(inv:any,banks:Bank[],url?:string){
 const doc=new jsPDF({format:"a4",unit:"mm",compress:true,putOnlyUsedFonts:true});const left=31,right=179,width=148;
 doc.addFileToVFS("Catcore-Regular.ttf",regularFont);doc.addFont("Catcore-Regular.ttf","Catcore","normal");doc.addFileToVFS("Catcore-Bold.ttf",boldFont);doc.addFont("Catcore-Bold.ttf","Catcore","bold");
 const text=(size=10,bold=false,cyan=false)=>{doc.setFont("Catcore",bold?"bold":"normal");doc.setFontSize(size);if(cyan)doc.setTextColor(7,157,183);else doc.setTextColor(60,60,60);};
 let y=0;
 const header=(continued=false)=>{text(9);doc.text("Catcore Invoice",8,10);doc.text(String(inv.invoice_number||"DRAFT - pending approval"),202,10,{align:"right"});doc.setFillColor(7,157,183);doc.rect(20,19,170,2.4,"F");doc.addImage(logo,"PNG",132,37,51,20.4);text(9);doc.text("Catcore NTN: "+CATCORE_NTN,right,63,{align:"right"});text(28,true,true);doc.text(inv.superseded?"Superseded Invoice":Number(inv.issued_revision||0)>0?"Revised Invoice":"Invoice",left,67);text(12,true,true);doc.text("Submitted on "+date(inv.issue_date),left,76);if(inv.due_date){text(10);doc.text("Due "+date(inv.due_date),right,76,{align:"right"});}if(inv.superseded){text(9,true,true);doc.text("Archived version - Do not pay",left,83);}else if(Number(inv.issued_revision||0)>0){text(9,true,true);doc.text("Revision "+inv.issued_revision+" - "+date(inv.revised_at)+" - Supersedes previous version",left,83);}y=89;if(continued){text(10,true);doc.text("Continued",left,y);y+=9;}};
 const room=(h:number)=>{if(y+h>248){doc.addPage();header(true);}};
 const wrap=(v:unknown,w:number)=>doc.splitTextToSize(String(v||""),w) as string[];
 const write=(v:unknown,x:number,w:number,leading=4.5)=>{for(const l of wrap(v,w)){room(leading);doc.text(l,x,y);y+=leading;}};
 header();text(12,true);doc.text("Invoice to",left,y);y+=7;text(10);
 const client=inv.client_snapshot||{};
 for(const v of [client.contact_name,client.company_name,client.address])if(v)write(v,left,105);
 if(clientNtn(client.ntn)){text(10,true);doc.text("Client NTN",right,y-7,{align:"right"});text(10);doc.text(clientNtn(client.ntn),right,y,{align:"right"});}
 y+=9;doc.setDrawColor(185,185,185);doc.line(left,y,right,y);y+=11;
 const tableHead=()=>{room(10);text(10.5,true,true);doc.text("Description",left,y);doc.text("Qty",125,y,{align:"right"});doc.text("Unit price",151,y,{align:"right"});doc.text("Total price",right,y,{align:"right"});y+=6;text(9.5);};
 tableHead();let count=0;
 const row=(desc:string,qty:string,rate:string,total:string)=>{
  text(9.5);const all=wrap(desc,77);
  for(let pos=0;pos<all.length;){const chunk=all.slice(pos,pos+23),height=Math.max(6,chunk.length*4.1+2.1);if(y+height>248){doc.addPage();header(true);tableHead();}if(count%2===0){doc.setFillColor(242,242,242);doc.rect(left-1,y-3.8,width+1,height,"F");}text(9.5);doc.text(chunk,left,y,{lineHeightFactor:1.24});if(pos===0){doc.text(qty,125,y,{align:"right"});doc.text(rate,151,y,{align:"right"});doc.text(total,right,y,{align:"right"});}y+=height;pos+=chunk.length;}count++;
 };
 for(const item of inv.line_items||[]){row(String(item.description)+(item.billing?"\n"+billingLabel(item.billing):""),String(item.display_quantity||item.quantity),money(item.rate),money(item.amount??Number(item.quantity)*Number(item.rate)));if(Number(item.card_tax_amount)>0)row("Card tax ("+item.card_tax_rate+"%) – "+item.description,"","",""+money(item.card_tax_amount));}
 y+=2;doc.line(left,y,right,y);y+=8;
 const cardTax=(inv.line_items||[]).reduce((s:number,x:any)=>s+Number(x.card_tax_amount||0),0);
 const totals:[string,unknown][]=[["Subtotal",inv.subtotal]];if(Number(inv.discount))totals.push(["Discount",-Number(inv.discount)]);if(cardTax)totals.push(["Card tax",cardTax]);totals.push(["Tax",inv.tax_amount]);if(Number(inv.delivery))totals.push(["Delivery",inv.delivery]);if(Number(inv.revision_discount))totals.push(["One-time discount",-Number(inv.revision_discount)]);
 text(9);const notes=wrap(inv.notes||"",78);room(Math.min(70,Math.max((totals.length+2)*6,notes.length*4.5+10)));
 const baseY=y;let ty=y;
 for(const [label,value] of totals){text(10,false,true);doc.text(label,151,ty,{align:"right"});text(10,true);doc.text(money(value),right,ty,{align:"right"});ty+=6;}
 text(17,true,true);doc.text(money(inv.total),right,ty+2,{align:"right"});ty+=9;
 text(9);doc.text("Notes:",left,y);y+=5;for(const line of notes){room(4.5);doc.text(line,left,y);y+=4.5;}
 // Account for notes and totals occupying the same band, unless notes have flowed to another page.
 if(y>=baseY)y=Math.max(y,ty);y+=7;
 const b=banks.find(x=>x.is_default);const pay=b?[b.name,b.title,b.account?"Account: "+b.account:"",b.iban?"IBAN: "+b.iban:""].filter(Boolean):["Contact info@catcoresolutions.com for payment details."];
 room(36);text(10,true);doc.text("Official bank transfer",left,y);y+=5;text(9);
 for(const p of pay)write(p,left,url?105:148);
 if(url){let qrY=Math.max(221,y+2);if(qrY+23>278){doc.addPage();header(true);qrY=228;}const qr=await QRCode.toDataURL(url,{margin:1,errorCorrectionLevel:"M",width:360});doc.addImage(qr,"PNG",155,qrY,24,24);text(8,false,true);doc.textWithLink("View invoice & payment options",left,qrY+13,{url});doc.link(155,qrY,24,24,{url});}
 const pages=doc.getNumberOfPages();for(let p=1;p<=pages;p++){doc.setPage(p);text(8);doc.text("Catcore Solutions | info@catcoresolutions.com",8,289);doc.text(String(p)+" / "+pages,202,289,{align:"right"});}
 return Buffer.from(doc.output("arraybuffer"));
}

