import "./globals.css";
export const metadata = {
  title: "AI Tender Intelligent Workflow Automation",
  description: "Tender register and approval workflow",
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
