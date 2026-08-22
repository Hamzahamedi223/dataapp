import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';

/** Renders a Code128 barcode as an inline SVG string (no canvas, works headless). */
export function barcodeSvg(value: string, opts: { width?: number; height?: number } = {}): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try {
    JsBarcode(svg, value, {
      format: 'CODE128',
      width: opts.width ?? 1.6,
      height: opts.height ?? 42,
      displayValue: true,
      fontSize: 12,
      margin: 4,
    });
  } catch {
    // Value has characters CODE128 can't encode (rare) — fall back to a plain text label.
    return `<div style="font-family:monospace;font-size:11px;text-align:center;padding:8px 0;">${escapeHtml(value)}</div>`;
  }
  return new XMLSerializer().serializeToString(svg);
}

/** Renders a QR code as an inline SVG string. */
export async function qrCodeSvg(value: string, opts: { margin?: number } = {}): Promise<string> {
  return QRCode.toString(value, { type: 'svg', margin: opts.margin ?? 1, width: 160 });
}

/** Renders a QR code as a PNG data URL, for download/preview. */
export async function qrCodeDataUrl(value: string): Promise<string> {
  return QRCode.toDataURL(value, { margin: 1, width: 320 });
}

export interface LabelData {
  name: string;
  sku: string;
  price: number;
  unitLabel?: string;
  currency?: string;
}

/** Builds a printable page of product price/barcode labels, several per row, using the browser's own page-break handling. */
export async function buildLabelsHtml(labels: LabelData[], storeName: string): Promise<string> {
  const currency = labels[0]?.currency ?? 'TND';
  const cells = await Promise.all(
    labels.map(async (l) => {
      const barcode = barcodeSvg(l.sku, { width: 1.4, height: 34 });
      return `
      <div class="label">
        <div class="store">${escapeHtml(storeName)}</div>
        <div class="name">${escapeHtml(l.name)}</div>
        <div class="price">${l.price.toFixed(3)} ${currency}${l.unitLabel ? ` / ${escapeHtml(l.unitLabel)}` : ''}</div>
        <div class="barcode">${barcode}</div>
      </div>`;
    })
  );

  return `<!doctype html>
<html><head><meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', system-ui, sans-serif; margin: 0; padding: 8px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .label { border: 1px solid #ccc; border-radius: 4px; padding: 8px 6px; text-align: center; break-inside: avoid; }
  .store { font-size: 9px; color: #666; text-transform: uppercase; letter-spacing: .04em; }
  .name { font-size: 11px; font-weight: 600; margin: 2px 0; max-height: 28px; overflow: hidden; }
  .price { font-size: 15px; font-weight: 800; margin: 2px 0; }
  .barcode svg { width: 100%; height: auto; }
</style></head>
<body>
  <div class="grid">${cells.join('')}</div>
</body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
