import {jsPDF} from "jspdf";
import {logo} from "./brand";
import {regularFont,boldFont} from "./pdf-fonts";
export const salaryNet=(p:any)=>Math.round((Number(p.basic)+Number(p.bonus||0)+Number(p.commission||0)-Number(p.deduction||0)-Number(p.bond_deduction||0))*100)/100;
export function salarySlip(p:any){
 const doc=new jsPDF({format:"a4",unit:"mm",compress:true,putOnlyUsedFonts:true});
 doc.addFileToVFS("Catcore-Regular.ttf",regularFont);doc.addFont("Catcore-Regular.ttf","Catcore","normal");doc.addFileToVFS("Catcore-Bold.ttf",boldFont);doc.addFont("Catcore-Bold.ttf","Catcore","bold");
 const font=(size:number,bold=false,teal=false)=>{doc.setFont("Catcore",bold?"bold":"normal");doc.setFontSize(size);doc.setTextColor(teal?7:30,teal?157:44,teal?183:52);};
 const money=(v:any)=>"PKR "+Number(v||0).toLocaleString("en-PK",{minimumFractionDigits:2,maximumFractionDigits:2});
 const period=new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(p.period+"-01T00:00:00Z"));
 const safe=(v:any,w:number)=>doc.splitTextToSize(String(v||"—"),w) as string[];
 doc.setFillColor(7,157,183);doc.rect(20,20,170,2.5,"F");doc.addImage(logo,"PNG",139,31,46,18.4);
 font(28,true,true);doc.text("Salary Slip",25,49);font(12);doc.text(period,25,58);
 doc.setDrawColor(222,230,232);doc.line(25,67,185,67);
 font(10,true,true);doc.text("Employee",25,76);font(13,true);const names=safe(p.name,155);doc.text(names,25,84);let y=84+names.length*5.5;
 font(10);const designation=safe(p.designation||"Designation not recorded",155);doc.text(designation,25,y);y+=designation.length*5.5+4;
 doc.text("Payment date: "+String(p.paid_on).slice(0,10),25,y);y+=13;
 font(11,true,true);doc.text("Earnings and deductions",25,y);doc.text("Amount (PKR)",185,y,{align:"right"});y+=8;
 for(const [label,value] of [["Basic salary",p.basic],["Bonus / allowance",p.bonus],["Commission",p.commission],["Bond deduction",-Number(p.bond_deduction||0)],["Other deductions",-Number(p.deduction||0)]]){
   doc.setDrawColor(230,235,237);doc.line(25,y+3,185,y+3);font(11);doc.text(String(label),25,y);doc.text(money(value),185,y,{align:"right"});y+=10;
 }
 doc.setFillColor(229,245,247);doc.roundedRect(25,y-1,160,18,2,2,"F");font(14,true,true);doc.text("Net salary paid",30,y+10);doc.text(money(salaryNet(p)),180,y+10,{align:"right"});y+=29;
 font(9);doc.text("Generated on request from the recorded paid salary. No funds are transferred.",25,y);
 return Buffer.from(doc.output("arraybuffer"));
}
