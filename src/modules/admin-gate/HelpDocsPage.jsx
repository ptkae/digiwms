import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Boxes,
  Briefcase,
  Check,
  CheckCircle2,
  ClipboardList,
  Database,
  Eye,
  FlaskConical,
  GitBranch,
  HelpCircle,
  Layers,
  MapPin,
  Package,
  Play,
  Printer,
  Radio,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Siren,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

const DOC_GROUPS = [
  {
    group: 'Pengenalan & Arsitektur',
    items: [
      { id: 'overview', title: 'Pengenalan & Arsitektur', icon: BookOpen },
      { id: 'workflows', title: 'Alur Penggunaan End-to-End', icon: GitBranch },
      { id: 'rbac', title: 'Hak Akses & Keamanan (RBAC)', icon: ShieldCheck },
    ],
  },
  {
    group: 'SOP Operasional Gudang',
    items: [
      { id: 'inbound', title: 'Inbound, GRN & Tagging', icon: Truck },
      { id: 'master-box', title: 'Master Box & Break-Pack', icon: Boxes },
      { id: 'racks-putaway', title: 'Penyimpanan Rak & Stok', icon: MapPin },
      { id: 'picking-outbound', title: 'Picking, Packing & Outbound', icon: ClipboardList },
    ],
  },
  {
    group: 'POS, Opname & Gerbang',
    items: [
      { id: 'pos-retur', title: 'Kasir POS & Retur Barang', icon: ShoppingCart },
      { id: 'opname-gate', title: 'Opname Handheld & Gate Alarm', icon: Siren },
      { id: 'hardware-sim', title: 'Mode Simulasi, Hardware & Label', icon: FlaskConical },
    ],
  },
  {
    group: 'Aset, Laporan & Akuntansi',
    items: [
      { id: 'assets-reports', title: 'Manajemen Aset, Laporan & Jurnal', icon: Briefcase },
    ],
  },
  {
    group: 'Referensi Teknis & FAQ',
    items: [
      { id: 'tech-ref', title: 'API, EMQX MQTT & Supabase', icon: Database },
      { id: 'faq', title: 'FAQ & Troubleshooting', icon: HelpCircle },
    ],
  },
];

