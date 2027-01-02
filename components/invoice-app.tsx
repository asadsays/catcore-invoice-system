"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import OnlineInvoice from "@/components/online-invoice";
import type {Bank} from "@/lib/payments";
import PaymentSettings from "@/components/payment-settings";
import FinanceWorkspace from "@/components/finance-workspace";
import { calculateInvoice } from "@/lib/calculations";
import {billingLabel,monthRange,normalizeBilling,validDate, type BillingInput} from "@/lib/billing";
import {whatsappInvoiceMessage,whatsappChatUrl} from "@/lib/invoice-sharing";
import {revisionAmounts,invoiceFilename,issuedRevisionLabel} from "@/lib/invoice-revision";
import {isActiveInvoice,isOpeningInvoice,emailSent} from "@/lib/report-scope";
import {CATCORE_NTN,clientNtn,contactEmails,contactPhones,emailRecipients,emailValid,normalizeWhatsApp,phoneValid} from "@/lib/client-contacts";
import {
  LayoutDashboard,
  Wallet,
  FileText,
  Users,
  Layers3,
  Settings,
  Plus,
  Sparkles,
  Eye,
  X,
  CircleCheck,
  Copy,
  ExternalLink,
  Link2,
  QrCode,
  MessageCircle,
  Mail,
  RefreshCw,
  Trash2,
  ChevronRight,
  Database,
  Send,
  ArrowDownLeft,
  Download,
  MoreHorizontal,
  AlertCircle,
  CheckSquare,
  LogOut,
  Clock, CalendarDays, HandCoins, ReceiptText, TrendingUp, Menu, ArrowUpRight, Repeat, Upload,
} from "lucide-react";

type Client = {
  id: string;
  contact_name: string;
  company_name: string;
  email: string;
  phone: string;
  additional_emails?:string[];
  additional_phones?:string[];
  address: string;
  ntn: string;
  default_tax: number | string;
  archived_at?: string | null;
};
type Service = {
  id: string;
  name: string;
  description: string;
  default_rate: number | string;
};
type Item = {
  description: string;
  quantity: number;
  rate: number;
  amount?: number;
  card_tax_rate?: number;
  card_tax_amount?: number;
  billing?: BillingInput | null;
};
type Invoice = {
  id: string;
  invoice_number: string;
  client_id: string;
  client_snapshot: Client;
  issue_date: string;
  due_date: string;
  status: string;
  line_items: Item[];
  subtotal: number | string;
  tax_rate: number | string;
  tax_amount: number | string;
  discount: number | string;
  delivery: number | string;
  total: number | string;
  paid_amount?: number | string;
  billing_period?: string;
  has_original_pdf?: boolean;
  can_edit?: boolean;
  edit_version?: string;
  revision_count?: number;
  can_revise_discount?: boolean;
  revision_discount?: number|string;
  issued_revision?: number;
  revised_at?: string;
  review_note?: string;
  email_status?: string;
  notes: string;
  created_at: string;
};
type Data = {
  clients: Client[];
  services: Service[];
  invoices: Invoice[];
  metrics: {
    month_revenue: number | string;
    outstanding: number | string;
    month_paid: number | string;
    invoice_count: number | string;
  };
  database: string;
  next_invoice_number?: number;
};
type Draft = {
  discount_mode?: "fixed" | "percent";
  client: Client | null;
  issue_date: string;
  due_date: string;
  line_items: Item[];
  tax_rate: number;
  discount: number;
  delivery: number;
  notes: string;
  status: string;
};

const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const plusDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const emptyDraft = (): Draft => ({
  client: null,
  issue_date: today(),
  due_date: plusDays(7),
  line_items: [{ description: "", quantity: 1, rate: 0 }],
  tax_rate: 0,
  discount: 0,
  delivery: 0,
  notes: "Please use the invoice number as your payment reference.",
  status: "Draft",
});
const money = (v: unknown) =>
  "Rs" + Number(v || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 });
const totalOf = (d: Draft) => calculateInvoice(d);

