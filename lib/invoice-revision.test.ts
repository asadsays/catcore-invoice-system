import assert from "node:assert/strict";
import {revisionAmounts,invoiceCents,invoiceFilename,issuedRevisionLabel} from "./invoice-revision";
import {recurringCalculation} from "./finance";
import {whatsappInvoiceMessage} from "./invoice-sharing";
import {invoicePdf} from "./invoice-pdf";
async function run(){
 assert.deepEqual(revisionAmounts("38709.68","30000","final"),{previous:38709.68,discount:8709.68,final:30000});
 assert.deepEqual(revisionAmounts("38709.68","8709.68","discount"),{previous:38709.68,discount:8709.68,final:30000});
 assert.throws(()=>revisionAmounts("38709.68","40000"));assert.throws(()=>revisionAmounts("38709.68","0"));assert.throws(()=>invoiceCents("0.123"));
 const source={line_items:[{description:"Social Media Marketing Retainer (Dec-26)",quantity:1,rate:50000,billing:{mode:"prorata",start_date:"2026-12-08",end_date:"2026-12-31"}}],tax_rate:0,discount:0,delivery:0,total:30000,revision_discount:8709.68,issued_revision:1};
 assert.equal(recurringCalculation(source,"2027-01").total,50000);
 assert.equal(invoiceFilename({invoice_number:"Catcore invoice 1143",issued_revision:1}),"Catcore invoice 1143 - Revised 1.pdf");
 assert.equal(issuedRevisionLabel(source),"Revised · 1");assert.match(whatsappInvoiceMessage("Client","Catcore invoice 1143","Rs30,000","https://example.com",1),/revised.*previous version/);
 const calculated=recurringCalculation(source,"2027-01");
 const pdf=await invoicePdf({...source,invoice_number:"Catcore invoice 1143",client_snapshot:{company_name:"Sample",contact_name:"Sample Client"},issue_date:"2026-12-31",revised_at:"2027-01-02",subtotal:38709.68,tax_amount:0,line_items:[{description:"Social media",quantity:24/31,rate:50000,amount:38709.68}]},[]);
 assert.equal(pdf.subarray(0,4).toString(),"%PDF");assert.ok(pdf.length>5000);
 console.log("Issued revision exact cents, recurring amount preservation, revised sharing and PDF tests passed.");
}
run().catch(e=>{console.error(e);process.exit(1);});
