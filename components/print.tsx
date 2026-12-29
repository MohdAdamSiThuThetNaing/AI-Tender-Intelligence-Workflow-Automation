'use client';
/** The browser suggests the page title as the file name. */
export function PrintButton({ name }: { name: string }) {
  return <button className="main" onClick={() => { const t = document.title; document.title = name; addEventListener('afterprint', () => { document.title = t; }, { once: true }); print(); }}>Print or save as PDF</button>;
}
