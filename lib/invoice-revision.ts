// Currency is calculated in integer paisa to avoid remainder errors.
export function invoiceCents(value: unknown): number {
  const raw=String(value??"").trim();
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error("Enter a valid PKR amount with at most two decimal places.");
  const [whole,fraction=""]=raw.split(".");
  const cents=Number(whole)*100+Number(fraction.padEnd(2,"0"));
  if(!Number.isSafeInteger(cents)||cents>1e12)throw Error("Amount is too large.");
  return cents;
}
export function revisionAmounts(current:unknown,value:unknown,mode:"final"|"discount"="final"){
  const previous=invoiceCents(current),entered=invoiceCents(value);
  const target=mode==="final"?entered:previous-entered;
  if(target<=0||target>=previous)throw Error("New payable must be greater than zero and below the current total.");
  return {previous:previous/100,discount:(previous-target)/100,final:target/100};
}
export function issuedRevisionLabel(inv:{issued_revision?:unknown}) {
  const revision=Number(inv.issued_revision||0);
  return revision>0?"Revised · "+revision:"";
}
export function invoiceFilename(inv:{invoice_number?:unknown;issued_revision?:unknown}){
  const name=String(inv.invoice_number||"Invoice").replace(/[\r\n/\\]/g,"_");
  return name+(Number(inv.issued_revision||0)>0?" - Revised "+Number(inv.issued_revision):"")+".pdf";
}
