import { ensureSchema, ensureClientContactsSchema, getSql } from "./db";
import { calculateInvoice } from "./calculations";
import { recurringBilling } from "./billing";
let schema: Promise<void> | null = null;
export const pkDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export const monthEnd=(period:string)=>{
 const [y,m]=period.split("-").map(Number);
 return period+"-"+String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,"0");
};
export const money=(v:unknown,allowZero=false)=>{const n=Number(v);if(!Number.isFinite(n)||n<0||(!allowZero&&n===0)||n>1e10)throw Error("Enter a valid PKR amount.");return Math.round(n*100)/100;};
export const string=(v:unknown,max=300,required=true)=>{const s=String(v??"").trim();if((required&&!s)||s.length>max)throw Error("Required text is missing or too long.");return s;};
export const date=(v:unknown)=>{const s=String(v||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||Number.isNaN(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw Error("Enter a valid date.");return s;};
export const actualDate=(v:unknown,today=pkDate())=>{const d=date(v);if(d>today)throw Error("Enter an actual payment date, not a future date.");return d;};
export const month=(v:unknown)=>{const s=String(v||"");if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(s))throw Error("Enter a valid month.");return s;};
export const id=(v:unknown)=>{const s=String(v||"");if(!/^\d{1,15}$/.test(s)||s==="0")throw Error("Select a record.");return s;};
export async function financeSchema(){
 if(schema)return schema;
 schema=(async()=>{
  const sql=getSql();
  const existing=await sql`SELECT to_regclass('public.finance_schema_v7') version7,to_regclass('public.finance_schema_v6') version6,to_regclass('public.finance_schema_v5') version5,to_regclass('public.finance_schema_v4') version4,to_regclass('public.finance_schema_v3') marker,to_regclass('public.invoices') invoice_table`;
  if(existing[0]?.version7){await ensureClientContactsSchema();return;}
  if(!existing[0]?.marker){
  if(!existing[0]?.invoice_table)await ensureSchema();
  await sql.transaction([
  sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS source_key TEXT UNIQUE, ADD COLUMN IF NOT EXISTS legacy_number INTEGER, ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS recurring_key TEXT UNIQUE, ADD COLUMN IF NOT EXISTS billing_period TEXT`,
  sql`CREATE TABLE IF NOT EXISTS finance_invoice_counter(id INTEGER PRIMARY KEY CHECK(id=1), last_number INTEGER NOT NULL DEFAULT 0)`,
  sql`INSERT INTO finance_invoice_counter(id,last_number) VALUES(1,0) ON CONFLICT DO NOTHING`,
  sql`CREATE TABLE IF NOT EXISTS finance_original_pdfs(invoice_id BIGINT PRIMARY KEY REFERENCES invoices(id), content_base64 TEXT NOT NULL)`,
  sql`CREATE TABLE IF NOT EXISTS finance_employees(id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, designation TEXT NOT NULL DEFAULT '', salary NUMERIC(14,2) NOT NULL CHECK(salary>=0), joined DATE, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW())`,
  sql`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS import_key TEXT UNIQUE`,
  sql`CREATE TABLE IF NOT EXISTS finance_payroll(id BIGSERIAL PRIMARY KEY, employee_id BIGINT NOT NULL REFERENCES finance_employees(id), period TEXT NOT NULL, basic NUMERIC(14,2) NOT NULL CHECK(basic>=0), bonus NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(bonus>=0), deduction NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(deduction>=0), status TEXT NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Paid')), paid_on DATE, note TEXT DEFAULT '', UNIQUE(employee_id,period), CHECK(basic+bonus>=deduction))`,
  sql`CREATE TABLE IF NOT EXISTS finance_loans(id BIGSERIAL PRIMARY KEY, employee_id BIGINT REFERENCES finance_employees(id), borrower TEXT NOT NULL, principal NUMERIC(14,2) NOT NULL CHECK(principal>0), repaid NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(repaid>=0 AND repaid<=principal), request_date DATE NOT NULL, disbursed_on DATE, status TEXT NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested','Approved','Disbursed','Repaid','Rejected')), note TEXT NOT NULL DEFAULT '')`,
  sql`ALTER TABLE finance_loans ADD COLUMN IF NOT EXISTS import_key TEXT UNIQUE`,
  sql`CREATE TABLE IF NOT EXISTS finance_loan_repayments(id BIGSERIAL PRIMARY KEY,loan_id BIGINT NOT NULL REFERENCES finance_loans(id),amount NUMERIC(14,2) NOT NULL CHECK(amount>0),received_on DATE NOT NULL,note TEXT DEFAULT '')`,
  sql`CREATE TABLE IF NOT EXISTS finance_receipts(id BIGSERIAL PRIMARY KEY,invoice_id BIGINT NOT NULL REFERENCES invoices(id),amount NUMERIC(14,2) NOT NULL CHECK(amount>0),received_on DATE NOT NULL,method TEXT NOT NULL,reference TEXT DEFAULT '',created_at TIMESTAMPTZ DEFAULT NOW())`,
  sql`CREATE TABLE IF NOT EXISTS finance_expenses(id BIGSERIAL PRIMARY KEY,category TEXT NOT NULL,description TEXT NOT NULL,amount NUMERIC(14,2) NOT NULL CHECK(amount>0),spent_on DATE NOT NULL,reference TEXT DEFAULT '',created_at TIMESTAMPTZ DEFAULT NOW())`,
  sql`CREATE TABLE IF NOT EXISTS finance_sales(id BIGSERIAL PRIMARY KEY,client TEXT NOT NULL,description TEXT NOT NULL,amount NUMERIC(14,2) NOT NULL CHECK(amount>=0),stage TEXT NOT NULL CHECK(stage IN ('Lead','Proposal','Won','Lost')), expected_on DATE,note TEXT DEFAULT '')`,
  sql`CREATE TABLE IF NOT EXISTS finance_recurring(id BIGSERIAL PRIMARY KEY,source_invoice_id BIGINT NOT NULL UNIQUE REFERENCES invoices(id),label TEXT NOT NULL,active BOOLEAN NOT NULL DEFAULT FALSE,start_month TEXT NOT NULL,day INTEGER NOT NULL DEFAULT 31 CHECK(day BETWEEN 1 AND 31),created_at TIMESTAMPTZ DEFAULT NOW())`,
  sql`CREATE TABLE IF NOT EXISTS finance_commissions(id BIGSERIAL PRIMARY KEY,invoice_id BIGINT NOT NULL REFERENCES invoices(id),recipient TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('Fixed','Percent')),rate NUMERIC(14,2) NOT NULL CHECK(rate>0),basis TEXT NOT NULL CHECK(basis IN ('Invoiced','Collected')),amount NUMERIC(14,2) NOT NULL CHECK(amount>0),paid NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(paid>=0 AND paid<=amount),created_on DATE NOT NULL,note TEXT NOT NULL DEFAULT '',UNIQUE(invoice_id,recipient))`,
  sql`ALTER TABLE finance_commissions ADD COLUMN IF NOT EXISTS repeat_on_recurring BOOLEAN NOT NULL DEFAULT FALSE`,
  sql`CREATE TABLE IF NOT EXISTS finance_commission_payments(id BIGSERIAL PRIMARY KEY,commission_id BIGINT NOT NULL REFERENCES finance_commissions(id),amount NUMERIC(14,2) NOT NULL CHECK(amount>0),paid_on DATE NOT NULL,reference TEXT DEFAULT '')`,
  sql`CREATE TABLE IF NOT EXISTS finance_schema_v3(id INTEGER PRIMARY KEY)`]);}
  if(!existing[0]?.version4)await sql.transaction([
    sql`ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS request_key TEXT`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS finance_receipts_request_key ON finance_receipts(request_key) WHERE request_key IS NOT NULL`,
    sql`CREATE TABLE IF NOT EXISTS finance_month_end_reminders(period TEXT PRIMARY KEY,attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),sent_at TIMESTAMPTZ,provider_id TEXT,error TEXT)`,
    sql`CREATE TABLE IF NOT EXISTS finance_schema_v4(id INTEGER PRIMARY KEY)`
  ]);
  if(!existing[0]?.version5)await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(52708185)`,
    sql`CREATE TABLE IF NOT EXISTS finance_invoice_revisions(id BIGSERIAL PRIMARY KEY,invoice_id BIGINT NOT NULL REFERENCES invoices(id),previous_snapshot JSONB NOT NULL,revised_snapshot JSONB NOT NULL,reason TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
    sql`CREATE INDEX IF NOT EXISTS finance_invoice_revisions_invoice_idx ON finance_invoice_revisions(invoice_id,id)`,
    sql`CREATE TABLE IF NOT EXISTS finance_schema_v5(id INTEGER PRIMARY KEY)`
  ]);
  if(!existing[0]?.version6)await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(52708186)`,
    sql`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS bond_monthly NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(bond_monthly>=0), ADD COLUMN IF NOT EXISTS bond_from TEXT, ADD COLUMN IF NOT EXISTS bond_until TEXT, ADD COLUMN IF NOT EXISTS change_reason TEXT NOT NULL DEFAULT ''`,
    sql`ALTER TABLE finance_payroll ADD COLUMN IF NOT EXISTS commission NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(commission>=0), ADD COLUMN IF NOT EXISTS bond_deduction NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(bond_deduction>=0), ADD COLUMN IF NOT EXISTS employee_name_snapshot TEXT, ADD COLUMN IF NOT EXISTS designation_snapshot TEXT`,
    sql`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='finance_payroll_net_nonnegative' AND conrelid='finance_payroll'::regclass) THEN ALTER TABLE finance_payroll ADD CONSTRAINT finance_payroll_net_nonnegative CHECK(basic+bonus+commission>=deduction+bond_deduction); END IF; END $$`,
    sql`CREATE TABLE IF NOT EXISTS finance_employee_history(id BIGSERIAL PRIMARY KEY,employee_id BIGINT NOT NULL REFERENCES finance_employees(id),payroll_id BIGINT,period TEXT,event TEXT NOT NULL,before_snapshot JSONB,after_snapshot JSONB,reason TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
    sql`CREATE INDEX IF NOT EXISTS finance_employee_history_employee_idx ON finance_employee_history(employee_id,id DESC)`,
    sql`CREATE OR REPLACE FUNCTION finance_record_employee_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF OLD.salary IS DISTINCT FROM NEW.salary OR OLD.bond_monthly IS DISTINCT FROM NEW.bond_monthly OR OLD.bond_from IS DISTINCT FROM NEW.bond_from OR OLD.bond_until IS DISTINCT FROM NEW.bond_until THEN
       INSERT INTO finance_employee_history(employee_id,period,event,before_snapshot,after_snapshot,reason) VALUES(NEW.id,to_char(NOW() AT TIME ZONE 'Asia/Karachi','YYYY-MM'),CASE WHEN OLD.salary IS DISTINCT FROM NEW.salary THEN 'Salary change' ELSE 'Bond settings' END,jsonb_build_object('salary',OLD.salary,'bond_monthly',OLD.bond_monthly,'bond_from',OLD.bond_from,'bond_until',OLD.bond_until),jsonb_build_object('salary',NEW.salary,'bond_monthly',NEW.bond_monthly,'bond_from',NEW.bond_from,'bond_until',NEW.bond_until),NEW.change_reason);
      END IF; RETURN NEW; END $$`,
    sql`DROP TRIGGER IF EXISTS finance_employee_history_trigger ON finance_employees`,
    sql`CREATE TRIGGER finance_employee_history_trigger AFTER UPDATE ON finance_employees FOR EACH ROW EXECUTE FUNCTION finance_record_employee_history()`,
    sql`CREATE OR REPLACE FUNCTION finance_record_payroll_history() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE before_row JSONB; after_row JSONB; event_name TEXT; employee BIGINT; payroll BIGINT; salary_period TEXT; why TEXT; BEGIN
      IF TG_OP='INSERT' THEN after_row=to_jsonb(NEW); event_name='Salary draft prepared'; employee=NEW.employee_id; payroll=NEW.id; salary_period=NEW.period; why=COALESCE(NEW.note,'');
      ELSIF TG_OP='DELETE' THEN before_row=to_jsonb(OLD); event_name='Salary draft removed'; employee=OLD.employee_id; payroll=OLD.id; salary_period=OLD.period; why=COALESCE(OLD.note,'');
      ELSE
       IF ROW(OLD.basic,OLD.bonus,OLD.deduction,OLD.commission,OLD.bond_deduction,OLD.status,OLD.paid_on,OLD.note) IS NOT DISTINCT FROM ROW(NEW.basic,NEW.bonus,NEW.deduction,NEW.commission,NEW.bond_deduction,NEW.status,NEW.paid_on,NEW.note) THEN RETURN NEW; END IF;
       before_row=to_jsonb(OLD); after_row=to_jsonb(NEW); event_name=CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'Salary paid' ELSE 'Salary adjustment' END; employee=NEW.employee_id; payroll=NEW.id; salary_period=NEW.period; why=COALESCE(NEW.note,'');
      END IF;
      INSERT INTO finance_employee_history(employee_id,payroll_id,period,event,before_snapshot,after_snapshot,reason) VALUES(employee,payroll,salary_period,event_name,before_row,after_row,why);
      IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$`,
    sql`DROP TRIGGER IF EXISTS finance_payroll_history_trigger ON finance_payroll`,
    sql`CREATE TRIGGER finance_payroll_history_trigger AFTER INSERT OR UPDATE OR DELETE ON finance_payroll FOR EACH ROW EXECUTE FUNCTION finance_record_payroll_history()`,
    sql`CREATE TABLE IF NOT EXISTS finance_schema_v6(id INTEGER PRIMARY KEY)`
  ]);
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(52708187)`,
    sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS revision_discount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(revision_discount>=0), ADD COLUMN IF NOT EXISTS issued_revision INTEGER NOT NULL DEFAULT 0 CHECK(issued_revision>=0), ADD COLUMN IF NOT EXISTS revised_at TIMESTAMPTZ`,
    sql`CREATE TABLE IF NOT EXISTS finance_schema_v7(id INTEGER PRIMARY KEY)`
  ]);
  await ensureClientContactsSchema();
 })().catch(e=>{schema=null;throw e});return schema;
}
export async function generatePayroll(period:string){
 await financeSchema();month(period);
 return getSql()`INSERT INTO finance_payroll(employee_id,period,basic,bond_deduction) SELECT id,${period},salary,CASE WHEN bond_from IS NOT NULL AND bond_from<=${period} AND (bond_until IS NULL OR bond_until>=${period}) THEN LEAST(bond_monthly,salary) ELSE 0 END FROM finance_employees WHERE active=true AND (joined IS NULL OR to_char(joined,'YYYY-MM')<=${period}) ON CONFLICT(employee_id,period) DO NOTHING RETURNING id`;
}
export function recurringCalculation(r:{line_items:any;tax_rate:any;discount:any;delivery:any},period:string){
  const [y,m]=month(period).split("-").map(Number);
  const stamp=new Intl.DateTimeFormat("en-GB",{month:"short",year:"2-digit",timeZone:"UTC"}).format(new Date(Date.UTC(y,m-1,1))).replace(" ","-");
  const fullMonth=new Intl.DateTimeFormat("en-GB",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(y,m-1,1)));
  const items=(r.line_items as any[]).map(x=>({description:String(x.description).replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[ -]\d{2,4}\b/gi,stamp).replace(/\((?:January|February|March|April|May|June|July|August|September|October|November|December)\)/gi,"("+fullMonth+")"),quantity:Number(x.quantity),rate:Number(x.rate),card_tax_rate:Number(x.card_tax_rate||0),billing:recurringBilling(x,period)}));
  return calculateInvoice({line_items:items,tax_rate:Number(r.tax_rate),discount:Number(r.discount),delivery:Number(r.delivery)});
}
export async function generateRecurring(period:string, automatic=false){
 await financeSchema();month(period);const sql=getSql(),today=pkDate();
 const all=await sql`SELECT r.*,i.client_id,i.client_snapshot,i.line_items,i.tax_rate,i.discount,i.delivery,i.notes,i.billing_period source_billing_period FROM finance_recurring r JOIN invoices i ON i.id=r.source_invoice_id LEFT JOIN clients c ON c.id=i.client_id WHERE r.active=true AND r.start_month<=${period} AND c.archived_at IS NULL AND i.status NOT IN ('Cancelled','Review')`;
 const out=[];
 for(const r of all){
  if(r.source_billing_period===period)continue; // Source already covers this service month.
  const [y,m]=period.split("-").map(Number);
  const last=new Date(Date.UTC(y,m,0)).getUTCDate(),day=Math.min(Number(r.day),last);
  const issued=period+"-"+String(day).padStart(2,"0");
  if(automatic&&today<issued)continue;
  const c=recurringCalculation({line_items:r.line_items,tax_rate:r.tax_rate,discount:r.discount,delivery:r.delivery},period);
  const key=String(r.id)+":"+period;
  const [,rows]=await sql.transaction([sql`SELECT id FROM finance_invoice_counter WHERE id=1 FOR UPDATE`,sql`WITH allocated AS (UPDATE finance_invoice_counter SET last_number=GREATEST(last_number,COALESCE((SELECT MAX(legacy_number) FROM invoices),0),COALESCE((SELECT MAX(CASE WHEN invoice_number ~* '^Catcore invoice [0-9]{1,9}$' THEN substring(invoice_number from '[0-9]+$')::integer END) FROM invoices),0))+1 WHERE id=1 AND NOT EXISTS(SELECT 1 FROM invoices WHERE recurring_key=${key}) RETURNING last_number)
  INSERT INTO invoices(invoice_number,legacy_number,client_id,client_snapshot,issue_date,due_date,status,line_items,subtotal,tax_rate,tax_amount,discount,delivery,total,notes,recurring_key,billing_period)
  SELECT 'Catcore invoice '||last_number,last_number,${r.client_id},${JSON.stringify(r.client_snapshot)}::jsonb,${issued}::date,${issued}::date+7,'Draft',${JSON.stringify(c.items)}::jsonb,${c.sub},${c.taxRate},${c.tax},${c.discount},${c.delivery},${c.total},${r.notes},${key},${period} FROM allocated ON CONFLICT(recurring_key) DO NOTHING RETURNING id`]);
  await sql`INSERT INTO finance_commissions(invoice_id,recipient,kind,rate,basis,amount,created_on,note,repeat_on_recurring)
  SELECT new_i.id,c.recipient,c.kind,c.rate,c.basis,CASE WHEN c.kind='Percent' THEN ROUND(new_i.total*c.rate/100,2) ELSE c.rate END,${issued}::date,c.note,false
  FROM finance_commissions c JOIN invoices new_i ON new_i.recurring_key=${key} WHERE c.invoice_id=${r.source_invoice_id} AND c.repeat_on_recurring=true AND new_i.total>0
  ON CONFLICT(invoice_id,recipient) DO NOTHING`;
  out.push(...rows);
 }
 return out;
}

