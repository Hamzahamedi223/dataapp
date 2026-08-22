interface ReceiptLine {
  product_name: string;
  sku: string;
  qty: number;
  unit_price: number;
  line_discount_amount: number;
  vat_rate: number;
  line_total: number;
}
interface ReceiptPayment {
  method: string;
  amount: number;
  amount_received: number | null;
  change_given: number | null;
}
export interface ReceiptData {
  storeName: string;
  storeAddress?: string;
  storePhone?: string;
  saleNumber: string;
  createdAt: string;
  cashierName: string;
  registerName: string;
  lines: ReceiptLine[];
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  grandTotal: number;
  payments: ReceiptPayment[];
  currency?: string;
  footer?: string;
  isRefund?: boolean;
}

const methodLabel: Record<string, string> = { cash: 'Espèces', card: 'Carte', other: 'Autre' };

export function buildReceiptHtml(data: ReceiptData): string {
  const currency = data.currency ?? 'TND';
  const fmt = (n: number) => `${n.toFixed(3)} ${currency}`;
  const rows = data.lines
    .map(
      (l) => `
      <tr>
        <td colspan="4" style="padding-top:6px;font-weight:600;">${escapeHtml(l.product_name)}</td>
      </tr>
      <tr>
        <td style="color:#555">${l.qty} x ${fmt(l.unit_price)}</td>
        <td style="color:#555;text-align:right">${l.line_discount_amount > 0 ? '- ' + fmt(l.line_discount_amount) : ''}</td>
        <td style="color:#555;text-align:right">TVA ${l.vat_rate}%</td>
        <td style="text-align:right;font-weight:600">${fmt(l.line_total)}</td>
      </tr>`
    )
    .join('');

  const paymentRows = data.payments
    .map(
      (p) => `
      <tr><td>${methodLabel[p.method] ?? p.method}</td><td style="text-align:right">${fmt(p.amount)}</td></tr>
      ${p.method === 'cash' && p.amount_received != null ? `<tr><td>Reçu</td><td style="text-align:right">${fmt(p.amount_received)}</td></tr>` : ''}
      ${p.method === 'cash' && p.change_given ? `<tr><td>Monnaie rendue</td><td style="text-align:right">${fmt(p.change_given)}</td></tr>` : ''}
    `
    )
    .join('');

  return `<!doctype html>
<html><head><meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Courier New', monospace; width: 300px; margin: 0 auto; padding: 12px; font-size: 12px; color: #111; }
  h1 { font-size: 16px; text-align: center; margin: 0 0 4px; }
  .center { text-align: center; }
  .divider { border-top: 1px dashed #333; margin: 8px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; font-size: 12px; }
  .totals td { padding: 2px 0; }
  .grand { font-size: 15px; font-weight: 700; }
  .muted { color: #666; font-size: 11px; }
</style></head>
<body>
  ${data.isRefund ? '<h1>REMBOURSEMENT</h1>' : `<h1>${escapeHtml(data.storeName)}</h1>`}
  ${!data.isRefund ? `<div class="center muted">${escapeHtml(data.storeAddress ?? '')}</div>
  <div class="center muted">${escapeHtml(data.storePhone ?? '')}</div>` : ''}
  <div class="divider"></div>
  <table>
    <tr><td>Ticket</td><td style="text-align:right">${escapeHtml(data.saleNumber)}</td></tr>
    <tr><td>Date</td><td style="text-align:right">${escapeHtml(data.createdAt)}</td></tr>
    <tr><td>Caissier</td><td style="text-align:right">${escapeHtml(data.cashierName)}</td></tr>
    <tr><td>Caisse</td><td style="text-align:right">${escapeHtml(data.registerName)}</td></tr>
  </table>
  <div class="divider"></div>
  <table>${rows}</table>
  <div class="divider"></div>
  <table class="totals">
    <tr><td>Sous-total</td><td style="text-align:right">${fmt(data.subtotal)}</td></tr>
    ${data.discountTotal > 0 ? `<tr><td>Remise</td><td style="text-align:right">- ${fmt(data.discountTotal)}</td></tr>` : ''}
    <tr><td>dont TVA</td><td style="text-align:right">${fmt(data.vatTotal)}</td></tr>
    <tr class="grand"><td>TOTAL</td><td style="text-align:right">${fmt(data.grandTotal)}</td></tr>
  </table>
  <div class="divider"></div>
  <table>${paymentRows}</table>
  <div class="divider"></div>
  <div class="center muted">${escapeHtml(data.footer ?? 'Merci de votre visite !')}</div>
</body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
