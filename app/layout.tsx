import type { Metadata } from "next";
import "../src/style.css";
import "./invoice-actions.css";
import "./finance.css";
import "./workspace-nav.css";
export const metadata: Metadata = { title: "Catcore Accounts", description: "Private finance and billing workspace by Catcore Solutions" };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en"><body>{children}</body></html>; }
