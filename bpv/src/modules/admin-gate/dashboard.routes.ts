import { FastifyInstance } from 'fastify';
import { db, isPostgresConnected, memoryStore, getCalculatedLedgerStock } from '../../config/db';
import { mqttClient } from '../../config/mqtt';
import { getAggregatedStockByProduct } from '../inventory/stock.service';

export async function registerDashboardRoutes(app: FastifyInstance) {
  // 1. GET Status Kesehatan Server, PostgreSQL & Broker EMQX
  app.get('/api/health', async () => {
    const ledgerStocks = getCalculatedLedgerStock();
    return {
      status: 'OK',
      service: 'DIGI WMS Backend API — Modul Orang 4',
      database_mode: isPostgresConnected
        ? process.env.DATABASE_URL?.includes('supabase')
          ? 'SUPABASE_CLOUD_POSTGRES (Port 6543/5432)'
          : 'POSTGRESQL_16_DOCKER (Port 5432)'
        : 'IN_MEMORY_LEDGER_READY (Auto Fallback)',
      emqx_mqtt: mqttClient?.connected
        ? 'CONNECTED (TCP 1883 / WS 8083)'
        : 'STANDBY_SIMULATION (Siap Konek EMQX)',
      uptime_seconds: Math.floor(process.uptime()),
      rfid_freq: memoryStore.settings.rfid_frequency || '920 - 923 MHz (Indonesia)',
      stats: {
        total_users: memoryStore.users.length,
        total_skus: ledgerStocks.length,
        total_tags: memoryStore.tags.length,
        total_audit_logs: memoryStore.audit_logs.length,
      },
      timestamp: new Date().toISOString(),
    };
  });

  // 2. GET Metrik KPI Dashboard Utama + Grafik Pergerakan + Distribusi Kategori
  app.get('/api/dashboard/summary', async () => {
    let total_stock = 0;
    let total_in_rack = 0;
    let total_staging = 0;
    let total_reserved = 0;
    let total_ledger_stock = 0;
    let total_inbound = 0;
    let active_rfid_tags = 0;
    let active_gate_passes = 0;
    let gate_alarms_count = 0;
    let total_zones = memoryStore.locations.length;
    let low_stock_items: Array<Record<string, unknown>> = [];
    let all_stocks: Array<{ category: string; current_stock: number; in_rack_stock?: number }> = [];

    let days7: Array<{ label: string; inbound: number; outbound: number; opname: number }> = [];
    let days30: Array<{ label: string; inbound: number; outbound: number; opname: number }> = [];
    let analytics = {
      turnoverRate: 0,
      outbound30dUnits: 0,
      opnameAccuracy: null as number | null,
      totalOpnameSessions: 0,
      avgPickingMinutes: null as number | null,
      completedPickingOrders: 0,
    };

    if (isPostgresConnected) {
      const stockRows = await getAggregatedStockByProduct();
      all_stocks = stockRows;
      total_in_rack = stockRows.reduce((acc, s) => acc + Number(s.in_rack_stock ?? 0), 0);
      total_staging = stockRows.reduce((acc, s) => acc + Number(s.staging_stock ?? 0), 0);
      total_reserved = stockRows.reduce((acc, s) => acc + Number(s.reserved_stock ?? 0), 0);
      total_ledger_stock = stockRows.reduce((acc, s) => acc + Number(s.current_stock ?? 0), 0);
      // Gunakan stok fisik siap di rak sebagai angka utama agar konsisten dengan Stok per Rak & Stok Barang
      total_stock = total_in_rack;

      const grnRes = await db.query(
        'SELECT COALESCE(SUM(total_qty), 0)::INT AS total_inbound FROM goods_receipts'
      );
      total_inbound = grnRes.rows[0].total_inbound;

      const tagsRes = await db.query('SELECT COUNT(*)::INT AS active_tags FROM tags');
      active_rfid_tags = tagsRes.rows[0].active_tags;

      const gpRes = await db.query(
        "SELECT COUNT(*)::INT AS active_gp FROM gate_passes WHERE status = 'ACTIVE'"
      );
      active_gate_passes = gpRes.rows[0]?.active_gp || 0;

      const alarmRes = await db.query(
        "SELECT COUNT(*)::INT AS active_alarms FROM alarms WHERE status = 'ACTIVE'"
      );
      gate_alarms_count = alarmRes.rows[0]?.active_alarms || 0;

      const locRes = await db.query('SELECT COUNT(*)::INT AS total_loc FROM locations');
      total_zones = locRes.rows[0]?.total_loc || total_zones;

      low_stock_items = stockRows.filter((s) => s.stock_status === 'STOK_RENDAH');

      // Agregasi Tren 7 Hari Terakhir langsung dari tabel stock_movements
      const d7Res = await db.query(`
        WITH dates AS (
          SELECT generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, '1 day')::date AS dt
        )
        SELECT
          TO_CHAR(d.dt, 'DD Mon') AS label,
          (d.dt = CURRENT_DATE) AS is_today,
          COALESCE(SUM(CASE WHEN sm.qty_change > 0 AND sm.movement_type NOT ILIKE '%OPNAME%' THEN sm.qty_change ELSE 0 END), 0)::INT AS inbound,
          COALESCE(SUM(CASE WHEN sm.qty_change < 0 AND sm.movement_type NOT ILIKE '%OPNAME%' THEN ABS(sm.qty_change) ELSE 0 END), 0)::INT AS outbound,
          COALESCE(SUM(CASE WHEN sm.movement_type ILIKE '%OPNAME%' THEN ABS(sm.qty_change) ELSE 0 END), 0)::INT AS opname
        FROM dates d
        LEFT JOIN stock_movements sm ON DATE(sm.created_at AT TIME ZONE 'Asia/Jakarta') = d.dt
        GROUP BY d.dt
        ORDER BY d.dt ASC
      `);
      days7 = d7Res.rows.map((r) => ({
        label: r.is_today ? 'Hari Ini' : r.label,
        inbound: Number(r.inbound) || 0,
        outbound: Number(r.outbound) || 0,
        opname: Number(r.opname) || 0,
      }));

      // Agregasi Tren 30 Hari (4 Minggu Terakhir) langsung dari tabel stock_movements
      const d30Res = await db.query(`
        WITH weeks AS (
          SELECT generate_series(0, 3) AS w_idx
        )
        SELECT
          'Minggu ' || (4 - w.w_idx) AS label,
          w.w_idx,
          COALESCE(SUM(CASE WHEN sm.qty_change > 0 AND sm.movement_type NOT ILIKE '%OPNAME%' THEN sm.qty_change ELSE 0 END), 0)::INT AS inbound,
          COALESCE(SUM(CASE WHEN sm.qty_change < 0 AND sm.movement_type NOT ILIKE '%OPNAME%' THEN ABS(sm.qty_change) ELSE 0 END), 0)::INT AS outbound,
          COALESCE(SUM(CASE WHEN sm.movement_type ILIKE '%OPNAME%' THEN ABS(sm.qty_change) ELSE 0 END), 0)::INT AS opname
        FROM weeks w
        LEFT JOIN stock_movements sm
          ON sm.created_at >= (CURRENT_DATE - ((w.w_idx + 1) * 7 - 1) * INTERVAL '1 day')
         AND sm.created_at < (CURRENT_DATE - (w.w_idx * 7) * INTERVAL '1 day' + INTERVAL '1 day')
        GROUP BY w.w_idx
        ORDER BY w.w_idx DESC
      `);
      days30 = d30Res.rows.map((r) => ({
        label: r.label,
        inbound: Number(r.inbound) || 0,
        outbound: Number(r.outbound) || 0,
        opname: Number(r.opname) || 0,
      }));

      // Analitik Real-Time untuk menu Laporan & Analitik
      const [out30Res, opnameAccRes, pickSpeedRes] = await Promise.all([
        db.query(`
          SELECT COALESCE(SUM(ABS(qty_change)), 0)::INT AS outbound_30d
          FROM stock_movements
          WHERE qty_change < 0
            AND movement_type NOT ILIKE '%OPNAME%'
            AND created_at >= NOW() - INTERVAL '30 days'
        `),
        db.query(`
          SELECT
            COUNT(*)::INT AS total_sessions,
            COALESCE(SUM(matched_count), 0)::INT AS sum_matched,
            COALESCE(SUM(total_expected), 0)::INT AS sum_expected
          FROM stocktake_sessions
          WHERE total_expected > 0
        `).catch(() => ({ rows: [{ total_sessions: 0, sum_matched: 0, sum_expected: 0 }] })),
        db.query(`
          SELECT
            COUNT(*)::INT AS completed_orders,
            ROUND(AVG(EXTRACT(EPOCH FROM (GREATEST(updated_at, created_at) - created_at)) / 60.0)::numeric, 1)::float8 AS avg_minutes
          FROM picking_orders
          WHERE status IN ('SIAP_PACKING', 'DIKIRIM')
        `).catch(() => ({ rows: [{ completed_orders: 0, avg_minutes: null }] })),
      ]);

      const outbound30dUnits = Number(out30Res.rows[0]?.outbound_30d ?? 0);
      const stockBase = Math.max(1, total_in_rack + total_reserved);
      const turnoverRate = Number((outbound30dUnits / stockBase).toFixed(2));

      const totalOpnameSessions = Number(opnameAccRes.rows[0]?.total_sessions ?? 0);
      const sumMatched = Number(opnameAccRes.rows[0]?.sum_matched ?? 0);
      const sumExpected = Number(opnameAccRes.rows[0]?.sum_expected ?? 0);
      const opnameAccuracy =
        totalOpnameSessions > 0 && sumExpected > 0
          ? Number(((sumMatched / sumExpected) * 100).toFixed(1))
          : null;

      const completedPickingOrders = Number(pickSpeedRes.rows[0]?.completed_orders ?? 0);
      const avgPickingMinutes =
        completedPickingOrders > 0 && pickSpeedRes.rows[0]?.avg_minutes != null
          ? Number(pickSpeedRes.rows[0].avg_minutes)
          : null;

      analytics = {
        turnoverRate,
        outbound30dUnits,
        opnameAccuracy,
        totalOpnameSessions,
        avgPickingMinutes,
        completedPickingOrders,
      };
    } else {
      const ledgerStocks = getCalculatedLedgerStock();
      all_stocks = ledgerStocks;
      total_stock = ledgerStocks.reduce((acc, s) => acc + s.current_stock, 0);
      total_inbound = memoryStore.goods_receipts.reduce((acc, g) => acc + g.total_qty, 0);
      active_rfid_tags = memoryStore.tags.length;
      active_gate_passes = ((memoryStore.gate_passes as Array<Record<string, unknown>>) || []).filter(
        (g) => g.status === 'ACTIVE'
      ).length;
      gate_alarms_count = ((memoryStore.alarms as Array<Record<string, unknown>>) || []).filter(
        (a) => a.status === 'ACTIVE'
      ).length;
      low_stock_items = ledgerStocks.filter((s) => s.stock_status === 'STOK_RENDAH');

      days7 = [
        { label: 'Hari -6', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Hari -5', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Hari -4', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Hari -3', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Hari -2', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Kemarin', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Hari Ini', inbound: total_inbound, outbound: 0, opname: 0 },
      ];
      days30 = [
        { label: 'Minggu 1', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Minggu 2', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Minggu 3', inbound: 0, outbound: 0, opname: 0 },
        { label: 'Minggu 4', inbound: total_inbound, outbound: 0, opname: 0 },
      ];
    }

    const categoryMap: Record<string, number> = {};
    all_stocks.forEach((item) => {
      const qty = Number(item.in_rack_stock ?? item.current_stock ?? 0);
      categoryMap[item.category] = (categoryMap[item.category] || 0) + qty;
    });
    const category_distribution = Object.entries(categoryMap).map(([category, stock]) => ({
      category,
      stock,
    }));

    const summaryData = {
      kpis: {
        totalSkus: all_stocks.length,
        totalPhysicalStock: total_stock,
        totalInRackStock: total_in_rack,
        totalStagingStock: total_staging,
        totalReservedStock: total_reserved,
        totalLedgerStock: total_ledger_stock,
        activeRfidTags: active_rfid_tags,
        gateAlarmsCount: gate_alarms_count,
        totalInbound: total_inbound,
        activeGatePasses: active_gate_passes,
      },
      chartData: {
        days7,
        days30,
      },
      analytics,
      categoryDistribution: category_distribution,
      lowStockItems: low_stock_items,
    };

    return {
      status: 'ok',
      success: true,
      data: summaryData,
      kpi: {
        total_stock,
        total_inbound,
        active_rfid_tags,
        active_gate_passes,
        gate_alarms_count,
        total_Zones: total_zones,
        low_stock_items,
        category_distribution,
      },
    };
  });
}
