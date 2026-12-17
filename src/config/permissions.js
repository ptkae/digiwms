export const PERMISSION_ITEMS = [
  {
    key: 'gudang',
    label: 'Operasional Gudang',
    desc: 'Stok Barang, Penerimaan, Tagging, Master Box, Rak, Picking, Pengiriman, Ledger & Opname',
  },
  {
    key: 'pos',
    label: 'Kasir POS & Retur',
    desc: 'Transaksi penjualan kasir & retur barang',
  },
  {
    key: 'gate',
    label: 'Keamanan Gate & Pass',
    desc: 'Monitoring gerbang RFID Live & terminal Gate Pass',
  },
  {
    key: 'aset',
    label: 'Manajemen Aset',
    desc: 'Inventaris aset perusahaan, peminjaman & maintenance',
  },
  {
    key: 'laporan',
    label: 'Laporan & Akuntansi',
    desc: 'Laporan analitik stok, penjualan POS, valuasi & jurnal akuntansi',
  },
  {
    key: 'adminUser',
    label: 'Manajemen User & Pengaturan',
    desc: 'Kelola akun personel, hak akses & pengaturan sistem',
  },
];

export const PERMISSION_LEVEL_OPTIONS = [
  { value: 'none', label: 'Tutup' },
  { value: 'view', label: 'View' },
  { value: 'full', label: 'Penuh' },
];

export function normalizeLevel(val, fallback = 'none') {
  if (val === undefined || val === null) return fallback;
  if (val === true) return 'full';
  if (val === false) return 'none';
  const s = String(val).trim().toLowerCase();
  if (s === 'full' || s === 'view' || s === 'none') return s;
  return fallback;
}

export function getDefaultRolePermissions(role) {
  const r = String(role || '').toUpperCase();
  if (r.includes('ADMIN') || r.includes('SUPERVISOR')) {
    return { gudang: 'full', pos: 'full', gate: 'full', aset: 'full', laporan: 'full', adminUser: 'full' };
  }
  if (r === 'SECURITY') {
    return { gudang: 'view', pos: 'none', gate: 'full', aset: 'none', laporan: 'none', adminUser: 'none' };
  }
  if (r === 'KASIR_POS' || r === 'CASHIER') {
    return { gudang: 'view', pos: 'full', gate: 'view', aset: 'none', laporan: 'none', adminUser: 'none' };
  }
  if (r === 'OPERATOR') {
    return { gudang: 'full', pos: 'none', gate: 'view', aset: 'view', laporan: 'none', adminUser: 'none' };
  }
  return { gudang: 'full', pos: 'full', gate: 'full', aset: 'full', laporan: 'view', adminUser: 'none' };
}

export function getEffectivePermissions(user) {
  const roleUpper = String(user?.role || '').toUpperCase();
  const defaults = getDefaultRolePermissions(roleUpper);
  if (roleUpper === 'ADMIN') {
    return { gudang: 'full', pos: 'full', gate: 'full', aset: 'full', laporan: 'full', adminUser: 'full' };
  }
  const custom = user?.custom_permissions;
  if (custom && typeof custom === 'object') {
    const legacy = custom.laporanAset;
    return {
      gudang: normalizeLevel(custom.gudang, defaults.gudang),
      pos: normalizeLevel(custom.pos, defaults.pos),
      gate: normalizeLevel(custom.gate, defaults.gate),
      aset: normalizeLevel(custom.aset !== undefined ? custom.aset : legacy, defaults.aset),
      laporan: normalizeLevel(custom.laporan !== undefined ? custom.laporan : legacy, defaults.laporan),
      adminUser: normalizeLevel(custom.adminUser, defaults.adminUser),
    };
  }
  return defaults;
}

export function getTabAccess(tabId, perms) {
  const p = perms || getDefaultRolePermissions('');
  if (
    [
      'stok',
      'penerimaan',
      'rfid-tag',
      'master-box',
      'penyimpanan',
      'stok-rak',
      'picking',
      'pengiriman',
      'ledger',
      'rfid-opname',
    ].includes(tabId)
  ) {
    return normalizeLevel(p.gudang, 'none');
  }
  if (['pos', 'retur'].includes(tabId)) {
    return normalizeLevel(p.pos, 'none');
  }
  if (['gate-security', 'gate-pass', 'rfid-gate'].includes(tabId)) {
    return normalizeLevel(p.gate, 'none');
  }
  if (tabId === 'aset') {
    return normalizeLevel(p.aset, 'none');
  }
  if (tabId === 'laporan') {
    return normalizeLevel(p.laporan, 'none');
  }
  if (['users', 'pengaturan'].includes(tabId)) {
    return normalizeLevel(p.adminUser, 'none');
  }
  return 'full';
}

export function hasCustomPermissions(user) {
  return Boolean(
    user?.custom_permissions &&
      typeof user.custom_permissions === 'object' &&
      Object.keys(user.custom_permissions).length > 0
  );
}
