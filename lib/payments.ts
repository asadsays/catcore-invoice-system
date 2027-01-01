import { getSql, ensureSchema } from "@/lib/db";
export type Bank = {
  id: string;
  name: string;
  title: string;
  account: string;
  iban: string;
  is_default: boolean;
};
let paymentSchemaPromise:Promise<void>|null=null;
export async function paymentSchema() {
  if(paymentSchemaPromise)return paymentSchemaPromise;
  paymentSchemaPromise=(async()=>{
  await ensureSchema();
  const sql = getSql();
  await sql`CREATE TABLE IF NOT EXISTS invoice_payment_settings (id INTEGER PRIMARY KEY CHECK(id=1),banks JSONB NOT NULL DEFAULT '[]')`;
  await sql`CREATE TABLE IF NOT EXISTS invoice_public_links (invoice_id BIGINT PRIMARY KEY REFERENCES invoices(id),token TEXT UNIQUE NOT NULL)`;
  await sql`ALTER TABLE invoice_public_links ADD COLUMN IF NOT EXISTS short_token TEXT`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS invoice_public_links_short_token_idx ON invoice_public_links(short_token) WHERE short_token IS NOT NULL`;
  })().catch(e=>{paymentSchemaPromise=null;throw e;});return paymentSchemaPromise;
}
export async function getBanks(): Promise<Bank[]> {
  await paymentSchema();
  const rows =
    await getSql()`SELECT banks FROM invoice_payment_settings WHERE id=1`;
  return (rows[0]?.banks || []) as Bank[];
}