function Callout({ tone = 'info', title, children }) {
  const styles =
    tone === 'warn'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
      : tone === 'success'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
      : 'border-primary/30 bg-primary/5 text-foreground';

  return (
    <div className={`rounded-xl border p-4 text-xs leading-relaxed ${styles}`}>
      {title && <p className="font-bold mb-1">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

function FlowCard({ number, title, badge, role, steps, actionButton }) {
  return (
    <div className="rounded-xl border border-border bg-muted/20 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default" className="font-mono text-[11px]">
              Alur {number}
            </Badge>
            {badge && <Badge variant="secondary">{badge}</Badge>}
            {role && (
              <Badge variant="outline" className="text-[11px]">
                Peran: {role}
              </Badge>
            )}
          </div>
          <h4 className="font-bold text-foreground text-base">{title}</h4>
        </div>
        {actionButton}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {steps.map((step, idx) => (
          <div
            key={step.title}
            className="relative rounded-lg border border-border bg-background p-3 flex flex-col justify-between gap-2"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
                  {idx + 1}
                </span>
                {step.menu && (
                  <span className="text-[10px] font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                    {step.menu}
                  </span>
                )}
              </div>
              <p className="font-semibold text-xs text-foreground pt-1">
                {step.title}
              </p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {step.desc}
              </p>
            </div>
            {step.status && (
              <div className="pt-1 border-t border-border/60 flex items-center gap-1 text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                <span>{step.status}</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function HelpDocsPage({ switchTab, onStartWorkflow }) {
  const [activeDoc, setActiveDoc] = useState('overview');
  const [query, setQuery] = useState('');

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DOC_GROUPS;
    return DOC_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          g.group.toLowerCase().includes(q)
      ),
    })).filter((g) => g.items.length > 0);
  }, [query]);

  const jumpButton = (tabId, label) =>
    switchTab ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => switchTab(tabId)}
        className="gap-1.5"
      >
        <span>Buka {label}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Button>
    ) : null;

  const wizardButton = (workflowId, label = 'Mulai Popup Panduan') =>
    onStartWorkflow ? (
      <Button
        type="button"
        size="sm"
        onClick={() => onStartWorkflow(workflowId)}
        className="gap-1.5"
      >
        <Play className="h-3.5 w-3.5" />
        <span>{label}</span>
      </Button>
    ) : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-foreground">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              Dokumentasi & Panduan DIGI WMS
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Pusat dokumentasi SOP operasional gudang, siklus RFID UHF Gen2, Master Box, Kasir POS, dan referensi teknis.
            </p>
          </div>
        </div>
      </div>

      {/* Main Fumadocs-style 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
        {/* Left Doc Sidebar */}
        <Card className="lg:sticky lg:top-20">
          <CardHeader className="pb-3">
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari topik panduan..."
                className="flex h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-0">
            {filteredGroups.map((group) => (
              <div key={group.group} className="space-y-1">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.group}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeDoc === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveDoc(item.id)}
                        className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                          active
                            ? 'bg-primary text-primary-foreground shadow-sm'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{item.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {filteredGroups.length === 0 && (
              <p className="text-xs text-muted-foreground px-2 py-4 text-center">
                Topik tidak ditemukan.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Right Reading Pane */}
        <Card>
          <CardContent className="p-6 sm:p-8 space-y-6 text-sm leading-relaxed">
            {activeDoc === 'overview' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">Pengenalan & Arsitektur</Badge>
                    <h3 className="text-xl font-bold text-foreground">
                      Apa itu DIGI WMS?
                    </h3>
                  </div>
                  {jumpButton('dashboard', 'Dashboard Utama')}
                </div>

                <p className="text-muted-foreground">
                  <strong className="text-foreground">DIGI WMS</strong> adalah sistem manajemen pergudangan (<em>Warehouse Management System</em>), kasir (<em>POS</em>), dan pengawasan keamanan gerbang keluar (<em>RFID Gate Security</em>) berbasis <strong className="text-foreground">RFID UHF Gen2 (920–923 MHz)</strong>, <strong className="text-foreground">Immutable Stock Ledger</strong>, <strong className="text-foreground">EMQX MQTT</strong>, dan <strong className="text-foreground">Supabase PostgreSQL</strong>.
                </p>

                <div className="space-y-2">
                  <h4 className="font-bold text-foreground text-base">
                    Siklus Hidup Status Tag RFID (6 Tahap Resmi)
                  </h4>
                  <div className="rounded-xl border border-border overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b bg-muted/50 text-left font-semibold text-muted-foreground">
                          <th className="p-3">Tahap</th>
                          <th className="p-3">Status Tag</th>
                          <th className="p-3">Lokasi Fisik</th>
                          <th className="p-3">Penjelasan Operasional</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        <tr><td className="p-3 font-bold">1</td><td className="p-3 font-mono">UNASSIGNED</td><td className="p-3">Gulungan Label</td><td className="p-3 text-muted-foreground">Tag kosong, belum ditautkan ke SKU barang apa pun.</td></tr>
                        <tr><td className="p-3 font-bold">2</td><td className="p-3 font-mono">ENCODED</td><td className="p-3">Meja Inbound / INB01</td><td className="p-3 text-muted-foreground">Tag sudah ditulis EPC 96-bit dan ditautkan ke SKU & GRN.</td></tr>
                        <tr><td className="p-3 font-bold">3</td><td className="p-3 font-mono text-emerald-600 dark:text-emerald-400 font-semibold">IN_STOCK</td><td className="p-3">Rak Gudang (A1, B1, ...)</td><td className="p-3 text-muted-foreground">Sudah di-Putaway ke rak dan sah menjadi stok siap jual.</td></tr>
                        <tr><td className="p-3 font-bold">4</td><td className="p-3 font-mono text-amber-600 dark:text-amber-400 font-semibold">RESERVED</td><td className="p-3">Keranjang Picking</td><td className="p-3 text-muted-foreground">Dialokasikan ke order Picking atau transaksi yang sedang diproses.</td></tr>
                        <tr><td className="p-3 font-bold">5</td><td className="p-3 font-mono text-blue-600 dark:text-blue-400 font-semibold">AUTHORIZED_OUT</td><td className="p-3">Meja Packing / Kasir</td><td className="p-3 text-muted-foreground">Sudah lunas POS / selesai Packing / punya Gate Pass aktif.</td></tr>
                        <tr><td className="p-3 font-bold">6</td><td className="p-3 font-mono">EXITED</td><td className="p-3">Luar Gudang</td><td className="p-3 text-muted-foreground">Sah melewati sensor antena gerbang keluar tanpa alarm.</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="rounded-xl border border-border p-4 bg-muted/30">
                    <p className="font-bold text-foreground mb-1">1. Desktop USB Encoder</p>
                    <p className="text-xs text-muted-foreground">Jarak dekat (2–5 cm) di meja Inbound atau meja Kasir POS untuk registrasi & checkout EPC satuan maupun Box.</p>
                  </div>
                  <div className="rounded-xl border border-border p-4 bg-muted/30">
                    <p className="font-bold text-foreground mb-1">2. Handheld Scanner</p>
                    <p className="text-xs text-muted-foreground">Jarak 1–4 meter untuk Putaway, Picking, dan Stock Opname massal per zona rak.</p>
                  </div>
                  <div className="rounded-xl border border-border p-4 bg-muted/30">
                    <p className="font-bold text-foreground mb-1">3. Portal Gate Reader</p>
                    <p className="text-xs text-muted-foreground">Antena pintu keluar otomatis meloloskan barang <code>AUTHORIZED_OUT</code> & membunyikan sirine jika masih <code>IN_STOCK</code>.</p>
                  </div>
                </div>

                <Callout tone="success" title="Popup Wizard Panduan End-to-End Lintas Halaman">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Bingung mulai dari mana? Klik <strong>Mulai Popup Panduan</strong> di tiap alur (pada menu <em>Alur Penggunaan End-to-End</em>) untuk dipandu langkah demi langkah sambil otomatis berpindah antar halaman sistem.
                    </span>
                    {wizardButton('inbound-to-rack', 'Coba Panduan Barang Masuk → Rak')}
                  </div>
                </Callout>
              </>
            )}

            {activeDoc === 'workflows' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">Panduan Langkah demi Langkah</Badge>
                    <h3 className="text-xl font-bold text-foreground">
                      Alur Penggunaan Sistem (End-to-End)
                    </h3>
                  </div>
                  {jumpButton('dashboard', 'Dashboard Utama')}
                </div>

                <p className="text-muted-foreground">
                  Berikut ringkasan alur kerja lengkap dari awal barang datang hingga keluar gerbang, termasuk transaksi kasir, retur, dan audit stok agar seluruh tim gudang, kasir, dan keamanan bekerja selaras.
                </p>

                <div className="space-y-4">
                  <FlowCard
                    number="1"
                    title="Barang Masuk Satuan → Tagging → Simpan ke Rak"
                    badge="Inbound Satuan"
                    role="WAREHOUSE_STAFF / ADMIN"
                    actionButton={
                      <div className="flex flex-wrap gap-2">
                        {wizardButton('inbound-to-rack', 'Mulai Popup Panduan')}
                        {jumpButton('penerimaan', 'Penerimaan')}
                      </div>
                    }
                    steps={[
                      {
                        menu: 'Stok Barang',
                        title: 'Buat Master SKU',
                        desc: 'Daftarkan kode SKU, nama produk, kategori, harga, dan stok minimum.',
                        status: 'SKU Aktif',
                      },
                      {
                        menu: 'Penerimaan',
                        title: 'Catat & Verifikasi GRN',
                        desc: 'Input dokumen PO/supplier lalu klik Verifikasi setelah hitung fisik cocok.',
                        status: 'GRN SELESAI',
                      },
                      {
                        menu: 'Tag & Encoding',
                        title: 'Generate / Encode EPC',
                        desc: 'Pilih GRN terverifikasi lalu cetak & daftarkan tag satuan atau batch (maks 100).',
                        status: 'ENCODED (INB01)',
                      },
                      {
                        menu: 'Penyimpanan Rak',
                        title: 'Putaway ke Rak',
                        desc: 'Pindahkan tag dari Staging INB01 ke rak tujuan agar menjadi stok siap jual.',
                        status: 'IN_STOCK',
                      },
                    ]}
                  />

                  <FlowCard
                    number="2"
                    title="Barang Masuk Karton → Putaway Box → Break-Pack"
                    badge="Kemasan Bertingkat"
                    role="WAREHOUSE_STAFF / ADMIN"
                    actionButton={
                      <div className="flex flex-wrap gap-2">
                        {wizardButton('masterbox-to-rack', 'Mulai Popup Panduan')}
                        {jumpButton('master-box', 'Master Box')}
                      </div>
                    }
                    steps={[
                      {
                        menu: 'Master Box',
                        title: 'Registrasi Master Box',
                        desc: 'Tempel 1 EPC di kardus besar, tentukan jumlah Inner Box & isi per dus.',
                        status: 'SEALED (INB01)',
                      },
                      {
                        menu: 'Penyimpanan Rak',
                        title: 'Putaway Box ke Rak',
                        desc: 'Pindahkan Box ke rak tujuan. Stok unit otomatis terhitung di rak.',
                        status: 'IN_RACK',
                      },
                      {
                        menu: 'Master Box / Rak',
                        title: 'Break-Pack Tahap 1',
                        desc: 'Pecah Master Carton menjadi beberapa Inner Box jika diperlukan.',
                        status: 'INNER IN_RACK',
                      },
                      {
                        menu: 'Master Box / Picking',
                        title: 'Break-Pack Tahap 2',
                        desc: 'Pecah Inner Box menjadi tag RFID satuan siap pick atau jual eceran.',
                        status: 'IN_STOCK (Unit)',
                      },
                    ]}
                  />

                  <FlowCard
                    number="3"
                    title="Order Gudang → Picking → Packing → Pengiriman & Gerbang"
                    badge="Outbound B2B"
                    role="WAREHOUSE_STAFF & SECURITY"
                    actionButton={
                      <div className="flex flex-wrap gap-2">
                        {wizardButton('outbound-b2b', 'Mulai Popup Panduan')}
                        {jumpButton('picking', 'Picking & Packing')}
                      </div>
                    }
                    steps={[
                      {
                        menu: 'Picking & Packing',
                        title: 'Buat Order & Scan EPC',
                        desc: 'Pilih produk pesanan, lalu scan EPC dari rak (atau klik Pecah Box langsung).',
                        status: 'RESERVED',
                      },
                      {
                        menu: 'Picking & Packing',
                        title: 'Checklist & Selesai Packing',
                        desc: 'Centang 5 poin verifikasi lalu konfirmasi selesai packing.',
                        status: 'AUTHORIZED_OUT',
                      },
                      {
                        menu: 'Pengiriman',
                        title: 'Buat Surat Jalan & Pass',
                        desc: 'Pilih 1 atau lebih order Picking & Packing untuk menerbitkan Surat Jalan & Gate Pass.',
                        status: 'GATE PASS ACTIVE',
                      },
                      {
                        menu: 'Keamanan & Pass',
                        title: 'Scan Gerbang Keluar',
                        desc: 'Antena/petugas verifikasi di gerbang. Barang sah lewat tanpa alarm.',
                        status: 'EXITED / PASS USED',
                      },
                    ]}
                  />

                  <FlowCard
                    number="4"
                    title="Penjualan Langsung di Toko (Kasir POS → Gerbang)"
                    badge="Retail / POS"
                    role="WAREHOUSE_STAFF / KASIR"
                    actionButton={
                      <div className="flex flex-wrap gap-2">
                        {wizardButton('pos-to-gate', 'Mulai Popup Panduan')}
                        {jumpButton('pos', 'Kasir POS')}
                      </div>
                    }
                    steps={[
                      {
                        menu: 'Kasir POS',
                        title: 'Scan Tag atau Box Utuh',
                        desc: 'Scan via Desktop RFID (live MQTT) atau input EPC/Box yang berstatus siap di rak.',
                        status: 'Keranjang POS',
                      },
                      {
                        menu: 'Kasir POS',
                        title: 'Pilih Bayar & Jalur Keluar',
                        desc: 'Pilih CASH/QRIS dan jalur: Ambil Langsung (Gate Pass) atau Kirim via Picking & Packing.',
                        status: 'Transaksi Lunas',
                      },
                      {
                        menu: 'Otomatis Sistem',
                        title: 'Gate Pass atau Order Picking',
                        desc: 'Ambil Langsung menerbitkan Gate Pass aktif; Kirim via Picking & Packing membuat order Picking.',
                        status: 'GATE PASS / PICKING',
                      },
                      {
                        menu: 'Keamanan & Pass',
                        title: 'Pelanggan Lewat Gerbang',
                        desc: 'Lampu hijau menyala saat pelanggan membawa barang keluar pintu.',
                        status: 'EXITED',
                      },
                    ]}
                  />

                  <FlowCard
                    number="5"
                    title="Pengembalian Barang Pelanggan (Retur POS)"
                    badge="Purnajual"
                    role="WAREHOUSE_STAFF / SUPERVISOR"
                    actionButton={
                      <div className="flex flex-wrap gap-2">
                        {wizardButton('pos-return', 'Mulai Popup Panduan')}
                        {jumpButton('retur', 'Retur POS')}
                      </div>
                    }
                    steps={[
                      {
                        menu: 'Retur POS',
                        title: 'Input / Scan EPC Retur',
                        desc: 'Masukkan nomor struk atau scan EPC barang yang dikembalikan pelanggan.',
                        status: 'Validasi Struk',
                      },
                      {
                        menu: 'Retur POS',
                        title: 'Cek Kondisi Barang',
                        desc: 'Pastikan barang layak jual kembali dan konfirmasi proses retur.',
                        status: 'RETURN_RESTOCK',
                      },
                      {
                        menu: 'Otomatis Sistem',
                        title: 'Kembali ke Stok Gudang',
                        desc: 'Status tag dikembalikan ke IN_STOCK dan dicatat di ledger mutasi.',
                        status: 'IN_STOCK',
                      },
                      {
                        menu: 'Penyimpanan Rak',
                        title: 'Kembalikan ke Rak',
                        desc: 'Letakkan fisik barang kembali ke rak penyimpanannya.',
                        status: 'Siap Jual Ulang',
                      },
                    ]}
                  />

                  <FlowCard
                    number="6"
                    title="Audit Stock Opname & Penanganan Alarm Gerbang"
                    badge="Audit & Security"
                    role="SUPERVISOR & SECURITY"
                    actionButton={
                      <div className="flex flex-wrap gap-2">
                        {wizardButton('opname-security', 'Mulai Popup Panduan')}
                        {jumpButton('rfid-opname', 'Opname Handheld')}
                      </div>
                    }
                    steps={[
                      {
                        menu: 'Opname Handheld',
                        title: 'Scan Zona Rak',
                        desc: 'Pilih zona lalu scan seluruh Tag & Box. Sistem cek MATCH / MISSING / MISPLACED.',
                        status: 'Sesi Opname',
                      },
                      {
                        menu: 'Opname Handheld',
                        title: 'Approval Supervisor',
                        desc: 'Supervisor menyetujui selisih opname untuk merekonsiliasi ledger stok.',
                        status: 'Ledger Tersinkron',
                      },
                      {
                        menu: 'Monitor Gate',
                        title: 'Deteksi Sirine Breach',
                        desc: 'Jika barang IN_STOCK / IN_RACK melewati pintu tanpa izin, alarm CRITICAL aktif.',
                        status: 'ALARM CRITICAL',
                      },
                      {
                        menu: 'Keamanan & Pass',
                        title: 'Investigasi & Resolve',
                        desc: 'Petugas keamanan memeriksa barang di gerbang lalu menandai insiden selesai.',
                        status: 'RESOLVED',
                      },
                    ]}
                  />
                </div>

                <Callout tone="success" title="Tips Penting Sebelum Uji Coba">
                  Pastikan setiap barang baru sudah melewati tahap <strong>Putaway</strong> hingga berstatus <code>IN_STOCK</code> (atau <code>IN_RACK</code> untuk Box) sebelum dicoba di menu <strong>Picking</strong>, <strong>Kasir POS</strong>, maupun <strong>Pengiriman</strong>.
                </Callout>
              </>
            )}

            {activeDoc === 'rbac' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">Keamanan Sistem</Badge>
                    <h3 className="text-xl font-bold text-foreground">Hak Akses Pengguna (RBAC)</h3>
                  </div>
                  {jumpButton('users', 'Manajemen User')}
                </div>
                <p className="text-muted-foreground">
                  Setiap akun memiliki peran (<em>role</em>) dengan pembatasan akses di level UI maupun otorisasi JWT Backend:
                </p>
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <strong className="text-foreground">Akses Penuh</strong> (Baca &amp; Mutasi)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400">
                      <Eye className="h-3.5 w-3.5" />
                    </span>
                    <strong className="text-foreground">Hanya Lihat</strong> (Read-Only)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-muted text-muted-foreground/70">
                      <X className="h-3 w-3" />
                    </span>
                    <strong className="text-foreground">Tidak Diizinkan</strong>
                  </span>
                </div>
                <div className="rounded-xl border border-border overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b bg-muted/50 text-left font-semibold text-muted-foreground">
                        <th className="p-3 whitespace-nowrap">Role</th>
                        <th className="p-3 text-center whitespace-nowrap">Inbound &amp; Tag</th>
                        <th className="p-3 text-center whitespace-nowrap">Rak &amp; Box</th>
                        <th className="p-3 text-center whitespace-nowrap">Picking &amp; Kirim</th>
                        <th className="p-3 text-center whitespace-nowrap">Kasir &amp; Retur POS</th>
                        <th className="p-3 text-center whitespace-nowrap">Opname &amp; Aset</th>
                        <th className="p-3 text-center whitespace-nowrap">Gate &amp; Pass</th>
                        <th className="p-3 text-center whitespace-nowrap">Approval &amp; Batal</th>
                        <th className="p-3 text-center whitespace-nowrap">User &amp; Setting</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {[
                        {
                          role: 'ADMIN',
                          desc: 'Super Administrator',
                          perms: ['full', 'full', 'full', 'full', 'full', 'full', 'full', 'full'],
                        },
                        {
                          role: 'SUPERVISOR',
                          desc: 'Kepala Gudang & Approval',
                          perms: ['full', 'full', 'full', 'full', 'full', 'full', 'full', 'full'],
                        },
                        {
                          role: 'WAREHOUSE_STAFF',
                          desc: 'Staf Operasional Gudang',
                          perms: ['full', 'full', 'full', 'full', 'full', 'full', 'none', 'view'],
                        },
                        {
                          role: 'OPERATOR',
                          desc: 'Operator Inbound & Rak',
                          perms: ['full', 'full', 'full', 'view', 'full', 'view', 'none', 'none'],
                        },
                        {
                          role: 'KASIR_POS / CASHIER',
                          desc: 'Kasir POS & Gate Pass POS',
                          perms: ['view', 'view', 'view', 'full', 'view', 'full', 'none', 'none'],
                        },
                        {
                          role: 'SECURITY',
                          desc: 'Petugas Keamanan Gerbang',
                          perms: ['view', 'view', 'view', 'view', 'view', 'full', 'none', 'none'],
                        },
                      ].map((row) => (
                        <tr key={row.role} className="hover:bg-muted/30">
                          <td className="p-3 whitespace-nowrap">
                            <span className="block font-mono font-bold text-foreground">{row.role}</span>
                            <span className="text-[11px] text-muted-foreground">{row.desc}</span>
                          </td>
                          {row.perms.map((level, idx) => (
                            <td key={idx} className="p-3 text-center">
                              {level === 'full' ? (
                                <span
                                  title="Akses Penuh (Baca & Mutasi)"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </span>
                              ) : level === 'view' ? (
                                <span
                                  title="Hanya Lihat (Read-Only)"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </span>
                              ) : (
                                <span
                                  title="Tidak Diizinkan"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-muted text-muted-foreground/60"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Callout title="Log Aktivitas Pengguna (Audit Trail)">
                  Di menu <em>Manajemen User</em>, setiap akun menyimpan <strong>Log Aktivitas Lengkap</strong> (bukan hanya log login), mencakup riwayat pembuatan/verifikasi GRN, encoding tag, Master Box, Putaway, Picking, Pengiriman, transaksi POS, Retur, aksi Gate Security, Stock Opname, Aset, hingga perubahan akun.
                </Callout>
              </>
            )}

            {activeDoc === 'inbound' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">SOP Gudang — Tahap 1</Badge>
                    <h3 className="text-xl font-bold text-foreground">Inbound, GRN & Tag Encoding</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {wizardButton('inbound-to-rack', 'Popup Panduan Alur Inbound')}
                    {jumpButton('penerimaan', 'Penerimaan')}
                    {jumpButton('rfid-tag', 'Tag & Encoding')}
                  </div>
                </div>
                <ol className="list-decimal pl-5 space-y-2 text-muted-foreground">
                  <li><strong className="text-foreground">Buat Master SKU (Stok Barang):</strong> Daftarkan SKU, nama produk, kategori (mendukung tambah kategori kustom), harga, dan batas minimum stok.</li>
                  <li><strong className="text-foreground">Catat Dokumen GRN (Penerimaan):</strong> Masukkan nomor PO/Ref, supplier, tanggal masuk, dan rincian SKU + jumlah unit diterima.</li>
                  <li><strong className="text-foreground">Verifikasi Fisik GRN:</strong> Klik <em>Verifikasi</em> dan konfirmasi jumlah hitung fisik per SKU agar GRN berstatus <code>SELESAI</code> dan siap di-tagging.</li>
                  <li><strong className="text-foreground">Registrasi / Encoding Tag RFID:</strong> Di menu <em>Tag & Encoding</em>, pilih GRN terverifikasi (atau tujuan non-GRN <code>ASSET</code>/<code>SPECIAL</code> untuk Supervisor), lalu buat 1 tag atau batch hingga 500 tag sekaligus dengan status <code>ENCODED</code> (terproteksi otomatis terhadap kuota penerimaan).</li>
                  <li><strong className="text-foreground">Koreksi Tag Rusak:</strong> Gunakan tombol <em>Tandai Rusak</em> (<code>DAMAGED</code>) atau <em>Ganti EPC</em> untuk mengganti label sebelum Putaway.</li>
                </ol>
              </>
            )}

            {activeDoc === 'master-box' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">SOP Gudang — Kemasan Karton</Badge>
                    <h3 className="text-xl font-bold text-foreground">Master Box (Karton) & Break-Pack 2 Tahap</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {wizardButton('masterbox-to-rack', 'Popup Panduan Master Box')}
                    {jumpButton('master-box', 'Master Box')}
                  </div>
                </div>
                <p className="text-muted-foreground">
                  Untuk barang berjumlah banyak, Anda tidak perlu menempel tag RFID satuan saat masuk gudang. Cukup tempel <strong>1 Master EPC</strong> pada kardus besar (<code>MASTER</code>) atau dus kecil (<code>INNER</code>):
                </p>
                <div className="space-y-2">
                  <h4 className="font-bold text-foreground">Alur Kemasan Bertingkat:</h4>
                  <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
                    <li><strong className="text-foreground">Registrasi Master Carton:</strong> Tentukan jumlah <em>Inner Box</em> (mis. 25 dus) dan isi per Inner Box (mis. 10 pcs) → total otomatis 250 unit tercatat di ledger.</li>
                    <li><strong className="text-foreground">Putaway Box ke Rak:</strong> Box dapat langsung dipindahkan ke rak penyimpanan (<code>IN_RACK</code>) dari halaman <em>Master Box</em> maupun <em>Penyimpanan Rak</em>.</li>
                    <li><strong className="text-foreground">Break-Pack Tahap 1 (Master → Inner Box):</strong> Pecah 1 Master Carton menjadi N Inner Box baru berstatus sama (<code>IN_RACK</code>/<code>SEALED</code>).</li>
                    <li><strong className="text-foreground">Break-Pack Tahap 2 (Inner Box → Tag Satuan):</strong> Pecah Inner Box menjadi tag RFID satuan berstatus <code>IN_STOCK</code> di rak tersebut (dapat juga dilakukan langsung dari dalam dialog <em>Picking</em> atau modal <em>Detail Rak</em>!).</li>
                    <li><strong className="text-foreground">Jual / Kirim Box Utuh:</strong> Box <code>IN_RACK</code> bisa langsung di-scan di <em>Kasir POS</em> atau dikirim lewat <em>Pengiriman Outbound (Stok Bebas)</em> tanpa perlu dipecah terlebih dahulu.</li>
                  </ul>
                </div>
              </>
            )}

            {activeDoc === 'racks-putaway' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">SOP Gudang — Tahap 2</Badge>
                    <h3 className="text-xl font-bold text-foreground">Penyimpanan Rak, Putaway & Konsistensi Stok</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {wizardButton('inbound-to-rack', 'Popup Panduan Masuk → Rak')}
                    {jumpButton('penyimpanan', 'Penyimpanan Rak')}
                    {jumpButton('stok-rak', 'Stok per Rak')}
                  </div>
                </div>
                <ul className="list-disc pl-5 space-y-2 text-muted-foreground">
                  <li><strong className="text-foreground">Detail Isi Rak (Klik Kartu Rak):</strong> Klik kartu rak mana saja di halaman <em>Penyimpanan Rak</em> untuk melihat ringkasan produk, daftar Box, dan daftar Tag RFID satuan di dalamnya.</li>
                  <li><strong className="text-foreground">Edit, Hapus & Aksi Cepat Rak:</strong> Di dalam modal detail rak, Anda dapat mengedit kapasitas/nama rak, menghapus rak yang sedang kosong (<code>0 unit</code>), memecah Box, atau memindahkan Box/Tag langsung ke rak lain (<em>rack-to-rack transfer</em>).</li>
                  <li><strong className="text-foreground">Arti 3 Angka Stok di Sistem:</strong>
                    <ul className="list-circle pl-5 mt-1 space-y-1">
                      <li><strong className="text-foreground">Siap di Rak (In-Rack):</strong> Jumlah fisik unit siap jual/kirim yang sudah berada di rak (Tag <code>IN_STOCK</code> + Box <code>IN_RACK</code>).</li>
                      <li><strong className="text-foreground">Staging / Belum Putaway:</strong> Tag <code>ENCODED</code> atau Box <code>SEALED</code> yang masih berada di meja Inbound / <code>INB01</code>.</li>
                      <li><strong className="text-foreground">Saldo Ledger (Total):</strong> Total akumulasi mutasi masuk/keluar pada buku besar append-only <code>stock_movements</code>.</li>
                    </ul>
                  </li>
                </ul>
              </>
            )}

            {activeDoc === 'picking-outbound' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">SOP Gudang — Tahap 3</Badge>
                    <h3 className="text-xl font-bold text-foreground">Picking, Packing & Pengiriman Outbound</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {wizardButton('outbound-b2b', 'Popup Panduan Outbound')}
                    {jumpButton('picking', 'Picking & Packing')}
                    {jumpButton('pengiriman', 'Pengiriman')}
                  </div>
                </div>
                <ol className="list-decimal pl-5 space-y-2 text-muted-foreground">
                  <li><strong className="text-foreground">Buat Order Picking:</strong> Pilih produk dan jumlah pesanan di halaman <em>Picking & Packing</em>.</li>
                  <li><strong className="text-foreground">Scan EPC / Pecah Box:</strong> Validasi EPC yang diambil dari rak. Jika stok di rak masih berupa Box, klik tombol <em>Pecah Box & Ambil EPC</em> langsung di dalam dialog Picking.</li>
                  <li><strong className="text-foreground">Checklist & Selesai Packing:</strong> Centang 5 item verifikasi packing lalu klik <em>Konfirmasi Selesai Packing</em> — seluruh EPC otomatis berstatus <code>AUTHORIZED_OUT</code>.</li>
                  <li><strong className="text-foreground">Buat Pengiriman & Gate Pass (Bisa Multi-Order):</strong> Di menu <em>Pengiriman</em>, centang 1 atau lebih order <code>Picking & Packing</code> yang sudah selesai dikemas untuk digabung ke dalam 1 pengiriman. Sistem menerbitkan <strong>Gate Pass ACTIVE</strong> dan dokumen <strong>Surat Jalan</strong> siap cetak.</li>
                </ol>
              </>
            )}

            {activeDoc === 'pos-retur' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">Kasir & Purnajual</Badge>
                    <h3 className="text-xl font-bold text-foreground">Kasir POS & Retur Barang</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {wizardButton('pos-to-gate', 'Popup Panduan Kasir POS')}
                    {jumpButton('pos', 'Kasir POS')}
                    {jumpButton('retur', 'Retur POS')}
                  </div>
                </div>
                <ul className="list-disc pl-5 space-y-2 text-muted-foreground">
                  <li><strong className="text-foreground">Scan RFID Live di Meja Kasir:</strong> Kasir POS terhubung real-time ke EMQX WebSocket (topik <code>wms/pos/live-scan</code>) atau input/scan EPC manual.</li>
                  <li><strong className="text-foreground">Mendukung Unit &amp; Box Utuh:</strong> Scan Tag satuan (<code>IN_STOCK</code>) maupun Master/Inner Box (<code>IN_RACK</code>) untuk masuk ke keranjang sesuai total unit isi box, lengkap dengan rincian produk pada <em>Detail Invoice</em>.</li>
                  <li><strong className="text-foreground">2 Jalur Keluar Barang saat Checkout:</strong> Saat pembayaran (<code>CASH</code> / <code>QRIS</code>), kasir dapat memilih <strong>Ambil Langsung</strong> (menerbitkan Gate Pass otomatis yang juga tampil di <em>Histori Gate Pass</em> menu Keamanan &amp; Pass) atau <strong>Kirim via Picking &amp; Packing</strong> (membuat order di menu <em>Picking &amp; Packing</em> untuk dikemas dan dikirim lewat menu <em>Pengiriman</em>).</li>
                  <li><strong className="text-foreground">Retur Barang (Pos Retur):</strong> Barang yang dikembalikan pelanggan dapat dipilih sebagian atau sekaligus menggunakan <strong>checkbox multi-item EPC</strong> di menu <em>Retur POS</em> untuk mengembalikan statusnya ke <code>IN_STOCK</code> / <code>IN_RACK</code> dan mencatat mutasi <code>RETURN_RESTOCK</code> di ledger.</li>
                </ul>
              </>
            )}

            {activeDoc === 'opname-gate' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">Audit & Keamanan Fisik</Badge>
                    <h3 className="text-xl font-bold text-foreground">Opname Handheld & Portal Gate Security</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {wizardButton('opname-security', 'Popup Panduan Opname & Gate')}
                    {jumpButton('rfid-opname', 'Opname Handheld')}
                    {jumpButton('gate-security', 'Keamanan & Pass')}
                  </div>
                </div>
                <div className="space-y-4 text-muted-foreground">
                  <div>
                    <h4 className="font-bold text-foreground mb-1">1. Stock Opname Handheld (Per Zona)</h4>
                    <p>Pilih zona rak lalu mulai sesi Opname. Sistem menghitung ekspektasi gabungan <strong>Tag Satuan (<code>IN_STOCK</code>) + Box (<code>IN_RACK</code>)</strong> di zona tersebut. Hasil scan otomatis mendeteksi barang <code>MATCH</code>, <code>MISSING</code>, dan <code>MISPLACED</code> (salah zona), lalu menunggu persetujuan <code>SUPERVISOR</code> untuk rekonsiliasi ledger.</p>
                  </div>
                  <div>
                    <h4 className="font-bold text-foreground mb-1">2. Sensor Gerbang RFID & Gate Pass</h4>
                    <p>Di menu <em>Keamanan & Pass</em>, petugas dapat memindai EPC / kode Gate Pass pada scanner di atas atau langsung klik tombol <strong>Verifikasi</strong> pada tabel Gate Pass di bawah:</p>
                    <ul className="list-disc pl-5 mt-1 space-y-1">
                      <li><strong className="text-emerald-600 dark:text-emerald-400">Lampu Hijau (AUTHORIZED_OUT / Box SHIPPED):</strong> Barang resmi keluar (<code>EXITED</code>) dan Gate Pass (baik dari <em>Pengiriman</em> maupun <em>Penjualan POS</em>) ditandai <code>USED</code> serta tercatat di <strong>Histori Gate Pass</strong>.</li>
                      <li><strong className="text-destructive">Alarm Sirine Breach (IN_STOCK / RESERVED / Box IN_RACK):</strong> Mengaktifkan insiden <code>CRITICAL</code> ke tabel <code>alarms</code> &amp; broadcast MQTT <code>wms/gate/alarm</code>.</li>
                      <li><strong className="text-foreground">Status Box <code>UNPACKED</code> vs <code>SHIPPED</code>:</strong> <code>UNPACKED</code> menandakan Master Box sudah dipecah (<em>break-pack</em>) menjadi Inner Box/tag satuan, sedangkan <code>SHIPPED</code> menandakan Box telah keluar/terjual utuh melewati gerbang.</li>
                    </ul>
                  </div>
                </div>
              </>
            )}

            {activeDoc === 'hardware-sim' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">MVP 3 — Hardware &amp; Cetak Label</Badge>
                    <h3 className="text-xl font-bold text-foreground">Mode Simulasi, Hardware RFID &amp; Cetak Label</h3>
                  </div>
                  {jumpButton('rfid-tag', 'Tag & Encoding')}
                </div>
                <div className="space-y-4 text-muted-foreground">
                  <Callout title="Saklar Mode di Top Bar (ADMIN / SUPERVISOR)">
                    Gunakan tombol <strong>Simulasi: ON / Hardware Live</strong> di Top Bar untuk beralih antara mode demo/uji coba dan mode operasional alat RFID fisik. Saat <strong>Hardware Live</strong> aktif, seluruh tombol simulasi disembunyikan dan koneksi EMQX WebSocket diaktifkan otomatis.
                  </Callout>
                  <ul className="list-disc pl-5 space-y-2">
                    <li><strong className="text-foreground">USB Desktop RFID Encoder (Simulasi):</strong> Saat Mode Simulasi aktif, modal registrasi tag menampilkan panel LED status, RSSI, live progress batch, suara beep opsional, serta kartu pratinjau EPC.</li>
                    <li><strong className="text-foreground">Konek USB Serial (WebSerial API):</strong> Saat Mode <code>Hardware Live</code> aktif, halaman <em>Tag &amp; Encoding</em>, <em>Picking &amp; Packing</em>, dan <em>Kasir POS</em> menyediakan tombol <strong>Konek USB Serial</strong> (Chrome/Edge) untuk membaca EPC 24-hex langsung dari port COM reader.</li>
                    <li><strong className="text-foreground">Cetak Label Barcode + EPC:</strong> Klik tombol <strong>Cetak Label</strong> di <em>Tag &amp; Encoding</em> atau <strong>Label</strong> di <em>Master Box</em> untuk mencetak stiker Code128 + EPC 24-hex siap printer label/thermal.</li>
                  </ul>
                </div>
              </>
            )}

            {activeDoc === 'assets-reports' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">MVP 4 — Aset &amp; Analitik</Badge>
                    <h3 className="text-xl font-bold text-foreground">Manajemen Aset, Laporan &amp; Jurnal Akuntansi</h3>
                  </div>
                  <div className="flex gap-2">
                    {jumpButton('aset', 'Manajemen Aset')}
                    {jumpButton('laporan', 'Laporan & Akuntansi')}
                  </div>
                </div>
                <div className="space-y-4 text-muted-foreground">
                  <div>
                    <h4 className="font-bold text-foreground mb-1">1. Manajemen Aset Perusahaan</h4>
                    <ul className="list-disc pl-5 space-y-1.5">
                      <li><strong className="text-foreground">Daftar Aset &amp; Penyusutan:</strong> Daftarkan aset (laptop, handheld, forklift) beserta PIC, lokasi, harga perolehan, umur ekonomis, dan nilai residu. Sistem otomatis menghitung penyusutan garis lurus dan <strong>Nilai Buku Bersih</strong>.</li>
                      <li><strong className="text-foreground">Peminjaman &amp; Pengembalian:</strong> Gunakan tombol <em>Pinjam</em> (check-out peminjam) dan <em>Kembalikan</em> (check-in) dengan riwayat lengkap.</li>
                      <li><strong className="text-foreground">Maintenance:</strong> Catat biaya servis berkala dan status perbaikan (<code>MAINTENANCE</code>).</li>
                    </ul>
                  </div>
                  <div>
                    <h4 className="font-bold text-foreground mb-1">2. Laporan Lengkap &amp; Jurnal Akuntansi</h4>
                    <p>Halaman <em>Laporan &amp; Akuntansi</em> menyajikan 6 tab laporan real dari Supabase yang dilengkapi <strong>grafik analitik interaktif</strong> (mendukung Light/Dark mode) serta tombol <strong>Ekspor Jurnal CSV</strong> siap impor ke pembukuan:</p>
                    <ul className="list-disc pl-5 mt-1.5 space-y-1 text-xs">
                      <li><strong>Akuntansi &amp; Jurnal:</strong> Grafik batang <em>Debit vs Kredit</em> per akun beserta rincian jurnal otomatis.</li>
                      <li><strong>Stok &amp; Valuasi:</strong> Grafik batang <em>Top Valuasi Aset per SKU</em> dan grafik donat <em>Di Rak vs Staging</em>.</li>
                      <li><strong>Pergerakan Ledger:</strong> Grafik batang bertumpuk <em>Masuk, Keluar, &amp; Retur</em> harian (14 hari terakhir).</li>
                      <li><strong>Selisih Opname:</strong> Grafik perbandingan <em>Ekspektasi Sistem vs Terpindai RFID</em> per zona.</li>
                      <li><strong>Insiden Gate:</strong> Grafik donat distribusi insiden keamanan gerbang berdasarkan status/tingkat keparahan.</li>
                      <li><strong>Penjualan POS:</strong> Grafik area tren pendapatan harian (14 hari terakhir) dan donat metode pembayaran (<code>CASH</code> vs <code>QRIS</code>).</li>
                    </ul>
                  </div>
                  <Callout tone="warn" title="Notifikasi Stok Menipis di Top Bar">
                    Ikon lonceng di Top Bar otomatis menampilkan jumlah SKU dengan stok di bawah batas minimum (<code>min_stock_threshold</code>) beserta pintasan <strong>Buat GRN →</strong>.
                  </Callout>
                </div>
              </>
            )}

            {activeDoc === 'tech-ref' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">Arsitektur Teknis</Badge>
                    <h3 className="text-xl font-bold text-foreground">API, EMQX MQTT & Supabase PostgreSQL</h3>
                  </div>
                </div>
                <div className="space-y-4">
                  <Callout title="Koneksi Database & Broker">
                    Backend Fastify berjalan di <code>http://localhost:5000</code> dengan koneksi <strong>Supabase Cloud Pooler (port 6543)</strong> yang dilengkapi <em>TCP Keep-Alive & auto-retry</em>, serta broker <strong>EMQX MQTT</strong> (TCP <code>1883</code> & WebSocket <code>8083</code>).
                  </Callout>
                  <div className="rounded-xl border border-border overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b bg-muted/50 text-left font-semibold text-muted-foreground">
                          <th className="p-3">Topik MQTT / Endpoint</th>
                          <th className="p-3">Kegunaan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border font-mono">
                        <tr><td className="p-3">wms/stock/realtime</td><td className="p-3 font-sans text-muted-foreground">Pembaruan stok langsung setelah Putaway, Box, Outbound, & Opname.</td></tr>
                        <tr><td className="p-3">wms/pos/live-scan</td><td className="p-3 font-sans text-muted-foreground">Stream pembacaan RFID Desktop langsung ke keranjang Kasir POS.</td></tr>
                        <tr><td className="p-3">wms/gate/alarm & wms/gate/exit</td><td className="p-3 font-sans text-muted-foreground">Notifikasi real-time insiden sirine breach atau barang sah keluar gerbang.</td></tr>
                        <tr><td className="p-3">wms/encoder/live-read & wms/picking/live-scan</td><td className="p-3 font-sans text-muted-foreground">Stream pembacaan hardware RFID encoder &amp; handheld picking via EMQX.</td></tr>
                        <tr><td className="p-3">POST /api/hardware/rfid-event</td><td className="p-3 font-sans text-muted-foreground">Bridge HTTP untuk reader USB/Serial/SDK lokal menuju pipeline MQTT &amp; Gate.</td></tr>
                        <tr><td className="p-3">GET /api/assets &amp; /api/assets/:id/*</td><td className="p-3 font-sans text-muted-foreground">CRUD aset, peminjaman, maintenance, &amp; perhitungan penyusutan garis lurus.</td></tr>
                        <tr><td className="p-3">GET /api/reports/overview</td><td className="p-3 font-sans text-muted-foreground">Laporan valuasi stok, mutasi, opname, insiden gate, POS, &amp; jurnal akuntansi.</td></tr>
                        <tr><td className="p-3">GET /api/dashboard/summary</td><td className="p-3 font-sans text-muted-foreground">KPI stok konsisten (In-Rack, Staging, Ledger), grafik 7/30 hari, & analitik real-time.</td></tr>
                        <tr><td className="p-3">GET/PUT/DELETE /api/locations</td><td className="p-3 font-sans text-muted-foreground">Denah rak beserta isi Box & Tag, edit kapasitas, dan hapus rak kosong.</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {activeDoc === 'faq' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <Badge variant="secondary" className="mb-2">Bantuan Cepat</Badge>
                    <h3 className="text-xl font-bold text-foreground">FAQ & Troubleshooting</h3>
                  </div>
                </div>
                <div className="space-y-3">
                  <Callout title="Q: Mengapa barang yang baru di-tagging belum bisa di-Picking atau dijual di POS?">
                    Barang baru di-encode berstatus <code>ENCODED</code> (masih di Staging Inbound). Lakukan <strong>Putaway</strong> terlebih dahulu di menu <em>Penyimpanan Rak</em> (atau <em>Master Box</em> untuk kemasan karton) hingga berstatus <code>IN_STOCK</code> / <code>IN_RACK</code>.
                  </Callout>
                  <Callout title="Q: Kenapa angka Saldo Ledger berbeda dengan Siap di Rak?">
                    <strong>Siap di Rak</strong> hanya menghitung unit fisik yang tersedia di rak saat ini (<code>IN_STOCK</code> + <code>IN_RACK</code>), sedangkan <strong>Saldo Ledger</strong> mencatat total akumulasi histori mutasi termasuk barang di Staging atau yang sudah dialokasikan (<code>RESERVED</code>).
                  </Callout>
                  <Callout tone="warn" title="Q: Muncul Alarm Sirine saat uji gerbang, bagaimana mengatasinya?">
                    Pastikan barang sudah melewati proses <strong>Checkout POS</strong>, <strong>Selesai Packing</strong>, atau diterbitkan <strong>Pengiriman & Gate Pass</strong> agar statusnya berubah menjadi <code>AUTHORIZED_OUT</code> sebelum melintasi portal gerbang.
                  </Callout>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
