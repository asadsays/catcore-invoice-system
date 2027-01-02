export type BillingInput = { mode: "monthly"|"prorata"; start_date:string; end_date:string };
export type BillingDetails = BillingInput & { days:number; month_days:number };
const dayMs=86400000;
export const validDate=(value:unknown):value is string=>{
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
};
export function monthRange(period:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw Error("Select a valid billing month.");
 const [y,m]=period.split("-").map(Number);
 const last=new Date(Date.UTC(y,m,0)).getUTCDate();
 return {start_date:period+"-01",end_date:period+"-"+String(last).padStart(2,"0")};
}
export function normalizeBilling(input:BillingInput):BillingDetails{
 if(!input||!["monthly","prorata"].includes(input.mode)||!validDate(input.start_date)||!validDate(input.end_date))throw Error("Choose valid service dates.");
 const start=input.start_date,end=input.end_date,month=start.slice(0,7);
 if(end.slice(0,7)!==month||end<start)throw Error("Service dates must be in one month, with end on or after start. Add another line for another month.");
 const range=monthRange(month),month_days=Number(range.end_date.slice(-2));
 if(input.mode==="monthly"&&(start!==range.start_date||end!==range.end_date))throw Error("Full-month billing must cover the entire calendar month.");
 const days=Math.round((Date.parse(end)-Date.parse(start))/dayMs)+1;
 return {mode:input.mode,start_date:start,end_date:end,days,month_days};
}
const dateLabel=(s:string)=>new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(s+"T00:00:00Z"));
export function billingLabel(b?:BillingInput|null){
 if(!b)return "";
 try{const x=normalizeBilling(b);return (x.mode==="prorata"?"Pro-rata · ":"Service period · ")+Number(x.start_date.slice(-2))+"–"+dateLabel(x.end_date)+(x.mode==="prorata"?" · "+x.days+"/"+x.month_days+" days":"");}catch{return "";}
}
export function singleBillingMonth(items:{billing?:BillingInput|null}[]){
 const periods=[...new Set(items.flatMap(i=>i.billing?[i.billing.start_date.slice(0,7)]:[]))];
 return periods.length===1?periods[0]:null;
}
// A first/last partial month must never accidentally become a permanent monthly charge.
export function recurringBilling(item:{billing?:BillingInput|null},period:string):BillingInput|undefined{
 return item.billing?{mode:"monthly",...monthRange(period)}:undefined;
}
