import { driver } from 'driver.js';

export const GUIDEBOOK_STORAGE_KEY = 'digiwms_guidebook_seen_v1';

// Simpan referensi instance Driver aktif agar dapat di-destroy sebelum memulai tur baru
let activeDriverInstance = null;

/**
 * Mengecek apakah pengguna sudah pernah membuka / menyelesaikan panduan interaktif
 */
export function hasSeenGuidebook() {
  try {
    return localStorage.getItem(GUIDEBOOK_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Menandai bahwa pengguna telah melihat / menyelesaikan panduan di localStorage
 */
export function markGuidebookAsSeen() {
  try {
    localStorage.setItem(GUIDEBOOK_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage restriction
  }
}

/**
 * Memastikan elemen target benar-benar ada di DOM dan terlihat di viewport
 * (mencegah error di layar mobile atau saat sidebar sedang tersembunyi)
 */
export function isElementVisible(selector) {
  if (typeof document === 'undefined' || !selector) return false;
  const el = typeof selector === 'string' ? document.querySelector(selector) : selector;
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  return rect.width > 0 && rect.height > 0;
}

/**
 * Daftar langkah tur kontekstual berdasarkan tab / modul yang sedang aktif di DIGI WMS
 */
function getContextualStepsForTab(activeTab = 'dashboard') {
  const globalHeaderSteps = [
    {
      element: '[data-tour="sidebar-nav"]',
      popover: {
        title: '🧭 Navigasi Modul DIGI WMS',
        description:
          'Gunakan panel sidebar ini untuk berpindah antar 4 modul utama: Operasional Gudang (Inbound & Rak), RFID & Gate Core (Encoding, Opname Handheld, Gate Alarm, Ledger), serta Sistem & Analitik.',
        side: 'right',
        align: 'start',
      },
    },
    {
      element: '[data-tour="global-search"]',
      popover: {
        title: '🔍 Pencarian Global Instan',
        description:
          'Ketik nama barang, kode SKU, kode EPC chip RFID, atau nomor rak di sini untuk langsung mencari inventaris dari halaman mana pun.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      element: '[data-tour="header-quick-actions"]',
      popover: {
        title: '⚡ Aksi Cepat & Monitor Gate',
        description:
          'Tombol pintas untuk langsung memantau Portal Gate RFID Live, menambahkan master barang/SKU baru, dan memeriksa diagnostik kesehatan Server, Supabase, serta Broker EMQX.',
        side: 'bottom',
        align: 'end',
      },
    },
  ];

  const tabSpecificStepsMap = {
    dashboard: [
      {
        element: '[data-tour="dashboard-header"]',
        popover: {
          title: '📊 Ringkasan Eksekutif & Status Cloud',
          description:
            'Menampilkan status koneksi live ke Supabase PostgreSQL & EMQX MQTT, dilengkapi tombol Ekspor Laporan CSV dan pintasan Opname Cepat.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="dashboard-kpi-cards"]',
        popover: {
          title: '📈 5 Kartu Indikator KPI Utama',
          description:
            'Pantau Total Stok Fisik (terverifikasi Ledger), Penerimaan GRN, Jumlah Tag RFID UHF Aktif, Status Keamanan Gerbang, serta jumlah Gate Pass yang siap diverifikasi.',
          side: 'bottom',
          align: 'center',
        },
      },
      {
        element: '[data-tour="dashboard-gate-banner"]',
        popover: {
          title: '🛡️ Portal Terminal Pos Satpam (Fase 2)',
          description:
            'Klik tombol di panel ini untuk membuka Terminal Pos Satpam guna menerbitkan dan memverifikasi izin keluar barang (Gate Pass AUTHORIZED_OUT).',
          side: 'top',
          align: 'center',
        },
      },
      {
        element: '[data-tour="dashboard-analytics-grid"]',
        popover: {
          title: '📉 Grafik Pergerakan & Peringatan Stok Kritis',
          description:
            'Analisis tren barang masuk (Inbound), keluar (Outbound), dan audit Opname 7/30 hari terakhir, sekaligus daftar SKU yang stoknya berada di bawah batas aman.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    penerimaan: [
      {
        element: '[data-tour="inbound-header"]',
        popover: {
          title: '🚚 Manajemen Penerimaan Barang (Inbound & GRN)',
          description:
            'Modul Orang 1: Gunakan tombol "+ Catat Penerimaan Baru" saat barang tiba dari supplier untuk menerbitkan dokumen GRN dan mencatat saldo awal ke Buku Besar.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="inbound-table"]',
        popover: {
          title: '📋 Daftar Surat Jalan & Status Tagging RFID',
          description:
            'Pantau riwayat PO supplier, jumlah fisik unit yang diterima, status encoding chip RFID, serta lakukan verifikasi penerimaan langsung ke rak gudang.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    stok: [
      {
        element: '[data-tour="inbound-header"]',
        popover: {
          title: '📦 Master Data Barang & Saldo Stok SKU',
          description:
            'Kelola katalog SKU gudang, kategori produk, harga satuan, serta batas minimum stok kritis (Low Stock Alert).',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="inbound-table"]',
        popover: {
          title: '📊 Tabel Inventaris SKU Terintegrasi Ledger',
          description:
            'Angka stok di tabel ini dihitung secara akurat dari agregasi mutasi Buku Besar (Immutable Stock Ledger) dan dilengkapi indikator status Aman / Stok Rendah.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    'rfid-tag': [
      {
        element: '[data-tour="inbound-header"]',
        popover: {
          title: '🏷️ Registrasi & Encoding Chip RFID UHF',
          description:
            'Hubungkan Desktop USB RFID Encoder di meja Inbound untuk menulis kode EPC 96-bit standar Gen2 (920–923 MHz) dan menautkannya ke SKU barang.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="inbound-table"]',
        popover: {
          title: '📡 Pemantauan Siklus Hidup Tag RFID',
          description:
            'Lacak setiap chip RFID berdasarkan kode EPC, tipe tag (Label Biasa, On-Metal, Hard Tag), kekuatan sinyal RSSI terakhir, dan statusnya (ENCODED → IN_STOCK → AUTHORIZED_OUT).',
          side: 'top',
          align: 'center',
        },
      },
    ],

    penyimpanan: [
      {
        element: '[data-tour="inventory-header"]',
        popover: {
          title: '📍 Peta & Kapasitas Zona Rak Gudang',
          description:
            'Modul Orang 2: Pantau tingkat keterisian (okupansi) seluruh zona rak penyimpanan gudang (A1–D2) secara visual.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="inventory-main-section"]',
        popover: {
          title: '📥 Putaway & Transfer Tag Antar-Rak',
          description:
            'Pindahkan barang bertag RFID dari Zona Transit Inbound menuju rak penyimpanan utama. Setiap perpindahan otomatis tercatat di Immutable Stock Ledger.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    'stok-rak': [
      {
        element: '[data-tour="stock-rack-header"]',
        popover: {
          title: '📊 Inventaris Stok per Lokasi Rak',
          description:
            'Pantau distribusi barang berstatus IN_STOCK pada masing-masing rak secara real-time dengan indikator koneksi EMQX MQTT.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="stock-rack-summary"]',
        popover: {
          title: '📦 Ringkasan Unit, SKU, & Rak Terisi',
          description:
            'Menampilkan total kuantitas unit fisik di rak, jumlah variasi SKU yang tersimpan, serta jumlah titik rak aktif.',
          side: 'bottom',
          align: 'center',
        },
      },
      {
        element: '[data-tour="stock-rack-table"]',
        popover: {
          title: '🔎 Filter & Rincian Stok per Rak',
          description:
            'Saring tampilan berdasarkan kode rak tertentu atau cari nama barang/SKU untuk menemukan posisi rak barang dengan cepat.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    picking: [
      {
        element: '[data-tour="inventory-header"]',
        popover: {
          title: '📋 Manajemen Picking & Packing Pesanan',
          description:
            'Kelola antrean pengambilan barang pesanan dari rak (Picking) hingga pengemasan di meja Packing sebelum diterbitkan Gate Pass.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="inventory-main-section"]',
        popover: {
          title: '🛒 Papan Alur Picking → Packing → Siap Kirim',
          description:
            'Validasi kesesuaian tag RFID barang yang diambil dari rak agar tidak terjadi salah kirim barang.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    pengiriman: [
      {
        element: '[data-tour="inventory-header"]',
        popover: {
          title: '🚀 Pengiriman (Outbound) & Penerbitan Gate Pass',
          description:
            'Catat pengiriman ekspedisi (JNE, SiCepat, dll.) dan terbitkan kode Gate Pass resmi agar paket diizinkan melewati gerbang RFID tanpa memicu sirine.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="inventory-main-section"]',
        popover: {
          title: '🎫 Daftar Resi & Status Gate Pass',
          description:
            'Pantau nomor resi, tujuan pengiriman, kode Gate Pass (GP-xxxx-OK), serta status perjalanan paket.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    ledger: [
      {
        element: '[data-tour="inventory-header"]',
        popover: {
          title: '📜 Buku Besar Pergerakan Stok (Immutable Stock Ledger)',
          description:
            'Setiap mutasi masuk, pindah rak, penjualan, dan koreksi opname dicatat secara Append-Only (tidak dapat dihapus/diedit) layaknya mutasi rekening bank.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="inventory-main-section"]',
        popover: {
          title: '🔒 Jejak Audit Transaksi Stok',
          description:
            'Telusuri kode transaksi (TX-xxxx), waktu, jenis mutasi, lokasi asal & tujuan, perubahan kuantitas (+/-), serta nama operator yang bertugas.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    'rfid-opname': [
      {
        element: '[data-tour="opname-gate-header"]',
        popover: {
          title: '📡 Audit Stock Opname Handheld RFID',
          description:
            'Modul Orang 3: Pilih zona rak target dan jalankan pemindaian nirkabel massal menggunakan Handheld Scanner (Chainway C72) untuk menghitung ratusan barang dalam hitungan detik.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="opname-gate-main"]',
        popover: {
          title: '⚖️ Rekonsiliasi Selisih Fisik vs Buku Besar',
          description:
            'Sistem otomatis mendeteksi barang Cocok (Match), Hilang (Missing), atau Salah Rak (Misplaced). Supervisor dapat menekan "Setujui Penyesuaian ke Ledger" untuk membukukan koreksi stok.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    'rfid-gate': [
      {
        element: '[data-tour="opname-gate-header"]',
        popover: {
          title: '🚨 Portal Keamanan Gerbang RFID & Sirine Live',
          description:
            'Uji coba 3 skenario pembacaan antena gerbang keluar: Barang Keluar Resmi (Authorized Out), Barang Tanpa Izin (Alarm Sirine Aktif), serta Filter Cross-Read (-65 dBm).',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="opname-gate-main"]',
        popover: {
          title: '🛡️ Indikator Lampu Strobo & Log Lintasan Antena',
          description:
            'Pantau status visual gawang antena, kekuatan sinyal RSSI, dan riwayat insiden barang yang melintasi pintu keluar gudang secara real-time.',
          side: 'top',
          align: 'center',
        },
      },
    ],

    'gate-security': [
      {
        element: '[data-tour="gate-security-header"]',
        popover: {
          title: '🛡️ Terminal Keamanan Gerbang & Gate Pass (MVP 2)',
          description:
            'Pusat kendali petugas keamanan untuk menerbitkan Gate Pass baru, menyimulasikan alarm pelanggaran (breach), dan memantau statistik izin keluar.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="gate-security-scanner"]',
        popover: {
          title: '🔎 Scanner Verifikasi Cepat Gate Pass',
          description:
            'Masukkan atau pindai kode Gate Pass (contoh: GP-8839-OK) atau nomor resi untuk memverifikasi keabsahan izin keluar dan mengonfirmasi Scan-Out.',
          side: 'bottom',
          align: 'center',
        },
      },
      {
        element: '[data-tour="gate-security-list"]',
        popover: {
          title: '📑 Daftar Dokumen Gate Pass & Log Gerbang',
          description:
            'Kelola seluruh dokumen Gate Pass (ACTIVE, USED, EXPIRED), cetak surat izin keluar, dan pantau log pembacaan antena portal.',
          side: 'top',
          align: 'center',
        },
      },
    ],
  };

  const resolveStep = (selector, popover) =>
    selector && isElementVisible(selector) ? { element: selector, popover } : { popover };

  const activeWorkAreaSelector =
    activeTab === 'dashboard'
      ? '[data-tour="dashboard-header"]'
      : ['penerimaan', 'stok', 'rfid-tag'].includes(activeTab)
      ? '[data-tour="inbound-header"]'
      : ['penyimpanan', 'pengiriman', 'ledger'].includes(activeTab)
      ? '[data-tour="inventory-header"]'
      : '[data-tour="main-content-area"]';

  const endToEndSteps = [
    resolveStep('[data-tour="sidebar-nav"]', {
      title: '🧭 Panduan End-to-End DIGI WMS (Alur Gudang)',
      description:
        'Wizard ini memandu alur penggunaan lengkap dari awal hingga akhir: <b>Master SKU → Penerimaan GRN → Tagging/Box → Putaway Rak → Pengiriman/POS → Gate Security → Opname & Laporan</b>.',
      side: 'right',
      align: 'start',
    }),
    {
      popover: {
        title: '1️⃣ Tahap 1 — Master Barang (Menu: Stok Barang)',
        description:
          'Mulai dari menu <b>Stok Barang</b> untuk mendaftarkan kode SKU, nama produk, kategori, harga satuan, dan batas minimum stok kritis (Low Stock Alert).',
      },
    },
    {
      popover: {
        title: '2️⃣ Tahap 2 — Penerimaan Barang (Menu: Penerimaan / GRN)',
        description:
          'Saat barang datang dari supplier, klik <b>Catat Penerimaan Baru</b>, isi jumlah unit per SKU, lalu lakukan <b>Verifikasi</b> setelah hitung fisik sesuai. Kuota penerimaan akan mengunci batas maksimal tagging RFID.',
      },
    },
    {
      popover: {
        title: '3️⃣ Tahap 3 — Tagging RFID & Master Box',
        description:
          'Buka <b>Tag &amp; Encoding</b> untuk mencetak/menulis EPC 96-bit (mendukung batch cepat hingga <b>500 tag</b> dengan proteksi anti-double tagging), atau buka <b>Master Box</b> untuk kemasan karton (½ Lusin, 1 Lusin, 1 Kodi, 1 Gross).',
      },
    },
    {
      popover: {
        title: '4️⃣ Tahap 4 — Penyimpanan ke Rak (Menu: Penyimpanan Rak)',
        description:
          'Pindahkan Tag RFID maupun Master Box dari Staging ke Rak penyimpanan (satuan atau massal) agar status berubah menjadi <b>IN_STOCK / IN_RACK</b> dan terpantau di menu <b>Stok per Rak</b>.',
      },
    },
    {
      popover: {
        title: '5️⃣ Tahap 5 — Pengeluaran (Picking, Pengiriman & Kasir POS)',
        description:
          'Untuk pengiriman B2B: proses <b>Picking &amp; Packing</b> lalu buat surat jalan di menu <b>Pengiriman</b> (bisa pilih Order Picking maupun <b>Master Box / Stok Rak langsung</b>) untuk menerbitkan Gate Pass otomatis. Untuk penjualan langsung, gunakan <b>Kasir POS</b>.',
      },
    },
    {
      popover: {
        title: '6️⃣ Tahap 6 — Verifikasi Gerbang (Keamanan & Pass)',
        description:
          'Petugas Security memverifikasi nomor Gate Pass berstatus <b>AUTHORIZED_OUT</b> di menu <b>Keamanan &amp; Pass</b> sebelum barang melewati antena <b>Gate &amp; Alarm Live</b> agar tidak memicu alarm.',
      },
    },
    {
      popover: {
        title: '7️⃣ Tahap 7 — Opname, Aset, Ledger & Laporan Keuangan',
        description:
          'Pantau mutasi stok di <b>Ledger Pergerakan</b>, lakukan audit stok via <b>Opname Handheld</b>, kelola penyusutan di <b>Manajemen Aset</b>, cek jurnal seimbang di <b>Laporan &amp; Akuntansi</b>, serta atur hak akses &amp; log login di <b>Manajemen User</b>.',
      },
    },
    resolveStep(activeWorkAreaSelector, {
      title: '🖥️ Area Kerja Halaman Aktif',
      description:
        'Anda sedang berada di area kerja modul aktif. Gunakan tombol aksi, pencarian, dan filter tabel di area ini untuk mulai bekerja sesuai tahap di atas.',
      side: 'bottom',
      align: 'center',
    }),
    resolveStep('[data-tour="guidebook-trigger"]', {
      title: '📘 Selesai — Buka Ulang Wizard Kapan Saja',
      description:
        'Klik tombol <b>Panduan</b> ini kapan saja jika membutuhkan panduan alur kerja End-to-End DIGI WMS.',
      side: 'bottom',
      align: 'end',
    }),
  ];

  // Tambahkan ringkasan kontekstual halaman jika sedang di halaman spesifik (selain dashboard)
  const extraContext = activeTab !== 'dashboard' ? (tabSpecificStepsMap[activeTab] || []).slice(0, 1) : [];
  const visibleExtra = extraContext.filter((s) => (s.element ? isElementVisible(s.element) : true));

  return [...endToEndSteps.slice(0, 8), ...visibleExtra, ...endToEndSteps.slice(8)];
}

/**
 * Memulai Interactive Guidebook / Product Tour menggunakan Driver.js
 * @param {string} activeTab - ID tab/halaman yang sedang aktif
 * @param {() => void} [onComplete] - Callback saat tur selesai atau ditutup
 */
export function startInteractiveGuidebook(activeTab = 'dashboard', onComplete) {
  // Pastikan instance sebelumnya di-destroy terlebih dahulu
  if (activeDriverInstance) {
    try {
      activeDriverInstance.destroy();
    } catch {
      // Ignore destroy error
    }
    activeDriverInstance = null;
  }

  const steps = getContextualStepsForTab(activeTab);

  activeDriverInstance = driver({
    popoverClass: 'app-guidebook-popover',
    showProgress: true,
    animate: true,
    smoothScroll: true,
    allowClose: true,
    allowKeyboardControl: true,
    skipMissingElement: true,
    stagePadding: 8,
    stageRadius: 14,
    overlayColor: 'rgba(15, 23, 42, 0.65)',
    nextBtnText: 'Lanjut →',
    prevBtnText: '← Kembali',
    doneBtnText: 'Selesai ✓',
    progressText: 'Langkah {{current}} / {{total}}',
    steps,
    onDestroyed: () => {
      markGuidebookAsSeen();
      if (typeof onComplete === 'function') {
        onComplete();
      }
      activeDriverInstance = null;
    },
  });

  activeDriverInstance.drive();
  return activeDriverInstance;
}

// ============================================================================
// POPUP WIZARD PANDUAN END-TO-END LINTAS HALAMAN (AUTO-NAVIGATE ANTAR MENU)
// ============================================================================

export const WORKFLOW_TOURS = [
  {
    id: 'inbound-to-rack',
    shortTitle: 'Barang Masuk → Rak',
    title: 'Alur 1: Barang Masuk Satuan → Tagging RFID → Rak',
    badge: 'Inbound Satuan',
    routeSummary: 'Stok Barang → Penerimaan → Tag & Encoding → Penyimpanan Rak → Stok per Rak',
    steps: [
      {
        tab: 'stok',
        pageLabel: 'Stok Barang',
        selector: '[data-tour="inbound-header"]',
        title: '1. Siapkan Master SKU Barang',
        description:
          'Mulai dari menu <b>Stok Barang</b>. Pastikan SKU, nama produk, kategori, harga satuan, dan batas stok minimum sudah terdaftar (klik <b>Tambah SKU Barang</b> bila barang baru).',
        side: 'bottom',
        align: 'start',
      },
      {
        tab: 'penerimaan',
        pageLabel: 'Penerimaan (GRN)',
        selector: '[data-tour="inbound-header"]',
        title: '2. Catat Dokumen Penerimaan (GRN)',
        description:
          'Klik <b>Catat Penerimaan Baru</b>, isi nomor PO & supplier (mendukung rekomendasi supplier), lalu masukkan jumlah barang per SKU dalam mode <b>Satuan (Pcs)</b> atau <b>Box / Karton</b>.',
        side: 'bottom',
        align: 'start',
      },
      {
        tab: 'penerimaan',
        pageLabel: 'Penerimaan (GRN)',
        selector: '[data-tour="inbound-table"]',
        title: '3. Verifikasi Hitung Fisik GRN',
        description:
          'Klik <b>Verifikasi</b> pada baris GRN yang masih menunggu agar status berubah menjadi <b>SELESAI</b>. Kuota penerimaan akan otomatis terbuka untuk Tagging RFID maupun Master Box.',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'rfid-tag',
        pageLabel: 'Tag & Encoding',
        selector: '[data-tour="inbound-header"]',
        title: '4. Registrasi & Encode Tag RFID',
        description:
          'Klik <b>Registrasi Tag Simulasi</b>, pilih dokumen GRN terverifikasi & baris SKU-nya, lalu encode 1 tag atau batch hingga <b>500 EPC</b> (terproteksi terhadap sisa kuota GRN).',
        side: 'bottom',
        align: 'start',
      },
      {
        tab: 'penyimpanan',
        pageLabel: 'Penyimpanan Rak',
        selector: '[data-tour="inventory-main-section"]',
        title: '5. Putaway Tag ke Rak Penyimpanan',
        description:
          'Pilih tag berstatus <b>ENCODED</b> (satuan atau massal), lalu pindahkan ke rak tujuan (terproteksi kapasitas maksimal rak + opsi <b>Expand Rak</b>) hingga status menjadi <b>IN_STOCK</b>.',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'stok-rak',
        pageLabel: 'Stok per Rak',
        selector: '[data-tour="stock-rack-header"]',
        title: '6. Selesai — Pantau Stok Fisik per Rak',
        description:
          'Stok resmi siap jual/kirim kini terpantau real-time di <b>Stok per Rak</b> lengkap dengan rincian per rak dan SKU.',
        side: 'bottom',
        align: 'start',
      },
    ],
  },
  {
    id: 'masterbox-to-rack',
    shortTitle: 'Master Box → Rak',
    title: 'Alur 2: Barang Masuk Karton (Master Box) → Rak → Break-Pack',
    badge: 'Kemasan Bertingkat',
    routeSummary: 'Penerimaan → Master Box → Penyimpanan Rak → Master Box (Break-Pack)',
    steps: [
      {
        tab: 'penerimaan',
        pageLabel: 'Penerimaan (GRN)',
        selector: '[data-tour="inbound-header"]',
        title: '1. Catat & Verifikasi GRN (Mode Box / Karton)',
        description:
          'Pada form GRN, pilih toggle <b>Box / Karton</b> di rincian SKU untuk menghitung total Pcs otomatis (<code>Jumlah Box × Isi/Box</code>), lalu verifikasi GRN hingga <b>SELESAI</b>.',
        side: 'bottom',
        align: 'start',
      },
      {
        tab: 'master-box',
        pageLabel: 'Master Box (Karton)',
        selector: '[data-tour="main-content-area"]',
        title: '2. Daftarkan Master Carton / Inner Box dari GRN',
        description:
          'Klik <b>Terima Box / Karton</b>, pilih sumber <b>Dari Penerimaan (GRN)</b>, lalu pilih GRN & SKU-nya. Cukup 1 Master EPC untuk mewakili ratusan pcs di dalam kardus (kuota GRN otomatis terpotong).',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'penyimpanan',
        pageLabel: 'Penyimpanan Rak',
        selector: '[data-tour="inventory-main-section"]',
        title: '3. Putaway Master Box ke Rak',
        description:
          'Pindahkan Box berstatus <b>SEALED</b> ke rak penyimpanan (atau langsung via tombol Putaway di Master Box) hingga berstatus <b>IN_RACK</b>. Kapasitas rak otomatis memperhitungkan total unit dalam box.',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'master-box',
        pageLabel: 'Master Box (Karton)',
        selector: '[data-tour="main-content-area"]',
        title: '4. Break-Pack Bertahap (Opsional)',
        description:
          'Kapan saja butuh isi eceran, klik <b>Pecah</b> untuk memecah <b>Master Carton → Inner Box → Tag Satuan</b>. Link GRN otomatis diwariskan agar kuota GRN tetap konsisten tanpa double-count.',
        side: 'top',
        align: 'center',
      },
    ],
  },
  {
    id: 'outbound-b2b',
    shortTitle: 'Picking → Gate Pass',
    title: 'Alur 3: Picking → Packing → Pengiriman & Gerbang Keluar',
    badge: 'Outbound B2B',
    routeSummary: 'Picking & Packing → Pengiriman → Keamanan & Pass → Gate & Alarm Live',
    steps: [
      {
        tab: 'picking',
        pageLabel: 'Picking & Packing',
        selector: '[data-tour="main-content-area"]',
        title: '1. Buat Order Picking & Selesaikan Packing',
        description:
          'Buat order pesanan, scan EPC barang yang diambil dari rak (bisa juga pecah Box langsung jika stok di rak masih berupa karton), lalu selesaikan 5 checklist Packing hingga berstatus <b>AUTHORIZED_OUT</b>.',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'pengiriman',
        pageLabel: 'Pengiriman',
        selector: '[data-tour="inventory-main-section"]',
        title: '2. Buat Surat Jalan & Terbitkan Gate Pass',
        description:
          'Pilih order Picking (atau kirim langsung <b>Master Box / Stok Rak</b>), isi kurir & tujuan, lalu konfirmasi pengiriman. Sistem otomatis menerbitkan kode <b>Gate Pass ACTIVE</b>.',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'gate-security',
        pageLabel: 'Keamanan & Pass',
        selector: '[data-tour="gate-security-scanner"]',
        title: '3. Verifikasi Gate Pass oleh Petugas Keamanan',
        description:
          'Security memindai nomor resi / kode Gate Pass pada scanner atau klik tombol <b>Verifikasi</b> di daftar Gate Pass aktif untuk mengonfirmasi izin keluar resmi.',
        side: 'bottom',
        align: 'center',
      },
      {
        tab: 'rfid-gate',
        pageLabel: 'Gate & Alarm Live',
        selector: '[data-tour="opname-gate-header"]',
        title: '4. Pantau Lintasan Antena Gerbang',
        description:
          'Saat barang berstatus <b>AUTHORIZED_OUT</b> melintasi portal RFID, lampu indikator menyala hijau aman (<b>EXITED</b>) tanpa memicu sirine alarm.',
        side: 'bottom',
        align: 'start',
      },
    ],
  },
  {
    id: 'pos-to-gate',
    shortTitle: 'Kasir POS → Gerbang',
    title: 'Alur 4: Penjualan Kasir POS → Invoice Lengkap → Gerbang',
    badge: 'Retail / POS',
    routeSummary: 'Kasir POS → Keamanan & Pass → Gate & Alarm Live',
    steps: [
      {
        tab: 'pos',
        pageLabel: 'Kasir POS',
        selector: '[data-tour="main-content-area"]',
        title: '1. Scan Barang & Checkout Kasir POS',
        description:
          'Scan Tag satuan (<code>IN_STOCK</code>) maupun Master/Inner Box (<code>IN_RACK</code>), pilih pembayaran (CASH/QRIS) & jalur keluar. Invoice otomatis menampilkan detail isi Box & harga per Pcs.',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'gate-security',
        pageLabel: 'Keamanan & Pass',
        selector: '[data-tour="gate-security-scanner"]',
        title: '2. Verifikasi Gate Pass Struk POS',
        description:
          'Transaksi POS dengan jalur <b>Ambil Langsung</b> otomatis muncul di daftar Gate Pass aktif pos keamanan untuk diverifikasi sebelum pelanggan keluar.',
        side: 'bottom',
        align: 'center',
      },
      {
        tab: 'rfid-gate',
        pageLabel: 'Gate & Alarm Live',
        selector: '[data-tour="opname-gate-header"]',
        title: '3. Pelanggan Melewati Portal Gerbang',
        description:
          'Barang yang sudah lunas melewati portal gerbang dengan aman (status berubah ke <b>EXITED</b>).',
        side: 'bottom',
        align: 'start',
      },
    ],
  },
  {
    id: 'pos-return',
    shortTitle: 'Retur POS → Rak',
    title: 'Alur 5: Pengembalian Barang Pelanggan (Retur POS)',
    badge: 'Purnajual',
    routeSummary: 'Retur POS → Penyimpanan Rak → Ledger Pergerakan',
    steps: [
      {
        tab: 'retur',
        pageLabel: 'Retur POS',
        selector: '[data-tour="main-content-area"]',
        title: '1. Cari Struk & Pilih Item Retur',
        description:
          'Masukkan nomor invoice / scan EPC retur, centang item atau Box yang dikembalikan pelanggan, lalu konfirmasi proses retur.',
        side: 'top',
        align: 'center',
      },
      {
        tab: 'penyimpanan',
        pageLabel: 'Penyimpanan Rak',
        selector: '[data-tour="inventory-header"]',
        title: '2. Kembalikan Fisik Barang ke Rak',
        description:
          'Setelah status kembali menjadi <b>IN_STOCK</b> / <b>IN_RACK</b>, pastikan posisi barang sesuai rak penyimpanannya di halaman ini.',
        side: 'bottom',
        align: 'start',
      },
      {
        tab: 'ledger',
        pageLabel: 'Ledger Pergerakan',
        selector: '[data-tour="inventory-header"]',
        title: '3. Cek Catatan Mutasi di Stock Ledger',
        description:
          'Seluruh transaksi retur (<code>RETURN_RESTOCK</code>) tercatat permanen di Buku Besar Pergerakan untuk keperluan audit.',
        side: 'bottom',
        align: 'start',
      },
    ],
  },
  {
    id: 'opname-security',
    shortTitle: 'Opname & Security',
    title: 'Alur 6: Audit Stock Opname Handheld & Penanganan Alarm',
    badge: 'Audit & Security',
    routeSummary: 'Opname Handheld → Gate & Alarm Live → Keamanan & Pass',
    steps: [
      {
        tab: 'rfid-opname',
        pageLabel: 'Opname Handheld',
        selector: '[data-tour="opname-gate-header"]',
        title: '1. Scan Zona Rak dengan Handheld RFID',
        description:
          'Pilih zona rak, mulai sesi Opname, lalu pindai Tag & Box di zona tersebut. Sistem otomatis mendeteksi status <b>MATCH</b>, <b>MISSING</b>, dan <b>MISPLACED</b> sebelum Approval Supervisor.',
        side: 'bottom',
        align: 'start',
      },
      {
        tab: 'rfid-gate',
        pageLabel: 'Gate & Alarm Live',
        selector: '[data-tour="opname-gate-header"]',
        title: '2. Deteksi Alarm Gerbang Tanpa Izin',
        description:
          'Jika ada barang berstatus <code>IN_STOCK</code> / <code>IN_RACK</code> melintasi pintu keluar tanpa Gate Pass resmi, portal langsung memicu insiden alarm <b>CRITICAL</b>.',
        side: 'bottom',
        align: 'start',
      },
      {
        tab: 'gate-security',
        pageLabel: 'Keamanan & Pass',
        selector: '[data-tour="gate-security-list"]',
        title: '3. Investigasi & Resolve Insiden Keamanan',
        description:
          'Petugas security memeriksa barang pada log insiden lalu menandai alarm sebagai <b>RESOLVED</b> beserta catatannya.',
        side: 'top',
        align: 'center',
      },
    ],
  },
];

let activeWorkflowRunId = 0;

export function stopActiveGuidebook() {
  activeWorkflowRunId += 1;
  if (activeDriverInstance) {
    try {
      activeDriverInstance.destroy();
    } catch {
      // Ignore destroy error
    }
    activeDriverInstance = null;
  }
}

function waitForVisibleSelector(selector, runId, timeoutMs = 1800) {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      if (runId !== activeWorkflowRunId) {
        resolve(null);
        return;
      }
      if (selector && isElementVisible(selector)) {
        resolve(selector);
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        if (isElementVisible('[data-tour="main-content-area"]')) {
          resolve('[data-tour="main-content-area"]');
        } else {
          resolve(null);
        }
        return;
      }
      setTimeout(check, 60);
    };
    setTimeout(check, 60);
  });
}

/**
 * Menjalankan Popup Wizard End-to-End Lintas Halaman yang otomatis berpindah tab saat user klik Lanjut / Kembali.
 */
export function startWorkflowTour(workflowId, { switchTab, onComplete } = {}) {
  const workflow = WORKFLOW_TOURS.find((w) => w.id === workflowId) || WORKFLOW_TOURS[0];
  if (!workflow || !workflow.steps?.length) return null;

  stopActiveGuidebook();
  const runId = activeWorkflowRunId;

  const sidebarVisible = isElementVisible('[data-tour="sidebar-nav"]');
  const expandedSteps = [];
  let prevTab = null;

  for (const step of workflow.steps) {
    if (sidebarVisible && step.tab !== prevTab) {
      expandedSteps.push({
        tab: prevTab,
        selector: `[data-tour="sidebar-item-${step.tab}"]`,
        pageLabel: 'Menu Sidebar',
        title: `Buka Menu ${step.pageLabel}`,
        description: `Klik menu <b>${step.pageLabel}</b> di sidebar sebelah kiri untuk berpindah halaman ke tahap: <i>${step.title}</i>.`,
        side: 'right',
        align: 'center',
        isSidebarStep: true,
      });
    }
    expandedSteps.push(step);
    prevTab = step.tab;
  }

  const total = expandedSteps.length;

  const showStep = async (index) => {
    if (runId !== activeWorkflowRunId) return;
    const step = expandedSteps[index];
    if (!step) return;

    if (step.tab && typeof switchTab === 'function') {
      switchTab(step.tab);
    }

    if (step.isSidebarStep && step.selector) {
      const targetEl = document.querySelector(step.selector);
      targetEl?.scrollIntoView({ block: 'center', behavior: 'instant' });
    }

    const resolvedSelector = await waitForVisibleSelector(step.selector, runId, 1800);
    if (runId !== activeWorkflowRunId) return;

    if (activeDriverInstance) {
      try {
        activeDriverInstance.destroy();
      } catch {
        // ignore
      }
      activeDriverInstance = null;
    }

    const isFirst = index === 0;
    const isLast = index === total - 1;

    const stepDef = resolvedSelector
      ? {
          element: resolvedSelector,
          popover: {
            title: `[${step.pageLabel}] ${step.title}`,
            description: step.description,
            side: step.side || 'bottom',
            align: step.align || 'start',
          },
        }
      : {
          popover: {
            title: `[${step.pageLabel}] ${step.title}`,
            description: step.description,
          },
        };

    const advance = () => {
      if (runId !== activeWorkflowRunId) return;
      if (!isLast) {
        showStep(index + 1);
      } else {
        stopActiveGuidebook();
        markGuidebookAsSeen();
        if (typeof onComplete === 'function') onComplete();
      }
    };

    const goBack = () => {
      if (runId !== activeWorkflowRunId) return;
      if (!isFirst) {
        showStep(index - 1);
      }
    };

    activeDriverInstance = driver({
      popoverClass: 'app-guidebook-popover',
      showProgress: true,
      animate: true,
      smoothScroll: true,
      allowClose: true,
      allowKeyboardControl: true,
      skipMissingElement: true,
      stagePadding: 8,
      stageRadius: 14,
      overlayColor: 'rgba(15, 23, 42, 0.65)',
      showButtons: isFirst ? ['next', 'close'] : ['previous', 'next', 'close'],
      disableButtons: [],
      nextBtnText: isLast ? 'Selesai ✓' : 'Lanjut →',
      doneBtnText: isLast ? 'Selesai ✓' : 'Lanjut →',
      prevBtnText: '← Kembali',
      progressText: `Langkah ${index + 1} / ${total}`,
      steps: [stepDef],
      onPopoverRender: (popover) => {
        if (!isFirst && popover?.previousButton) {
          popover.previousButton.disabled = false;
          popover.previousButton.classList.remove('driver-popover-btn-disabled');
        }
      },
      onNextClick: advance,
      onDoneClick: advance,
      onPrevClick: goBack,
      onCloseClick: () => {
        stopActiveGuidebook();
      },
      onDestroyed: (_el, _step, opts) => {
        if (opts?.reason === 'escape' || opts?.reason === 'overlay' || opts?.reason === 'close') {
          activeWorkflowRunId += 1;
          activeDriverInstance = null;
        }
      },
    });

    activeDriverInstance.drive();
  };

  showStep(0);
  return workflow;
}
