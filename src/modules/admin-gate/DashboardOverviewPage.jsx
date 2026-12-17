import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  ScanLine,
  Package,
  Truck,
  Tag,
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  ArrowUpRight,
  Plus,
  TrendingUp,
  CheckCircle2,
  Clock,
  BarChart3,
  Printer,
  X,
  Eye,
  Database,
  Upload,
  RotateCcw,
  AlertTriangle,
  Shield,
  Loader2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { API_BASE_URL } from '../../config/api';
import {
  PERMISSION_ITEMS,
  PERMISSION_LEVEL_OPTIONS,
  getDefaultRolePermissions,
  getEffectivePermissions,
  hasCustomPermissions,
  normalizeLevel,
} from '../../config/permissions';

const ACTION_LABELS = {
  USER_LOGIN: 'Masuk Sistem',
  USER_LOGOUT: 'Keluar Sistem',
  CREATE_USER: 'Tambah Pengguna',
  UPDATE_USER: 'Ubah Pengguna',
  DELETE_USER: 'Hapus Pengguna',
  UPDATE_SETTINGS: 'Ubah Pengaturan',
  CREATE_PRODUCT: 'Tambah Produk',
  UPDATE_PRODUCT: 'Ubah Produk',
  DELETE_PRODUCT: 'Hapus Produk',
  CREATE_GRN: 'Catat Penerimaan',
  UPDATE_GRN: 'Ubah Penerimaan',
  VERIFY_GRN: 'Verifikasi Penerimaan',
  CANCEL_GRN: 'Batal Penerimaan',
  ENCODE_RFID_TAG: 'Daftar Tag RFID',
  UPDATE_RFID_TAG: 'Ubah Tag RFID',
  DEACTIVATE_RFID_TAG: 'Tag RFID Rusak',
  REPLACE_RFID_TAG: 'Ganti Tag RFID',
  RECEIVE_BOX: 'Terima Box',
  PUTAWAY_BOX: 'Simpan Box ke Rak',
  BREAK_PACK_BOX: 'Pecah Kemasan Box',
  PUTAWAY_RACK: 'Simpan ke Rak',
  CREATE_SHIPMENT: 'Buat Pengiriman',
  AUTHORIZE_OUTBOUND: 'Izin Keluar Barang',
  OUTBOUND_HANDOFF: 'Serah Terima Keluar',
  CREATE_PICKING_ORDER: 'Buat Order Picking',
  PICKING_SCAN: 'Scan Ambil Barang',
  UPDATE_PACKING: 'Selesai Packing',
  POS_CHECKOUT: 'Transaksi Kasir',
  POS_RETURN: 'Retur Barang',
  START_OPNAME: 'Mulai Stock Opname',
  SUBMIT_OPNAME_SCAN: 'Kirim Scan Opname',
  APPROVE_OPNAME: 'Setujui Opname',
  GENERATE_GATE_PASS: 'Buat Gate Pass',
  GATE_SCAN_OUT: 'Keluar Gerbang',
  CANCEL_GATE_PASS: 'Batal Gate Pass',
  SIMULATE_GATE_ALARM: 'Simulasi Alarm',
  TOGGLE_USER_STATUS: 'Ubah Status Akun',
  SYSTEM_BACKUP: 'Backup Database',
  SYSTEM_RESTORE: 'Restore Database',
  SYSTEM_RESET: 'Reset Data Sistem',
};

const getFriendlyActionLabel = (log) => {
  if (log?.action_label) return log.action_label;
  const key = String(log?.action || '').toUpperCase();
  return (
    ACTION_LABELS[key] ||
    key
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase()) ||
    'Aktivitas'
  );
};

const getFriendlyLogDetails = (log) => {
  const raw = String(log?.details || '').trim();
  if (!raw || raw.startsWith('{') || raw.startsWith('[')) {
    return `${getFriendlyActionLabel(log)} oleh ${log?.actor_username || 'Pengguna'}`;
  }
  return raw;
};

const renderPermissionCell = (level, label) => {
  const norm = normalizeLevel(level, 'none');
  const titleText =
    norm === 'full'
      ? `${label}: Akses Penuh`
      : norm === 'view'
      ? `${label}: Hanya Lihat (View)`
      : `${label}: Tutup (Tidak Bisa Akses)`;
  return (
    <div className="flex justify-center" title={titleText}>
      {norm === 'full' ? (
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <Check className="h-3.5 w-3.5" />
        </span>
      ) : norm === 'view' ? (
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400">
          <Eye className="h-3.5 w-3.5" />
        </span>
      ) : (
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-muted text-muted-foreground/60">
          <X className="h-3 w-3" />
        </span>
      )}
    </div>
  );
};

