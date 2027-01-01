import { randomBytes } from "node:crypto";
import { getSql } from "./db";
import { paymentSchema } from "./payments";
export async function invoiceLink(id: string) {
  await paymentSchema();
  const rows =
    await getSql()`INSERT INTO invoice_public_links(invoice_id,token,short_token) VALUES(${id},${randomBytes(32).toString("hex")},${randomBytes(16).toString("base64url")}) ON CONFLICT(invoice_id) DO UPDATE SET short_token=COALESCE(invoice_public_links.short_token,EXCLUDED.short_token) RETURNING short_token`;
  return "https://catcore-invoice-system.vercel.app/i/" + rows[0].short_token;
}

