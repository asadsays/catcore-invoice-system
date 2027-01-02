import { randomBytes } from "node:crypto";
import { getSql } from "./db";
import { paymentSchema } from "./payments";
export async function invoiceLink(id: string) {
  await paymentSchema();
  const rows =
    await getSql()`INSERT INTO invoice_public_links(invoice_id,token,short_token) VALUES(${id},${randomBytes(32).toString("hex")},${randomBytes(16).toString("base64url")}) ON CONFLICT(invoice_id) DO UPDATE SET short_token=COALESCE(invoice_public_links.short_token,EXCLUDED.short_token) RETURNING short_token`;
  return "https://finance.catcoresolutions.com/i/" + rows[0].short_token;
}

// Reading a private preview must not create or reactivate a public link.
export async function existingInvoiceLink(id: string) {
  await paymentSchema();
  const rows = await getSql()`SELECT short_token,token FROM invoice_public_links WHERE invoice_id=${id}`;
  const row=rows[0];
  if(!row)return undefined;
  return row.short_token ? "https://finance.catcoresolutions.com/i/"+row.short_token
    : "https://finance.catcoresolutions.com/invoice/"+row.token;
}
