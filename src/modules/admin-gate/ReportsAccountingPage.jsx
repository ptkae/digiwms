import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, RefreshCw } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { API_BASE_URL } from '../../config/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const formatIDR = (val) => `Rp ${Number(val || 0).toLocaleString('id-ID')}`;
const formatShortIDR = (val) => {
  const n = Number(val || 0);
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}M`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}jt`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}rb`;
  return String(n);
};

const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];

const tooltipStyle = {
  backgroundColor: 'hsl(var(--popover))',
  borderColor: 'hsl(var(--border))',
  borderRadius: '0.5rem',
  fontSize: '12px',
  color: 'hsl(var(--popover-foreground))',
};

function EmptyChart({ message = 'Belum ada data untuk ditampilkan pada grafik.' }) {
  return (
    <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
      {message}
    </div>
  );
}

export default function ReportsAccountingPage({ showNotification }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/reports/overview`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal memuat laporan.');
      setData(json.data || null);
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [showNotification]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const exportJournalCsv = () => {
    const entries = data?.accounting_summary?.journal_entries || [];
    const lines = [
      'Kode Akun,Nama Akun,Debit (IDR),Kredit (IDR),Keterangan',
      ...entries.map(
        (e) =>
          `"${e.account_code}","${e.account_name}",${e.debit},${e.credit},"${String(e.notes || '').replace(/"/g, '""')}"`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Jurnal_Akuntansi_DIGI_WMS_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showNotification?.('File CSV Jurnal Akuntansi berhasil diunduh!', 'success');
  };

  const acc = data?.accounting_summary || {};
  const journalEntries = useMemo(
    () => (Array.isArray(acc.journal_entries) ? acc.journal_entries : []),
    [acc.journal_entries]
  );
  const stockValuation = useMemo(
    () => (Array.isArray(data?.stock_valuation) ? data.stock_valuation : []),
    [data?.stock_valuation]
  );
  const movements = useMemo(
    () => (Array.isArray(data?.movements) ? data.movements : []),
    [data?.movements]
  );
  const opnameSessions = useMemo(
    () => (Array.isArray(data?.opname_sessions) ? data.opname_sessions : []),
    [data?.opname_sessions]
  );
  const gateIncidents = useMemo(
    () => (Array.isArray(data?.gate_incidents) ? data.gate_incidents : []),
    [data?.gate_incidents]
  );
  const posSales = useMemo(
    () => (Array.isArray(data?.pos_sales) ? data.pos_sales : []),
    [data?.pos_sales]
  );

  // ===== DATA GRAFIK PER TAB =====
  const journalChartData = useMemo(
    () =>
      journalEntries.map((e) => ({
        name: e.account_code || '-',
        account: e.account_name || '-',
        debit: Number(e.debit || 0),
        credit: Number(e.credit || 0),
      })),
    [journalEntries]
  );

  const topStockChartData = useMemo(
    () =>
      [...stockValuation]
        .sort((a, b) => Number(b.total_value || 0) - Number(a.total_value || 0))
        .slice(0, 8)
        .map((s) => ({
          name: String(s.name || s.sku || '-').slice(0, 18),
          sku: s.sku,
          total_value: Number(s.total_value || 0),
        })),
    [stockValuation]
  );

  const stockPlacementPieData = useMemo(() => {
    const inRack = stockValuation.reduce((sum, s) => sum + Number(s.in_rack_qty || 0), 0);
    const staging = stockValuation.reduce((sum, s) => sum + Number(s.staging_qty || 0), 0);
    return [
      { name: 'Di Rak (IN_STOCK)', value: inRack },
      { name: 'Staging (ENCODED)', value: staging },
    ].filter((d) => d.value > 0);
  }, [stockValuation]);

  const movementChartData = useMemo(() => {
    const byDate = new Map();
    movements.forEach((m) => {
      if (!m.created_at) return;
      const dayKey = new Date(m.created_at).toISOString().slice(0, 10);
      if (!byDate.has(dayKey)) {
        byDate.set(dayKey, {
          dayKey,
          date: dayKey.slice(5).split('-').reverse().join('/'),
          inbound: 0,
          outbound: 0,
          return_qty: 0,
        });
      }
      const row = byDate.get(dayKey);
      const qty = Math.abs(Number(m.qty_delta ?? m.qty_change ?? 0));
      const type = String(m.movement_type || '').toUpperCase();
      if (type.includes('RETURN')) row.return_qty += qty;
      else if (type.includes('POS') || type.includes('OUTBOUND') || Number(m.qty_delta ?? m.qty_change ?? 0) < 0)
        row.outbound += qty;
      else row.inbound += qty;
    });
    return [...byDate.values()]
      .sort((a, b) => a.dayKey.localeCompare(b.dayKey))
      .slice(-14);
  }, [movements]);

  const opnameChartData = useMemo(() => {
    const byZone = new Map();
    opnameSessions.forEach((s) => {
      const zone = String(s.zone_code || 'ZONA');
      if (!byZone.has(zone)) {
        byZone.set(zone, { name: zone, expected: 0, scanned: 0 });
      }
      const row = byZone.get(zone);
      row.expected += Number(s.expected_count || 0);
      row.scanned += Number(s.scanned_count || 0);
    });
    return [...byZone.values()];
  }, [opnameSessions]);

  const gateChartData = useMemo(() => {
    const counts = new Map();
    gateIncidents.forEach((g) => {
      const key = String(g.status || g.severity || 'UNKNOWN').toUpperCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return [...counts.entries()].map(([name, value]) => ({ name, value }));
  }, [gateIncidents]);

  const salesDailyChartData = useMemo(() => {
    const byDate = new Map();
    posSales.forEach((s) => {
      if (!s.created_at) return;
      const dayKey = new Date(s.created_at).toISOString().slice(0, 10);
      if (!byDate.has(dayKey)) {
        byDate.set(dayKey, {
          dayKey,
          date: dayKey.slice(5).split('-').reverse().join('/'),
          revenue: 0,
          trx: 0,
        });
      }
      const row = byDate.get(dayKey);
      row.revenue += Number(s.total_amount || 0);
      row.trx += 1;
    });
    return [...byDate.values()]
      .sort((a, b) => a.dayKey.localeCompare(b.dayKey))
      .slice(-14);
  }, [posSales]);

  const salesPaymentPieData = useMemo(() => {
    const byMethod = new Map();
    posSales.forEach((s) => {
      const method = String(s.payment_method || 'CASH').toUpperCase();
      byMethod.set(method, (byMethod.get(method) || 0) + Number(s.total_amount || 0));
    });
    return [...byMethod.entries()]
      .map(([name, value]) => ({ name, value }))
      .filter((d) => d.value > 0);
  }, [posSales]);

  // ===== KOLOM TABEL =====
  const accountingColumns = useMemo(
    () => [
      { accessorKey: 'account_code', header: 'Kode Akun', cell: ({ row }) => <span className="font-mono font-bold">{row.original.account_code}</span> },
      { accessorKey: 'account_name', header: 'Nama Akun' },
      { accessorKey: 'debit', header: 'Debit', cell: ({ row }) => <span className="font-mono">{formatIDR(row.original.debit)}</span> },
      { accessorKey: 'credit', header: 'Kredit', cell: ({ row }) => <span className="font-mono">{formatIDR(row.original.credit)}</span> },
      { accessorKey: 'notes', header: 'Keterangan', cell: ({ row }) => <span className="text-muted-foreground">{row.original.notes}</span> },
    ],
    []
  );

  const stockColumns = useMemo(
    () => [
      { accessorKey: 'sku', header: 'SKU', cell: ({ row }) => <span className="font-mono font-semibold">{String(row.original.sku ?? '-')}</span> },
      { accessorKey: 'name', header: 'Nama Produk', cell: ({ row }) => <span title={String(row.original.name ?? '')} className="block max-w-[200px] sm:max-w-[260px] truncate">{String(row.original.name ?? '-')}</span> },
      { accessorKey: 'in_rack_qty', header: 'Di Rak', cell: ({ row }) => <span className="font-mono">{Number(row.original.in_rack_qty ?? 0)}</span> },
      { accessorKey: 'staging_qty', header: 'Staging', cell: ({ row }) => <span className="font-mono">{Number(row.original.staging_qty ?? 0)}</span> },
      { accessorKey: 'unit_price', header: 'Harga Satuan', cell: ({ row }) => <span className="font-mono">{formatIDR(row.original.unit_price)}</span> },
      { accessorKey: 'total_value', header: 'Total Nilai', cell: ({ row }) => <span className="font-mono font-bold">{formatIDR(row.original.total_value)}</span> },
    ],
    []
  );

  const movementColumns = useMemo(
    () => [
      { accessorKey: 'created_at', header: 'Waktu', cell: ({ row }) => <span className="font-mono text-xs">{row.original.created_at ? new Date(row.original.created_at).toLocaleString('id-ID') : '-'}</span> },
      { accessorKey: 'movement_type', header: 'Tipe Mutasi', cell: ({ row }) => <Badge variant="outline" className="font-mono text-[10px]">{String(row.original.movement_type ?? '-')}</Badge> },
      { accessorKey: 'sku', header: 'SKU / Produk', cell: ({ row }) => <span title={`${row.original.sku || '-'} · ${row.original.product_name || '-'}`} className="block max-w-[200px] sm:max-w-[260px] truncate">{row.original.sku || '-'} · {row.original.product_name || '-'}</span> },
      { accessorKey: 'qty_delta', header: 'Qty', cell: ({ row }) => <span className="font-mono font-bold">{Number(row.original.qty_delta ?? row.original.qty_change ?? 0)}</span> },
      { accessorKey: 'reference_doc', header: 'Referensi', cell: ({ row }) => <span>{String(row.original.reference_doc ?? '-')}</span> },
    ],
    []
  );

  const opnameColumns = useMemo(
    () => [
      { accessorKey: 'session_code', header: 'Kode Sesi', cell: ({ row }) => <span className="font-mono text-xs font-semibold">{String(row.original.session_code ?? '-')}</span> },
      { accessorKey: 'zone_code', header: 'Zona', cell: ({ row }) => <span className="font-mono font-bold">{String(row.original.zone_code ?? '-')}</span> },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Badge variant="outline">{String(row.original.status ?? '-')}</Badge> },
      { accessorKey: 'expected_count', header: 'Ekspektasi', cell: ({ row }) => <span className="font-mono">{Number(row.original.expected_count ?? 0)}</span> },
      { accessorKey: 'scanned_count', header: 'Terpindai', cell: ({ row }) => <span className="font-mono">{Number(row.original.scanned_count ?? 0)}</span> },
      { accessorKey: 'matched_count', header: 'Cocok', cell: ({ row }) => <span className="font-mono text-emerald-600">{Number(row.original.matched_count ?? 0)}</span> },
      { accessorKey: 'missing_count', header: 'Hilang', cell: ({ row }) => <span className="font-mono text-rose-600">{Number(row.original.missing_count ?? 0)}</span> },
      { accessorKey: 'created_at', header: 'Waktu', cell: ({ row }) => <span className="font-mono text-xs">{row.original.created_at ? new Date(row.original.created_at).toLocaleString('id-ID') : '-'}</span> },
    ],
    []
  );

  const gateColumns = useMemo(
    () => [
      { accessorKey: 'created_at', header: 'Waktu', cell: ({ row }) => <span className="font-mono text-xs">{row.original.created_at ? new Date(row.original.created_at).toLocaleString('id-ID') : '-'}</span> },
      { accessorKey: 'epc', header: 'EPC', cell: ({ row }) => <span className="font-mono font-semibold">{String(row.original.epc ?? '-')}</span> },
      { accessorKey: 'item_name', header: 'Barang', cell: ({ row }) => <span title={String(row.original.item_name ?? '')} className="block max-w-[180px] sm:max-w-[220px] truncate font-medium">{String(row.original.item_name ?? '-')}</span> },
      { accessorKey: 'severity', header: 'Severity', cell: ({ row }) => <Badge variant="destructive">{String(row.original.severity ?? 'CRITICAL')}</Badge> },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Badge variant="outline">{String(row.original.status ?? '-')}</Badge> },
      { accessorKey: 'message', header: 'Keterangan', cell: ({ row }) => <span title={String(row.original.message ?? '')} className="block max-w-[220px] sm:max-w-[280px] truncate">{String(row.original.message ?? '-')}</span> },
    ],
    []
  );

  const salesColumns = useMemo(
    () => [
      { accessorKey: 'invoice_no', header: 'No. Invoice', cell: ({ row }) => <span className="font-mono font-bold">{String(row.original.invoice_no ?? '-')}</span> },
      { accessorKey: 'customer_name', header: 'Pelanggan', cell: ({ row }) => <span title={String(row.original.customer_name ?? '')} className="block max-w-[180px] sm:max-w-[220px] truncate">{String(row.original.customer_name ?? 'Umum')}</span> },
      { accessorKey: 'payment_method', header: 'Metode', cell: ({ row }) => <span>{String(row.original.payment_method ?? '-')}</span> },
      { accessorKey: 'payment_status', header: 'Status', cell: ({ row }) => <Badge variant="outline">{String(row.original.payment_status ?? 'PAID')}</Badge> },
      { accessorKey: 'total_amount', header: 'Total', cell: ({ row }) => <span className="font-mono font-bold">{formatIDR(row.original.total_amount)}</span> },
      { accessorKey: 'created_at', header: 'Waktu', cell: ({ row }) => <span className="font-mono text-xs">{row.original.created_at ? new Date(row.original.created_at).toLocaleString('id-ID') : '-'}</span> },
    ],
    []
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-foreground">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Laporan Lengkap &amp; Integrasi Akuntansi</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Valuasi stok, pergerakan ledger, hasil opname, insiden gate, penjualan POS, serta ringkasan jurnal akuntansi.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={loadReports} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button type="button" size="sm" onClick={exportJournalCsv} disabled={!data}>
            <Download className="h-4 w-4" />
            Ekspor Jurnal CSV
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Valuasi Persediaan</CardDescription>
            <CardTitle className="text-xl font-bold">{formatIDR(acc.inventory_valuation_idr)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Total nilai stok barang di gudang
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pendapatan Bersih (POS + Outbound)</CardDescription>
            <CardTitle className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatIDR(acc.net_revenue_idr ?? acc.pos_revenue_idr)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            POS: {formatIDR(acc.pos_revenue_idr)} · Outbound: {formatIDR(acc.outbound_revenue_idr)} · Retur: {formatIDR(acc.pos_returns_idr)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Nilai Buku Aset Tetap</CardDescription>
            <CardTitle className="text-xl font-bold">{formatIDR(acc.asset_book_value_idr)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Akumulasi susut: {formatIDR(acc.asset_accumulated_depreciation_idr)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Beban Maintenance Aset</CardDescription>
            <CardTitle className="text-xl font-bold text-amber-600 dark:text-amber-400">
              {formatIDR(acc.maintenance_expense_idr)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Total biaya servis &amp; perawatan
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="accounting" className="space-y-4">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="accounting">Akuntansi &amp; Jurnal</TabsTrigger>
          <TabsTrigger value="stock">Stok &amp; Valuasi</TabsTrigger>
          <TabsTrigger value="movements">Pergerakan Ledger</TabsTrigger>
          <TabsTrigger value="opname">Selisih Opname</TabsTrigger>
          <TabsTrigger value="gate">Insiden Gate</TabsTrigger>
          <TabsTrigger value="sales">Penjualan POS</TabsTrigger>
        </TabsList>

        {/* ===== TAB 1: AKUNTANSI & JURNAL ===== */}
        <TabsContent value="accounting" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Grafik Perbandingan Debit vs Kredit per Akun</CardTitle>
              <CardDescription>Visualisasi keseimbangan saldo jurnal umum (IDR).</CardDescription>
            </CardHeader>
            <CardContent>
              {journalChartData.length === 0 ? (
                <EmptyChart />
              ) : (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={journalChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={formatShortIDR} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(value, name) => [formatIDR(value), name]}
                      labelFormatter={(label, payload) => payload?.[0]?.payload?.account || label}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="debit" name="Debit" fill="hsl(var(--chart-2))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="credit" name="Kredit" fill="hsl(var(--chart-1))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Ringkasan Jurnal Umum (Siap Impor Akuntansi)</CardTitle>
                  <CardDescription>
                    Jurnal berpasangan (double-entry) langsung dari data persediaan, penjualan POS, pengiriman outbound, retur, aset, dan pemeliharaan.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline" className="font-mono">
                    Total Debit: {formatIDR(acc.total_debit_idr)}
                  </Badge>
                  <Badge variant="outline" className="font-mono">
                    Total Kredit: {formatIDR(acc.total_credit_idr)}
                  </Badge>
                  <Badge
                    variant={Number(acc.total_debit_idr || 0) === Number(acc.total_credit_idr || 0) ? 'success' : 'destructive'}
                  >
                    {Number(acc.total_debit_idr || 0) === Number(acc.total_credit_idr || 0)
                      ? 'Seimbang ✓'
                      : 'Tidak Seimbang'}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                key="accounting-table"
                data={journalEntries}
                columns={accountingColumns}
                searchPlaceholder="Cari kode atau nama akun..."
                emptyMessage="Belum ada data jurnal."
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== TAB 2: STOK & VALUASI ===== */}
        <TabsContent value="stock" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Top Valuasi Aset per SKU</CardTitle>
                <CardDescription>Produk dengan nilai persediaan terbesar di gudang.</CardDescription>
              </CardHeader>
              <CardContent>
                {topStockChartData.length === 0 ? (
                  <EmptyChart />
                ) : (
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={topStockChartData} layout="vertical" margin={{ left: 16, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                      <XAxis type="number" stroke="#888888" fontSize={11} tickLine={false} axisLine={false} tickFormatter={formatShortIDR} />
                      <YAxis type="category" dataKey="name" stroke="#888888" fontSize={11} tickLine={false} axisLine={false} width={120} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(val) => [formatIDR(val), 'Nilai Valuasi']} />
                      <Bar dataKey="total_value" name="Nilai Valuasi" fill="hsl(var(--chart-1))" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Proporsi Penempatan Stok</CardTitle>
                <CardDescription>Unit di Rak vs Staging Inbound.</CardDescription>
              </CardHeader>
              <CardContent>
                {stockPlacementPieData.length === 0 ? (
                  <EmptyChart message="Belum ada unit di rak atau staging." />
                ) : (
                  <ResponsiveContainer width="100%" height={260}>
                    <PieChart>
                      <Pie
                        data={stockPlacementPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="45%"
                        innerRadius={52}
                        outerRadius={82}
                        paddingAngle={4}
                      >
                        {stockPlacementPieData.map((entry, idx) => (
                          <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v} unit`, 'Jumlah']} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Laporan Valuasi Stok per SKU</CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable
                key="stock-table"
                data={stockValuation}
                columns={stockColumns}
                searchPlaceholder="Cari SKU atau produk..."
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== TAB 3: PERGERAKAN LEDGER ===== */}
        <TabsContent value="movements" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Grafik Arus Mutasi Barang Harian</CardTitle>
              <CardDescription>Perbandingan unit masuk (Inbound), keluar (POS/Outbound), dan retur.</CardDescription>
            </CardHeader>
            <CardContent>
              {movementChartData.length === 0 ? (
                <EmptyChart />
              ) : (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={movementChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="date" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="inbound" name="Masuk (Inbound)" stackId="a" fill="hsl(var(--chart-2))" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="outbound" name="Keluar (POS/Kirim)" stackId="a" fill="hsl(var(--chart-1))" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="return_qty" name="Retur" stackId="a" fill="hsl(var(--chart-4))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Laporan Pergerakan Stok (100 Mutasi Terbaru)</CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable
                key="movements-table"
                data={movements}
                columns={movementColumns}
                searchPlaceholder="Cari tipe mutasi, SKU, atau referensi..."
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== TAB 4: SELISIH OPNAME ===== */}
        <TabsContent value="opname" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Akurasi Stock Opname per Zona</CardTitle>
              <CardDescription>Perbandingan jumlah ekspektasi sistem vs hasil scan RFID handheld.</CardDescription>
            </CardHeader>
            <CardContent>
              {opnameChartData.length === 0 ? (
                <EmptyChart />
              ) : (
                <ResponsiveContainer width="100%" height={250}>
                  <BarChart data={opnameChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="expected" name="Ekspektasi Sistem" fill="hsl(var(--chart-3))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="scanned" name="Terpindai RFID" fill="hsl(var(--chart-2))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Laporan Sesi &amp; Selisih Stock Opname</CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable
                key="opname-table"
                data={opnameSessions}
                columns={opnameColumns}
                searchPlaceholder="Cari zona atau status opname..."
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== TAB 5: INSIDEN GATE ===== */}
        <TabsContent value="gate" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Distribusi Status Insiden Gerbang RFID</CardTitle>
              <CardDescription>Ringkasan kejadian alarm/keamanan berdasarkan status penanganan.</CardDescription>
            </CardHeader>
            <CardContent>
              {gateChartData.length === 0 ? (
                <EmptyChart message="Tidak ada insiden gerbang yang tercatat." />
              ) : (
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={gateChartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="45%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={4}
                    >
                      {gateChartData.map((entry, idx) => (
                        <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Laporan Insiden &amp; Alarm Gerbang RFID</CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable
                key="gate-table"
                data={gateIncidents}
                columns={gateColumns}
                searchPlaceholder="Cari EPC atau keterangan insiden..."
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== TAB 6: PENJUALAN POS ===== */}
        <TabsContent value="sales" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Tren Omzet Penjualan POS Harian</CardTitle>
                <CardDescription>Total pendapatan kasir per hari (IDR).</CardDescription>
              </CardHeader>
              <CardContent>
                {salesDailyChartData.length === 0 ? (
                  <EmptyChart />
                ) : (
                  <ResponsiveContainer width="100%" height={260}>
                    <AreaChart data={salesDailyChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="date" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={formatShortIDR} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(val) => [formatIDR(val), 'Omzet']} />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Omzet"
                        stroke="hsl(var(--chart-2))"
                        fill="hsl(var(--chart-2))"
                        fillOpacity={0.2}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Komposisi Metode Bayar</CardTitle>
                <CardDescription>Proporsi nilai transaksi CASH vs QRIS.</CardDescription>
              </CardHeader>
              <CardContent>
                {salesPaymentPieData.length === 0 ? (
                  <EmptyChart />
                ) : (
                  <ResponsiveContainer width="100%" height={260}>
                    <PieChart>
                      <Pie
                        data={salesPaymentPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="45%"
                        innerRadius={52}
                        outerRadius={82}
                        paddingAngle={4}
                      >
                        {salesPaymentPieData.map((entry, idx) => (
                          <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} formatter={(val) => [formatIDR(val), 'Total']} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Laporan Penjualan Kasir POS</CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable
                key="sales-table"
                data={posSales}
                columns={salesColumns}
                searchPlaceholder="Cari invoice atau pelanggan..."
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
