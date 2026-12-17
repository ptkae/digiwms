import React, { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wrench,
} from 'lucide-react';
import { API_BASE_URL } from '../../config/api';
import { tokenStorageKey } from '../../config/authSession';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input, Label } from '@/components/ui/input';

const formatIDR = (val) =>
  `Rp ${Number(val || 0).toLocaleString('id-ID')}`;

export default function AssetsPage({ showNotification, currentUser }) {
  const isSecurityReadOnly = String(currentUser?.role || '').toUpperCase() === 'SECURITY';
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    total_assets: 0,
    available_count: 0,
    borrowed_count: 0,
    maintenance_count: 0,
    total_acquisition_value: 0,
    total_accumulated_depreciation: 0,
    total_book_value: 0,
  });
  const [loading, setLoading] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    asset_code: '',
    name: '',
    category: 'Operasional Gudang',
    epc: '',
    location_code: 'GUDANG-UTAMA',
    pic_name: currentUser?.full_name || 'Admin Gudang',
    acquisition_date: new Date().toISOString().slice(0, 10),
    acquisition_cost: 5000000,
    useful_life_years: 5,
    salvage_value: 500000,
  });

  const [loanAsset, setLoanAsset] = useState(null);
  const [loanForm, setLoanForm] = useState({
    borrower_name: '',
    department: 'Operasional',
    due_date: '',
    notes: '',
  });

  const [maintAsset, setMaintAsset] = useState(null);
  const [maintForm, setMaintForm] = useState({
    service_type: 'Kalibrasi / Servis Berkala',
    cost: 0,
    performed_by: 'Teknisi Internal',
    notes: '',
    set_status: 'MAINTENANCE',
  });

  const [detailAsset, setDetailAsset] = useState(null);
  const [detailHistory, setDetailHistory] = useState({ loans: [], maintenances: [] });
  const [editAsset, setEditAsset] = useState(null);
  const [editForm, setEditForm] = useState({
    asset_code: '',
    name: '',
    category: 'Operasional Gudang',
    epc: '',
    location_code: 'GUDANG-UTAMA',
    pic_name: 'Admin Gudang',
    status: 'TERSEDIA',
    acquisition_date: new Date().toISOString().slice(0, 10),
    acquisition_cost: 0,
    useful_life_years: 5,
    salvage_value: 0,
  });
  const [busy, setBusy] = useState(false);

  const authHeaders = (withJson = true) => {
    const token = globalThis.localStorage?.getItem(tokenStorageKey);
    return {
      ...(withJson ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal memuat data aset.');
      setItems(json.data?.items || []);
      if (json.data?.summary) setSummary(json.data.summary);
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [showNotification]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(createForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal menambah aset.');
      showNotification?.('Aset baru berhasil didaftarkan!', 'success');
      setShowCreateModal(false);
      setCreateForm((prev) => ({ ...prev, asset_code: '', name: '', epc: '' }));
      await loadAssets();
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (asset) => {
    setEditAsset(asset);
    setEditForm({
      asset_code: asset.asset_code || '',
      name: asset.name || '',
      category: asset.category || 'Operasional Gudang',
      epc: asset.epc || '',
      location_code: asset.location_code || 'GUDANG-UTAMA',
      pic_name: asset.pic_name || 'Admin Gudang',
      status: asset.status || 'TERSEDIA',
      acquisition_date: asset.acquisition_date
        ? String(asset.acquisition_date).slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      acquisition_cost: Number(asset.acquisition_cost || 0),
      useful_life_years: Number(asset.useful_life_years || 5),
      salvage_value: Number(asset.salvage_value || 0),
    });
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editAsset) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets/${encodeURIComponent(editAsset.id)}`, {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify(editForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal memperbarui detail aset.');
      showNotification?.(`Detail aset ${editForm.asset_code} berhasil diperbarui.`, 'success');
      setEditAsset(null);
      if (detailAsset && detailAsset.id === editAsset.id) {
        setDetailAsset(null);
      }
      await loadAssets();
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (!loanAsset) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets/${encodeURIComponent(loanAsset.id)}/checkout`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(loanForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal meminjam aset.');
      showNotification?.(`Aset ${loanAsset.asset_code} dipinjamkan ke ${loanForm.borrower_name}.`, 'success');
      setLoanAsset(null);
      setLoanForm({ borrower_name: '', department: 'Operasional', due_date: '', notes: '' });
      await loadAssets();
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReturn = async (asset) => {
    if (!window.confirm(`Konfirmasi pengembalian aset ${asset.asset_code} (${asset.name})?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets/${encodeURIComponent(asset.id)}/return`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ condition_notes: 'Dikembalikan dalam kondisi baik' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal mengembalikan aset.');
      showNotification?.(`Aset ${asset.asset_code} sudah kembali TERSEDIA.`, 'success');
      await loadAssets();
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMaintenance = async (e) => {
    e.preventDefault();
    if (!maintAsset) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets/${encodeURIComponent(maintAsset.id)}/maintenance`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(maintForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal mencatat maintenance.');
      showNotification?.('Catatan maintenance aset tersimpan.', 'success');
      setMaintAsset(null);
      await loadAssets();
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAsset = async (asset) => {
    const actionText = asset.status === 'NONAKTIF' ? 'mengaktifkan kembali' : 'menonaktifkan';
    if (!window.confirm(`Yakin ingin ${actionText} aset ${asset.asset_code} (${asset.name})?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets/${encodeURIComponent(asset.id)}/toggle`, {
        method: 'PATCH',
        headers: authHeaders(false),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal mengubah status aset.');
      showNotification?.(json.message || 'Status aset diperbarui.', 'success');
      await loadAssets();
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAsset = async (asset) => {
    if (!window.confirm(`HAPUS PERMANEN aset ${asset.asset_code} (${asset.name}) beserta riwayat pinjam & servisnya?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assets/${encodeURIComponent(asset.id)}`, {
        method: 'DELETE',
        headers: authHeaders(false),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal menghapus aset.');
      showNotification?.(json.message || `Aset ${asset.asset_code} berhasil dihapus.`, 'success');
      if (detailAsset?.id === asset.id) setDetailAsset(null);
      await loadAssets();
    } catch (err) {
      showNotification?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (asset) => {
    setDetailAsset(asset);
    setDetailHistory({ loans: [], maintenances: [] });
    try {
      const res = await fetch(`${API_BASE_URL}/assets/${encodeURIComponent(asset.id)}/history`);
      const json = await res.json();
      if (res.ok && json.data) {
        setDetailHistory(json.data);
      }
    } catch {
      // ignore history load error
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-foreground">
            <Briefcase className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Manajemen Aset Perusahaan</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Pelacakan aset operasional (laptop, handheld, forklift), peminjaman, maintenance, dan penyusutan garis lurus.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={loadAssets} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {!isSecurityReadOnly && (
            <Button type="button" size="sm" onClick={() => setShowCreateModal(true)}>
              <Plus className="h-4 w-4" />
              Tambah Aset
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Aset Terdaftar</CardDescription>
            <CardTitle className="text-2xl font-bold">{summary.total_assets} Unit</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Tersedia: {summary.available_count} · Dipinjam: {summary.borrowed_count}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Dalam Maintenance</CardDescription>
            <CardTitle className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              {summary.maintenance_count} Unit
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Aset sedang servis / kalibrasi
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Nilai Perolehan</CardDescription>
            <CardTitle className="text-xl font-bold">{formatIDR(summary.total_acquisition_value)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Akumulasi Penyusutan: {formatIDR(summary.total_accumulated_depreciation)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Nilai Buku Bersih</CardDescription>
            <CardTitle className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatIDR(summary.total_book_value)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Metode garis lurus (Straight-Line)
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar Aset &amp; Status Peminjaman</CardTitle>
          <CardDescription>
            Pantau penanggung jawab (PIC), lokasi, status pinjam, dan nilai buku setiap aset.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={items}
            columns={[
              {
                accessorKey: 'asset_code',
                header: 'Kode & Nama Aset',
                cell: ({ row }) => (
                  <div>
                    <p className="font-mono font-bold text-xs text-foreground">{row.original.asset_code}</p>
                    <p title={row.original.name || ''} className="max-w-[200px] sm:max-w-[260px] truncate text-sm font-medium text-foreground">{row.original.name}</p>
                    {row.original.epc && (
                      <p className="font-mono text-[10px] text-muted-foreground">EPC: {row.original.epc}</p>
                    )}
                  </div>
                ),
              },
              {
                accessorKey: 'category',
                header: 'Kategori & Lokasi',
                cell: ({ row }) => (
                  <div className="text-xs">
                    <p className="font-medium">{row.original.category}</p>
                    <p className="text-muted-foreground">{row.original.location_code} · PIC: {row.original.pic_name}</p>
                  </div>
                ),
              },
              {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => {
                  const st = row.original.status;
                  const cls =
                    st === 'TERSEDIA'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : st === 'DIPINJAM'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : st === 'NONAKTIF'
                      ? 'border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-400'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300';
                  return (
                    <div className="space-y-1">
                      <Badge variant="outline" className={cls}>{st}</Badge>
                      {row.original.active_loan && (
                        <p className="text-[10px] text-muted-foreground">
                          Oleh: {row.original.active_loan.borrower_name}
                        </p>
                      )}
                    </div>
                  );
                },
              },
              {
                accessorKey: 'book_value',
                header: 'Nilai Buku',
                cell: ({ row }) => (
                  <div className="text-xs font-mono">
                    <p className="font-bold text-foreground">{formatIDR(row.original.book_value)}</p>
                    <p className="text-[10px] text-muted-foreground">
                      Susut/thn: {formatIDR(row.original.annual_depreciation)}
                    </p>
                  </div>
                ),
              },
              {
                id: 'actions',
                header: 'Aksi',
                cell: ({ row }) => {
                  const a = row.original;
                  return (
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => openDetail(a)}>
                        <ClipboardList className="h-3.5 w-3.5 mr-1" /> Detail
                      </Button>
                      {!isSecurityReadOnly && (
                        <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => openEdit(a)}>
                          <Pencil className="h-3 w-3 mr-1" /> Edit
                        </Button>
                      )}
                      {!isSecurityReadOnly && a.status === 'TERSEDIA' && (
                        <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setLoanAsset(a)}>
                          Pinjam
                        </Button>
                      )}
                      {!isSecurityReadOnly && a.status === 'DIPINJAM' && (
                        <Button type="button" variant="default" size="sm" className="h-7 px-2 text-xs" onClick={() => handleReturn(a)}>
                          <RotateCcw className="h-3 w-3 mr-1" /> Kembalikan
                        </Button>
                      )}
                      {!isSecurityReadOnly && a.status !== 'NONAKTIF' && (
                        <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setMaintAsset(a)}>
                          <Wrench className="h-3 w-3 mr-1" /> Servis
                        </Button>
                      )}
                      {!isSecurityReadOnly && a.status !== 'DIPINJAM' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleToggleAsset(a)}
                          className={`h-7 px-2 text-xs ${
                            a.status === 'NONAKTIF'
                              ? 'text-emerald-600 hover:text-emerald-700'
                              : 'text-amber-600 hover:text-amber-700'
                          }`}
                        >
                          <Power className="h-3 w-3 mr-1" /> {a.status === 'NONAKTIF' ? 'Aktifkan' : 'Nonaktifkan'}
                        </Button>
                      )}
                      {!isSecurityReadOnly && a.status !== 'DIPINJAM' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleDeleteAsset(a)}
                          className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3 mr-1" /> Hapus
                        </Button>
                      )}
                    </div>
                  );
                },
              },
            ]}
            searchPlaceholder="Cari kode aset, nama, EPC, atau PIC..."
            filters={[
              {
                key: 'status',
                label: 'Status',
                options: [
                  { value: 'TERSEDIA', label: 'TERSEDIA' },
                  { value: 'DIPINJAM', label: 'DIPINJAM' },
                  { value: 'MAINTENANCE', label: 'MAINTENANCE' },
                  { value: 'NONAKTIF', label: 'NONAKTIF' },
                ],
              },
            ]}
            emptyMessage="Belum ada aset terdaftar. Klik 'Tambah Aset' untuk memulai."
          />
        </CardContent>
      </Card>

      {/* Modal Tambah Aset */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setShowCreateModal(false)}>
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-background" onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <CardTitle>Daftarkan Aset Baru</CardTitle>
              <CardDescription>Catat perangkat keras, kendaraan gudang, atau perlengkapan kantor beserta estimasi penyusutan.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Kode Aset (Opsional)</Label>
                    <div className="flex gap-2">
                      <Input placeholder="Auto AST-2026-..." value={createForm.asset_code} onChange={(e) => setCreateForm({ ...createForm, asset_code: e.target.value.toUpperCase() })} />
                      <Button
                        type="button"
                        variant="outline"
                        className="shrink-0"
                        onClick={() => {
                          const code = `AST-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
                          setCreateForm((prev) => ({ ...prev, asset_code: code }));
                        }}
                      >
                        Generate
                      </Button>
                    </div>
                  </div>
                  <div>
                    <Label>Nama Aset *</Label>
                    <Input required placeholder="Handheld Zebra MC33" value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Kategori</Label>
                    <Input value={createForm.category} onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })} />
                  </div>
                  <div>
                    <Label>EPC RFID (Opsional)</Label>
                    <Input className="font-mono" maxLength={24} placeholder="24 digit Hex" value={createForm.epc} onChange={(e) => setCreateForm({ ...createForm, epc: e.target.value.toUpperCase() })} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Lokasi</Label>
                    <Input value={createForm.location_code} onChange={(e) => setCreateForm({ ...createForm, location_code: e.target.value })} />
                  </div>
                  <div>
                    <Label>Penanggung Jawab (PIC)</Label>
                    <Input value={createForm.pic_name} onChange={(e) => setCreateForm({ ...createForm, pic_name: e.target.value })} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label>Tgl Perolehan</Label>
                    <Input type="date" value={createForm.acquisition_date} onChange={(e) => setCreateForm({ ...createForm, acquisition_date: e.target.value })} />
                  </div>
                  <div>
                    <Label>Harga Perolehan (Rp)</Label>
                    <Input type="number" min={0} value={createForm.acquisition_cost} onChange={(e) => setCreateForm({ ...createForm, acquisition_cost: e.target.value })} />
                  </div>
                  <div>
                    <Label>Umur Ekonomis (Thn)</Label>
                    <Input type="number" min={1} max={50} value={createForm.useful_life_years} onChange={(e) => setCreateForm({ ...createForm, useful_life_years: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label>Nilai Residu / Sisa (Rp)</Label>
                  <Input type="number" min={0} value={createForm.salvage_value} onChange={(e) => setCreateForm({ ...createForm, salvage_value: e.target.value })} />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t">
                  <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)}>Batal</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Aset'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modal Pinjam Aset */}
      {loanAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setLoanAsset(null)}>
          <Card className="w-full max-w-md bg-background" onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <CardTitle>Pinjam Aset · {loanAsset.asset_code}</CardTitle>
              <CardDescription>{loanAsset.name}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCheckout} className="space-y-3">
                <div>
                  <Label>Nama Peminjam *</Label>
                  <Input required placeholder="Contoh: Andi (Staff Gudang)" value={loanForm.borrower_name} onChange={(e) => setLoanForm({ ...loanForm, borrower_name: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Departemen</Label>
                    <Input value={loanForm.department} onChange={(e) => setLoanForm({ ...loanForm, department: e.target.value })} />
                  </div>
                  <div>
                    <Label>Batas Kembali</Label>
                    <Input type="date" value={loanForm.due_date} onChange={(e) => setLoanForm({ ...loanForm, due_date: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label>Catatan</Label>
                  <Input placeholder="Keperluan peminjaman..." value={loanForm.notes} onChange={(e) => setLoanForm({ ...loanForm, notes: e.target.value })} />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t">
                  <Button type="button" variant="outline" onClick={() => setLoanAsset(null)}>Batal</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Memproses...' : 'Konfirmasi Pinjam'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modal Maintenance Aset */}
      {maintAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setMaintAsset(null)}>
          <Card className="w-full max-w-md bg-background" onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <CardTitle>Catat Maintenance · {maintAsset.asset_code}</CardTitle>
              <CardDescription>{maintAsset.name}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleMaintenance} className="space-y-3">
                <div>
                  <Label>Jenis Perawatan / Servis *</Label>
                  <Input required value={maintForm.service_type} onChange={(e) => setMaintForm({ ...maintForm, service_type: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Biaya (Rp)</Label>
                    <Input type="number" min={0} value={maintForm.cost} onChange={(e) => setMaintForm({ ...maintForm, cost: e.target.value })} />
                  </div>
                  <div>
                    <Label>Teknisi / Vendor</Label>
                    <Input value={maintForm.performed_by} onChange={(e) => setMaintForm({ ...maintForm, performed_by: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label>Status Setelah Catat</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={maintForm.set_status}
                    onChange={(e) => setMaintForm({ ...maintForm, set_status: e.target.value })}
                  >
                    <option value="MAINTENANCE">Sedang Maintenance (Tidak bisa dipinjam)</option>
                    <option value="TERSEDIA">Selesai Servis (Kembali Tersedia)</option>
                  </select>
                </div>
                <div>
                  <Label>Catatan</Label>
                  <Input placeholder="Detail perbaikan..." value={maintForm.notes} onChange={(e) => setMaintForm({ ...maintForm, notes: e.target.value })} />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t">
                  <Button type="button" variant="outline" onClick={() => setMaintAsset(null)}>Batal</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Catatan'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modal Detail & Riwayat Aset */}
      {detailAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setDetailAsset(null)}>
          <Card className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-background" onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Badge variant="outline" className="font-mono mb-1">{detailAsset.asset_code}</Badge>
                  <CardTitle>{detailAsset.name}</CardTitle>
                  <CardDescription>{detailAsset.category} · Lokasi: {detailAsset.location_code}</CardDescription>
                </div>
                <div className="flex items-center gap-1">
                  {!isSecurityReadOnly && (
                    <Button type="button" variant="outline" size="sm" onClick={() => openEdit(detailAsset)}>
                      <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDetailAsset(null)}>✕</Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border bg-muted/30 p-3">
                <div>
                  <p className="text-muted-foreground">Perolehan</p>
                  <p className="font-bold font-mono">{formatIDR(detailAsset.acquisition_cost)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Susut / Tahun</p>
                  <p className="font-bold font-mono">{formatIDR(detailAsset.annual_depreciation)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Akumulasi Susut</p>
                  <p className="font-bold font-mono text-amber-600">{formatIDR(detailAsset.accumulated_depreciation)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Nilai Buku</p>
                  <p className="font-bold font-mono text-emerald-600">{formatIDR(detailAsset.book_value)}</p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-bold text-sm">Riwayat Peminjaman ({detailHistory.loans.length})</h4>
                {detailHistory.loans.length === 0 ? (
                  <p className="text-muted-foreground">Belum pernah dipinjam.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detailHistory.loans.map((l) => (
                      <div key={l.id} className="rounded-lg border p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold">{l.borrower_name} ({l.department})</p>
                          <p className="text-muted-foreground">Pinjam: {new Date(l.borrowed_at).toLocaleString('id-ID')}</p>
                        </div>
                        <Badge variant={l.returned_at ? 'secondary' : 'outline'}>
                          {l.returned_at ? 'Dikembalikan' : 'Aktif Dipinjam'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="font-bold text-sm">Riwayat Maintenance ({detailHistory.maintenances.length})</h4>
                {detailHistory.maintenances.length === 0 ? (
                  <p className="text-muted-foreground">Belum ada riwayat maintenance.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detailHistory.maintenances.map((m) => (
                      <div key={m.id} className="rounded-lg border p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold">{m.service_type} — {m.performed_by}</p>
                          <p className="text-muted-foreground">{m.notes || '-'}</p>
                        </div>
                        <span className="font-mono font-bold">{formatIDR(m.cost)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
      {/* Modal Edit Detail Aset */}
      {editAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setEditAsset(null)}>
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-background" onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <CardTitle>Edit Detail Aset · {editAsset.asset_code}</CardTitle>
              <CardDescription>Perbarui identitas aset, PIC, lokasi, status, dan parameter penyusutan.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleUpdate} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Kode Aset *</Label>
                    <Input required value={editForm.asset_code} onChange={(e) => setEditForm({ ...editForm, asset_code: e.target.value.toUpperCase() })} />
                  </div>
                  <div>
                    <Label>Nama Aset *</Label>
                    <Input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Kategori</Label>
                    <Input value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })} />
                  </div>
                  <div>
                    <Label>EPC RFID (Opsional)</Label>
                    <Input className="font-mono" maxLength={24} placeholder="24 digit Hex" value={editForm.epc} onChange={(e) => setEditForm({ ...editForm, epc: e.target.value.toUpperCase() })} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label>Lokasi</Label>
                    <Input value={editForm.location_code} onChange={(e) => setEditForm({ ...editForm, location_code: e.target.value })} />
                  </div>
                  <div>
                    <Label>PIC</Label>
                    <Input value={editForm.pic_name} onChange={(e) => setEditForm({ ...editForm, pic_name: e.target.value })} />
                  </div>
                  <div>
                    <Label>Status</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm"
                      value={editForm.status}
                      onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    >
                      <option value="TERSEDIA">TERSEDIA</option>
                      <option value="DIPINJAM">DIPINJAM</option>
                      <option value="MAINTENANCE">MAINTENANCE</option>
                      <option value="NONAKTIF">NONAKTIF</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label>Tgl Perolehan</Label>
                    <Input type="date" value={editForm.acquisition_date} onChange={(e) => setEditForm({ ...editForm, acquisition_date: e.target.value })} />
                  </div>
                  <div>
                    <Label>Harga Perolehan (Rp)</Label>
                    <Input type="number" min={0} value={editForm.acquisition_cost} onChange={(e) => setEditForm({ ...editForm, acquisition_cost: e.target.value })} />
                  </div>
                  <div>
                    <Label>Umur Ekonomis (Thn)</Label>
                    <Input type="number" min={1} max={50} value={editForm.useful_life_years} onChange={(e) => setEditForm({ ...editForm, useful_life_years: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label>Nilai Residu / Sisa (Rp)</Label>
                  <Input type="number" min={0} value={editForm.salvage_value} onChange={(e) => setEditForm({ ...editForm, salvage_value: e.target.value })} />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t">
                  <Button type="button" variant="outline" onClick={() => setEditAsset(null)}>Batal</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Perubahan'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
