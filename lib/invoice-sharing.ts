// PostgreSQL DATE values may arrive as Date objects or ISO date strings.
export function invoiceDateLabel(value: unknown): string {
  if (value == null || value === "" || value === "-") return "—";
  const raw = typeof value === "string" ? value.trim() : "";
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);
  let parsed: Date;
  if (iso) {
    parsed = new Date(iso[1] + "-" + iso[2] + "-" + iso[3] + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso[0].slice(0, 10)) return "—";
  } else {
    parsed = value instanceof Date ? value : new Date(raw);
    if (!Number.isFinite(parsed.getTime())) return "—";
  }
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return parsed.getUTCDate() + "/" + months[parsed.getUTCMonth()] + "/" + parsed.getUTCFullYear();
}
export function whatsappInvoiceMessage(contact: string, invoiceNumber: string, total: string, link: string, revision=0) {
  return "Dear " + (contact || "Client") + ",\n\nPlease find your " + (revision>0?"revised ":"") + invoiceNumber + " from Catcore Solutions."+(revision>0?" Please use this revised invoice in place of the previous version.":"")+"\nTotal: " + total + ".\n\nView invoice & payment details:\n" + link + "\n\nThank you,\nCatcore Solutions";
}
export function whatsappChatUrl(number: string, mobile: boolean, message: string) {
  const encoded = encodeURIComponent(message);
  return mobile
    ? "https://wa.me/" + number + "?text=" + encoded
    : "https://web.whatsapp.com/send?" + (number ? "phone=" + number + "&" : "") + "text=" + encoded;
}