export default function InvoiceApp() {
  const [view, setView] = useState("Finance"),
    [financePeriod,setFinancePeriod]=useState(today().slice(0,7)),
    [mobileMenu,setMobileMenu]=useState(false),
    [paymentInvoice,setPaymentInvoice]=useState(""),
    [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<
      "invoice" | "preview" | "client" | "service" | null
    >(null),
    [draft, setDraft] = useState<Draft>(emptyDraft),
    [busy, setBusy] = useState(false),
    [approvalError,setApprovalError]=useState(""),
    [editingClient,setEditingClient]=useState<Client|null>(null),
    [command, setCommand] = useState("");
  const [editingInvoice,setEditingInvoice]=useState<Invoice|null>(null);
  const [detailInvoiceId,setDetailInvoiceId]=useState<string|null>(null);
  const [revisionInvoice,setRevisionInvoice]=useState<Invoice|null>(null);
  const detailInvoice=data?.invoices.find(i=>String(i.id)===detailInvoiceId);
  const openDetails=(invoice:Invoice)=>setDetailInvoiceId(String(invoice.id));
  const [invoiceFilter,setInvoiceFilter]=useState("All"),[invoiceQuery,setInvoiceQuery]=useState(""),[receiptInvoice,setReceiptInvoice]=useState<{invoice:Invoice;mode:"full"|"partial"|"history"}|null>(null),[whatsappInvoice,setWhatsappInvoice]=useState<Invoice|null>(null);
  const [emailInvoice,setEmailInvoice]=useState<Invoice|null>(null),[reviewInvoice,setReviewInvoice]=useState<Invoice|null>(null),[reviewBusy,setReviewBusy]=useState(false);
  const [notice, setNotice] = useState(""),
    [health, setHealth] = useState({
      database: false,
      email: false,
      sender: false,
    });
  const load = async (silent=false) => {
    if(!silent)setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/dashboard", { cache: "no-store" });
      const j = await r.json();
      if(r.status===401)throw new Error("Your session expired. Sign in again to continue.");
      if (!r.ok) throw new Error(j.error || "Unable to load");
      setData(j);
      const h = await fetch("/api/health", { cache: "no-store" }).then((x) =>
        x.json(),
      );
      setHealth(h);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const result = useMemo(() => {
    try {
      return { calc: totalOf(draft), error: "" };
    } catch (e) {
      return {
        calc: { sub: 0, tax: 0, total: 0, discount: 0, cardTax: 0, taxBase: 0 },
        error: e instanceof Error ? e.message : "Invalid amounts",
      };
    }
  }, [draft]);
  const calc = result.calc;
  const openInvoice = (client?: Client, service?: Service) => {
    if(client?.archived_at){setNotice("Restore this client before creating a new invoice.");return;}
    setEditingInvoice(null);
    const d = emptyDraft();
    if (client) d.client = client;
    if (service)
      d.line_items = [
        {
          description: service.name,
          quantity: 1,
          rate: Number(service.default_rate),
        },
      ];

    d.tax_rate = Number(client?.default_tax || 0);
    setDraft(d);
    setDialog("invoice");
  };
  const duplicate = (inv: Invoice) => {
    const current=data?.clients.find(c=>String(c.id)===String(inv.client_id));
    if(current?.archived_at){setNotice("Restore this client before creating a new invoice.");return;}
    setEditingInvoice(null);
    setDraft({
      client: current||inv.client_snapshot,
      issue_date: today(),
      due_date: plusDays(7),
      line_items: inv.line_items.map((x) => ({
        description: x.description,
        quantity: Number(x.quantity),
        rate: Number(x.rate),
        card_tax_rate: Number(x.card_tax_rate || 0),
        billing:x.billing||undefined,
      })),
      tax_rate: Number(inv.tax_rate),
      discount: Number(inv.discount),
      delivery: Number(inv.delivery),
      notes: inv.notes,
      status: "Draft",
    });
    setDialog("invoice");
  };
  const editDraft=(inv:Invoice)=>{
    if(!inv.can_edit){setNotice("Only unissued, unpaid drafts or opening invoices can be edited. For issued invoices, prepare a corrected replacement.");return;}
    const current=data?.clients.find(c=>String(c.id)===String(inv.client_id));
    if(!current||current.archived_at){setNotice("Restore the billing client before editing this invoice.");return;}
    setEditingInvoice(inv);
    setDraft({client:current,issue_date:String(inv.issue_date).slice(0,10),due_date:inv.due_date?String(inv.due_date).slice(0,10):"",
      line_items:inv.line_items.map(x=>({description:x.description,quantity:Number(x.quantity),rate:Number(x.rate),card_tax_rate:Number(x.card_tax_rate||0),billing:x.billing||undefined})),
      tax_rate:Number(inv.tax_rate),discount:Number(inv.discount),delivery:Number(inv.delivery),notes:inv.notes||"",status:"Draft",discount_mode:"fixed"});
    setDialog("invoice");
  };
  const parseCommand = () => {
    if (!data) return;
    setEditingInvoice(null);
    const q = command.toLowerCase();
    const client =
      data.clients.find((x) => !x.archived_at&&q.includes(x.company_name.toLowerCase())) ||
      null;
    const service =
      data.services.find((x) => q.includes(x.name.toLowerCase())) ||
      data.services.find((x) => q.includes(x.name.split(" ")[0].toLowerCase()));
    const k = q.match(/(?:rs\s*)?([\d,.]+)\s*k\b/),
      plain = q.match(/(?:rs\s*)?([\d,]{4,})/);
    const amount = k
      ? Number(k[1].replaceAll(",", "")) * 1000
      : plain
        ? Number(plain[1].replaceAll(",", ""))
        : Number(service?.default_rate || 0);
    const tax = q.match(/(\d+(?:\.\d+)?)\s*%/);
    const d = emptyDraft();
    d.client = client;
    d.line_items = [
      {
        description:
          service?.name ||
          (q.includes("social")
            ? "Social Media Retainer"
            : "Professional Services"),
        quantity: 1,
        rate: amount,
      },
    ];
    d.tax_rate =
      q.includes("zero tax") || q.includes("0 tax")
        ? 0
        : tax
          ? Number(tax[1])
          : Number(client?.default_tax || 0);
    setDraft(d);
    setDialog("invoice");
  };
  const approve = async (confirmUnissued=false) => {
    if (result.error) return setNotice(result.error);
    if (!draft.client) return setNotice("Please select a client.");
    setBusy(true);setApprovalError("");
    try {
      const r = await fetch(editingInvoice?"/api/invoices/"+editingInvoice.id:"/api/invoices", {
        method: editingInvoice?"PATCH":"POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingInvoice?{...draft,edit_draft:editingInvoice.status==="Draft",edit_opening:editingInvoice.status==="Imported",expected_edit_version:editingInvoice.edit_version,confirm_unissued:confirmUnissued}:draft),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setNotice(`Invoice ${j.invoice_number} ${editingInvoice?"updated without changing its number":"generated successfully"}.`);
      await load();
      setEditingInvoice(null);
      setDialog(null);
      setView("Invoices");
    } catch (e) {
      setApprovalError(e instanceof Error ? e.message : "Unable to create invoice");
    } finally {
      setBusy(false);
    }
  };
  const shareLink = async (inv: Invoice) => {
    const response = await fetch(`/api/invoices/${inv.id}/share`, {
      method: "POST",
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Unable to create web link");
    return result.url || window.location.origin + result.path;
  };
  const webView = async (inv: Invoice) => {
    const opened = window.open("about:blank", "_blank");
    try {
      const url = await shareLink(inv);
      if (opened) {
        opened.opener = null;
        opened.location.href = url;
      } else {
        window.location.assign(url);
      }
    } catch (e) {
      opened?.close();
      setNotice(e instanceof Error ? e.message : "Unable to open web view");
    }
  };
  const copyLink = async (inv: Invoice) => {
    try {
      await navigator.clipboard.writeText(await shareLink(inv));
      setNotice(`Web link copied for ${inv.invoice_number}.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Unable to copy web link");
    }
  };
  const pdf = async (inv: Invoice) => {
    try {
      const r = await fetch(`/api/invoices/${inv.id}/pdf`, { method: "POST" });
      if (!r.ok) throw new Error((await r.json()).error);
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = invoiceFilename(inv);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Unable to download PDF");
    }
  };
  const whatsapp=(inv:Invoice)=>{if(inv.status==="Review"){setReviewInvoice(inv);return;}if(inv.status==="Cancelled"){setNotice("This invoice has been cancelled.");return;}setWhatsappInvoice(inv);};
  const email=(inv:Invoice)=>{if(inv.status==="Review"){setReviewInvoice(inv);return;}if(inv.status==="Cancelled"){setNotice("This invoice has been cancelled.");return;}setEmailInvoice(inv);};
  const approveReview=async(approve:boolean)=>{
    if(!reviewInvoice||reviewBusy)return;
    setReviewBusy(true);
    try{
      const r=await fetch(`/api/invoices/${reviewInvoice.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(approve?{status:"Imported",approve_review:true}:{status:"Cancelled"})});
      const j=await r.json();if(!r.ok)throw Error(j.error||"Unable to update invoice.");
      setReviewInvoice(null);setNotice(approve?"Invoice checked. You can now email it or record an actual payment.":"Invoice cancelled. No payment or email recorded.");await load(true);
    }catch(e){setNotice(e instanceof Error?e.message:"Unable to update invoice.");}finally{setReviewBusy(false);}
  };
  const signOut=async()=>{await fetch("/api/auth/logout",{method:"POST"});window.location.replace("/login");};
  const openFinance=(section="Summary",invoiceId="")=>{setPaymentInvoice(invoiceId);setView(section==="Summary"?"Finance":section);setMobileMenu(false);};
  const recordPayment=(inv:Invoice,mode:"full"|"partial"|"history"="full")=>{setReceiptInvoice({invoice:inv,mode});};
  const status = async (inv: Invoice, value: string) => {
    if(inv.status==="Review"&&value!=="Cancelled"){setReviewInvoice(inv);return;}
    if(value==="Paid"||value==="Partially Paid"){recordPayment(inv,value==="Paid"?"full":"partial");return;}
    const response=await fetch(`/api/invoices/${inv.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: value }),
    });
    if(!response.ok){setNotice("Unable to change status. This invoice may already have a payment recorded.");return false;}
    await load(true);return true;
  };
  const primaryItems=[["Finance","Home",LayoutDashboard],["Invoices","Invoices",FileText],["Clients","Clients",Users],["Employees","Employees",Users],["Payroll","Payroll",CalendarDays],["Reports","Reports",TrendingUp]] as const;
  const groups = [
    {label:"Billing",items:[["Recurring","Monthly invoices",Repeat],["Receipts","Payments received",ArrowDownLeft],["Overview","Invoice shortcuts",Wallet],["Services","Services",Layers3]]},
    {label:"Team",items:[["Loans","Loans & advances",HandCoins],["Commissions","Commissions",ReceiptText]]},
    {label:"Accounts",items:[["Expenses","Expenses",ArrowUpRight],["Sales","Sales pipeline",TrendingUp]]},
    {label:"Tools",items:[["Import","Data import",Upload],["Settings","Settings",Settings]]}
  ] as const;
  const related:Record<string,ReadonlyArray<readonly [string,string,any]>>={Invoices:[["Recurring","Monthly invoices",Repeat],["Receipts","Payments received",ArrowDownLeft]],Payroll:[["Loans","Loans & advances",HandCoins],["Commissions","Commissions",ReceiptText]],Reports:[["Expenses","Expenses",ArrowUpRight]],Recurring:[["Invoices","Back to invoices",FileText]],Receipts:[["Invoices","Back to invoices",FileText]],Loans:[["Payroll","Back to payroll",CalendarDays]],Commissions:[["Payroll","Back to payroll",CalendarDays]],Expenses:[["Reports","Back to reports",TrendingUp]]};
  const mobileItems=[["Finance","Home",LayoutDashboard],["Invoices","Invoices",FileText],["Employees","Employees",Users],["Payroll","Payroll",CalendarDays]] as const;
  const financeViews=["Finance","Reports","Receipts","Expenses","Payroll","Employees","Loans","Commissions","Sales","Recurring","Import"];
  const pageTitle=view==="Finance"?"Catcore Finance":[...primaryItems,...groups.flatMap(g=>[...g.items])].find(n=>n[0]===view)?.[1]||view;
  const subtitles:Record<string,string>={Finance:"Your daily overview of business finances.",Invoices:"Manage invoices, billing dates, delivery and payments.",Clients:"Manage client profiles and billing contacts.",Employees:"Manage team members, roles and salary settings.",Payroll:"Prepare, adjust and record monthly salaries.",Loans:"Track loans, advances and repayments.",Commissions:"Track commission commitments and payouts.",Recurring:"Manage monthly invoice templates and draft generation.",Receipts:"Record and review actual incoming payments.",Expenses:"Record actual business expenses.",Reports:"Review financial performance and outstanding commitments.",Services:"Manage service descriptions and prices.",Overview:"Quick ways to create invoices.",Sales:"Track opportunities without counting them as revenue.",Import:"Import historical records and attach original PDFs.",Settings:"Manage account and payment configuration."};
  const navigate=(n:string)=>{
    setMobileMenu(false);setDetailInvoiceId(null);
    if(n==="Invoices"){setInvoiceFilter("All");setInvoiceQuery("");}
    if(financeViews.includes(n)){openFinance(n==="Finance"?"Summary":n);return;}
    setView(n);
  };
  const renderNav=(items:ReadonlyArray<readonly [string,string,any]>)=>items.map(([n,label,I])=><button key={n} className={view===n?"active":""} aria-current={view===n?"page":undefined} onClick={()=>navigate(n)}><I size={19}/><span>{label}</span></button>);
  return (
    <div className="app">
      <aside>
        <div className="brand">
          CATCORE<small>ACCOUNTS</small>
        </div>
        <nav className="desktop-fin-nav" aria-label="Main navigation"><div className="side-group">{renderNav(primaryItems)}<button className={mobileMenu||!primaryItems.some(x=>x[0]===view)?"active":""} aria-expanded={mobileMenu} onClick={()=>setMobileMenu(v=>!v)}><Menu size={19}/><span>More</span></button></div></nav>
        <nav className="mobile-fin-nav" aria-label="Mobile navigation">{renderNav(mobileItems)}<button className={mobileMenu||!mobileItems.some(x=>x[0]===view)?"active":""} aria-expanded={mobileMenu} onClick={()=>setMobileMenu(v=>!v)}><Menu size={19}/><span>More</span></button></nav>
        <div className="user">
          <b>AS</b>
          <span>
            Asad Ali Shaikh<small>Administrator</small>
          </span>
        </div>
      </aside>
      <main>
        <header>
          <div>
            <h1>{pageTitle}</h1>
            <p>{subtitles[view]}</p>
          </div>
          {["Finance","Invoices","Clients","Overview","Services","Recurring"].includes(view)&&<button className="primary" onClick={() => openInvoice()}><Plus />Create invoice</button>}
        </header>
        {related[view]&&<div className="section-shortcuts" aria-label="Related sections">{related[view].map(([n,label,I])=><button key={n} className="fin-secondary" onClick={()=>navigate(n)}><I size={16}/>{label}</button>)}</div>}
        {notice ? (
          <div className="notice" role="status">
            {notice}
            <button onClick={() => setNotice("")}>
              <X />
            </button>
          </div>
        ) : null}
        {loading ? (
          <div className="state">
            <RefreshCw className="spin" />
            Loading your workspace...
          </div>
        ) : error ? (
          <div className="state error">
            <Database />
            <b>{error.includes("session expired")?"Sign in again":"Could not load your workspace"}</b>
            <span>{error}</span>
            {error.includes("session expired")?<a href="/login" className="primary">Sign in</a>:<button onClick={()=>void load()}>Try again</button>}
          </div>
        ) : data ? (
          <>
            {view === "Overview" ? (
              <Overview
                data={data}
                command={command}
                setCommand={setCommand}
                parseCommand={parseCommand}
                openInvoice={openInvoice}
                openDetails={openDetails}
                setView={setView}
              />
            ) : null}
            {financeViews.includes(view) ? <FinanceWorkspace key={view} initialTab={view==="Finance"?"Summary":view} initialInvoiceId={paymentInvoice} period={financePeriod} onPeriodChange={setFinancePeriod} onNavigateTab={openFinance} refreshParent={() => { void load(true); }} openInvoice={()=>openInvoice()} viewInvoices={(filter="All",query="")=>{setInvoiceFilter(filter);setInvoiceQuery(query);setView("Invoices");}} /> : null}
            {view === "Invoices" ? (
              <Invoices
                key={invoiceFilter+invoiceQuery}
                initialFilter={invoiceFilter}
                initialQuery={invoiceQuery}
                invoices={data.invoices}
                duplicate={duplicate}
                openDetails={openDetails}
                editDraft={editDraft}
                pdf={pdf}
                webView={webView}
                copyLink={copyLink}
                whatsapp={whatsapp}
                email={email}
                status={status}
                recordPayment={recordPayment}
                review={setReviewInvoice}
              />
            ) : null}
            {view === "Clients" ? (
              <Clients
                clients={data.clients}
                add={() => {setEditingClient(null);setDialog("client");}}
                edit={(c:Client)=>{setEditingClient(c);setDialog("client");}}
                openInvoice={openInvoice}
                onChanged={async(message:string)=>{setNotice(message);await load(true);}}
              />
            ) : null}
            {view === "Services" ? (
              <Services
                services={data.services}
                add={() => setDialog("service")}
                openInvoice={openInvoice}
              />
            ) : null}
            {view === "Settings" ? (
              <>
                <SettingsView health={health} />
                <PaymentSettings />
                <button className="fin-secondary" onClick={signOut}><LogOut size={16}/> Sign out</button>
              </>
            ) : null}
          </>
        ) : null}
      </main>
      {mobileMenu&&<div className="overlay finance-mobile-menu-overlay" onClick={()=>setMobileMenu(false)}><section className="modal finance-mobile-menu" role="dialog" aria-modal="true" aria-label="All finance sections" onClick={e=>e.stopPropagation()}><header><h2>More sections</h2><button aria-label="Close navigation" onClick={()=>setMobileMenu(false)}><X size={22}/></button></header><nav aria-label="All finance sections"><div className="side-group more-primary">{renderNav(primaryItems)}</div>{groups.map((g,i)=><div className="side-group" key={i}>{g.label&&<span className="side-group-label">{g.label}</span>}{renderNav(g.items)}</div>)}</nav></section></div>}
      {detailInvoice&&!dialog&&!receiptInvoice&&!whatsappInvoice&&!emailInvoice&&!reviewInvoice&&!revisionInvoice?<InvoiceDetails key={detailInvoice.id} invoice={detailInvoice}
        close={()=>setDetailInvoiceId(null)} edit={()=>editDraft(detailInvoice)} revise={()=>setRevisionInvoice(detailInvoice)} download={()=>void pdf(detailInvoice)}
        onEmail={()=>email(detailInvoice)} onWhatsApp={()=>whatsapp(detailInvoice)} onWebView={()=>webView(detailInvoice)} onCopyLink={()=>copyLink(detailInvoice)} onStatus={value=>status(detailInvoice,value)} onDuplicate={()=>{setDetailInvoiceId(null);duplicate(detailInvoice);}}/>:null}
      {revisionInvoice&&<DiscountRevisionDialog key={revisionInvoice.id+revisionInvoice.edit_version} invoice={revisionInvoice} close={()=>setRevisionInvoice(null)} onSaved={async(message)=>{setRevisionInvoice(null);setNotice(message);await load(true);}}/>}
      {receiptInvoice?<ReceiptDialog key={receiptInvoice.invoice.id+receiptInvoice.mode} invoice={receiptInvoice.invoice} initialMode={receiptInvoice.mode} close={()=>setReceiptInvoice(null)} onSaved={async(message)=>{setReceiptInvoice(null);setNotice(message);await load(true);}}/>:null}
      {whatsappInvoice&&data?<WhatsAppDialog key={whatsappInvoice.id} invoice={whatsappInvoice} client={data.clients.find(c=>String(c.id)===String(whatsappInvoice.client_id))||whatsappInvoice.client_snapshot} close={()=>setWhatsappInvoice(null)} onIssued={async()=>{if(await status(whatsappInvoice,"Sent")){setWhatsappInvoice(null);setNotice("Invoice marked issued. Record payments when they arrive.");}}}/>:null}
      {emailInvoice && data ? <EmailComposer key={emailInvoice.id} invoice={emailInvoice} invoices={data.invoices} client={data.clients.find(c=>String(c.id)===String(emailInvoice.client_id))||emailInvoice.client_snapshot} connected={health.email&&health.sender} close={()=>setEmailInvoice(null)} onSent={async(message)=>{setEmailInvoice(null);setNotice(message);await load(true);}}/>:null}
      {reviewInvoice ? <div className="overlay"><section className="modal small review-modal" role="dialog" aria-modal="true" aria-label="Check invoice"><button className="close" aria-label="Close" onClick={()=>setReviewInvoice(null)} disabled={reviewBusy}><X/></button><h2>Check invoice</h2><p>{reviewInvoice.invoice_number} · {reviewInvoice.client_snapshot.company_name}</p><div className="review-reason"><AlertCircle size={20}/><div><strong>Why this invoice needs checking</strong><p>{reviewInvoice.review_note||"The imported record was flagged for review. Confirm the invoice details before issuing it."}</p></div></div><div className="review-amount"><span>Invoice amount</span><strong>{money(reviewInvoice.total)}</strong></div><ul className="review-lines">{reviewInvoice.line_items.map((x,i)=><li key={i}>{x.description}<span>{money(x.amount??x.quantity*x.rate)}</span></li>)}</ul><p>Only approve if these details are correct and this is not a duplicate. Approval does not record payment or send an email.</p><footer><button onClick={()=>setReviewInvoice(null)} disabled={reviewBusy}>Keep for review</button><button onClick={()=>{if(confirm("Cancel this invoice? The record will stay in history."))void approveReview(false);}} disabled={reviewBusy}>Cancel invoice</button><button className="primary" onClick={()=>void approveReview(true)} disabled={reviewBusy}>Approve invoice</button></footer></section></div>:null}
      {dialog === "invoice" ? (
        <InvoiceEditor
          draft={draft}
          setDraft={setDraft}
          clients={data?.clients.filter(c=>!c.archived_at) || []}
          services={data?.services || []}
          calc={calc}
          calculationError={result.error}
          editingInvoice={editingInvoice}
          nextNumber={data?.next_invoice_number}
          close={() => setDialog(null)}
          fromDetails={!!detailInvoiceId}
          preview={() => {
            if (result.error) {
              setNotice(result.error);
              return;
            }
            if (draft.client) setDialog("preview");
          }}
        />
      ) : null}
      {dialog === "preview" ? (
        <Preview
          draft={draft}
          calc={calc}
          editingInvoice={editingInvoice}
          nextNumber={data?.next_invoice_number}
          back={() => setDialog("invoice")}
          approve={approve}
          approvalError={approvalError}
          busy={busy}
        />
      ) : null}
      {dialog === "client" ? (
        <CreateClient
          initial={editingClient}
          close={() => setDialog(null)}
          done={async () => {
            setDialog(null);
            await load();
          }}
        />
      ) : null}
      {dialog === "service" ? (
        <CreateService
          close={() => setDialog(null)}
          done={async () => {
            setDialog(null);
            await load();
          }}
        />
      ) : null}
    </div>
  );
}

function Overview({
  data,
  command,
  setCommand,
  parseCommand,
  openInvoice,
  openDetails,
  setView,
}: any) {
  const m = data.metrics;
  return (
    <>
      <section className="metrics">
        <article>
          <span>Billed this month</span>
          <strong>{money(m.month_revenue)}</strong>
          <small>Excludes drafts and review records</small>
        </article>
        <article>
          <span>Outstanding</span>
          <strong>{money(m.outstanding)}</strong>
          <small>Active invoice balance, unconfirmed or due</small>
        </article>
        <article>
          <span>Paid this month</span>
          <strong>{money(m.month_paid)}</strong>
          <small>Payments received</small>
        </article>
        <article>
          <span>Total invoices</span>
          <strong>{Number(m.invoice_count)}</strong>
          <small>Active invoice records</small>
        </article>
      </section>
      <section className="ai">
        <Sparkles />
        <div>
          <b>Invoice assistant</b>
          <p>Describe your invoice. Review every detail before saving.</p>
          <div className="command">
            <input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="Invoice Aitch Studio 60K social media, zero tax"
            />
            <button onClick={parseCommand}>Create draft</button>
          </div>
        </div>
      </section>
      <div className="title">
        <div>
          <h2>Quick invoices</h2>
          <p>Select a client to begin a new draft.</p>
        </div>
        <button onClick={() => setView("Clients")}>Manage clients →</button>
      </div>
      <section className="quick">
        {data.clients.filter((c:Client)=>!c.archived_at).slice(0, 3).map((c: Client, i: number) => (
          <article key={c.id}>
            <i>0{i + 1}</i>
            <h3>{c.company_name}</h3>
            <p>{c.contact_name}</p>
            <div>
              <span>Open editable invoice</span>
            </div>
            <button onClick={() => openInvoice(c)}>
              <Eye />
              Preview draft
            </button>
          </article>
        ))}
      </section>
      <Recent
        invoices={data.invoices.filter(isActiveInvoice).slice(0, 5)}
        onAll={() => setView("Invoices")}
        openDetails={openDetails}
      />
    </>
  );
}
function Recent({
  invoices,
  onAll,
  openDetails,
}: {
  invoices: Invoice[];
  onAll: () => void;
  openDetails: (invoice:Invoice)=>void;
}) {
  return (
    <>
      <div className="title">
        <div>
          <h2>Recent invoices</h2>
          <p>Your latest billing activity.</p>
        </div>
        <button onClick={onAll}>View all →</button>
      </div>
      <InvoiceTable invoices={invoices} openDetails={openDetails} />
    </>
  );
}
function ReceiptDialog({invoice,initialMode,close,onSaved}:{invoice:Invoice;initialMode:"full"|"partial"|"history";close:()=>void;onSaved:(message:string)=>Promise<void>}){
 const [mode,setMode]=useState(initialMode),[current,setCurrent]=useState({total:Number(invoice.total),paid:Number(invoice.paid_amount||0),status:invoice.status}),[history,setHistory]=useState<any[]>([]),[ready,setReady]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState(false),[amount,setAmount]=useState(""),[date,setDate]=useState(today()),[method,setMethod]=useState("Bank transfer"),[reference,setReference]=useState(""),[requestKey]=useState(()=>crypto.randomUUID());
 useEffect(()=>{let alive=true;fetch("/api/invoices/"+invoice.id,{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error);if(alive){setCurrent({total:Number(j.invoice.total),paid:Number(j.invoice.paid_amount||0),status:j.invoice.status});setHistory(j.receipts||[]);setReady(true);}}).catch(e=>{if(alive)setError(e.message||"Unable to load payment details.");}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[invoice.id]);
 const balance=Math.max(0,Math.round((current.total-current.paid)*100)/100),receiving=mode==="full"?balance:Number(amount),eligible=["Sent","Imported","Overdue","Partially Paid"].includes(current.status)&&balance>0;
 const submit=async(e:React.FormEvent)=>{e.preventDefault();if(busy||loading||!ready||!eligible||!(receiving>0)||receiving>balance||date>today()||(mode==="partial"&&receiving>=balance))return;setBusy(true);setError("");try{
  const r=await fetch("/api/finance",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"receipt",invoice_id:invoice.id,amount:receiving,received_on:date,method,reference,request_key:requestKey,payment_mode:mode})});const j=await r.json();if(!r.ok)throw Error(j.error||"Unable to record payment.");
  await onSaved(receiving===balance?"Payment received in full — "+invoice.invoice_number+" is paid.":"Partial payment recorded — remaining balance "+money(balance-receiving)+".");
 }catch(e){setError(e instanceof Error?e.message:"Unable to record payment.");}finally{setBusy(false);}};
 return <div className="overlay"><form className="modal small receipt-modal" role="dialog" aria-modal="true" aria-label="Invoice payment" onSubmit={submit}>
  <button type="button" className="close" aria-label="Close payment" disabled={busy} onClick={close}><X/></button><h2>{mode==="history"?"Payment history":"Record payment"}</h2><p>{invoice.invoice_number} · {invoice.client_snapshot.company_name}</p>
  <div className="receipt-totals"><div><span>Invoice total</span><strong>{money(current.total)}</strong></div><div><span>Received</span><strong className="paid-money">{money(current.paid)}</strong></div><div><span>Balance due</span><strong className="due-money">{money(balance)}</strong></div></div>
  {loading?<p>Checking latest balance…</p>:eligible&&mode!=="history"?<>
   <div className="receipt-mode"><button type="button" className={mode==="full"?"selected":""} onClick={()=>setMode("full")}>Full remaining payment</button><button type="button" className={mode==="partial"?"selected":""} onClick={()=>setMode("partial")}>Partial payment</button></div>
   <label>Amount received (PKR)<input type="number" min=".01" step=".01" max={mode==="partial"?Math.max(0,balance-.01):balance} required readOnly={mode==="full"} value={mode==="full"?balance:amount} onChange={e=>setAmount(e.target.value)}/></label>
   {mode==="partial"&&Number(amount)>0&&Number(amount)<balance&&<p className="receipt-remaining">Balance after this payment: <strong>{money(balance-Number(amount))}</strong></p>}
   <div className="receipt-fields"><label>Actual payment date<input type="date" max={today()} required value={date} onChange={e=>setDate(e.target.value)}/></label><label>Method<select value={method} onChange={e=>setMethod(e.target.value)}>{["Bank transfer","Cash","Cheque","Other"].map(m=><option key={m}>{m}</option>)}</select></label></div>
   <label>Reference (optional)<input placeholder="Transaction ID / note" maxLength={200} value={reference} onChange={e=>setReference(e.target.value)}/></label>
   <p className="fin-muted">Record only money already received. No funds are transferred.</p>
  </>:mode==="history"&&eligible?<div className="fin-actions"><button type="button" className="fin-secondary" onClick={()=>setMode("full")}>Mark received</button><button type="button" className="fin-secondary" onClick={()=>setMode("partial")}>Partial payment</button></div>:<p>{balance===0?"This invoice is paid in full.":"This invoice must be issued or checked before recording payment."}</p>}
  {history.length>0&&<div className="receipt-history"><h3>Previous payments</h3>{history.map(r=><div key={r.id}><span>{r.received_on} · {r.method}{r.reference?" · "+r.reference:""}</span><strong>{money(r.amount)}</strong></div>)}</div>}
  {error&&<div className="form-error" role="alert">{error}</div>}
  <footer><button type="button" disabled={busy} onClick={close}>{mode==="history"?"Close":"Cancel"}</button>{eligible&&mode!=="history"&&<button type="submit" className="primary" disabled={busy||loading||!ready||!(receiving>0)||receiving>balance||(mode==="partial"&&receiving>=balance)||date>today()}><CircleCheck size={16}/>{busy?"Recording…":mode==="full"?"Confirm received "+money(balance):"Save partial payment"}</button>}</footer>
 </form></div>;
}
function WhatsAppDialog({invoice,client,close,onIssued}:{invoice:Invoice;client:Client;close:()=>void;onIssued:()=>Promise<void>}){
 const savedPhones=contactPhones(client);
 const [file,setFile]=useState<File|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[shared,setShared]=useState(false),[busy,setBusy]=useState(false),[phone,setPhone]=useState(savedPhones[0]||"");
 const name=invoiceFilename(invoice),pdfHref="/api/invoices/"+invoice.id+"/pdf";
 const [link,setLink]=useState(""),[linkError,setLinkError]=useState(""),[linkAttempt,setLinkAttempt]=useState(0),[copied,setCopied]=useState(false);
 useEffect(()=>{let alive=true;setLink("");setLinkError("");fetch("/api/invoices/"+invoice.id+"/share",{method:"POST"}).then(async r=>{const j=await r.json();if(!r.ok||!j.url&&!j.path)throw Error(j.error||"Could not prepare the online invoice link.");const url=j.url||new URL(j.path,window.location.origin).href;if(alive)setLink(url);}).catch(e=>{if(alive)setLinkError(e instanceof Error?e.message:"Could not create invoice link.");});return()=>{alive=false;};},[invoice.id,linkAttempt]);
 useEffect(()=>{let alive=true;fetch(pdfHref,{method:"POST"}).then(async r=>{if(!r.ok)throw Error("Unable to prepare PDF. Try Download PDF below.");const blob=await r.blob();if(!blob.size||!blob.type.includes("pdf"))throw Error("PDF file is missing or invalid.");if(alive)setFile(new File([blob],name,{type:"application/pdf"}));}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[pdfHref,name]);
 const number=normalizeWhatsApp(phone),validPhone=!phone.trim()||phoneValid(phone);
 const mobile=typeof navigator!=="undefined"&&(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1));
 const message=link?whatsappInvoiceMessage(client.contact_name,invoice.invoice_number,money(invoice.total),link,Number(invoice.issued_revision||0)):"";
 const chat=message&&validPhone?whatsappChatUrl(number,mobile,message):"";
 const copyMessage=async()=>{if(!message)return;try{await navigator.clipboard.writeText(message);setCopied(true);}catch{setError("Could not copy automatically. Select and copy the message preview.");}};
 const native=!!file&&typeof navigator!=="undefined"&&typeof navigator.share==="function"&&typeof navigator.canShare==="function"&&navigator.canShare({files:[file]});
 const download=()=>{const a=document.createElement("a");a.href=pdfHref;a.download=name;a.style.display="none";document.body.appendChild(a);a.click();a.remove();setShared(true);};
 const share=async()=>{if(!file||busy||!native||!message)return;setError("");try{setBusy(true);await navigator.share({files:[file],text:message});setShared(true);}catch(e){if(!(e instanceof DOMException&&e.name==="AbortError"))setError("File sharing is unavailable. Use Download PDF and Open WhatsApp below.");}finally{setBusy(false);}};
 return <div className="overlay"><section className="modal small receipt-modal" role="dialog" aria-modal="true" aria-label="WhatsApp PDF"><button className="close" aria-label="Close WhatsApp" onClick={close} disabled={busy}><X/></button><h2>{Number(invoice.issued_revision||0)>0?"Send revised invoice":"Send invoice"} on WhatsApp</h2><p>{client.company_name} · {client.contact_name}</p>
 <div className="whatsapp-file"><FileText size={24}/><div><strong>{name}</strong><small>{loading?"Preparing PDF…":file?Math.ceil(file.size/1024)+" KB · PDF ready":"Use Download PDF to retry"}</small></div></div>
 {savedPhones.length>1&&<label>Choose saved WhatsApp number<select value={savedPhones.includes(phone)?phone:""} onChange={e=>setPhone(e.target.value)}>{savedPhones.map((p,i)=><option key={p} value={p}>{p}{i===0?" (Primary)":""}</option>)}<option value="">Enter another number / choose chat</option></select></label>}
 <label>Recipient WhatsApp number (optional)<input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="e.g. +92 300 1234567"/></label>
 {!number&&<p className="fin-muted">No number saved. Open WhatsApp and choose the recipient yourself.</p>}{!validPhone&&<div className="form-error">Enter a valid number with country code, or clear it to choose a chat.</div>}
 {error&&<div role="alert" className="form-error">{error}</div>}
 {linkError?<div role="alert" className="form-error">{linkError} <button type="button" onClick={()=>setLinkAttempt(n=>n+1)}>Retry link</button></div>:!link?<p className="fin-muted">Preparing secure invoice link…</p>:<label>WhatsApp message<textarea readOnly rows={7} value={message}/><button type="button" className="fin-secondary" onClick={copyMessage}><Copy size={16}/>{copied?"Copied":"Copy message with link"}</button></label>}
 {mobile&&native?<button className="primary whatsapp-primary" disabled={busy||!message} onClick={share}><MessageCircle size={18}/>Share PDF + invoice link</button>:chat&&<a className="primary whatsapp-primary wa-direct" href={chat} target="_blank" rel="noopener noreferrer" onClick={download}><MessageCircle size={18}/>Download PDF + open WhatsApp</a>}
 <div className="wa-steps">
 <div><b>1. Download the PDF</b><a className="fin-secondary wa-direct" href={pdfHref} download={name} onClick={()=>setShared(true)}><Download size={16}/>Download PDF</a></div>
 <div><b>2. Open WhatsApp and attach it</b>{chat?<a className="fin-secondary wa-direct" href={chat} target="_blank" rel="noopener noreferrer"><MessageCircle size={16}/>Open WhatsApp chat</a>:<span>{validPhone?"Wait for the invoice link.":"Correct the number first."}</span>}</div>
 </div>
 {chat&&<a className="wa-same-tab" href={chat}>WhatsApp not opening? Open in this tab instead</a>}
 {native&&!mobile&&<button className="fin-secondary" onClick={share} disabled={busy||!message}>Share PDF using device share menu</button>}
 <p className="fin-muted">On WhatsApp Web, click the paperclip / + and select the downloaded PDF (Document), then Send. The browser cannot attach it automatically. On supported phones, share the PDF and message together. If WhatsApp drops the text, use Copy message with link and paste it before sending.</p>
 {shared&&<div className="fin-notice">PDF requested. Check your downloads, attach the document, then press Send in WhatsApp.</div>}
 <footer><button onClick={close} disabled={busy}>Close</button>{invoice.status==="Draft"&&shared&&<button className="primary" disabled={busy} onClick={async()=>{if(!confirm("Confirm that you actually sent this invoice on WhatsApp."))return;setBusy(true);try{await onIssued();}finally{setBusy(false);}}}>Mark issued after sending</button>}</footer>
 </section></div>;
}
function EmailComposer({invoice,invoices,client,connected,close,onSent}:{invoice:Invoice;invoices:Invoice[];client:Client;connected:boolean;close:()=>void;onSent:(message:string)=>Promise<void>}){
 const billingMonth=(i:Invoice)=>{
   if(i.billing_period&&/^\d{4}-\d{2}$/.test(i.billing_period))return i.billing_period;
   const monthNames=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
   const descriptions=i.line_items.map(l=>l.description).join(" ");
   // Historic invoices may be issued in the following month. Prefer the explicit service period.
   const m=descriptions.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*(?:[-/ ]\s*)?(20\d{2}|\d{2})?\b/i);
   if(m){const n=monthNames.indexOf(m[1].slice(0,3).toLowerCase());if(n>=0){const year=m[2]?(m[2].length===2?"20"+m[2]:m[2]):String(i.issue_date).slice(0,4);return year+"-"+String(n+1).padStart(2,"0");}}
   return String(i.issue_date).slice(0,7);
 };
 const period=billingMonth(invoice);
 const group=invoices.filter(i=>String(i.client_id)===String(invoice.client_id)&&isActiveInvoice(i)===isActiveInvoice(invoice)&&billingMonth(i)===period&&!["Cancelled","Review"].includes(i.status)).sort((a,b)=>a.invoice_number.localeCompare(b.invoice_number));
 const make=(ids:string[])=>{
   const selected=group.filter(i=>ids.includes(String(i.id))),total=selected.reduce((n,i)=>n+Number(i.total),0);
   const multi=selected.length>1,revised=selected.some(i=>Number(i.issued_revision||0)>0);
   return {subject:"Catcore Solutions | "+(revised?"Revised ":"")+(multi?"Invoices — "+client.company_name:invoice.invoice_number),body:`Dear ${client.contact_name||"Client"},

Please find attached ${multi?"the following invoices":revised?"your revised invoice":"your invoice"} from Catcore Solutions.${revised?" Please use any revised invoice in place of its previous version.":""}

${selected.map(i=>i.invoice_number+(Number(i.issued_revision||0)>0?" (Revised "+i.issued_revision+")":"")+" — "+i.line_items.map(l=>l.description+(l.billing?" ("+billingLabel(l.billing)+")":"")).join(", ")+" — "+money(i.total)).join("\n")}

Total invoice amount: ${money(total)}.

If you have any questions, please reply to this email.

Best regards,
Catcore Solutions
info@catcoresolutions.com`};
 };
 const savedEmails=contactEmails(client);
 const [selected,setSelected]=useState<string[]>([String(invoice.id)]),[to,setTo]=useState(savedEmails[0]||""),[subject,setSubject]=useState(()=>make([String(invoice.id)]).subject),[body,setBody]=useState(()=>make([String(invoice.id)]).body),[sending,setSending]=useState(false),[error,setError]=useState(""),[saveTo,setSaveTo]=useState(false);
 const recipients=emailRecipients(to);
 const toggleRecipient=(email:string,checked:boolean)=>{const list=checked?emailRecipients([...recipients,email]):recipients.filter(x=>x.toLowerCase()!==email.toLowerCase());setTo(list.join(", "));};
 const setAttachments=(ids:string[])=>{setSelected(ids);const m=make(ids);setSubject(m.subject);setBody(m.body);};
 const send=async(e:React.FormEvent)=>{e.preventDefault();if(sending||!selected.length||!connected)return;if(!recipients.length||recipients.length>10||recipients.some(x=>!emailValid(x))){setError("Enter 1–10 valid recipient emails.");return;}setSending(true);setError("");try{
  const r=await fetch("/api/invoices/email",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({invoice_ids:selected,expected_versions:Object.fromEntries(group.filter(i=>selected.includes(String(i.id))).map(i=>[String(i.id),i.edit_version])),to:recipients,subject,body})});
  const j=await r.json();if(!r.ok||!j.sent)throw Error(j.error||"No send confirmation was received.");
  let message=j.message||("Email accepted for delivery with "+j.count+" PDF attachment"+(j.count===1?"":"s")+".");
  if(saveTo&&client.id){try{const all=emailRecipients([...savedEmails,...recipients]);const cr=await fetch("/api/clients",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({...client,email:all[0]||"",additional_emails:all.slice(1),ntn:clientNtn(client.ntn)})});if(!cr.ok)message+=" Recipient could not be saved to the client profile.";}catch{message+=" Recipient could not be saved to the client profile."}}
  await onSent(message);
 }catch(e){setError(e instanceof Error?e.message:"Unable to send email.");}finally{setSending(false);}};
 return <div className="overlay"><form className="modal mail-modal" role="dialog" aria-modal="true" aria-label="Email preview" onSubmit={send}>
 <button type="button" className="close" aria-label="Close email preview" onClick={close} disabled={sending}><X/></button><h2>Send invoice email</h2><p>Review and edit before sending. Nothing is sent until you click Send email.</p>
 {!connected&&<div className="form-error">Email is not configured. Check Settings and Resend.</div>}
 <div className="mail-meta"><span>From</span><strong>Catcore Solutions &lt;billing@send.catcoresolutions.com&gt;</strong><span>Reply to</span><strong>info@catcoresolutions.com</strong></div>
 {savedEmails.length>0&&<section className="contact-picks"><h3>Send to saved emails</h3>{savedEmails.map((email,i)=><label key={email} className="mail-check"><input type="checkbox" checked={recipients.some(x=>x.toLowerCase()===email.toLowerCase())} onChange={e=>toggleRecipient(email,e.target.checked)}/><span>{email}{i===0?" (Primary)":""}</span></label>)}</section>}
 <label>Recipient email(s)<input type="email" multiple placeholder="billing@example.com, accounts@example.com" required value={to} onChange={e=>setTo(e.target.value)}/></label>
 <small className="mail-hint">{savedEmails.length?"Select the recipients above, or enter additional emails separated by commas.":"No email saved. Enter one or more correct billing emails, separated by commas."}</small>
 <label className="mail-check"><input type="checkbox" checked={saveTo} onChange={e=>setSaveTo(e.target.checked)}/> Save new recipient email(s) to this client profile</label>
 <section className="mail-attachments"><div className="fin-head"><h3>PDF attachments ({selected.length})</h3>{group.length>1&&<button type="button" className="fin-secondary" onClick={()=>setAttachments(group.map(i=>String(i.id)))}>Select all {group.length} invoices for {period}</button>}</div>
 {group.map(i=><label className="mail-check attachment" key={i.id}><input type="checkbox" checked={selected.includes(String(i.id))} onChange={e=>setAttachments(e.target.checked?[...selected,String(i.id)]:selected.filter(x=>x!==String(i.id)))}/><span><strong>{invoiceFilename(i)}</strong><small>{i.line_items.map(l=>l.description+(l.billing?" ("+billingLabel(l.billing)+")":"")).join(", ")}</small></span><b>{money(i.total)}</b></label>)}
 <p>Only checked invoices for billing period {period} will be attached.</p></section>
 <label>Subject<input required maxLength={250} value={subject} onChange={e=>setSubject(e.target.value)}/></label>
 <label>Email body<textarea required rows={10} maxLength={12000} value={body} onChange={e=>setBody(e.target.value)}/></label>
 {error&&<div className="form-error" role="alert">{error}</div>}
 <footer><button type="button" onClick={close} disabled={sending}>Cancel</button><button className="primary" type="submit" disabled={sending||!connected||!selected.length||!to.trim()||!subject.trim()||!body.trim()}><Mail size={17}/>{sending?"Sending…":"Send email with "+selected.length+" PDF"+(selected.length===1?"":"s")}</button></footer>
 </form></div>;
}
function Invoices({
  invoices,
  initialFilter="All",
  initialQuery="",
  openDetails,
  duplicate,
  editDraft,
  pdf,
  webView,
  copyLink,
  whatsapp,
  email,
  status,
  recordPayment,
  review,
}: any) {
  const [query,setQuery]=useState(initialQuery),[filter,setFilter]=useState(initialFilter==="Archive"?"All":initialFilter),[scope,setScope]=useState(initialFilter==="Archive"?"archive":"active");
  const scoped=invoices.filter((i:Invoice)=>scope==="active"?isActiveInvoice(i):!isActiveInvoice(i));
  const filtered=scoped.filter((i:Invoice)=>(filter==="All"||filter==="Email pending"&&!emailSent(i)&&!["Review","Cancelled"].includes(i.status)||filter==="Email sent"&&emailSent(i)||i.status===filter)&&[i.invoice_number,i.client_snapshot.company_name,...i.line_items.map(x=>x.description)].join(" ").toLowerCase().includes(query.toLowerCase()));
  return (
    <section>
      <div className="toolbar">
        <h2>{scope==="active"?"Active invoices":"Archived invoices"}</h2><span>{filtered.length} / {scoped.length} records</span>
      </div>
      <div className="invoice-scope"><button className={scope==="active"?"selected":""} onClick={()=>{setScope("active");setQuery("");setFilter("All");}}>Active ({invoices.filter(isActiveInvoice).length})</button><button className={scope==="archive"?"selected":""} onClick={()=>{setScope("archive");setQuery("");setFilter("All");}}>Archive ({invoices.filter((i:Invoice)=>!isActiveInvoice(i)).length})</button><small>{scope==="active"?"31 Dec 2026 opening invoices + 2027 onward":"Older records are retained for history and payments."}</small></div>
      <div className="fin-filter"><input aria-label="Search invoices" placeholder="Search invoice, client or service" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Invoice status filter" value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Email pending","Email sent","Draft","Sent","Paid","Partially Paid","Overdue","Imported","Review","Cancelled"].map(s=><option key={s} value={s}>{s==="Imported"?"Payment not recorded":s==="Review"?"Needs invoice check":s}</option>)}</select></div>
      <InvoiceTable
        invoices={filtered}
        openDetails={openDetails}
        actions={{ duplicate, editDraft, pdf, webView, copyLink, whatsapp, email, status, recordPayment, review }}
      />
    </section>
  );
}
function InvoiceTable({
  invoices,
  openDetails,
  actions,
}: {
  invoices: Invoice[];
  openDetails: (invoice:Invoice)=>void;
  actions?: any;
}) {
  return (
    <div className="table">
      <div className="tr labels">
        <span>Invoice</span>
        <span>Client</span>
        <span>Issued</span>
        <span>Amount</span>
        <span>Status</span>
        {actions ? <span>Actions</span> : null}
      </div>
      {invoices.length ? (
        invoices.map((inv) => (
          <div className={"tr " + (actions ? "with-actions" : "")} key={inv.id}>
            <b><button type="button" className="invoice-number-button" title="Open invoice details and preview" onClick={()=>openDetails(inv)}>{inv.invoice_number}<ChevronRight size={14}/></button>{isOpeningInvoice(inv)&&<small className="opening-invoice">Opening</small>}{Number(inv.revision_count||0)>0&&<small>{issuedRevisionLabel(inv)||("Edited · "+inv.revision_count)}</small>}</b>
            <span>
              {inv.client_snapshot.company_name}
              <small>{inv.line_items[0]?.description}</small>{inv.line_items[0]?.billing&&<small>{billingLabel(inv.line_items[0].billing)}</small>}
            </span>
            <span>{String(inv.issue_date).slice(0, 10)}</span>
            <div className="invoice-money"><strong>{money(inv.total)}</strong>{!["Draft","Cancelled","Review"].includes(inv.status)&&<><small>Received: {money(inv.paid_amount)}</small><small className={Number(inv.total)>Number(inv.paid_amount||0)?"due-money":"paid-money"}>Due: {money(Math.max(0,Number(inv.total)-Number(inv.paid_amount||0)))}</small></>}</div>
            <div className="invoice-state"><em className={inv.status.toLowerCase()}>{inv.status==="Imported"?"Payment not recorded":inv.status==="Review"?"Needs invoice check":inv.status==="Sent"?"Issued · Awaiting payment":inv.status==="Paid"?"Received":inv.status==="Partially Paid"?"Partial payment":inv.status}</em>{emailSent(inv)?<small className="email-sent">Email sent</small>:!["Review","Cancelled"].includes(inv.status)?<small className="email-pending">{Number(inv.issued_revision||0)>0?"Revised · resend pending":"Email pending"}</small>:null}</div>
            {actions ? (
              <div className="row-actions">
                {["Imported","Sent","Overdue","Partially Paid"].includes(inv.status)&&Number(inv.total)>Number(inv.paid_amount||0)&&<><button className="action-payment" title="Record the full remaining amount" onClick={()=>actions.recordPayment(inv,"full")}><CircleCheck/><span>Mark received</span></button><button className="action-partial" title="Record a partial payment" onClick={()=>actions.recordPayment(inv,"partial")}><ArrowDownLeft/><span>Partial payment</span></button></>}
                {Number(inv.paid_amount||0)>0&&<button className="action-main" title="View actual recorded payments" onClick={()=>actions.recordPayment(inv,"history")}><Clock/><span>History</span></button>}
                {inv.status==="Review"&&<button className="action-review" onClick={()=>actions.review(inv)}><AlertCircle/><span>Check invoice</span></button>}
                {inv.can_edit&&<button className="action-main" title="Edit invoice details and billing dates" onClick={()=>actions.editDraft(inv)}><FileText size={16}/><span>Edit invoice</span></button>}
                {inv.status==="Draft"&&<button className="action-payment" title="Mark as sent only after issuing" onClick={()=>{if(confirm("Mark this invoice as issued? No email will be sent."))actions.status(inv,"Sent");}}><CircleCheck/><span>Mark issued</span></button>}
                <button className="action-main" title="Download invoice PDF" onClick={()=>actions.pdf(inv)}><Download/><span>PDF</span></button>
                {!(["Review","Cancelled"].includes(inv.status))&&<button className="action-email" title="Preview and send invoice email" onClick={()=>actions.email(inv)}><Mail/><span>Email</span></button>}
                {!["Review","Cancelled"].includes(inv.status)&&<button className="action-whatsapp" title="Share PDF on WhatsApp" onClick={()=>actions.whatsapp(inv)}><MessageCircle/><span>WhatsApp PDF</span></button>}
                <button className="action-main" aria-label="More invoice actions" onClick={()=>openDetails(inv)}><MoreHorizontal size={18}/><span>More</span></button>
              </div>
            ) : null}
          </div>
        ))
      ) : (
        <div className="empty">No invoices yet. Create your first invoice.</div>
      )}
    </div>
  );
}
function DiscountRevisionDialog({invoice,close,onSaved}:{invoice:Invoice;close:()=>void;onSaved:(message:string)=>Promise<void>}){
 const [mode,setMode]=useState<"final"|"discount">("final"),[value,setValue]=useState(""),[reason,setReason]=useState("One-time client discount"),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 let amounts:ReturnType<typeof revisionAmounts>|null=null;let invalid="";
 if(value){try{amounts=revisionAmounts(invoice.total,value,mode);}catch(e){invalid=e instanceof Error?e.message:"Invalid discount.";}}
 const save=async(e:React.FormEvent)=>{e.preventDefault();if(!amounts||!confirmed||busy||!reason.trim())return;setBusy(true);setError("");try{const response=await fetch("/api/invoices/"+invoice.id+"/revision",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({final_total:amounts.final.toFixed(2),reason:reason.trim(),expected_edit_version:invoice.edit_version,confirm:true})});const j=await response.json();if(!response.ok)throw Error(j.error||"Unable to save revision.");await onSaved(j.invoice.invoice_number+" revised to "+money(j.invoice.total)+". Download or resend the revised invoice when ready.");}catch(e){setError(e instanceof Error?e.message:"Unable to save revision.");}finally{setBusy(false);}};
 return <div className="overlay"><form className="modal small receipt-modal discount-revision-modal" role="dialog" aria-modal="true" aria-label="Revise issued invoice" onSubmit={save}>
  <button className="close" type="button" aria-label="Close revision" disabled={busy} onClick={close}><X/></button><h2>Revise issued invoice</h2><p>{invoice.invoice_number} · {invoice.client_snapshot.company_name}</p>
  <div className="receipt-totals"><div><span>Current payable</span><strong>{money(invoice.total)}</strong></div><div><span>Additional discount</span><strong>{amounts?money(amounts.discount):"—"}</strong></div><div><span>Revised payable</span><strong className="due-money">{amounts?money(amounts.final):"—"}</strong></div></div>
  <div className="receipt-mode"><button type="button" className={mode==="final"?"selected":""} onClick={()=>{setMode("final");setValue("");setConfirmed(false);}}>Set final payable</button><button type="button" className={mode==="discount"?"selected":""} onClick={()=>{setMode("discount");setValue("");setConfirmed(false);}}>Enter discount</button></div>
  <label>{mode==="final"?"New final payable (PKR)":"Additional discount (PKR)"}<input aria-label={mode==="final"?"New final payable (PKR)":"Additional discount (PKR)"} type="number" min="0.01" max={Math.max(0,Number(invoice.total)-0.01)} step=".01" value={value} required onChange={e=>{setValue(e.target.value);setConfirmed(false);}} placeholder={mode==="final"?"e.g. 30000":"e.g. 8709.68"}/></label>
  {invalid&&<div className="form-error" role="alert">{invalid}</div>}
  <label>Reason for revision<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} required/></label>
  <p className="fin-muted">The number stays the same. The previous version is archived, email status becomes resend pending, and the regular monthly retainer is unchanged. No email or payment is sent.</p>
  <label className="mail-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required/><span>I confirm the revised amount and one-time discount.</span></label>
  {error&&<div className="form-error" role="alert">{error}</div>}
  <footer><button type="button" onClick={close} disabled={busy}>Cancel</button><button type="submit" className="primary" disabled={!amounts||!confirmed||busy||!reason.trim()}><CircleCheck size={16}/>{busy?"Saving…":"Save revised invoice"}</button></footer>
 </form></div>;
}
function InvoiceDetails({invoice,close,edit,revise,download,onEmail,onWhatsApp,onDuplicate,onWebView,onCopyLink,onStatus}:{invoice:Invoice;close:()=>void;edit:()=>void;revise:()=>void;download:()=>void;onEmail:()=>void;onWhatsApp:()=>void;onDuplicate:()=>void;onWebView:()=>void;onCopyLink:()=>void;onStatus:(value:string)=>void}) {
  const [tab,setTab]=useState<"preview"|"pdf"|"original"|"history">("preview");
  const [history,setHistory]=useState<any[]>([]),[historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState("");
  useEffect(()=>{if(tab!=="history")return;const controller=new AbortController();setHistoryLoading(true);setHistoryError("");fetch("/api/invoices/"+invoice.id+"/revision",{cache:"no-store",signal:controller.signal}).then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error);setHistory(j.history||[]);}).catch(e=>{if(e.name!=="AbortError")setHistoryError(e.message);}).finally(()=>{if(!controller.signal.aborted)setHistoryLoading(false);});return ()=>controller.abort();},[tab,invoice.id,invoice.edit_version]);
  const [banks,setBanks]=useState<Bank[]>([]);
  const [bankError,setBankError]=useState("");
  const [pdfUrl,setPdfUrl]=useState("");
  const [pdfError,setPdfError]=useState("");
  const closeRef=useRef<HTMLButtonElement>(null);
  const modalRef=useRef<HTMLElement>(null);
  const closeHandler=useRef(close);
  closeHandler.current=close;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    closeRef.current?.focus();
    const key=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){e.preventDefault();closeHandler.current();}
      if(e.key==="Tab"){
        const items=Array.from(modalRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],iframe,summary,select,[tabindex="0"]')||[]).filter(el=>el.getClientRects().length>0);
        const first=items[0],last=items[items.length-1];
        if(!first||!last)return;
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
      }
    };
    document.addEventListener("keydown",key);
    return()=>{document.removeEventListener("keydown",key);if(previous?.isConnected)previous.focus();};
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/payment-settings",{cache:"no-store",signal:controller.signal}).then(async r=>{
      if(!r.ok)throw Error("Payment details are unavailable.");
      const j=await r.json();setBanks(j.banks||[]);
    }).catch(e=>{if(e.name!=="AbortError")setBankError(e.message);});
    return()=>controller.abort();
  },[]);
  useEffect(()=>{
    setPdfUrl("");setPdfError("");
    if(tab==="preview"||tab==="history")return;
    const controller=new AbortController();let url="";
    fetch("/api/invoices/"+invoice.id+"/pdf?preview=1"+(tab==="original"?"&original=1":""),{cache:"no-store",signal:controller.signal}).then(async r=>{
      if(!r.ok){const error=await r.json().catch(()=>({}));throw Error(error.error||"Unable to open PDF preview.");}
      const blob=await r.blob();
      if(!controller.signal.aborted){url=URL.createObjectURL(blob);setPdfUrl(url);}
    }).catch(e=>{if(e.name!=="AbortError")setPdfError(e.message);});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[invoice.id,invoice.edit_version,tab]);
  const locked=!invoice.can_edit;
  const historical=["Review","Cancelled"].includes(invoice.status);
  const balance=Math.max(0,Number(invoice.total)-Number(invoice.paid_amount||0));
  const statusText=invoice.status==="Imported"?"Payment not recorded":invoice.status==="Sent"?"Issued":invoice.status==="Paid"?"Received":invoice.status==="Partially Paid"?"Partial payment":invoice.status==="Review"?"Needs review":invoice.status;
  return <div className="overlay invoice-detail-overlay"><section ref={modalRef} className="modal invoice-detail-modal" role="dialog" aria-modal="true" aria-labelledby="invoice-detail-heading">
    <header className="invoice-detail-header">
      <div><h2 id="invoice-detail-heading">{invoice.invoice_number}</h2><p>{invoice.client_snapshot.company_name} · {String(invoice.issue_date).slice(0,10)}</p></div>
      <button ref={closeRef} className="invoice-detail-close" aria-label="Close invoice details" onClick={close}><X size={21}/></button>
    </header>
    <div className="invoice-detail-summary">
      <div><span>Invoice total</span><strong>{money(invoice.total)}</strong></div>
      <div><span>Received</span><strong>{money(invoice.paid_amount)}</strong></div>
      <div><span>{historical?"Status":"Balance"}</span><strong>{historical?statusText:money(balance)}</strong></div>
      <div><span>Delivery status</span><strong>{emailSent(invoice)?"Email sent":Number(invoice.issued_revision||0)>0?"Revised · resend pending":statusText}</strong>{Number(invoice.revision_count||0)>0&&<small>{issuedRevisionLabel(invoice)||("Edited · "+invoice.revision_count)}</small>}</div>
    </div>
    <div className="invoice-detail-actions">
      {invoice.can_revise_discount?<button className="primary" onClick={revise}><FileText size={17}/>Revise / apply discount</button>:<button className="primary" onClick={edit} disabled={locked}><FileText size={17}/>Edit invoice</button>}
      <button className="fin-secondary" onClick={download}><Download size={16}/>Download PDF</button>
      {!historical&&<><button className="fin-secondary" onClick={onEmail}><Mail size={16}/>Email</button><button className="fin-secondary" onClick={onWhatsApp}><MessageCircle size={16}/>WhatsApp</button></>}
      <button className="fin-secondary" onClick={onDuplicate}><Copy size={16}/>Duplicate as draft</button>
    </div>
    <details className="invoice-detail-more"><summary>Sharing & status</summary><div className="invoice-detail-actions">
      {!historical&&<><button className="fin-secondary" onClick={onWebView}><ExternalLink size={16}/>Web view</button><button className="fin-secondary" onClick={onCopyLink}><Link2 size={16}/>Copy link</button></>}
      {invoice.has_original_pdf&&<button className="fin-secondary" onClick={()=>window.location.assign("/api/invoices/"+invoice.id+"/pdf?original=1")}><Download size={16}/>Original PDF</button>}
      <button className="fin-secondary" onClick={async()=>{if(!confirm("Disable this invoice link and its QR code?"))return;const r=await fetch(`/api/invoices/${invoice.id}/share`,{method:"DELETE"});alert(r.ok?"Online link revoked.":"Unable to revoke link.");}}><X size={16}/>Revoke link</button>
      {invoice.status!=="Review"&&<label>Change status <select aria-label={"Change status for "+invoice.invoice_number} value={invoice.status} onChange={e=>onStatus(e.target.value)}>{["Draft","Sent","Paid","Partially Paid","Imported","Review","Overdue","Cancelled"].filter(v=>v!=="Draft"||invoice.status==="Draft").map(v=><option key={v} value={v}>{v==="Imported"?"Payment not recorded":v==="Review"?"Needs invoice check":v}</option>)}</select></label>}
    </div></details>
    {locked&&<p className="invoice-lock-note"><AlertCircle size={16}/><span>{invoice.can_revise_discount?"This invoice has been issued. Apply a one-time discount as a revision; the previous version is preserved.":"Direct editing is unavailable for issued, paid or otherwise locked invoices. The original stays in history."}</span></p>}
    <div className="invoice-detail-tabs" role="group" aria-label="Invoice preview format">
      <button aria-pressed={tab==="preview"} onClick={()=>setTab("preview")}>Invoice preview</button>
      <button aria-pressed={tab==="pdf"} onClick={()=>setTab("pdf")}>PDF preview</button>
      {Number(invoice.revision_count||0)>0&&<button aria-pressed={tab==="history"} onClick={()=>setTab("history")}>Revision history</button>}
      {invoice.has_original_pdf&&<button aria-pressed={tab==="original"} onClick={()=>setTab("original")}>Original archived PDF</button>}
    </div>
    <div className="invoice-detail-paper">
      {tab==="history"?<div className="revision-history"><h3>Invoice revision history</h3>{historyLoading?<p>Loading history…</p>:historyError?<p role="alert" className="fin-error">{historyError}</p>:history.length?history.map(h=><article key={h.id} className="history-event"><strong>{Number(h.issued_revision||0)>0?"Issued revision "+h.issued_revision:"Previous invoice edit"}</strong><small>{String(h.created_at).slice(0,10)} · {h.reason}</small><div className="history-change"><span>Previous total</span><b>{money(h.previous_total)}</b></div><div className="history-change"><span>Revised total</span><b>{money(h.revised_total)}</b></div><a className="fin-secondary" href={"/api/invoices/"+invoice.id+"/revision/"+h.id+"/pdf"} target="_blank" rel="noreferrer">View superseded PDF</a></article>):<p>No revision history is available.</p>}</div>:tab==="preview"?<>{bankError&&<p role="alert" className="fin-error">{bankError}</p>}<OnlineInvoice invoice={invoice} banks={banks} preview/></>:pdfError?<p role="alert" className="fin-error">{pdfError}</p>:!pdfUrl?<div className="invoice-detail-loading"><RefreshCw className="spin" size={18}/>Preparing PDF preview…</div>:<><iframe key={pdfUrl} src={pdfUrl+"#toolbar=0"} title={tab==="original"?"Original archived PDF":"Invoice PDF preview"}/><a className="invoice-pdf-open" href={pdfUrl} target="_blank" rel="noreferrer">Open PDF separately <ExternalLink size={14}/></a></>}
    </div>
  </section></div>;
}
function Clients({clients,add,edit,openInvoice,onChanged}:{clients:Client[];add:()=>void;edit:(c:Client)=>void;openInvoice:(c:Client)=>void;onChanged:(message:string)=>Promise<void>}) {
  const [filter,setFilter]=useState<"active"|"archived">("active");
  const [decision,setDecision]=useState<{client:Client;action:"archive"|"restore"|"delete"}|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const active=clients.filter(c=>!c.archived_at),archived=clients.filter(c=>!!c.archived_at);
  const choose=(client:Client,action:"archive"|"restore"|"delete")=>{setError("");setDecision({client,action});};
  const confirmAction=async()=>{
    if(!decision||busy)return;setBusy(true);setError("");
    try{
      const {client,action}=decision;
      const r=await fetch("/api/clients",{method:action==="delete"?"DELETE":"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:client.id,action,confirm:true})});
      const j=await r.json();if(!r.ok)throw Error(j.error||"Unable to update client.");
      setDecision(null);
      await onChanged(client.company_name+(action==="delete"?" permanently deleted.":action==="archive"?" archived.":" restored."));
    }catch(e){setError(e instanceof Error?e.message:"Unable to update client.");}finally{setBusy(false);}
  };
  return (
    <>
      <div className="toolbar">
        <div><h2>Clients</h2><span>Billing profiles and contact details</span></div>
        <button className="primary" onClick={add}><Plus/>Add client</button>
      </div>
      <div className="fin-filter" aria-label="Client status">
        <button type="button" className={filter==="active"?"primary":"fin-secondary"} onClick={()=>setFilter("active")}>Active ({active.length})</button>
        <button type="button" className={filter==="archived"?"primary":"fin-secondary"} onClick={()=>setFilter("archived")}>Archived ({archived.length})</button>
      </div>
      <div className="cards">
        {(filter==="active"?active:archived).map(c=>(
          <article key={c.id}>
            <div className="avatar">{c.company_name[0]}</div>
            <h3>{c.company_name}</h3><p>{c.contact_name}</p>
            <small><span className="client-contact-lines">{contactEmails(c).length?contactEmails(c).map((e,i)=><span key={e}>{e}{i===0&&contactEmails(c).length>1?" · Primary":""}</span>):<span>Email not added</span>}{contactPhones(c).length?contactPhones(c).map((p,i)=><span key={p}>{p}{i===0&&contactPhones(c).length>1?" · Primary":""}</span>):<span>WhatsApp not added</span>}{clientNtn(c.ntn)&&<span>Client NTN: {clientNtn(c.ntn)}</span>}</span></small>
            {!c.archived_at&&<button onClick={()=>openInvoice(c)}>Create invoice <ChevronRight/></button>}
            <button onClick={()=>edit(c)}>Edit billing details</button>
            <button onClick={()=>choose(c,c.archived_at?"restore":"archive")}>{c.archived_at?"Restore client":"Archive client"}</button>
            <button onClick={()=>choose(c,"delete")}><Trash2 size={16}/> Delete client</button>
          </article>
        ))}
      </div>
      {!(filter==="active"?active:archived).length&&<div className="empty">No {filter} clients.</div>}
      {decision&&<div className="overlay"><section className="modal small" role="dialog" aria-modal="true" aria-label="Confirm client action">
        <button className="close" onClick={()=>setDecision(null)} disabled={busy} aria-label="Close"><X/></button>
        <h2>{decision.action==="delete"?"Permanently delete":decision.action==="archive"?"Archive":"Restore"} client?</h2>
        <p><strong>{decision.client.company_name}</strong></p>
        <p>{decision.action==="delete"?"Permanent deletion cannot be undone. Clients with invoice or linked history cannot be deleted; archive them instead.":decision.action==="archive"?"The client will be hidden from new invoices. Recurring invoice generation will pause. Existing invoices, receipts and billing contacts remain intact.":"The client will be available for new invoices again. Previously active recurring templates will resume."}</p>
        {error&&<div className="form-error" role="alert">{error}</div>}
        <footer><button onClick={()=>setDecision(null)} disabled={busy}>Cancel</button>{decision.action==="delete"&&error&&<button onClick={()=>choose(decision.client,"archive")} disabled={busy}>Archive instead</button>}<button className="primary" onClick={()=>void confirmAction()} disabled={busy}>{busy?"Saving…":decision.action==="delete"?"Delete permanently":decision.action==="archive"?"Archive client":"Restore client"}</button></footer>
      </section></div>}
    </>
  );
}
function Services({ services, add, openInvoice }: any) {
  return (
    <>
      <div className="toolbar">
        <div>
          <h2>Services</h2>
          <span>Reusable invoice line items</span>
        </div>
        <button className="primary" onClick={add}>
          <Plus />
          Add service
        </button>
      </div>
      <div className="cards">
        {services.map((s: Service) => (
          <article key={s.id}>
            <i>SERVICE</i>
            <h3>{s.name}</h3>
            <p>{s.description}</p>
            <strong>{money(s.default_rate)}</strong>
            <button onClick={() => openInvoice(undefined, s)}>
              Use in invoice <ChevronRight />
            </button>
          </article>
        ))}
      </div>
    </>
  );
}
function SettingsView({ health }: { health: any }) {
  const [testing,setTesting]=useState(false),[testMessage,setTestMessage]=useState(""),[testError,setTestError]=useState(false);
  const testMail=async()=>{if(testing)return;setTesting(true);setTestMessage("");setTestError(false);try{const r=await fetch("/api/invoices/email",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({test:true})}),j=await r.json();if(!r.ok||!j.sent)throw Error(j.error||"Test failed.");setTestMessage(j.message);}catch(e){setTestError(true);setTestMessage(e instanceof Error?e.message:"Test failed.");}finally{setTesting(false);}};
  return (
    <div className="settings-grid">
      <h2>Connections</h2>
      <div>
        <Database />
        <span>
          <b>Neon database</b>
          <small>Clients and invoices</small>
        </span>
        <em className={health.database ? "ok" : "bad"}>
          {health.database ? "Connected" : "Needs attention"}
        </em>
      </div>
      <div>
        <Mail />
        <span>
          <b>Resend email</b>
          <small>Verified sender configured in Vercel</small>
        </span>
        <em className={health.email && health.sender ? "ok" : "warn"}>
          {health.email && health.sender ? "Ready" : "Configuration required"}
        </em>
      </div>
      <button className="fin-secondary" onClick={testMail} disabled={testing||!(health.email&&health.sender)}><Mail size={16}/>{testing?"Sending test…":"Send test email with PDF to info@catcoresolutions.com"}</button>
      {testMessage&&<p role={testError?"alert":"status"} className={testError?"form-error":"fin-notice"}>{testMessage}</p>}
      <div>
        <MessageCircle />
        <span>
          <b>WhatsApp</b>
          <small>Share PDF or download and open chat; send manually</small>
        </span>
        <em className="ok">Ready</em>
      </div>
    </div>
  );
}

function InvoiceEditor({
  draft,
  setDraft,
  clients,
  services,
  calc,
  calculationError,
  editingInvoice,
  nextNumber,
  close,
  fromDetails,
  preview,
}: any) {
  const set = (k: string, v: any) => setDraft((d: Draft) => ({ ...d, [k]: v }));
  const item = (i: number, k: string, v: any) =>
    setDraft((d: Draft) => ({
      ...d,
      line_items: d.line_items.map((x, n) => (n === i ? { ...x, [k]: v } : x)),
    }));
  const billingMode=(i:number,mode:string)=>{
    const period=validDate(draft.issue_date)?draft.issue_date.slice(0,7):today().slice(0,7);
    if(mode==="fixed"){item(i,"quantity",1);item(i,"billing",null);return;}
    item(i,"billing",{mode,...monthRange(draft.line_items[i].billing?.start_date?.slice(0,7)||period)});
  };
  const billingStart=(i:number,b:BillingInput,start:string)=>{
    if(!validDate(start)){item(i,"billing",{...b,start_date:start});return;}
    const sameMonth=start.slice(0,7)===b.end_date.slice(0,7);
    item(i,"billing",{...b,start_date:start,end_date:sameMonth&&b.end_date>=start?b.end_date:monthRange(start.slice(0,7)).end_date});
  };
  return (
    <div className="overlay">
      <div className="modal editor">
        <button className="close" onClick={close}>
          <X />
        </button>
        <label>{editingInvoice?"EDIT INVOICE":"CREATE INVOICE"}</label>
        <h2>{editingInvoice?"Edit "+editingInvoice.invoice_number:"Build an invoice draft"}</h2>
        <p>{editingInvoice?"The invoice number stays the same.": "Complete the details, then review the mandatory preview."}</p>{editingInvoice?.status==="Imported"&&<div className="fin-notice">Opening invoice · Original amount: <strong>{money(editingInvoice.total)}</strong>. The original PDF and previous details remain archived. Edit only if the invoice has not been issued or shared.</div>}
        {!editingInvoice&&!!nextNumber&&<div className="fin-notice">Next expected number: <strong>Catcore invoice {nextNumber}</strong> · assigned on approval.</div>}
        <div className="form-grid">
          <label>
            Client
            <select
              value={draft.client?.id || ""}
              disabled={!!editingInvoice}
              onChange={(e) =>
                set(
                  "client",
                  clients.find(
                    (x: Client) => String(x.id) === e.target.value,
                  ) || null,
                )
              }
            >
              <option value="">Select client</option>
              {clients.map((c: Client) => (
                <option key={c.id} value={c.id}>
                  {c.company_name} — {c.contact_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Issue date
            <input
              type="date"
              value={draft.issue_date}
              disabled={editingInvoice?.status==="Imported"}
              onChange={(e) => set("issue_date", e.target.value)}
            />
          </label>
          <label>
            Due date
            <input
              type="date"
              value={draft.due_date}
              onChange={(e) => set("due_date", e.target.value)}
            />
          </label>
          <label>
            Status
            <select
              value={draft.status}
              disabled={!!editingInvoice}
              onChange={(e) => set("status", e.target.value)}
            >
              <option value="Draft">{editingInvoice?.status==="Imported"?"Payment not recorded":"Draft"}</option>
              {!editingInvoice&&<option>Sent</option>}
            </select>
          </label>
        </div>
        <div className="items">
          <div className="item head">
            <span>Description</span>
            <span>Qty</span>
            <span>Rate (PKR)</span>
            <span>Card tax %</span>
            <span></span>
          </div>
          {draft.line_items.map((x: Item, i: number) => {
            let details:ReturnType<typeof normalizeBilling>|null=null;
            try{if(x.billing)details=normalizeBilling(x.billing);}catch{}
            return <div className="billing-item" key={i}>
            <div className="item">
              <div>
                <input
                  list="services"
                  value={x.description}
                  onChange={(e) => {
                    const s = services.find(
                      (z: Service) => z.name === e.target.value,
                    );
                    item(i, "description", e.target.value);
                    if (s) item(i, "rate", Number(s.default_rate));
                  }}
                />
                <datalist id="services">
                  {services.map((s: Service) => (
                    <option key={s.id}>{s.name}</option>
                  ))}
                </datalist>
              </div>
              <input
                type="number"
                min="0"
                aria-label={"Quantity for item "+(i+1)}
                disabled={!!x.billing}
                value={x.billing?(details?Number((details.days/details.month_days).toFixed(4)):0):x.quantity}
                onChange={(e) => item(i, "quantity", Number(e.target.value))}
              />
              <input
                type="number"
                min="0"
                aria-label={x.billing?"Full monthly retainer (PKR)":"Unit price (PKR)"}
                value={x.rate}
                onChange={(e) => item(i, "rate", Number(e.target.value))}
              />
              <input
                aria-label={`Card tax percentage for item ${i + 1}`}
                type="number"
                min="0"
                max="100"
                value={x.card_tax_rate || 0}
                onChange={(e) =>
                  item(i, "card_tax_rate", Number(e.target.value))
                }
              />
              <button
                onClick={() =>
                  set(
                    "line_items",
                    draft.line_items.filter((_: Item, n: number) => n !== i),
                  )
                }
              >
                <Trash2 />
              </button>
            </div>
            <div className="billing-controls">
              <label>Billing type<select aria-label={"Billing type for item "+(i+1)} value={x.billing?.mode||"fixed"} onChange={e=>billingMode(i,e.target.value)}><option value="fixed">Fixed / one-off</option><option value="monthly">Full monthly retainer</option><option value="prorata">Pro-rata / selected dates</option></select></label>
              {x.billing?.mode==="monthly"&&<label>Service month<input type="month" value={x.billing.start_date.slice(0,7)} onChange={e=>{if(e.target.value)item(i,"billing",{mode:"monthly",...monthRange(e.target.value)});}}/></label>}
              {x.billing?.mode==="prorata"&&<><label>Service from<input type="date" value={x.billing.start_date} onChange={e=>billingStart(i,x.billing!,e.target.value)}/></label><label>Service to<input type="date" value={x.billing.end_date} min={x.billing.start_date} max={validDate(x.billing.start_date)?monthRange(x.billing.start_date.slice(0,7)).end_date:undefined} onChange={e=>item(i,"billing",{...x.billing,end_date:e.target.value})}/></label></>}
              {details&&<div className="billing-summary"><small>{details.days}/{details.month_days} calendar days · monthly retainer {money(x.rate)}</small><strong>{money(Math.round((x.rate*details.days/details.month_days+Number.EPSILON)*100)/100)}</strong></div>}
            </div>
            </div>;
          })}
          <button
            className="addline"
            onClick={() =>
              set("line_items", [
                ...draft.line_items,
                { description: "", quantity: 1, rate: 0 },
              ])
            }
          >
            <Plus />
            Add line item
          </button>
        </div>
        <div className="numbers">
          <label>
            Overall invoice tax %
            <input
              type="number"
              min="0"
              value={draft.tax_rate}
              onChange={(e) => set("tax_rate", Number(e.target.value))}
            />
          </label>
          <label>
            Delivery
            <input
              type="number"
              min="0"
              value={draft.delivery}
              onChange={(e) => set("delivery", Number(e.target.value))}
            />
          </label>
          <label>
            Discount type
            <select
              value={draft.discount_mode || "fixed"}
              onChange={(e) => set("discount_mode", e.target.value)}
            >
              <option value="fixed">Fixed amount (PKR)</option>
              <option value="percent">Percentage (%)</option>
            </select>
          </label>
          <label>
            Discount
            <input
              type="number"
              min="0"
              value={draft.discount}
              onChange={(e) => set("discount", Number(e.target.value))}
            />
          </label>
          <strong>Total {money(calc.total)}</strong>
        </div>
        <p>
          Card tax applies only to its line item. Invoice tax applies to
          subtotal after discount, excluding card tax and delivery.
        </p>
        <label className="notes">
          Notes
          <textarea
            value={draft.notes}
            onChange={(e) => set("notes", e.target.value)}
          />
        </label>
        {calculationError&&<div className="form-error" role="alert">{calculationError}</div>}
        <footer>
          <button onClick={close}>{fromDetails?"Back to invoice":"Cancel"}</button>
          <button
            className="primary"
            disabled={
              !!calculationError || !draft.client ||
              !draft.line_items.length || draft.line_items.some((x: Item) => !x.description.trim() || x.rate < 0 || (!x.billing&&x.quantity <= 0)) || !draft.issue_date
            }
            onClick={preview}
          >
            <Eye />
            Review preview
          </button>
        </footer>
      </div>
    </div>
  );
}
function Preview({ draft, calc, back, approve, busy, approvalError, editingInvoice, nextNumber }: any) {
  const [openingConfirmed,setOpeningConfirmed]=useState(false);
  const opening=editingInvoice?.status==="Imported";
  const [url, setUrl] = useState(""),
    [error, setError] = useState(""),
    [banks, setBanks] = useState<any[]>([]);
  useEffect(() => {
    let active = true,
      objectUrl = "";
    Promise.all([
      fetch("/api/invoices/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({...draft,invoice_number:editingInvoice?.invoice_number||"DRAFT - pending approval"}),
      }).then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).error);
        return r.blob();
      }),
      fetch("/api/payment-settings").then(async (r) => {
        if (!r.ok) throw new Error("Unable to load payment details");
        return r.json();
      }),
    ])
      .then(([blob, payment]) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) {
          setUrl(objectUrl);
          setBanks(payment.banks);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [draft]);
  const invoice = {
    ...draft,
    invoice_number: editingInvoice?.invoice_number||"DRAFT - pending approval",
    client_snapshot: draft.client,
    line_items: calculateInvoice(draft).items,
    subtotal: calc.sub,
    discount: calc.discount,
    tax_amount: calc.tax,
    total: calc.total,
  };
  return (
    <div className="overlay">
      <div
        className="modal preview-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Invoice preview"
      >
        <label>MANDATORY PREVIEW · A4</label>
        <h2>Invoice for {draft.client.company_name}</h2>
        <p>
          {editingInvoice?"Review the corrected details before saving; the original invoice number is retained.": "Review the details below. The online link and QR are added after approval."}
          {!editingInvoice&&!!nextNumber&&<span> Next expected invoice: Catcore invoice {nextNumber}.</span>}
        </p>
        {error ? (
          <p role="alert">{error}</p>
        ) : !url ? (
          <p>Preparing A4 preview…</p>
        ) : (
          <>
            <a href={url} target="_blank" rel="noreferrer">
              Open exact A4 PDF preview
            </a>
            <OnlineInvoice invoice={invoice} banks={banks} preview />
          </>
        )}
        {opening&&<div className="fin-notice"><p>Previous total: <strong>{money(editingInvoice.total)}</strong> · Corrected total: <strong>{money(calc.total)}</strong></p><label className="mail-check"><input type="checkbox" checked={openingConfirmed} onChange={e=>setOpeningConfirmed(e.target.checked)}/><span>I confirm this invoice has not been issued or shared with the client. Keep the number and original archive. If already issued, create a corrected replacement instead.</span></label></div>}
        {approvalError ? <p role="alert" className="fin-error">{approvalError}</p>:null}
        <footer>
          <button onClick={back}>Continue editing</button>
          <button
            className="primary"
            disabled={busy || !url || !!error || (opening&&!openingConfirmed)}
            onClick={()=>approve(openingConfirmed)}
          >
            <CircleCheck />
            {busy ? "Saving..." : editingInvoice?"Approve & save changes":"Approve & generate"}
          </button>
        </footer>
      </div>
    </div>
  );
}
function CreateClient({ close, done, initial }: any) {
  const [f, setF] = useState(initial?{...initial,ntn:clientNtn(initial.ntn),additional_emails:Array.isArray(initial.additional_emails)?initial.additional_emails:[],additional_phones:Array.isArray(initial.additional_phones)?initial.additional_phones:[]}:{
      contact_name: "",
      company_name: "",
      email: "",
      phone: "",
      additional_emails:[],additional_phones:[],
      address: "",
      ntn: "",
      default_tax: 0,
    }),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    const r = await fetch("/api/clients", {
      method: initial?"PATCH":"POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f),
    });
    const j = await r.json();
    if (r.ok) done();
    else setErr(j.error);
    setBusy(false);
  };
  return (
    <SmallForm
      title={initial?"Edit client billing profile":"Add client"}
      close={close}
      save={save}
      busy={busy}
      error={err}
    >
      <label>
        Contact name
        <input
          value={f.contact_name}
          onChange={(e) => setF({ ...f, contact_name: e.target.value })}
        />
      </label>
      <label>
        Company
        <input
          value={f.company_name}
          onChange={(e) => setF({ ...f, company_name: e.target.value })}
        />
      </label>
      <label>Primary billing email<input type="email" value={f.email} onChange={e=>setF({...f,email:e.target.value})}/></label>
      <div className="client-extra-contacts">{(f.additional_emails||[]).map((v:string,i:number)=><div className="contact-edit-row" key={i}><input aria-label={"Additional email "+(i+1)} type="email" placeholder="Additional billing email" value={v} onChange={e=>setF({...f,additional_emails:f.additional_emails.map((x:string,j:number)=>j===i?e.target.value:x)})}/><button type="button" className="fin-secondary" aria-label={"Remove email "+(i+1)} onClick={()=>setF({...f,additional_emails:f.additional_emails.filter((_:string,j:number)=>j!==i)})}><X size={16}/></button></div>)}{(f.additional_emails||[]).length<9&&<button type="button" className="fin-secondary" onClick={()=>setF({...f,additional_emails:[...f.additional_emails,""]})}><Plus size={15}/> Add another email</button>}</div>
      <label>Primary WhatsApp number<input type="tel" value={f.phone} onChange={e=>setF({...f,phone:e.target.value})}/></label>
      <div className="client-extra-contacts">{(f.additional_phones||[]).map((v:string,i:number)=><div className="contact-edit-row" key={i}><input aria-label={"Additional WhatsApp number "+(i+1)} type="tel" placeholder="+92 …" value={v} onChange={e=>setF({...f,additional_phones:f.additional_phones.map((x:string,j:number)=>j===i?e.target.value:x)})}/><button type="button" className="fin-secondary" aria-label={"Remove WhatsApp "+(i+1)} onClick={()=>setF({...f,additional_phones:f.additional_phones.filter((_:string,j:number)=>j!==i)})}><X size={16}/></button></div>)}{(f.additional_phones||[]).length<9&&<button type="button" className="fin-secondary" onClick={()=>setF({...f,additional_phones:[...f.additional_phones,""]})}><Plus size={15}/> Add another WhatsApp number</button>}</div>
      <label>
        Address
        <textarea
          value={f.address}
          onChange={(e) => setF({ ...f, address: e.target.value })}
        />
      </label>
      <label>
        Client NTN (optional)
        <input
          placeholder="Only the client’s own NTN"
          value={f.ntn}
          onChange={(e) => setF({ ...f, ntn: e.target.value })}
        />
        <small>Catcore Solutions NTN is {CATCORE_NTN}; it appears separately on invoices.</small>
      </label>
    </SmallForm>
  );
}
function CreateService({ close, done }: any) {
  const [f, setF] = useState({ name: "", description: "", default_rate: 0 }),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    const r = await fetch("/api/services", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f),
    });
    const j = await r.json();
    if (r.ok) done();
    else setErr(j.error);
    setBusy(false);
  };
  return (
    <SmallForm
      title="Add service"
      close={close}
      save={save}
      busy={busy}
      error={err}
    >
      <label>
        Service name
        <input
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
      </label>
      <label>
        Description
        <textarea
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
      </label>
      <label>
        Default rate
        <input
          type="number"
          value={f.default_rate}
          onChange={(e) => setF({ ...f, default_rate: Number(e.target.value) })}
        />
      </label>
    </SmallForm>
  );
}
function SmallForm({ title, close, save, busy, error, children }: any) {
  return (
    <div className="overlay">
      <div className="modal small">
        <button className="close" onClick={close}>
          <X />
        </button>
        <label>CATCORE ACCOUNTS</label>
        <h2>{title}</h2>
        {error ? <p className="form-error">{error}</p> : null}
        <div className="small-grid">{children}</div>
        <footer>
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={save} disabled={busy}>
            <Send />
            {busy ? "Saving..." : "Save"}
          </button>
        </footer>
      </div>
    </div>
  );
}