function ModulePermissionEditor({ formState, setFormState, isAdmin }) {
  const effectiveMap = {
    ...getDefaultRolePermissions(formState.role),
    ...(formState.custom_permissions && typeof formState.custom_permissions === 'object'
      ? formState.custom_permissions
      : {}),
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Shield className="h-3.5 w-3.5 text-slate-600" />
          <span className="text-xs font-semibold text-slate-700 uppercase">
            Hak Akses Modul (Per User)
          </span>
          {formState.custom_permissions && (
            <Badge
              variant="outline"
              className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700"
            >
              Mode Custom
            </Badge>
          )}
        </div>
        {isAdmin && formState.custom_permissions && (
          <button
            type="button"
            onClick={() => setFormState({ ...formState, custom_permissions: null })}
            className="text-[11px] font-medium text-blue-600 hover:underline"
          >
            Reset ke Default Role
          </button>
        )}
      </div>

      {!isAdmin ? (
        <p className="text-[11px] text-slate-500">
          Hanya role <b>ADMIN</b> yang dapat meng-custom hak akses per modul di luar template role.
        </p>
      ) : String(formState.role || '').toUpperCase() === 'ADMIN' ? (
        <p className="text-[11px] text-emerald-700">
          Role ADMIN selalu memiliki akses penuh ke seluruh modul sistem.
        </p>
      ) : (
        <>
          <p className="text-[10px] text-slate-500">
            <b>Tutup</b> = halaman disembunyikan &amp; diblokir · <b>View</b> = hanya lihat · <b>Penuh</b> = baca &amp; ubah
          </p>
          <div className="space-y-2">
            {PERMISSION_ITEMS.map((item) => {
              const currentLevel = normalizeLevel(effectiveMap[item.key], 'none');
              return (
                <div
                  key={item.key}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2 border border-slate-200/80"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800">{item.label}</p>
                    <p className="text-[11px] text-slate-500 leading-snug">{item.desc}</p>
                  </div>
                  <div className="inline-flex shrink-0 rounded-md border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
                    {PERMISSION_LEVEL_OPTIONS.map((opt) => {
                      const active = currentLevel === opt.value;
                      const activeClass =
                        opt.value === 'full'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : opt.value === 'view'
                          ? 'bg-sky-600 text-white shadow-sm'
                          : 'bg-slate-700 text-white shadow-sm';
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            const nextPerms = {
                              ...getDefaultRolePermissions(formState.role),
                              ...(formState.custom_permissions &&
                              typeof formState.custom_permissions === 'object'
                                ? formState.custom_permissions
                                : {}),
                              [item.key]: opt.value,
                            };
                            setFormState({
                              ...formState,
                              custom_permissions: nextPerms,
                            });
                          }}
                          className={`px-2 py-1 rounded transition-colors ${
                            active
                              ? activeClass
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DataTable } from '@/components/ui/data-table';

const EXTRA_KEY_LABELS = {
  warehouse_name: 'Nama Gudang',
  rfid_frequency: 'Frekuensi RFID',
  rfid_gate_power_dbm: 'Daya Gate (dBm)',
  anti_collision_mode: 'Mode Anti-Collision',
  alarm_siren_enabled: 'Sirine Alarm',
  reason: 'Alasan',
  units: 'Jumlah Unit',
  location_code: 'Kode Rak',
  epc: 'Kode EPC',
  invoice_no: 'Nomor Struk',
  customer_name: 'Pelanggan',
};

function AuditLogDetailDialog({ log, onClose }) {
  if (!log) return null;
  const extraEntries = log?.extra_info
    ? Object.entries(log.extra_info).filter(([, v]) => v !== '' && v !== null && v !== undefined)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <Card
        className="w-full max-w-lg shadow-xl border bg-background"
        onClick={(e) => e.stopPropagation()}
      >
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Badge variant="outline">{getFriendlyActionLabel(log)}</Badge>
                {log?.actor_role && (
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {log.actor_role}
                  </Badge>
                )}
              </div>
              <CardTitle className="text-lg">Detail Aktivitas Sistem</CardTitle>
              <CardDescription>{getFriendlyLogDetails(log)}</CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 text-muted-foreground"
              onClick={onClose}
            >
              ✕
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border bg-muted/30 p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Dilakukan Oleh
              </p>
              <p className="mt-0.5 font-medium text-foreground">
                {log.actor_username || '-'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Waktu Kejadian
              </p>
              <p className="mt-0.5 font-mono text-xs text-foreground">
                {log.created_at
                  ? new Date(log.created_at).toLocaleString('id-ID', {
                      dateStyle: 'medium',
                      timeStyle: 'medium',
                    })
                  : '-'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Kode Aksi
              </p>
              <p className="mt-0.5 font-mono text-xs text-foreground">
                {log.action || '-'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                ID Catatan
              </p>
              <p className="mt-0.5 font-mono text-xs text-foreground">
                #{log.id ?? '-'}
              </p>
            </div>
          </div>

          {(log.method || log.path) && (
            <div className="rounded-xl border p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                Jalur API
              </p>
              <p className="font-mono text-xs text-foreground break-all">
                {[log.method, log.path].filter(Boolean).join(' ')}
              </p>
            </div>
          )}

          {extraEntries.length > 0 && (
            <div className="rounded-xl border p-3.5 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Rincian Tambahan
              </p>
              <div className="divide-y divide-border text-xs">
                {extraEntries.map(([key, value]) => (
                  <div key={key} className="flex items-start justify-between gap-4 py-1.5">
                    <span className="text-muted-foreground">
                      {EXTRA_KEY_LABELS[key] ||
                        key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                    </span>
                    <span className="font-medium text-foreground text-right break-all">
                      {String(value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Tutup
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function DashboardOverviewPage({
  activeMenu = 'dashboard',
  switchTab,
  openAddProductModal,
  lastEvent,
  mqttConnected,
  currentUser,
  showNotification,
  simulationMode = true,
}) {
  const [summary, setSummary] = useState(null);
  const [products, setProducts] = useState([]);
  const [chartPeriod, setChartPeriod] = useState('7d');
  const [loading, setLoading] = useState(true);

  // State Manajemen User (RBAC) & Audit Logs
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditRoleFilter, setAuditRoleFilter] = useState('ALL');
  const [selectedLog, setSelectedLog] = useState(null);

  // Modal Tambah User Baru
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    password: '123456',
    full_name: '',
    role: 'WAREHOUSE_STAFF',
    custom_permissions: null,
  });
  const [savingUser, setSavingUser] = useState(false);

  // Modal Edit User / Reset Password
  const [editingUser, setEditingUser] = useState(null);
  const [editUserForm, setEditUserForm] = useState({
    full_name: '',
    role: 'WAREHOUSE_STAFF',
    password: '',
    custom_permissions: null,
  });

  // State Pengaturan Gudang & RFID
  const [settings, setSettings] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // State Backup, Restore & Reset Database (Admin-Only)
  const [backingUpDb, setBackingUpDb] = useState(false);
  const [restorePreview, setRestorePreview] = useState(null);
  const [restoreFileName, setRestoreFileName] = useState('');
  const [restoringDb, setRestoringDb] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState(0);
  const [restoreStage, setRestoreStage] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [resetMode, setResetMode] = useState('transactions');
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resettingDb, setResettingDb] = useState(false);
  const [resetError, setResetError] = useState('');

  // State Test Publish MQTT
  const [testTopic, setTestTopic] = useState('digiwms/rfid/gate-alarm');
  const [testEpc, setTestEpc] = useState('E280689400005001A1B2C399');

  // Cek apakah user aktif memiliki hak akses Admin / Supervisor (RBAC Guard)
  const roleUpper = String(currentUser?.role || '').toUpperCase();
  const isAdmin = roleUpper === 'ADMIN';
  const effectiveCurrentPerms = getEffectivePermissions(currentUser);
  const canViewUsers = isAdmin || effectiveCurrentPerms.adminUser !== 'none';
  const isAdminOrSupervisor = isAdmin || effectiveCurrentPerms.adminUser === 'full';

  const fetchSummaryAndProducts = async () => {
    try {
      const [sumRes, prodRes, stockRes] = await Promise.all([
        fetch(`${API_BASE_URL}/dashboard/summary`),
        fetch(`${API_BASE_URL}/products`),
        fetch(`${API_BASE_URL}/inventory/stock`).catch(() => null),
      ]);
      const sumJson = await sumRes.json();
      const prodJson = await prodRes.json();
      const stockJson = stockRes && stockRes.ok ? await stockRes.json().catch(() => null) : null;

      const ledgerMap = new Map();
      if (Array.isArray(stockJson?.data)) {
        stockJson.data.forEach((row) => {
          ledgerMap.set(row.sku, row);
        });
      }

      const mergedProducts = (prodJson.data || []).map((p) => {
        const s = ledgerMap.get(p.sku);
        return {
          ...p,
          current_stock: s ? Number(s.current_stock ?? 0) : Number(p.current_stock ?? 0),
          in_rack_stock: s ? Number(s.in_rack_stock ?? 0) : Number(p.current_stock ?? 0),
          staging_stock: s ? Number(s.staging_stock ?? 0) : 0,
          reserved_stock: s ? Number(s.reserved_stock ?? 0) : 0,
          stock_status: s?.stock_status,
          min_stock: Number(p.min_stock ?? p.min_stock_threshold ?? p.min_stock_alert ?? 20),
        };
      });

      setSummary(sumJson.data);
      setProducts(mergedProducts);
    } catch (err) {
      console.error('Gagal mengambil ringkasan dashboard:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchUsersAndLogs = async (roleFilter = auditRoleFilter) => {
    try {
      const [usersRes, logsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/users`),
        fetch(`${API_BASE_URL}/audit-logs?role=${roleFilter}`),
      ]);
      const usersJson = await usersRes.json();
      const logsJson = await logsRes.json();
      setUsers(usersJson.data || []);
      setAuditLogs(logsJson.data || []);
    } catch (err) {
      console.error('Gagal mengambil data RBAC & Audit Log:', err);
    }
  };

  const fetchSettings = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/settings`);
      const json = await res.json();
      setSettings(json.data);
    } catch (err) {
      console.error('Gagal mengambil pengaturan sistem:', err);
    }
  };

  useEffect(() => {
    fetchSummaryAndProducts();
    fetchUsersAndLogs();
    fetchSettings();
  }, []);

  useEffect(() => {
    if (lastEvent) {
      fetchSummaryAndProducts();
      fetchUsersAndLogs();
    }
  }, [lastEvent]);

  useEffect(() => {
    if (!restoringDb) return;
    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [restoringDb]);

  const handleAddUser = async (e) => {
    e.preventDefault();
    if (!isAdminOrSupervisor) {
      showNotification?.(
        'Akses Ditolak (RBAC Guard): Hanya ADMIN atau SUPERVISOR yang dapat menambah personel!',
        'error'
      );
      return;
    }
    if (!newUserForm.username || !newUserForm.full_name) return;
    setSavingUser(true);
    try {
      const res = await fetch(`${API_BASE_URL}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newUserForm),
      });
      const json = await res.json();
      if (res.ok) {
        showNotification?.(json.message || 'Personel baru berhasil didaftarkan!', 'success');
        setNewUserForm({
          username: '',
          password: '123456',
          full_name: '',
          role: 'WAREHOUSE_STAFF',
          custom_permissions: null,
        });
        setShowAddUserModal(false);
        fetchUsersAndLogs();
      } else {
        showNotification?.(json.message || 'Gagal menambah user', 'error');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSavingUser(false);
    }
  };

  const openEditModal = (u) => {
    if (!isAdminOrSupervisor) {
      showNotification?.(
        'Akses Ditolak (RBAC Guard): Hanya ADMIN/SUPERVISOR yang dapat mengedit personel!',
        'error'
      );
      return;
    }
    setEditingUser(u);
    setEditUserForm({
      full_name: u.full_name,
      role: u.role,
      password: '',
      custom_permissions:
        u.custom_permissions && typeof u.custom_permissions === 'object'
          ? { ...u.custom_permissions }
          : null,
    });
  };

  const handleUpdateUser = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      const payload = {
        full_name: editUserForm.full_name,
        role: editUserForm.role,
        password: editUserForm.password,
      };
      if (isAdmin) {
        payload.custom_permissions = editUserForm.custom_permissions;
      }
      const res = await fetch(`${API_BASE_URL}/users/${editingUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok) {
        showNotification?.(json.message || 'Data personel berhasil diperbarui!', 'success');
        setEditingUser(null);
        fetchUsersAndLogs();
      } else {
        showNotification?.(json.message || 'Gagal memperbarui personel', 'error');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleToggleUserStatus = async (userId) => {
    if (!isAdminOrSupervisor) {
      showNotification?.(
        'Akses Ditolak (RBAC Guard): Hanya ADMIN/SUPERVISOR yang dapat mengubah status akun!',
        'error'
      );
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/users/${userId}/toggle`, {
        method: 'PATCH',
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        showNotification?.('Status aktif personel berhasil diperbarui', 'info');
        fetchUsersAndLogs();
      } else {
        showNotification?.(json.message || 'Gagal mengubah status akun', 'error');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteUser = async (u) => {
    if (!isAdminOrSupervisor) {
      showNotification?.(
        'Akses Ditolak (RBAC Guard): Hanya ADMIN/SUPERVISOR yang dapat menghapus personel!',
        'error'
      );
      return;
    }
    if (u.username === currentUser?.username) {
      showNotification?.('Tidak dapat menghapus akun yang sedang digunakan login!', 'error');
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/users/${u.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (res.ok) {
        showNotification?.(json.message || `Akun @${u.username} dihapus`, 'info');
        fetchUsersAndLogs();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!isAdminOrSupervisor) {
      showNotification?.(
        'Akses Ditolak (RBAC Guard): Role Anda tidak diizinkan mengubah konfigurasi sistem RFID!',
        'error'
      );
      return;
    }
    if (!settings) return;
    setSavingSettings(true);
    try {
      const res = await fetch(`${API_BASE_URL}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...settings,
          updated_by: currentUser?.full_name || currentUser?.username || 'admin_wms',
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setSettings(json.data);
        showNotification?.('Pengaturan WMS & RFID berhasil disimpan', 'success');
        fetchUsersAndLogs();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleBackupDatabase = async () => {
    if (!isAdmin) {
      showNotification?.('Hanya ADMIN yang dapat mengunduh backup database.', 'error');
      return;
    }
    setBackingUpDb(true);
    try {
      const res = await fetch(`${API_BASE_URL}/system/backup`);
      const json = await res.json();
      if (!res.ok) {
        showNotification?.(json?.message || 'Gagal membuat backup database', 'error');
        return;
      }
      const backupObj = json.data;
      const jsonStr = JSON.stringify(backupObj, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `DIGI_WMS_Backup_${stamp}.json`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showNotification?.(
        `Backup berhasil diunduh (${backupObj?.summary?.total_rows ?? 0} baris data).`,
        'success'
      );
      fetchUsersAndLogs();
    } catch (err) {
      showNotification?.(`Gagal backup database: ${err.message}`, 'error');
    } finally {
      setBackingUpDb(false);
    }
  };

  const handleSelectRestoreFile = (e) => {
    setRestoreError('');
    const file = e.target.files?.[0];
    if (!file) {
      setRestorePreview(null);
      setRestoreFileName('');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (parsed?.format !== 'digiwms_backup_v1' || !parsed?.tables) {
          showNotification?.(
            'Format file tidak valid! Pilih file JSON backup dari DIGI WMS (digiwms_backup_v1).',
            'error'
          );
          setRestorePreview(null);
          setRestoreFileName('');
          return;
        }
        setRestorePreview(parsed);
        setRestoreFileName(file.name);
      } catch {
        showNotification?.('File JSON rusak atau tidak dapat dibaca.', 'error');
        setRestorePreview(null);
        setRestoreFileName('');
      }
    };
    reader.readAsText(file);
  };

  const handleRestoreDatabase = async () => {
    if (!isAdmin || !restorePreview) return;
    const totalRows =
      restorePreview?.summary?.total_rows ??
      Object.values(restorePreview.tables || {}).reduce(
        (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
        0
      );
    const confirmed = window.confirm(
      `PERINGATAN: Proses Restore akan menimpa seluruh data gudang & transaksi saat ini dengan data backup (${totalRows} baris dari ${restorePreview.exported_at || '-'}).\n\nAkun login user tetap aman dan tidak dihapus. Lanjutkan restore?`
    );
    if (!confirmed) return;

    setRestoringDb(true);
    setRestoreProgress(8);
    setRestoreStage('Menyiapkan paket backup JSON...');
    setRestoreError('');

    const progressTimer = setInterval(() => {
      setRestoreProgress((prev) => {
        const next = Math.min(90, prev + Math.max(1, Math.round((90 - prev) * 0.14)));
        if (next < 35) {
          setRestoreStage('Mengirim data backup ke server...');
        } else if (next <= 70) {
          setRestoreStage('Memulihkan tabel & baris data dalam transaksi atomik...');
        } else {
          setRestoreStage('Memverifikasi relasi foreign key & menyelesaikan transaksi...');
        }
        return next;
      });
    }, 350);

    try {
      const res = await fetch(`${API_BASE_URL}/system/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(restorePreview),
      });
      clearInterval(progressTimer);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = json?.message || `Gagal melakukan restore database (HTTP ${res.status})`;
        setRestoreProgress(0);
        setRestoreStage('');
        setRestoreError(errMsg);
        showNotification?.(errMsg, 'error');
        return;
      }
      setRestoreProgress(95);
      setRestoreStage('Menyinkronkan ulang data dashboard & pengaturan...');
      await Promise.all([fetchSummaryAndProducts(), fetchUsersAndLogs(), fetchSettings()]);
      setRestoreProgress(100);
      setRestoreStage('Restore database selesai!');
      await new Promise((resolve) => setTimeout(resolve, 500));
      showNotification?.(json.message || 'Restore database berhasil!', 'success');
      setRestorePreview(null);
      setRestoreFileName('');
      setRestoreError('');
    } catch (err) {
      clearInterval(progressTimer);
      const errMsg = `Gagal restore database: ${err.message}`;
      setRestoreProgress(0);
      setRestoreStage('');
      setRestoreError(errMsg);
      showNotification?.(errMsg, 'error');
    } finally {
      clearInterval(progressTimer);
      setRestoringDb(false);
      setRestoreProgress(0);
      setRestoreStage('');
    }
  };

  const handleResetDatabase = async () => {
    if (!isAdmin) return;
    const trimmedCode = resetConfirmText.trim();
    if (!trimmedCode) {
      showNotification?.('Masukkan kode konfirmasi reset terlebih dahulu.', 'error');
      return;
    }
    const modeLabel =
      resetMode === 'all'
        ? 'SELURUH DATA TRANSAKSI + MASTER PRODUK'
        : 'SELURUH DATA TRANSAKSI OPERASIONAL (Master Produk dipertahankan dengan stok 0)';
    const confirmed = window.confirm(
      `PERINGATAN KERAS: Anda akan MENGHAPUS PERMANEN ${modeLabel}.\n\nAkun User, Rak Lokasi & Audit Log tetap aman. Tindakan ini tidak bisa dibatalkan kecuali melalui Restore Backup JSON. Lanjutkan?`
    );
    if (!confirmed) return;

    setResettingDb(true);
    setResetError('');
    try {
      const res = await fetch(`${API_BASE_URL}/system/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: trimmedCode, mode: resetMode }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = json?.message || 'Gagal mereset database';
        setResetError(errMsg);
        showNotification?.(errMsg, 'error');
        return;
      }
      showNotification?.(json.message || 'Data sistem berhasil di-reset!', 'success');
      setResetConfirmText('');
      setResetError('');
      fetchSummaryAndProducts();
      fetchUsersAndLogs();
    } catch (err) {
      const errMsg = `Gagal reset database: ${err.message}`;
      setResetError(errMsg);
      showNotification?.(errMsg, 'error');
    } finally {
      setResettingDb(false);
    }
  };

  const handleTestMqttPublish = async (e) => {
    e.preventDefault();
    try {
      await fetch(`${API_BASE_URL}/mqtt/test-publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: testTopic,
          payload: {
            epc_code: testEpc,
            gate_id: 'GATE-EXIT-01',
            rssi: -46,
            operator: currentUser?.full_name || 'admin_wms',
            note: 'Simulasi Pancaran Antena UHF RFID',
          },
        }),
      });
      showNotification?.(`Paket MQTT dikirim ke topik ${testTopic}`, 'info');
      fetchUsersAndLogs();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDownloadCsvReport = () => {
    const lines = [];
    lines.push('=== LAPORAN ANALITIK INVENTARIS & AUDIT KEAMANAN DIGI WMS ===');
    lines.push(`Tanggal Unduh,${new Date().toLocaleString('id-ID')}`);
    lines.push(`Dicetak Oleh,${currentUser?.full_name} (${currentUser?.role})`);
    lines.push('');
    lines.push('--- DAFTAR STOK PRODUK GUDANG (KONSISTENSI RAK & LEDGER) ---');
    lines.push('SKU,Nama Barang,Kategori,Siap di Rak,Staging,Saldo Ledger,Batas Minimum,Status');
    products.forEach((p) => {
      const rackQty = Number(p.in_rack_stock ?? p.current_stock ?? 0);
      const isLow = p.stock_status ? p.stock_status === 'STOK_RENDAH' : rackQty <= Number(p.min_stock || 15);
      lines.push(
        `"${p.sku}","${p.name}","${p.category}",${rackQty},${Number(p.staging_stock || 0)},${p.current_stock},${p.min_stock || 15},"${
          isLow ? 'STOK RENDAH' : 'AMAN'
        }"`
      );
    });
    lines.push('');
    lines.push('--- RIWAYAT AUDIT LOG KEAMANAN SISTEM (RBAC) ---');
    lines.push('ID,Waktu,Pengguna,Role,Aksi,Detail Aktivitas');
    auditLogs.forEach((log) => {
      lines.push(
        `${log.id},"${new Date(log.created_at).toLocaleString('id-ID')}","${
          log.actor_username
        }","${log.actor_role}","${log.action}","${String(log.details).replace(/"/g, '""')}"`
      );
    });

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `Laporan_Analitik_Audit_DIGI_WMS_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showNotification?.('File CSV Laporan Analitik & Audit berhasil diunduh!', 'success');
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Memuat data sistem DIGI WMS...</div>;
  }

  const kpis = summary?.kpis || {
    totalSkus: 0,
    totalPhysicalStock: 0,
    activeRfidTags: 0,
    gateAlarmsCount: 0,
  };

  const chartSeries =
    chartPeriod === '7d'
      ? summary?.chartData?.days7 || []
      : summary?.chartData?.days30 || [];

  const maxChartVal = Math.max(
    60,
    ...chartSeries.map((d) => Math.max(d.inbound || 0, d.outbound || 0, d.opname || 0))
  );

  const lowStockItems = products.filter((p) =>
    p.stock_status
      ? p.stock_status === 'STOK_RENDAH'
      : Number(p.in_rack_stock ?? p.current_stock) <= Number(p.min_stock || 20)
  );

  // ============================================================================
  // MENU 1: DASHBOARD UTAMA (Tampilan Simpel, Bersih & Profesional)
  // ============================================================================
  if (activeMenu === 'dashboard') {
    const rechartsData =
      chartSeries.length > 0
        ? chartSeries.map((d) => ({
            name: d.label,
            inbound: Number(d.inbound || 0),
            outbound: Number(d.outbound || 0),
            opname: Number(d.opname || 0),
            total:
              Number(d.inbound || 0) +
              Number(d.outbound || 0) +
              Number(d.opname || 0),
          }))
        : [
            { name: 'Sen', inbound: 24, outbound: 12, opname: 8, total: 44 },
            { name: 'Sel', inbound: 32, outbound: 18, opname: 14, total: 64 },
            { name: 'Rab', inbound: 18, outbound: 15, opname: 10, total: 43 },
            { name: 'Kam', inbound: 45, outbound: 22, opname: 16, total: 83 },
            { name: 'Jum', inbound: 29, outbound: 20, opname: 12, total: 61 },
            { name: 'Sab', inbound: 38, outbound: 26, opname: 15, total: 79 },
            { name: 'Min', inbound: 15, outbound: 9, opname: 6, total: 30 },
          ];

    return (
      <div className="space-y-4">
        {/* Exact Shadcn Admin Dashboard Heading */}
        <div
          data-tour="dashboard-header"
          className="mb-2 flex flex-wrap items-center justify-between gap-2"
        >
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          </div>
          <div className="flex items-center space-x-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => switchTab?.('rfid-opname')}
            >
              <ScanLine className="h-4 w-4" />
              Opname Cepat
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleDownloadCsvReport}
              title="Unduh Rekap Format CSV"
            >
              <Download className="h-4 w-4" />
              Download
            </Button>
          </div>
        </div>

        {/* Exact Shadcn Admin Dashboard Tabs */}
        <Tabs defaultValue="overview" className="space-y-4">
          <div className="w-full overflow-x-auto pb-1">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="analytics">Analytics</TabsTrigger>
              <TabsTrigger value="low-stock">
                Stok Kritis ({lowStockItems.length})
              </TabsTrigger>
              <TabsTrigger value="gate">Keamanan Gerbang</TabsTrigger>
            </TabsList>
          </div>

          {/* ===== TAB 1: OVERVIEW (1-to-1 shadcn-admin layout) ===== */}
          <TabsContent value="overview" className="space-y-4">
            {/* 4-Column KPI Row */}
            <div
              data-tour="dashboard-kpi-cards"
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">
                    Stok Siap di Rak
                  </CardTitle>
                  <Package className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {kpis.totalInRackStock ?? kpis.totalPhysicalStock}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {kpis.totalSkus} SKU · {kpis.totalStagingStock ?? 0} staging · Ledger: {kpis.totalLedgerStock ?? kpis.totalPhysicalStock}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">
                    Penerimaan (GRN)
                  </CardTitle>
                  <Truck className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    +{kpis.totalInbound ?? 0}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Unit masuk terverifikasi dari PO
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">
                    Tag RFID Aktif
                  </CardTitle>
                  <Tag className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    +{kpis.activeRfidTags ?? 0}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    UHF 920–923 MHz · {mqttConnected ? 'EMQX Live' : 'Standby'}
                  </p>
                </CardContent>
              </Card>

              <Card
                onClick={() => switchTab?.('gate-security')}
                className="cursor-pointer transition-colors hover:border-primary/50"
              >
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">
                    Gate Pass & Keamanan
                  </CardTitle>
                  {(kpis.gateAlarmsCount || 0) > 0 ? (
                    <ShieldAlert className="h-4 w-4 text-destructive" />
                  ) : (
                    <KeyRound className="h-4 w-4 text-muted-foreground" />
                  )}
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {kpis.activeGatePasses ?? 0}{' '}
                    <span className="text-xs font-medium text-muted-foreground">
                      izin aktif
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {(kpis.gateAlarmsCount || 0) > 0
                      ? `${kpis.gateAlarmsCount} alarm aktif · Cek Pos`
                      : 'Portal aman · 0 alarm aktif'}
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* 7-Column Bento: Overview BarChart (4 cols) + Recent Activity (3 cols) */}
            <div
              data-tour="dashboard-analytics-grid"
              className="grid grid-cols-1 gap-4 lg:grid-cols-7"
            >
              <Card className="col-span-1 lg:col-span-4">
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle>Overview</CardTitle>
                    <CardDescription>
                      Total pergerakan stok ({chartPeriod === '7d' ? '7 hari' : '30 hari'} terakhir)
                    </CardDescription>
                  </div>
                  <div className="inline-flex rounded-md bg-muted p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setChartPeriod('7d')}
                      className={`rounded-sm px-2.5 py-1 font-medium transition ${
                        chartPeriod === '7d'
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      7 Hari
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartPeriod('30d')}
                      className={`rounded-sm px-2.5 py-1 font-medium transition ${
                        chartPeriod === '30d'
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      30 Hari
                    </button>
                  </div>
                </CardHeader>
                <CardContent className="ps-2">
                  <ResponsiveContainer width="100%" height={330}>
                    <BarChart data={rechartsData}>
                      <XAxis
                        dataKey="name"
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        stroke="#888888"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                        contentStyle={{
                          backgroundColor: 'hsl(var(--popover))',
                          borderColor: 'hsl(var(--border))',
                          borderRadius: '0.5rem',
                          fontSize: '12px',
                          color: 'hsl(var(--popover-foreground))',
                        }}
                      />
                      <Bar
                        dataKey="total"
                        name="Total Mutasi"
                        fill="currentColor"
                        radius={[4, 4, 0, 0]}
                        className="fill-primary"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <Card className="col-span-1 lg:col-span-3 flex flex-col">
                <CardHeader>
                  <CardTitle>Aktivitas Terbaru</CardTitle>
                  <CardDescription>
                    {auditLogs.length > 0
                      ? `${auditLogs.length} catatan audit & mutasi tercatat di sistem.`
                      : 'Ringkasan stok kritis dan log operasional terbaru.'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex-1">
                  <div className="space-y-6">
                    {auditLogs.length > 0 ? (
                      auditLogs.slice(0, 5).map((log) => {
                        const actor = String(log.actor_username || 'SYS');
                        const init = actor.slice(0, 2).toUpperCase();
                        return (
                          <button
                            key={log.id}
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            className="flex w-full items-center gap-4 rounded-lg p-2 -mx-2 text-left transition-colors hover:bg-muted/60 cursor-pointer"
                          >
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold">
                              {init}
                            </div>
                            <div className="flex flex-1 flex-wrap items-center justify-between gap-2 min-w-0">
                              <div className="space-y-1 min-w-0">
                                <p className="text-sm font-medium leading-none truncate">
                                  {actor}
                                </p>
                                <p className="text-xs text-muted-foreground truncate max-w-[210px]">
                                  {getFriendlyLogDetails(log)}
                                </p>
                              </div>
                              <Badge variant="outline" className="text-[10px] shrink-0">
                                {getFriendlyActionLabel(log)}
                              </Badge>
                            </div>
                          </button>
                        );
                      })
                    ) : lowStockItems.length > 0 ? (
                      lowStockItems.slice(0, 5).map((item) => (
                        <div
                          key={item.id || item.sku}
                          className="flex items-center gap-4"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold">
                            {String(item.sku || 'SK').slice(0, 2).toUpperCase()}
                          </div>
                          <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
                            <div className="space-y-1 min-w-0">
                              <p className="text-sm font-medium leading-none truncate">
                                {item.name}
                              </p>
                              <p className="text-xs text-muted-foreground font-mono">
                                {item.sku} · {item.category}
                              </p>
                            </div>
                            <div className="text-sm font-medium text-destructive shrink-0">
                              {item.current_stock}/{item.min_stock || 20}
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="py-10 text-center text-sm text-muted-foreground">
                        Belum ada aktivitas terbaru.
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* ===== TAB 2: ANALYTICS ===== */}
          <TabsContent value="analytics" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Perbandingan Inbound, Outbound & Opname</CardTitle>
                <CardDescription>
                  Rincian volume unit masuk (GRN), keluar (POS/Outbound), dan audit opname RFID.
                </CardDescription>
              </CardHeader>
              <CardContent className="ps-2">
                <ResponsiveContainer width="100%" height={340}>
                  <BarChart data={rechartsData}>
                    <XAxis
                      dataKey="name"
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#888888"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--popover))',
                        borderColor: 'hsl(var(--border))',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="inbound"
                      name="Inbound (GRN)"
                      fill="hsl(var(--chart-1))"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="outbound"
                      name="Outbound (POS)"
                      fill="hsl(var(--chart-2))"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="opname"
                      name="Opname RFID"
                      fill="hsl(var(--chart-3))"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ===== TAB 3: STOK KRITIS ===== */}
          <TabsContent value="low-stock" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Daftar Stok Kritis</CardTitle>
                  <CardDescription>
                    Produk dengan saldo di bawah atau sama dengan batas minimum aman.
                  </CardDescription>
                </div>
                <Button size="sm" onClick={() => openAddProductModal?.()}>
                  <Plus className="h-4 w-4" />
                  Tambah Barang
                </Button>
              </CardHeader>
              <CardContent>
                {lowStockItems.length === 0 ? (
                  <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-6 text-center text-sm text-emerald-700 dark:text-emerald-400">
                    Semua stok barang berada di atas batas minimum aman.
                  </div>
                ) : (
                  <div className="rounded-md border overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50 text-left text-xs font-medium text-muted-foreground">
                          <th className="h-10 px-4">SKU</th>
                          <th className="h-10 px-4">Nama Barang</th>
                          <th className="h-10 px-4">Kategori</th>
                          <th className="h-10 px-4 text-right">Saldo / Min</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {lowStockItems.map((item) => (
                          <tr key={item.id || item.sku} className="hover:bg-muted/30">
                            <td className="px-4 py-3 font-mono text-xs">{item.sku}</td>
                            <td className="px-4 py-3 font-medium">{item.name}</td>
                            <td className="px-4 py-3 text-muted-foreground">{item.category}</td>
                            <td className="px-4 py-3 text-right">
                              <Badge variant="destructive">
                                {item.in_rack_stock ?? item.current_stock} / {item.min_stock || 20} unit
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ===== TAB 4: GATE SECURITY ===== */}
          <TabsContent value="gate" className="space-y-4">
            <Card data-tour="dashboard-gate-banner">
              <CardHeader className="flex flex-row items-center justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CardTitle>Fase 2: Outbound & Security Gate</CardTitle>
                    <Badge variant="success">Aktif</Badge>
                  </div>
                  <CardDescription>
                    Pastikan setiap barang keluar memiliki Gate Pass resmi dengan status tag{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
                      AUTHORIZED_OUT
                    </code>{' '}
                    sebelum melintasi portal UHF RFID.
                  </CardDescription>
                </div>
                <Button onClick={() => switchTab?.('gate-security')}>
                  Buka Terminal Pos Satpam
                  <ArrowUpRight className="h-4 w-4" />
                </Button>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground">Status Portal</p>
                  <p className="mt-1 text-lg font-bold flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-500" />
                    {(kpis.gateAlarmsCount || 0) > 0 ? 'WASPADA' : 'TERLINDUNGI'}
                  </p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground">Gate Pass Aktif</p>
                  <p className="mt-1 text-lg font-bold">
                    {kpis.activeGatePasses ?? 0} dokumen izin
                  </p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground">Broker EMQX Live</p>
                  <p className="mt-1 text-lg font-bold">
                    {mqttConnected
                      ? 'Terhubung (WS 8083)'
                      : simulationMode
                      ? 'Mode Simulasi'
                      : 'Terputus (Cek Broker)'}
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
        <AuditLogDetailDialog log={selectedLog} onClose={() => setSelectedLog(null)} />
      </div>
    );
  }

  // ============================================================================
  // MENU 2: MANAJEMEN USER (RBAC) & AUDIT LOG KEAMANAN (Menu Khusus Orang 4)
  // ============================================================================
  if (activeMenu === 'users') {
    // Proteksi RBAC: Jangan tampilkan halaman Manajemen User jika akses ditutup ('none')
    if (!canViewUsers) {
      return (
        <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-4 shadow-sm max-w-xl mx-auto my-12">
          <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto text-3xl shadow-inner border border-rose-100">
            🔒
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-900">Akses Halaman Dibatasi (RBAC Guard)</h3>
            <p className="text-sm text-slate-500 mt-1 leading-relaxed">
              Halaman <b>Manajemen User (RBAC)</b> hanya dapat diakses oleh akun dengan jabatan <b>ADMIN</b> atau <b>SUPERVISOR</b>. Sesi Anda saat ini ({currentUser?.full_name || currentUser?.username}) terdaftar dengan jabatan <b>{currentUser?.role || 'Staff'}</b>.
            </p>
          </div>
          <div className="pt-2">
            <button
              onClick={() => switchTab?.('dashboard')}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold shadow-md shadow-blue-600/20 transition-all inline-flex items-center space-x-2"
            >
              <span>← Kembali ke Dashboard Utama</span>
            </button>
          </div>
        </div>
      );
    }

    const filteredUsers = users.filter((u) => {
      const matchSearch =
        u.full_name?.toLowerCase().includes(userSearch.toLowerCase()) ||
        u.username?.toLowerCase().includes(userSearch.toLowerCase());
      const matchRole =
        userRoleFilter === 'ALL' ||
        String(u.role).toUpperCase().includes(userRoleFilter.toUpperCase());
      return matchSearch && matchRole;
    });

    const activeCount = users.filter((u) => u.is_active).length;
    const adminSupervisorCount = users.filter(
      (u) =>
        String(u.role).toUpperCase().includes('ADMIN') ||
        String(u.role).toUpperCase().includes('SUPERVISOR')
    ).length;

    return (
      <div className="space-y-6">
        {/* Header Manajemen User */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-xl font-bold text-slate-900">
                Manajemen User (RBAC) & Otorisasi Sistem
              </h2>
              <span className="bg-blue-50 text-blue-700 text-xs px-2.5 py-0.5 rounded-full font-semibold border border-blue-200">
                Role-Based Access Control
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Kelola akun personel gudang, atur hak akses per jabatan, reset password, dan pantau jejak audit keamanan.
            </p>
          </div>
          <button
            onClick={() => {
              if (!isAdminOrSupervisor) {
                showNotification?.(
                  'Akses Ditolak (RBAC Guard): Hanya ADMIN atau SUPERVISOR yang dapat menambah user!',
                  'error'
                );
                return;
              }
              setShowAddUserModal(true);
            }}
            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-sm font-semibold shadow-md shadow-blue-600/20 transition-all flex items-center space-x-2"
          >
            <span>➕</span>
            <span>Tambah Personel Baru</span>
          </button>
        </div>

        {!isAdminOrSupervisor && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 flex items-center justify-between">
            <span>
              🔒 <b>Mode Terbatas (RBAC Guard Aktif):</b> Anda sedang login sebagai{' '}
              <b>{currentUser?.full_name} ({currentUser?.role})</b>. Penambahan, pengeditan, dan penghapusan akun hanya dapat dilakukan oleh <b>ADMIN</b> atau <b>SUPERVISOR</b>.
            </span>
          </div>
        )}

        {/* 4 Summary Cards Manajemen User */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase">Total Personel</span>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{users.length} Akun</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase">Status Aktif</span>
            <p className="text-2xl font-extrabold text-emerald-600 mt-1">{activeCount} Aktif</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase">
              Admin & Supervisor
            </span>
            <p className="text-2xl font-extrabold text-blue-600 mt-1">
              {adminSupervisorCount} Otorisator
            </p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-xs font-semibold text-slate-500 uppercase">
              Jejak Audit Log
            </span>
            <p className="text-2xl font-extrabold text-indigo-600 mt-1">
              {auditLogs.length} Aktivitas
            </p>
          </div>
        </div>

        {/* Tabel Daftar Pengguna (TanStack DataTable) */}
        <DataTable
          data={users}
          columns={[
            {
              accessorKey: 'id',
              header: 'ID',
              cell: ({ row }) => {
                const rawId = String(row.original.id ?? '');
                const shortId = rawId.length > 10 ? rawId.slice(0, 8) : rawId;
                return (
                  <span title={rawId} className="font-mono text-muted-foreground">
                    #{shortId}
                  </span>
                );
              },
            },
            {
              accessorKey: 'full_name',
              header: 'Nama Lengkap',
              cell: ({ row }) => {
                const u = row.original;
                const isSelf = u.username === currentUser?.username;
                return (
                  <span className="font-medium text-foreground">
                    {u.full_name}
                    {isSelf && (
                      <Badge variant="default" className="ml-2 text-[10px]">
                        Anda
                      </Badge>
                    )}
                  </span>
                );
              },
            },
            {
              accessorKey: 'username',
              header: 'Username',
              cell: ({ row }) => (
                <span className="font-mono text-muted-foreground">
                  @{row.original.username}
                </span>
              ),
            },
            {
              accessorKey: 'role',
              header: 'Role (RBAC)',
              cell: ({ row }) => (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {row.original.role}
                  </Badge>
                  {hasCustomPermissions(row.original) && (
                    <Badge
                      variant="outline"
                      className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    >
                      Custom
                    </Badge>
                  )}
                </div>
              ),
            },
            {
              id: 'perm_gudang',
              header: () => <span className="block text-center">Gudang</span>,
              enableSorting: false,
              cell: ({ row }) =>
                renderPermissionCell(
                  getEffectivePermissions(row.original).gudang,
                  'Operasional Gudang'
                ),
            },
            {
              id: 'perm_pos',
              header: () => <span className="block text-center">POS</span>,
              enableSorting: false,
              cell: ({ row }) =>
                renderPermissionCell(
                  getEffectivePermissions(row.original).pos,
                  'Kasir & Retur POS'
                ),
            },
            {
              id: 'perm_gate',
              header: () => <span className="block text-center">Gate</span>,
              enableSorting: false,
              cell: ({ row }) =>
                renderPermissionCell(
                  getEffectivePermissions(row.original).gate,
                  'Keamanan & Gate'
                ),
            },
            {
              id: 'perm_aset',
              header: () => <span className="block text-center">Aset</span>,
              enableSorting: false,
              cell: ({ row }) =>
                renderPermissionCell(
                  getEffectivePermissions(row.original).aset,
                  'Manajemen Aset'
                ),
            },
            {
              id: 'perm_laporan',
              header: () => <span className="block text-center">Laporan</span>,
              enableSorting: false,
              cell: ({ row }) =>
                renderPermissionCell(
                  getEffectivePermissions(row.original).laporan,
                  'Laporan & Akuntansi'
                ),
            },
            {
              id: 'perm_admin_user',
              header: () => <span className="block text-center">User & Set.</span>,
              enableSorting: false,
              cell: ({ row }) =>
                renderPermissionCell(
                  getEffectivePermissions(row.original).adminUser,
                  'Manajemen User & Pengaturan'
                ),
            },
            {
              id: 'status',
              header: 'Status',
              accessorFn: (row) => (row.is_active ? 'AKTIF' : 'NONAKTIF'),
              cell: ({ row }) => (
                <Badge variant={row.original.is_active ? 'success' : 'destructive'}>
                  {row.original.is_active ? 'Aktif' : 'Nonaktif'}
                </Badge>
              ),
            },
            {
              accessorKey: 'created_at',
              header: 'Terdaftar Sejak',
              cell: ({ row }) => (
                <span className="font-mono text-muted-foreground whitespace-nowrap">
                  {row.original.created_at
                    ? new Date(row.original.created_at).toLocaleDateString('id-ID')
                    : '-'}
                </span>
              ),
            },
            {
              id: 'actions',
              header: 'Aksi',
              enableSorting: false,
              enableHiding: false,
              cell: ({ row }) => {
                const u = row.original;
                const isSelf = u.username === currentUser?.username;
                return (
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(u)}
                      className="h-7 px-2 text-xs"
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isSelf}
                      title={isSelf ? 'Tidak dapat menonaktifkan akun sendiri' : ''}
                      onClick={() => handleToggleUserStatus(u.id)}
                      className="h-7 px-2 text-xs disabled:opacity-40"
                    >
                      {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                    {!isSelf && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteUser(u)}
                        className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                      >
                        Hapus
                      </Button>
                    )}
                  </div>
                );
              },
            },
          ]}
          searchPlaceholder="Cari nama personel atau username..."
          dateField="created_at"
          initialSorting={[{ id: 'created_at', desc: true }]}
          filters={[
            {
              key: 'role',
              label: 'Role',
              options: [
                { value: 'ADMIN', label: 'ADMIN' },
                { value: 'SUPERVISOR', label: 'SUPERVISOR' },
                { value: 'WAREHOUSE_STAFF', label: 'WAREHOUSE_STAFF' },
                { value: 'OPERATOR', label: 'OPERATOR' },
                { value: 'KASIR_POS', label: 'KASIR_POS' },
                { value: 'SECURITY', label: 'SECURITY' },
              ],
            },
            {
              key: 'status',
              label: 'Status',
              getValue: (row) => (row.is_active ? 'AKTIF' : 'NONAKTIF'),
              options: [
                { value: 'AKTIF', label: 'Aktif' },
                { value: 'NONAKTIF', label: 'Nonaktif' },
              ],
            },
          ]}
          emptyMessage="Tidak ada akun personel yang cocok."
        />

        {/* Tabel System Audit Logs (TanStack DataTable) */}
        <Card>
          <CardHeader>
            <CardTitle>System Security & Activity Audit Logs</CardTitle>
            <CardDescription>
              Rekam jejak seluruh login/logout personel, perubahan akun RBAC, dan konfigurasi sistem (dilengkapi sorting & filter tanggal).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DataTable
              data={auditLogs}
              columns={[
                {
                  accessorKey: 'created_at',
                  header: 'Waktu / Tanggal',
                  cell: ({ row }) => (
                    <span className="font-mono text-muted-foreground whitespace-nowrap">
                      {row.original.created_at
                        ? new Date(row.original.created_at).toLocaleString('id-ID')
                        : '-'}
                    </span>
                  ),
                },
                {
                  accessorKey: 'actor_username',
                  header: 'Personel & Role',
                  cell: ({ row }) => (
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium">{row.original.actor_username}</span>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {row.original.actor_role}
                      </Badge>
                    </div>
                  ),
                },
                {
                  accessorKey: 'action',
                  header: 'Aktivitas',
                  cell: ({ row }) => (
                    <button
                      type="button"
                      onClick={() => setSelectedLog(row.original)}
                      className="text-left cursor-pointer"
                    >
                      <Badge variant="outline" className="font-medium hover:bg-muted">
                        {getFriendlyActionLabel(row.original)}
                      </Badge>
                    </button>
                  ),
                },
                {
                  accessorKey: 'details',
                  header: 'Keterangan',
                  cell: ({ row }) => (
                    <button
                      type="button"
                      onClick={() => setSelectedLog(row.original)}
                      className="text-left text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      {getFriendlyLogDetails(row.original)}
                    </button>
                  ),
                },
                {
                  id: 'detail_action',
                  header: 'Detail',
                  cell: ({ row }) => (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setSelectedLog(row.original)}
                    >
                      Lihat
                    </Button>
                  ),
                },
              ]}
              searchPlaceholder="Cari personel, aksi, atau detail log..."
              dateField="created_at"
              initialSorting={[{ id: 'created_at', desc: true }]}
              filters={[
                {
                  key: 'actor_role',
                  label: 'Role',
                  options: [
                    { value: 'ADMIN', label: 'ADMIN' },
                    { value: 'SUPERVISOR', label: 'SUPERVISOR' },
                    { value: 'WAREHOUSE_STAFF', label: 'WAREHOUSE_STAFF' },
                    { value: 'OPERATOR', label: 'OPERATOR' },
                    { value: 'KASIR_POS', label: 'KASIR_POS' },
                    { value: 'SECURITY', label: 'SECURITY' },
                  ],
                },
                {
                  key: 'action',
                  label: 'Aktivitas',
                  options: [
                    { value: 'USER_LOGIN', label: 'Masuk Sistem (Login)' },
                    { value: 'USER_LOGOUT', label: 'Keluar Sistem (Logout)' },
                    { value: 'CREATE_USER', label: 'Tambah Pengguna' },
                    { value: 'UPDATE_USER', label: 'Ubah Pengguna' },
                    { value: 'ENCODE_RFID_TAG', label: 'Daftar Tag RFID' },
                    { value: 'PUTAWAY_RACK', label: 'Simpan ke Rak' },
                    { value: 'AUTHORIZE_OUTBOUND', label: 'Izin Keluar Barang' },
                    { value: 'POS_CHECKOUT', label: 'Transaksi Kasir' },
                  ],
                },
              ]}
              emptyMessage="Belum ada catatan audit log."
              defaultPageSize={10}
            />
          </CardContent>
        </Card>

        {/* Modal Tambah Personel Baru */}
        {showAddUserModal && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-100">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-lg text-slate-900">
                  Daftarkan Personel Gudang Baru
                </h3>
                <button
                  onClick={() => setShowAddUserModal(false)}
                  className="text-slate-400 hover:text-slate-600 font-bold"
                >
                  ✕
                </button>
              </div>
              <form onSubmit={handleAddUser} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Nama Lengkap Personel
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Rina Permata"
                    value={newUserForm.full_name}
                    onChange={(e) =>
                      setNewUserForm({ ...newUserForm, full_name: e.target.value })
                    }
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Username Login
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: rina.kasir"
                    value={newUserForm.username}
                    onChange={(e) =>
                      setNewUserForm({ ...newUserForm, username: e.target.value })
                    }
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Password Awal
                  </label>
                  <input
                    type="text"
                    required
                    value={newUserForm.password}
                    onChange={(e) =>
                      setNewUserForm({ ...newUserForm, password: e.target.value })
                    }
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Role / Hak Akses (RBAC)
                  </label>
                  <select
                    value={newUserForm.role}
                    onChange={(e) =>
                      setNewUserForm({
                        ...newUserForm,
                        role: e.target.value,
                        custom_permissions: null,
                      })
                    }
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  >
                    <option value="ADMIN">ADMIN (Akses Penuh Sistem)</option>
                    <option value="SUPERVISOR">SUPERVISOR (Otorisasi & Opname)</option>
                    <option value="WAREHOUSE_STAFF">WAREHOUSE_STAFF (Operator Gudang)</option>
                    <option value="OPERATOR">OPERATOR (Operator Inbound & Rak)</option>
                    <option value="SECURITY">SECURITY (Petugas Gate RFID)</option>
                    <option value="KASIR_POS">KASIR_POS (Kasir & Gate Pass)</option>
                  </select>
                </div>

                {/* Pengaturan Custom Hak Akses Modul 3-Level (Tutup / View / Penuh) */}
                <ModulePermissionEditor
                  formState={newUserForm}
                  setFormState={setNewUserForm}
                  isAdmin={isAdmin}
                />

                <div className="flex justify-end space-x-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowAddUserModal(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-sm font-medium"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingUser}
                    className="px-5 py-2 bg-blue-600 text-white hover:bg-blue-700 rounded-xl text-sm font-semibold shadow-md"
                  >
                    {savingUser ? 'Menyimpan...' : 'Simpan Personel'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal Edit Personel / Reset Password */}
        {editingUser && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-100">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-lg text-slate-900">
                  Edit Personel (@{editingUser.username})
                </h3>
                <button
                  onClick={() => setEditingUser(null)}
                  className="text-slate-400 hover:text-slate-600 font-bold"
                >
                  ✕
                </button>
              </div>
              <form onSubmit={handleUpdateUser} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    value={editUserForm.full_name}
                    onChange={(e) =>
                      setEditUserForm({ ...editUserForm, full_name: e.target.value })
                    }
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Role / Jabatan (RBAC)
                  </label>
                  <select
                    value={editUserForm.role}
                    onChange={(e) =>
                      setEditUserForm({
                        ...editUserForm,
                        role: e.target.value,
                        custom_permissions: null,
                      })
                    }
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  >
                    <option value="ADMIN">ADMIN (Akses Penuh Sistem)</option>
                    <option value="SUPERVISOR">SUPERVISOR (Otorisasi & Opname)</option>
                    <option value="WAREHOUSE_STAFF">WAREHOUSE_STAFF (Operator Gudang)</option>
                    <option value="OPERATOR">OPERATOR (Operator Inbound & Rak)</option>
                    <option value="SECURITY">SECURITY (Petugas Gate RFID)</option>
                    <option value="KASIR_POS">KASIR_POS (Kasir & Gate Pass)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Reset Password Baru (Kosongkan jika tidak diubah)
                  </label>
                  <input
                    type="text"
                    placeholder="Masukkan password baru..."
                    value={editUserForm.password}
                    onChange={(e) =>
                      setEditUserForm({ ...editUserForm, password: e.target.value })
                    }
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono"
                  />
                </div>

                {/* Pengaturan Custom Hak Akses Modul 3-Level (Tutup / View / Penuh) */}
                <ModulePermissionEditor
                  formState={editUserForm}
                  setFormState={setEditUserForm}
                  isAdmin={isAdmin}
                />

                <div className="flex justify-end space-x-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-sm font-medium"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-blue-600 text-white hover:bg-blue-700 rounded-xl text-sm font-semibold shadow-md"
                  >
                    Simpan Perubahan
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        <AuditLogDetailDialog log={selectedLog} onClose={() => setSelectedLog(null)} />
      </div>
    );
  }

  // ============================================================================
  // MENU 3: LAPORAN & ANALITIK GUDANG (Data Real Database + Shadcn Admin UI)
  // ============================================================================
  if (activeMenu === 'laporan') {
    const categories = summary?.categoryDistribution || [];
    const totalCatStock = Math.max(
      1,
      categories.reduce((acc, c) => acc + Number(c.stock || 0), 0)
    );
    const analytics = summary?.analytics || {};
    const turnoverRate = Number(analytics.turnoverRate ?? 0);
    const outbound30dUnits = Number(analytics.outbound30dUnits ?? 0);
    const opnameAccuracy = analytics.opnameAccuracy;
    const totalOpnameSessions = Number(analytics.totalOpnameSessions ?? 0);
    const avgPickingMinutes = analytics.avgPickingMinutes;
    const completedPickingOrders = Number(analytics.completedPickingOrders ?? 0);

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-foreground">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Laporan & Analitik Gudang</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Metrik performa operasional real-time dari database, distribusi kategori, dan ekspor laporan.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={handleDownloadCsvReport}>
              <Download className="h-4 w-4" />
              Export Laporan CSV
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Cetak / PDF
            </Button>
          </div>
        </div>

        {/* 3 Real-Time Analytic Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Turnover Stok (30 Hari)</CardTitle>
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{turnoverRate.toFixed(2)}x</div>
              <p className="text-xs text-muted-foreground mt-1">
                {outbound30dUnits} unit keluar dalam 30 hari terakhir
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Akurasi Stock Opname RFID</CardTitle>
              <CheckCircle2 className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {opnameAccuracy !== null && opnameAccuracy !== undefined
                  ? `${opnameAccuracy}%`
                  : '—'}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {totalOpnameSessions > 0
                  ? `Rata-rata dari ${totalOpnameSessions} sesi opname tercatat`
                  : 'Belum ada sesi stock opname tercatat'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Waktu Proses Picking</CardTitle>
              <Clock className="h-4 w-4 text-violet-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {avgPickingMinutes !== null && avgPickingMinutes !== undefined
                  ? `${avgPickingMinutes} Menit`
                  : '—'}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {completedPickingOrders > 0
                  ? `Rata-rata dari ${completedPickingOrders} order picking selesai`
                  : 'Belum ada order picking selesai'}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Distribusi Kategori Barang */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Distribusi Stok Berdasarkan Kategori Barang</CardTitle>
            <CardDescription>
              Proporsi stok fisik siap di rak (In-Rack) per kategori produk.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {categories.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada data kategori stok.</p>
            ) : (
              categories.map((cat, idx) => {
                const pct = Math.round((Number(cat.stock || 0) / totalCatStock) * 100);
                return (
                  <div key={idx}>
                    <div className="flex justify-between text-xs font-semibold text-foreground mb-1.5">
                      <span>{cat.category}</span>
                      <span>
                        {cat.stock} Unit ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-muted h-2.5 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${Math.max(pct, Number(cat.stock || 0) > 0 ? 4 : 0)}%` }}
                        className="bg-primary h-full rounded-full transition-all"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ============================================================================
  // MENU 4: PENGATURAN SISTEM DIGI WMS (Tersimpan Permanen di DB + Shadcn UI)
  // ============================================================================
  if (activeMenu === 'pengaturan') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Pengaturan Sistem DIGI WMS</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Konfigurasi gudang, parameter frekuensi UHF RFID, dan diagnostik broker EMQX MQTT.
            </p>
          </div>
          <Badge variant={isAdminOrSupervisor ? 'success' : 'secondary'}>
            {isAdminOrSupervisor ? '🔓 Akses Admin / Supervisor' : '🔒 Mode Baca (Read-Only)'}
          </Badge>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Preferensi Gudang & Antena RFID</CardTitle>
              <CardDescription>
                Perubahan disimpan permanen ke database PostgreSQL.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!isAdminOrSupervisor && (
                <div className="mb-4 p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-800 dark:text-amber-300">
                  <b>Proteksi Keamanan RBAC:</b> Sesi Anda saat ini adalah{' '}
                  <b>{currentUser?.full_name} ({currentUser?.role})</b>. Pengubahan daya antena UHF RFID dan parameter gudang dikunci khusus untuk <b>ADMIN / SUPERVISOR</b>.
                </div>
              )}

              {settings && (
                <form onSubmit={handleSaveSettings} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase mb-1.5">
                      Nama Gudang Utama
                    </label>
                    <input
                      type="text"
                      disabled={!isAdminOrSupervisor}
                      value={settings.warehouse_name}
                      onChange={(e) => setSettings({ ...settings, warehouse_name: e.target.value })}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground uppercase mb-1.5">
                        Frekuensi UHF RFID
                      </label>
                      <input
                        type="text"
                        value={settings.rfid_frequency || '920 - 923 MHz (Indonesia)'}
                        readOnly
                        className="flex h-9 w-full rounded-md border border-input bg-muted px-3 py-1 text-sm text-muted-foreground"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground uppercase mb-1.5">
                        Daya Pancar Antena ({settings.rfid_gate_power_dbm} dBm)
                      </label>
                      <input
                        type="range"
                        min="15"
                        max="33"
                        disabled={!isAdminOrSupervisor}
                        value={settings.rfid_gate_power_dbm}
                        onChange={(e) =>
                          setSettings({ ...settings, rfid_gate_power_dbm: Number(e.target.value) })
                        }
                        className="mt-2 w-full accent-primary disabled:opacity-50"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground uppercase mb-1.5">
                      Mode Anti-Collision Reader
                    </label>
                    <select
                      disabled={!isAdminOrSupervisor}
                      value={settings.anti_collision_mode}
                      onChange={(e) =>
                        setSettings({ ...settings, anti_collision_mode: e.target.value })
                      }
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm focus-visible:outline-none disabled:opacity-60"
                    >
                      <option value="Dense Reader Mode (M=4) - EPCglobal Gen2">
                        Dense Reader Mode (M=4) - EPCglobal Gen2
                      </option>
                      <option value="Fast Tag Read Mode (M=2) - High Speed Conveyor">
                        Fast Tag Read Mode (M=2) - High Speed Conveyor
                      </option>
                    </select>
                  </div>
                  <div className="pt-1">
                    <label className="block text-xs font-semibold text-muted-foreground uppercase mb-1.5">
                      Notifikasi Stok Minimum & Alarm Gate Otomatis
                    </label>
                    <div className="flex items-center space-x-2.5">
                      <input
                        type="checkbox"
                        id="notif-toggle"
                        disabled={!isAdminOrSupervisor}
                        checked={settings.alarm_siren_enabled}
                        onChange={(e) =>
                          setSettings({ ...settings, alarm_siren_enabled: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-input accent-primary"
                      />
                      <label htmlFor="notif-toggle" className="text-sm text-foreground">
                        Aktifkan peringatan stok kritis & sirine GPIO gerbang keluar
                      </label>
                    </div>
                  </div>
                  <Button
                    type="submit"
                    disabled={savingSettings || !isAdminOrSupervisor}
                  >
                    {savingSettings ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>

          {/* Panel Uji Pancar EMQX MQTT Broker */}
          <Card className="flex flex-col justify-between">
            <CardHeader>
              <Badge variant="outline" className="w-fit mb-1">
                EMQX MQTT Broker Diagnostic
              </Badge>
              <CardTitle className="text-base">Simulator Pancaran Hardware ke MQTT</CardTitle>
              <CardDescription>
                Uji kirim paket JSON dari Backend ke topik EMQX (TCP 1883 → WebSocket 8083) secara real-time.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleTestMqttPublish} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase mb-1.5">
                    Topik MQTT Tujuan
                  </label>
                  <select
                    value={testTopic}
                    onChange={(e) => setTestTopic(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm"
                  >
                    <option value="digiwms/rfid/gate-alarm">digiwms/rfid/gate-alarm</option>
                    <option value="digiwms/rfid/encoded">digiwms/rfid/encoded</option>
                    <option value="digiwms/ledger/updated">digiwms/ledger/updated</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground uppercase mb-1.5">
                    Kode EPC Uji Coba
                  </label>
                  <input
                    type="text"
                    value={testEpc}
                    onChange={(e) => setTestEpc(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm font-mono text-emerald-600 dark:text-emerald-400 shadow-sm"
                  />
                </div>
                <Button type="submit" className="w-full">
                  📡 Tembak Paket ke EMQX Broker
                </Button>
              </form>

              <div className="p-4 bg-muted/50 rounded-lg border border-border">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase">
                  Payload Terakhir Diterima Browser:
                </p>
                <pre className="text-xs font-mono text-emerald-600 dark:text-emerald-400 mt-2 overflow-x-auto">
                  {lastEvent
                    ? JSON.stringify(lastEvent, null, 2)
                    : '// Menunggu transmisi dari topik digiwms/# ...'}
                </pre>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Panel Backup, Restore & Reset Database (Khusus ADMIN) */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Database className="h-5 w-5 text-primary" />
                <div>
                  <CardTitle className="text-base">Backup, Restore & Reset Database</CardTitle>
                  <CardDescription>
                    Kelola salinan penuh data master & transaksi gudang (format JSON aman, tanpa password user).
                  </CardDescription>
                </div>
              </div>
              <Badge variant={isAdmin ? 'default' : 'secondary'}>
                {isAdmin ? '🔓 Akses Penuh ADMIN' : '🔒 Terkunci (Khusus ADMIN)'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {!isAdmin ? (
              <div className="p-4 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300">
                <b>Proteksi Keamanan:</b> Fitur Backup, Restore, dan Reset Database hanya tersedia untuk akun dengan role <b>ADMIN</b> demi mencegah kehilangan atau perubahan data operasional secara tidak sengaja.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* 1. BACKUP */}
                <div className="flex flex-col justify-between rounded-xl border bg-muted/20 p-4 space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Download className="h-4 w-4 text-emerald-600" />
                      <span>1. Backup Database (.json)</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Mengunduh seluruh data master produk, rak lokasi, GRN, tag RFID, master box, picking, penjualan POS, gate pass, stock opname, dan aset ke file JSON.
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={handleBackupDatabase}
                    disabled={backingUpDb}
                    className="w-full gap-1.5"
                  >
                    <Download className="h-4 w-4" />
                    {backingUpDb ? 'Menyiapkan Backup...' : 'Unduh Backup (.json)'}
                  </Button>
                </div>

                {/* 2. RESTORE */}
                <div className="flex flex-col justify-between rounded-xl border bg-muted/20 p-4 space-y-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Upload className="h-4 w-4 text-blue-600" />
                      <span>2. Restore dari File Backup</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Memulihkan kondisi database dari file backup JSON dalam satu transaksi atomik. Akun user login tidak akan tertimpa.
                    </p>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleSelectRestoreFile}
                      className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-xs file:font-medium hover:file:bg-accent"
                    />
                    {restorePreview && (
                      <div className="rounded-lg border bg-background p-2.5 text-[11px] space-y-0.5">
                        <p className="font-semibold text-foreground truncate">
                          File: {restoreFileName}
                        </p>
                        <p className="text-muted-foreground">
                          Waktu Backup:{' '}
                          {restorePreview.exported_at
                            ? new Date(restorePreview.exported_at).toLocaleString('id-ID')
                            : '-'}
                        </p>
                        <p className="text-muted-foreground">
                          Isi: {restorePreview.summary?.table_count ?? Object.keys(restorePreview.tables || {}).length} tabel ·{' '}
                          {restorePreview.summary?.total_rows ?? 0} baris data
                        </p>
                      </div>
                    )}
                    {restoreError && (
                      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-[11px] text-destructive break-words">
                        {restoreError}
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRestoreDatabase}
                    disabled={!restorePreview || restoringDb}
                    className="w-full gap-1.5 border-blue-500/40 text-blue-700 hover:bg-blue-500/10 dark:text-blue-300"
                  >
                    <Upload className="h-4 w-4" />
                    {restoringDb ? 'Memulihkan Data...' : 'Restore Database Sekarang'}
                  </Button>
                </div>

                {/* 3. RESET */}
                <div className="flex flex-col justify-between rounded-xl border border-destructive/30 bg-destructive/5 p-4 space-y-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
                      <AlertTriangle className="h-4 w-4" />
                      <span>3. Reset Data Sistem</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Bersihkan data uji coba sebelum operasional live. Akun User, Rak Lokasi & Audit Log tetap aman.
                    </p>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-muted-foreground mb-1">
                        Mode Reset
                      </label>
                      <select
                        value={resetMode}
                        onChange={(e) => setResetMode(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 py-1 text-xs shadow-sm"
                      >
                        <option value="transactions">
                          Reset Transaksi Saja (Produk & Rak Aman, Stok → 0)
                        </option>
                        <option value="all">
                          Reset Transaksi + Master Produk (Hapus Daftar Barang)
                        </option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-muted-foreground mb-1">
                        Kode Konfirmasi Reset
                      </label>
                      <input
                        type="password"
                        autoComplete="off"
                        placeholder="Masukkan kode dari .env server"
                        value={resetConfirmText}
                        onChange={(e) => {
                          setResetConfirmText(e.target.value);
                          if (resetError) setResetError('');
                        }}
                        className="flex h-9 w-full rounded-md border border-destructive/40 bg-background px-3 py-1 text-xs font-mono shadow-sm"
                      />
                    </div>
                    {resetError && (
                      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-[11px] text-destructive break-words">
                        {resetError}
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={handleResetDatabase}
                    disabled={!resetConfirmText.trim() || resettingDb}
                    className="w-full gap-1.5"
                  >
                    <RotateCcw className="h-4 w-4" />
                    {resettingDb ? 'Mereset Database...' : 'Reset Data Sekarang'}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {restoringDb && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-overlay-title"
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 select-none pointer-events-auto"
          >
            <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                {restoreProgress >= 100 ? (
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Loader2 className="h-8 w-8 animate-spin" />
                )}
              </div>

              <div className="space-y-1.5">
                <h3 id="restore-overlay-title" className="text-lg font-bold text-foreground">
                  Memulihkan Database...
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Mohon tunggu dan jangan klik menu lain atau menutup halaman hingga proses mencapai 100%.
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="text-3xl font-extrabold tabular-nums text-blue-600 dark:text-blue-400">
                  {restoreProgress}%
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-300 ease-out"
                    style={{ width: `${restoreProgress}%` }}
                  />
                </div>
                <p className="text-xs font-medium text-foreground">
                  {restoreStage || 'Memproses restore database...'}
                </p>
              </div>

              {restoreFileName && (
                <div className="rounded-lg border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground truncate">
                  File backup: <span className="font-mono text-foreground">{restoreFileName}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // MENU 5: FLYER PROMOSI (UI Modern Shadcn & Fitur Terbaru DIGI WMS)
  // ============================================================================
  const flyerFeatures = [
    {
      title: 'RFID Tagging Massal (500 Tag)',
      desc: 'Cetak & registrasi hingga 500 EPC UHF dalam 1 transaksi dengan proteksi kuota GRN otomatis.',
    },
    {
      title: 'Master Box Multi-Level',
      desc: 'Kelola Master Carton & Inner Box dengan preset satuan ½ Lusin, 1 Lusin, 1 Kodi, hingga 1 Gross.',
    },
    {
      title: 'Putaway & Expand Kapasitas Rak',
      desc: 'Proteksi kapasitas rak real-time (tag + box) lengkap dengan ekspansi kapasitas 1-klik.',
    },
    {
      title: 'Gate Security & Alarm Live',
      desc: 'Verifikasi Gate Pass AUTHORIZED_OUT di pos satpam dengan deteksi lintasan antena otomatis.',
    },
    {
      title: 'Kasir POS, Retur & Pengiriman B2B',
      desc: 'Checkout satuan atau Master Box utuh dengan rincian kemasan lengkap di invoice & surat jalan.',
    },
    {
      title: 'Aset, Opname & Jurnal Akuntansi',
      desc: 'Pelacakan aset, stock opname handheld, audit log login lengkap, dan jurnal double-entry seimbang.',
    },
  ];

  const handleCopyFlyerLink = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.origin);
      showNotification?.('Tautan portal DIGI WMS berhasil disalin ke clipboard!', 'success');
    } catch {
      showNotification?.('Tautan flyer promosi siap dibagikan!', 'success');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <Badge variant="secondary" className="mb-2">Materi Promosi Resmi</Badge>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Flyer Promosi DIGI WMS</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Brosur ringkas fitur unggulan DIGI WMS untuk presentasi klien atau dibagikan via WhatsApp.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleCopyFlyerLink}>
            <ArrowUpRight className="h-4 w-4 mr-1" /> Salin Tautan
          </Button>
          <Button asChild size="sm">
            <a
              href="https://wa.me/628999802026?text=Halo%20DIGI%20WMS,%20saya%20tertarik%20dengan%20paket%20WMS%20Rp149rb/bulan"
              target="_blank"
              rel="noreferrer"
            >
              Hubungi WhatsApp
            </a>
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden border-border shadow-sm">
        <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white p-6 sm:p-10">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-2xl space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="bg-amber-400 text-slate-950 hover:bg-amber-400 font-bold">
                  PROMO SPESIAL
                </Badge>
                <Badge variant="outline" className="border-white/25 text-blue-100">
                  Cloud Web + UHF RFID + POS
                </Badge>
              </div>
              <h3 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
                DIGI WMS — Smart RFID Warehouse &amp; POS
              </h3>
              <p className="text-sm sm:text-base text-blue-100/90 leading-relaxed">
                Solusi manajemen gudang end-to-end berbasis RFID UHF &amp; Master Box: mulai dari penerimaan GRN, putaway rak berproteksi kapasitas, pengiriman B2B, kasir POS, keamanan gerbang, hingga laporan akuntansi.
              </p>
            </div>

            <div className="shrink-0 rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md p-5 text-center min-w-[220px]">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-blue-200">
                Paket Langganan Mulai
              </p>
              <p className="text-3xl font-black text-amber-400 mt-1">
                Rp149rb<span className="text-sm font-medium text-blue-100">/bln</span>
              </p>
              <p className="text-xs text-blue-100/80 mt-1">Gratis setup awal &amp; demo online</p>
              <div className="mt-3 pt-3 border-t border-white/15 text-xs space-y-0.5">
                <p className="font-bold text-white">+62 89-9980-2026</p>
                <p className="text-blue-200">admin@digiwms.com</p>
              </div>
            </div>
          </div>
        </div>

        <CardContent className="p-6 sm:p-8 space-y-6 bg-card">
          <div>
            <h4 className="text-sm font-bold uppercase tracking-wider text-muted-foreground mb-4">
              6 Keunggulan Utama Sistem
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {flyerFeatures.map((item, idx) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-border bg-muted/30 p-4 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-bold">
                      {idx + 1}
                    </span>
                    <h5 className="font-semibold text-sm text-foreground">{item.title}</h5>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Siap Pakai untuk Gudang Retail, Konveksi, Distribusi &amp; Manufaktur
                </p>
                <p className="text-xs text-muted-foreground">
                  Mendukung RBAC multi-role (Admin, Supervisor, Gudang, Operator, Kasir, Security).
                </p>
              </div>
            </div>
            <Button asChild size="sm" className="shrink-0">
              <a
                href="https://wa.me/628999802026?text=Halo%20DIGI%20WMS,%20saya%20ingin%20berlangganan%20WMS%20Rp149rb/bulan"
                target="_blank"
                rel="noreferrer"
              >
                Pesan Demo &amp; Promo
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
