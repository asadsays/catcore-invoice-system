// The user chose the invoices actually issued on 31 Dec 2026, plus all 2027 onward.
export const OPENING_DATE="2026-12-31";
export const BUSINESS_START="2027-01-01";
export function invoiceDate(i:{issue_date:unknown}){return String(i.issue_date||"").slice(0,10);}
export function isOpeningInvoice(i:{issue_date:unknown}){return invoiceDate(i)===OPENING_DATE;}
export function isActiveInvoice(i:{issue_date:unknown}){return invoiceDate(i)>=OPENING_DATE;}
export function emailSent(i:{email_status?:unknown}){return ["sent","delivered","opened","clicked"].includes(String(i.email_status||"").toLowerCase());}
