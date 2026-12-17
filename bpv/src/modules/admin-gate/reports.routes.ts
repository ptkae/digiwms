import { FastifyInstance } from 'fastify';
import { db, isPostgresConnected, memoryStore, getCalculatedLedgerStock } from '../../config/db';
import { okResponse } from '../../shared';
import { getAggregatedStockByProduct } from '../inventory';
import { computeDepreciation, ensureAssetTables } from '../assets/assets.routes';

export async function registerReportsRoutes(app: FastifyInstance) {
  app.get('/api/reports/overview', async () => {
    let stockValuation: Array<Record<string, any>> = [];
    let movements: Array<Record<string, any>> = [];
    let opnameSessions: Array<Record<string, any>> = [];
    let gateIncidents: Array<Record<string, any>> = [];
    let posSales: Array<Record<string, any>> = [];
    let outboundSales: Array<Record<string, any>> = [];
    let posReturnsTotal = 0;
    let assetAcquisition = 0;
    let assetAccumDep = 0;
    let assetBookValue = 0;
    let maintenanceExpense = 0;

    if (isPostgresConnected) {
      const stockRows = await getAggregatedStockByProduct();
      const stockMap = new Map(stockRows.map((s) => [String(s.product_id), s]));
      const prodRes = await db.query('SELECT * FROM public.products ORDER BY name ASC');
      stockValuation = prodRes.rows.map((p) => {
        const agg = stockMap.get(String(p.id));
        const inRackQty = Number(agg?.in_rack_stock ?? 0);
        const stagingQty = Number(agg?.staging_stock ?? 0);
        const totalQty = inRackQty + stagingQty;
        const unitPrice = Number(p.unit_price ?? p.price ?? p.price_idr ?? 0);
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category || '-',
          in_rack_qty: inRackQty,
          staging_qty: stagingQty,
          total_qty: totalQty,
          unit_price: unitPrice,
          total_value: totalQty * unitPrice,
        };
      });

      try {
        const movRes = await db.query(`
          SELECT sm.id, sm.movement_type, sm.qty_change AS qty_delta, sm.reference_doc, sm.qty_label AS notes, sm.created_at,
                 COALESCE(p.sku, sm.sku) AS sku, COALESCE(p.name, sm.sku) AS product_name
          FROM public.stock_movements sm
          LEFT JOIN public.products p
            ON (sm.product_id = p.id OR (sm.product_id IS NULL AND sm.sku = p.sku))
          ORDER BY sm.created_at DESC
          LIMIT 500
        `);
        movements = movRes.rows;
      } catch {
        movements = [];
      }

      try {
        const opRes = await db.query(`
          SELECT * FROM public.stocktake_sessions
          ORDER BY created_at DESC
          LIMIT 50
        `);
        opnameSessions = opRes.rows.map((o) => ({
          ...o,
          session_code: o.session_code ?? '-',
          zone_code: o.zone_code ?? o.zone ?? '-',
          expected_count: Number(o.expected_count ?? o.total_expected ?? 0),
          scanned_count: Number(o.scanned_count ?? o.total_scanned ?? 0),
          matched_count: Number(o.matched_count ?? 0),
          missing_count: Number(o.missing_count ?? 0),
        }));
      } catch {
        opnameSessions = [];
      }

      try {
        const alarmRes = await db.query(`
          SELECT * FROM public.alarms
          ORDER BY created_at DESC
          LIMIT 100
        `);
        gateIncidents = alarmRes.rows.map((a) => ({
          ...a,
          item_name: a.item_name || '-',
          message: a.notes || (a.item_name ? `Alarm Gate: ${a.item_name}` : '-'),
        }));
      } catch {
        gateIncidents = [];
      }

      try {
        const salesRes = await db.query(`
          SELECT * FROM public.sales
          ORDER BY created_at DESC
          LIMIT 200
        `);
        const mappedSales = salesRes.rows.map((s) => ({
          ...s,
          invoice_no: s.invoice_or_resi ?? s.invoice_no ?? s.invoice_number ?? s.id,
          customer_name: s.customer_or_destination ?? s.customer_name ?? 'Umum',
          payment_method: s.payment_method ?? s.courier ?? s.payment ?? '-',
          payment_status: s.payment_status ?? 'PAID',
          total_amount: Number(s.total_amount ?? s.total ?? 0),
        }));
        posSales = mappedSales.filter((s) => String(s.order_type || '').toUpperCase() === 'POS');
        outboundSales = mappedSales.filter((s) => String(s.order_type || '').toUpperCase() === 'OUTBOUND_SHIPMENT');
      } catch {
        posSales = [];
        outboundSales = [];
      }

      try {
        const retRes = await db.query(`
          SELECT COALESCE(SUM(ABS(sm.qty_change) * COALESCE(p.unit_price, 0)), 0) AS total_return_val
          FROM public.stock_movements sm
          LEFT JOIN public.products p
            ON (sm.product_id = p.id OR (sm.product_id IS NULL AND sm.sku = p.sku))
          WHERE sm.movement_type = 'RETURN_RESTOCK'
        `);
        posReturnsTotal = Number(retRes.rows[0]?.total_return_val || 0);
      } catch {
        posReturnsTotal = 0;
      }

      try {
        await ensureAssetTables();
        const astRes = await db.query('SELECT acquisition_date, acquisition_cost, useful_life_years, salvage_value FROM public.assets');
        for (const a of astRes.rows) {
          const dep = computeDepreciation(a);
          assetAcquisition += Number(a.acquisition_cost || 0);
          assetAccumDep += dep.accumulated_depreciation;
          assetBookValue += dep.book_value;
        }
        const mntRes = await db.query('SELECT COALESCE(SUM(cost), 0) AS total_mnt FROM public.asset_maintenances');
        maintenanceExpense = Number(mntRes.rows[0]?.total_mnt || 0);
      } catch {
        // Tabel aset belum tersedia
      }
    } else {
      const ledgerStocks = getCalculatedLedgerStock();
      stockValuation = memoryStore.products.map((p) => {
        const qty = Number(ledgerStocks[p.id] || 0);
        const unitPrice = Number(p.price || 0);
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category || '-',
          in_rack_qty: qty,
          staging_qty: 0,
          total_qty: qty,
          unit_price: unitPrice,
          total_value: qty * unitPrice,
        };
      });
      movements = memoryStore.stock_movements.slice(0, 500);
      opnameSessions = memoryStore.stocktake_sessions.slice(0, 50);
      gateIncidents = memoryStore.alarms.slice(0, 100);
      posSales = [];
      outboundSales = [];
    }

    const inventoryValuationIdr = stockValuation.reduce((s, r) => s + Number(r.total_value || 0), 0);
    const posRevenueIdr = posSales
      .filter((s) => String(s.payment_status || '').toUpperCase() !== 'REFUNDED')
      .reduce((s, r) => s + Number(r.total_amount || 0), 0);
    const outboundRevenueIdr = outboundSales
      .filter((s) => String(s.payment_status || '').toUpperCase() !== 'REFUNDED')
      .reduce((s, r) => s + Number(r.total_amount || 0), 0);
    const netRevenueIdr = Math.max(0, posRevenueIdr + outboundRevenueIdr - posReturnsTotal);

    const journalEntries = [
      {
        account_code: '1101',
        account_name: 'Kas & Bank (Penjualan POS)',
        debit: posRevenueIdr,
        credit: 0,
        notes: `${posSales.length} transaksi POS tercatat`,
      },
      {
        account_code: '4101',
        account_name: 'Pendapatan Penjualan POS',
        debit: 0,
        credit: posRevenueIdr,
        notes: 'Pengakuan pendapatan kasir POS',
      },
      {
        account_code: '1102',
        account_name: 'Piutang / Kas Pengiriman Outbound (B2B)',
        debit: outboundRevenueIdr,
        credit: 0,
        notes: `${outboundSales.length} pengiriman outbound tercatat`,
      },
      {
        account_code: '4103',
        account_name: 'Pendapatan Pengiriman Outbound',
        debit: 0,
        credit: outboundRevenueIdr,
        notes: 'Pengakuan pendapatan order pengiriman gudang',
      },
      {
        account_code: '4102',
        account_name: 'Retur Penjualan POS',
        debit: posReturnsTotal,
        credit: 0,
        notes: 'Nilai barang retur restock tercatat',
      },
      {
        account_code: '1101',
        account_name: 'Kas & Bank (Pengembalian Retur)',
        debit: 0,
        credit: posReturnsTotal,
        notes: 'Pengurangan kas atas retur penjualan POS',
      },
      {
        account_code: '1104',
        account_name: 'Persediaan Barang Dagang (Valuasi Stok)',
        debit: inventoryValuationIdr,
        credit: 0,
        notes: `${stockValuation.length} SKU aktif di gudang`,
      },
      {
        account_code: '3101',
        account_name: 'Modal / Kewajiban Persediaan',
        debit: 0,
        credit: inventoryValuationIdr,
        notes: 'Penyeimbang saldo persediaan barang dagang',
      },
      {
        account_code: '1201',
        account_name: 'Aset Tetap Operasional Gudang',
        debit: assetAcquisition,
        credit: 0,
        notes: 'Total nilai perolehan aset terdaftar',
      },
      {
        account_code: '3102',
        account_name: 'Modal Aset Tetap',
        debit: 0,
        credit: assetAcquisition,
        notes: 'Penyeimbang nilai perolehan aset operasional',
      },
      {
        account_code: '5202',
        account_name: 'Beban Penyusutan Aset Tetap',
        debit: assetAccumDep,
        credit: 0,
        notes: 'Beban penyusutan akumulatif metode garis lurus',
      },
      {
        account_code: '1202',
        account_name: 'Akumulasi Penyusutan Aset Tetap',
        debit: 0,
        credit: assetAccumDep,
        notes: 'Kontra aset penyusutan metode garis lurus',
      },
      {
        account_code: '5201',
        account_name: 'Beban Pemeliharaan Aset',
        debit: maintenanceExpense,
        credit: 0,
        notes: 'Total biaya servis/maintenance aset',
      },
      {
        account_code: '1101',
        account_name: 'Kas & Bank (Biaya Pemeliharaan)',
        debit: 0,
        credit: maintenanceExpense,
        notes: 'Pengeluaran kas untuk servis & kalibrasi aset',
      },
    ];

    const totalDebitIdr = journalEntries.reduce((s, e) => s + Number(e.debit || 0), 0);
    const totalCreditIdr = journalEntries.reduce((s, e) => s + Number(e.credit || 0), 0);

    return okResponse({
      stock_valuation: stockValuation,
      movements,
      opname_sessions: opnameSessions,
      gate_incidents: gateIncidents,
      pos_sales: posSales,
      outbound_sales: outboundSales,
      accounting_summary: {
        inventory_valuation_idr: inventoryValuationIdr,
        pos_revenue_idr: posRevenueIdr,
        outbound_revenue_idr: outboundRevenueIdr,
        pos_returns_idr: posReturnsTotal,
        net_revenue_idr: netRevenueIdr,
        asset_acquisition_idr: assetAcquisition,
        asset_accumulated_depreciation_idr: assetAccumDep,
        asset_book_value_idr: assetBookValue,
        maintenance_expense_idr: maintenanceExpense,
        total_debit_idr: totalDebitIdr,
        total_credit_idr: totalCreditIdr,
        journal_entries: journalEntries,
      },
    });
  });
}
