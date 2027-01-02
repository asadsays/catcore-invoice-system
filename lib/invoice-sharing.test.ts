import assert from "node:assert/strict";
import {invoiceDateLabel,whatsappInvoiceMessage,whatsappChatUrl} from "./invoice-sharing.ts";
assert.equal(invoiceDateLabel(new Date("2026-12-31T00:00:00Z")),"31/Dec/2026");
assert.equal(invoiceDateLabel("2026-12-31"),"31/Dec/2026");
assert.equal(invoiceDateLabel("2026-12-31T00:00:00.000Z"),"31/Dec/2026");
assert.equal(invoiceDateLabel("Thu Dec 31 2026 00:00:00 GMT+0000"),"31/Dec/2026");
assert.equal(invoiceDateLabel("2026-02-30"),"—");
assert.equal(invoiceDateLabel(new Date(NaN)),"—");
assert.equal(invoiceDateLabel(null),"—");
const link="https://finance.catcoresolutions.com/i/abcdefghijklmnopqrstuv";
const message=whatsappInvoiceMessage("Test Client","TEST-001","Rs50,000",link);
assert.ok(message.includes(link));
for(const mobile of [true,false]) for(const number of ["923001234567",""]){
 const url=new URL(whatsappChatUrl(number,mobile,message));
 assert.equal(url.searchParams.get("text"),message);
 assert.equal(url.hostname,mobile?"wa.me":"web.whatsapp.com");
 if(!mobile)assert.equal(url.searchParams.get("phone"),number||null);
}
console.log("Invoice dates and all WhatsApp draft variants passed.");
