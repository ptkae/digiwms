import JsBarcode from 'jsbarcode';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildBarcodeSvg(code) {
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, String(code || ''), {
      format: 'CODE128',
      width: 1.35,
      height: 36,
      displayValue: false,
      margin: 0,
    });
    return svg.outerHTML;
  } catch {
    return '';
  }
}

/**
 * Mencetak 1 atau banyak stiker label RFID / Master Box siap printer label/thermal.
 * @param {Array<{ epc: string, sku?: string, productName?: string, subtitle?: string, badge?: string }>} items
 * @param {{ title?: string, size?: 'tag' | 'box' }} options
 */
export function printRfidLabels(items = [], options = {}) {
  if (!Array.isArray(items) || items.length === 0) return false;
  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) return false;

  const isBox = options.size === 'box';
  const title = escapeHtml(options.title || (isBox ? 'Cetak Label Master Box RFID' : 'Cetak Label Tag RFID'));

  const cardsHtml = items
    .map((item) => {
      const epc = String(item.epc || '').trim();
      const barcodeSvg = buildBarcodeSvg(epc);
      return `
        <article class="label-card ${isBox ? 'label-box' : 'label-tag'}">
          <div class="label-top">
            <span class="brand">DIGI WMS · UHF 920–923 MHz</span>
            <span class="badge">${escapeHtml(item.badge || (isBox ? 'MASTER BOX' : 'RFID TAG'))}</span>
          </div>
          <div class="product-name">${escapeHtml(item.productName || 'Produk Terdaftar')}</div>
          <div class="product-meta">
            ${item.sku ? `<span>SKU: <strong>${escapeHtml(item.sku)}</strong></span>` : ''}
            ${item.subtitle ? `<span>${escapeHtml(item.subtitle)}</span>` : ''}
          </div>
          <div class="barcode-wrap">${barcodeSvg}</div>
          <div class="epc-text">${escapeHtml(epc)}</div>
        </article>
      `;
    })
    .join('');

  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: Arial, Helvetica, sans-serif;
      color: #0f172a;
      background: #f8fafc;
    }
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
      padding-bottom: 10px;
      border-bottom: 1px solid #cbd5e1;
    }
    .toolbar h1 { font-size: 15px; margin: 0; }
    .toolbar button {
      background: #0f172a;
      color: #fff;
      border: 0;
      padding: 8px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(${isBox ? '320px' : '240px'}, 1fr));
      gap: 12px;
    }
    .label-card {
      background: #fff;
      border: 1.5px solid #0f172a;
      border-radius: 6px;
      padding: 10px 12px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .label-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
      margin-bottom: 6px;
    }
    .badge {
      background: #0f172a;
      color: #fff;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 8px;
    }
    .product-name {
      font-size: ${isBox ? '14px' : '12px'};
      font-weight: 700;
      line-height: 1.25;
      margin-bottom: 4px;
    }
    .product-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 10px;
      color: #475569;
      margin-bottom: 6px;
    }
    .barcode-wrap {
      display: flex;
      justify-content: center;
      margin: 4px 0;
    }
    .barcode-wrap svg {
      max-width: 100%;
      height: auto;
    }
    .epc-text {
      text-align: center;
      font-family: 'Courier New', monospace;
      font-size: ${isBox ? '11px' : '9.5px'};
      font-weight: 700;
      letter-spacing: 0.06em;
      margin-top: 2px;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .grid { gap: 8px; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <h1>${title} (${items.length} Label)</h1>
    <button onclick="window.print()">Cetak Sekarang</button>
  </div>
  <div class="grid">${cardsHtml}</div>
  <script>
    setTimeout(() => { window.print(); }, 250);
  </script>
</body>
</html>`);
  printWindow.document.close();
  return true;
}
