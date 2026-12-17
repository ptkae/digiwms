import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ClipboardCheck, ClipboardList, Package, PackageCheck, Plus, RefreshCw, ScanLine, Search, Send } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { pickingRequest, validatePickingSelection } from './api';
import { inboundRequest } from '../inbound/api';
import { connectWebSerialReader, isWebSerialSupported } from '../../utils/rfidHardware';
import CancellationDialog, { CancellationAudit } from './CancellationDialog';
import PackingDetailsDialog from './PackingDetailsDialog';

const columns = [
  { status: 'MENUNGGU_PICKING', label: 'Menunggu Picking', tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-400', icon: Package },
  { status: 'SEDANG_DIAMBIL', label: 'Sedang Diambil', tone: 'bg-blue-500/15 text-blue-700 dark:text-blue-400', icon: ScanLine },
  { status: 'SIAP_PACKING', label: 'Siap Packing', tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400', icon: PackageCheck },
  { status: 'DIKIRIM', label: 'Dikirim / Kurir', tone: 'bg-violet-500/15 text-violet-700 dark:text-violet-400', icon: Send },
];

const button = 'inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50';
const primary = `${button} bg-primary text-primary-foreground shadow-sm hover:bg-primary/90`;
const secondary = `${button} border border-input bg-background text-foreground shadow-sm hover:bg-accent hover:text-accent-foreground`;
const input = 'flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

function Progress({ order }) {
  return (
    <div>
      <div className="mb-1 flex flex-wrap justify-between gap-1 text-xs font-semibold text-slate-600">
        <span>EPC tervalidasi</span>
        <span>{order.picked_qty}/{order.requested_qty}</span>
      </div>
      <progress className="h-2 w-full rounded-full accent-blue-600" aria-label="Progres picking" value={order.picked_qty} max={order.requested_qty} />
    </div>
  );
}

function RackList({ locations }) {
  if (!locations.length) return <p className="text-xs text-slate-500">Tidak ada unit tersedia di rak</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {locations.map(rack => (
        <li key={rack.id} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
          {rack.code} · {rack.name} · {rack.available_qty} unit
        </li>
      ))}
    </ul>
  );
}

function OrderCard({ order, column, open, switchTab }) {
  const shipped = order.status === 'DIKIRIM';
  const exited = order.shipping_stage === 'EXITED';
  const ready = order.status === 'SIAP_PACKING';
  const complete = order.packing_status === 'SELESAI_PACKING';
  const picked = order.lines.every(line => line.picked_qty === line.requested_qty);
  const action = ready ? 'Checklist Packing' : order.status === 'MENUNGGU_PICKING' ? 'Mulai Picking' : 'Lanjut Picking';
  const badgeText = shipped
    ? (exited ? 'Keluar Gerbang RFID' : 'Diserahkan ke Kurir')
    : complete
    ? 'Packing Selesai'
    : column.label;
  const badgeTone = shipped
    ? (exited ? 'bg-emerald-600 text-white' : 'bg-violet-600 text-white')
    : complete
    ? 'bg-emerald-700 text-white'
    : column.tone;

  return (
    <article className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm" aria-label={order.order_number}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="break-all font-bold text-foreground">{order.order_number}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeTone}`}>{badgeText}</span>
      </div>
      <ul className="space-y-2.5">
        {order.lines.map(line => (
          <li key={line.product_id} className="space-y-1">
            <p className="text-sm font-medium text-foreground">{line.product_name} <span className="text-muted-foreground">· {line.sku}</span></p>
            <p className="text-xs text-muted-foreground">{line.picked_qty}/{line.requested_qty} unit</p>
            {line.picked_qty < line.requested_qty && <RackList locations={line.locations} />}
            {!ready && line.shortage_qty > 0 && (
              <p className="rounded-md bg-amber-500/15 px-2 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                Kekurangan stok · {line.shortage_qty} unit
              </p>
            )}
            {line.scans.length > 0 && <p className="text-xs text-muted-foreground">Rak scan: {[...new Set(line.scans.map(scan => scan.location_code))].join(', ')}</p>}
          </li>
        ))}
      </ul>
      <Progress order={order} />
      <div className="flex flex-wrap gap-2">
        <button className={secondary} onClick={() => open(order.id, 'detail')}>Detail</button>
        {!shipped && complete && switchTab && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700 transition-colors"
            onClick={() => switchTab('pengiriman')}
          >
            <Send size={14} /> Buat Pengiriman →
          </button>
        )}
        {!shipped && !complete && (
          <button className={primary} disabled={ready && !picked} onClick={() => open(order.id, ready ? 'packing' : 'scan')}>{action}</button>
        )}
        {order.can_cancel === true && (
          <Button type="button" variant="destructive" size="sm" onClick={() => open(order.id, 'cancel')}>Batalkan Pesanan</Button>
        )}
      </div>
    </article>
  );
}

function CancelledOrders({ orders, open }) {
  return (
    <section aria-label="Riwayat pesanan dibatalkan" className="space-y-3">
      {orders.map(order => (
        <article key={order.id} aria-label={order.order_number} className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="break-all font-semibold">{order.order_number}</h3>
            <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">Dibatalkan</span>
          </div>
          <ul className="space-y-1 text-sm">
            {order.lines.map(line => (
              <li key={line.product_id}>{line.product_name} · {line.sku} · {line.requested_qty} unit diminta</li>
            ))}
          </ul>
          <CancellationAudit audit={order.cancellation} />
          <button type="button" className={secondary} onClick={() => open(order.id, 'detail')}>Detail</button>
        </article>
      ))}
      {!orders.length && <p className="text-sm text-muted-foreground">Tidak ada pesanan dibatalkan yang sesuai.</p>}
    </section>
  );
}

function ScanHistory({ lines }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><ClipboardCheck size={18} /> Riwayat scan</h3>
      <ul className="space-y-3">
        {lines.map(line => (
          <li className="space-y-1.5" key={line.product_id}>
            <div className="flex items-start gap-2 text-sm font-medium">
              {line.picked_qty === line.requested_qty && <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-700" size={16} aria-label="Lengkap" />}
              <span>{line.sku} · {line.product_name} · {line.picked_qty}/{line.requested_qty} unit</span>
            </div>
            <ul className="space-y-1">
              {line.scans.map(scan => (
                <li key={scan.id} className="flex flex-wrap gap-x-2 text-xs text-slate-600">
                  <code className="break-all font-semibold text-slate-800">{scan.epc}</code>
                  <span>{scan.location_code} · {scan.location_name} · {scan.active ? 'Tervalidasi' : 'Reservasi dilepas'}</span>
                </li>
              ))}
              {!line.scans.length && <li className="text-xs text-slate-500">Belum ada EPC tervalidasi.</li>}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CandidateChecklist({ lines, loaded, selected, setSelected, disabled, rackBoxes = [], onUnpackBox, unpackingBoxId }) {
  const candidates = lines.flatMap(line => line.candidates ?? []);
  return (
    <section className="space-y-2" aria-labelledby="picking-candidates">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="picking-candidates" className="text-xs font-semibold uppercase text-slate-600">Pilih EPC Barang</h3>
        <div className="flex items-center gap-3 text-xs font-semibold">
          <button type="button" className="text-blue-700 hover:underline disabled:opacity-50" disabled={disabled || !candidates.length}
            onClick={() => setSelected(candidates.map(candidate => candidate.epc))}>Pilih Semua</button>
          <button type="button" className="text-slate-600 hover:underline disabled:opacity-50" disabled={disabled || !selected.length}
            onClick={() => setSelected([])}>Bersihkan</button>
        </div>
      </div>
      <p className="text-xs text-slate-600">Pilih EPC dari data sistem untuk simulasi Picking.</p>
      {lines.filter(line => line.remaining_qty > 0).map(line => {
        const lineBoxes = rackBoxes.filter(
          b => b.status === 'IN_RACK' && (String(b.product_id) === String(line.product_id) || b.sku === line.sku)
        );
        return (
          <fieldset className="space-y-1.5" key={line.product_id} disabled={disabled}>
            <legend className="text-sm font-semibold">{line.sku} · {line.product_name}</legend>
            <RackList locations={line.locations} />
            <p className="text-xs text-slate-600">
              Sisa kebutuhan {line.remaining_qty} unit · Stok tersedia {line.available_qty} unit
              {loaded && ` · ${line.candidates.length} EPC ditampilkan`}
            </p>
            {line.shortage_qty > 0 && (
              <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">
                Kekurangan stok {line.shortage_qty} unit. Lanjutkan Picking setelah stok tersedia.
              </p>
            )}
            {lineBoxes.length > 0 && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-2.5 space-y-1.5">
                <p className="text-[11px] font-semibold text-indigo-900">
                  📦 Tersedia {lineBoxes.length} Box di Rak untuk SKU ini (pecah ke Tag Satuan untuk langsung diambil):
                </p>
                <div className="space-y-1">
                  {lineBoxes.map(bx => (
                    <div key={bx.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 border border-indigo-100 text-xs">
                      <div>
                        <span className="font-mono font-bold text-indigo-700">{bx.box_code}</span>
                        <span className="text-slate-600"> · {bx.qty_per_box} unit · Rak {bx.location_code || '-'}</span>
                      </div>
                      <button
                        type="button"
                        disabled={disabled || unpackingBoxId === bx.id}
                        onClick={() => onUnpackBox?.(bx)}
                        className="rounded-md bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                      >
                        {unpackingBoxId === bx.id ? 'Memecah Box...' : 'Pecah Box & Ambil EPC'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {line.candidates?.length ? (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                {line.candidates.map(candidate => (
                  <label className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-lg p-2 text-xs hover:bg-white focus-within:bg-white" key={candidate.epc}>
                    <input type="checkbox" checked={selected.includes(candidate.epc)}
                      onChange={event => {
                        const checked = event.target.checked;
                        setSelected(previous => checked ? [...previous, candidate.epc] : previous.filter(epc => epc !== candidate.epc));
                      }} />
                    <code className="break-all font-semibold text-slate-800">{candidate.epc}</code>
                    <span>{candidate.location_code} · {candidate.location_name}</span>
                    <span className="ml-auto rounded bg-slate-200 px-1.5 py-0.5 font-semibold text-slate-700">{candidate.tag_status}</span>
                  </label>
                ))}
              </div>
            ) : loaded && <p className="text-xs text-slate-500">Belum ada EPC yang memenuhi syarat Picking untuk SKU ini.</p>}
          </fieldset>
        );
      })}
      {lines.length > 0 && !lines.some(line => line.remaining_qty > 0) && <p className="text-xs text-slate-500">Seluruh kebutuhan Picking telah terpenuhi.</p>}
    </section>
  );
}

function OrderDialog({ order, close, onScan, onReload, needsReload, notify, simulationMode = true, lastEvent }) {
  const dialog = useRef(null), inFlight = useRef(false);
  const candidateRequest = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [selection, setSelection] = useState([]);
  const [hardwareEpc, setHardwareEpc] = useState('');
  const [pickingSerialConnected, setPickingSerialConnected] = useState(false);
  const pickingSerialRef = useRef(null);

  useEffect(() => {
    if (!simulationMode && lastEvent?.topic === 'wms/picking/live-scan' && lastEvent?.payload?.epc) {
      const epc = String(lastEvent.payload.epc).trim().toUpperCase();
      setHardwareEpc(epc);
    }
  }, [lastEvent, simulationMode]);

  const togglePickingSerial = async () => {
    if (pickingSerialConnected && pickingSerialRef.current) {
      await pickingSerialRef.current.disconnect();
      pickingSerialRef.current = null;
      setPickingSerialConnected(false);
      return;
    }
    try {
      const conn = await connectWebSerialReader({
        onEpc: (epc) => {
          setHardwareEpc(epc);
          notify?.(`EPC dibaca dari USB Reader: ${epc}`, 'info');
        },
        onError: (err) => notify?.(err?.message || 'USB Serial Picking terputus.', 'error'),
        onDisconnect: () => {
          pickingSerialRef.current = null;
          setPickingSerialConnected(false);
        },
      });
      pickingSerialRef.current = conn;
      setPickingSerialConnected(true);
      notify?.('USB Serial Picking Reader terhubung!', 'success');
    } catch (err) {
      notify?.(err?.message || 'Gagal membuka USB Serial.', 'error');
    }
  };
  const [candidates, setCandidates] = useState({ lines: null, loading: true, error: '' });
  const [batchProgress, setBatchProgress] = useState(null);
  const [rackBoxes, setRackBoxes] = useState([]);
  const [unpackingBoxId, setUnpackingBoxId] = useState(null);
  const ready = !['MENUNGGU_PICKING', 'SEDANG_DIAMBIL'].includes(order.status);
  useEffect(() => {
    const trigger = document.activeElement;
    const element = dialog.current;
    element.showModal();
    return () => {
      element.close();
      if (trigger?.isConnected) trigger.focus();
    };
  }, []);

  const refreshRackBoxes = useCallback(async () => {
    try {
      const boxes = await inboundRequest('/boxes');
      if (Array.isArray(boxes)) setRackBoxes(boxes);
    } catch {
      // Abaikan jika endpoint boxes belum tersedia pada mock test
    }
  }, []);

  const refreshCandidates = useCallback(async () => {
    candidateRequest.current?.abort();
    const controller = new AbortController();
    candidateRequest.current = controller;
    setCandidates({ lines: null, loading: true, error: '' });
    void refreshRackBoxes();
    try {
      const data = await pickingRequest(`/orders/${order.id}/available-epcs`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (data?.order_id !== order.id || !Array.isArray(data.lines) || data.lines.some(line => !Array.isArray(line.candidates))) {
        throw new Error('Format daftar EPC Picking tidak valid.');
      }
      setCandidates({ lines: data.lines, loading: false, error: '' });
    } catch (error) {
      if (!controller.signal.aborted) setCandidates({ lines: null, loading: false, error: error.message });
    }
  }, [order.id, refreshRackBoxes]);

  async function handleUnpackBoxInPicking(bx) {
    if (!bx?.id || unpackingBoxId) return;
    setUnpackingBoxId(bx.id);
    try {
      await inboundRequest(`/boxes/${bx.id}/unpack`, 'POST', { mode: 'TO_UNIT' });
      notify?.(`Box ${bx.box_code} berhasil dipecah menjadi ${bx.qty_per_box} Tag RFID satuan di rak ${bx.location_code || ''}!`, 'success');
      await refreshPicking();
    } catch (err) {
      notify?.(err.message || 'Gagal memecah Box.', 'error');
    } finally {
      setUnpackingBoxId(null);
    }
  }

  useEffect(() => {
    if (!ready) void refreshCandidates();
    return () => candidateRequest.current?.abort();
  }, [ready, refreshCandidates]);

  async function refreshPicking() {
    setSelection([]);
    await Promise.all([onReload(order.id), refreshCandidates()]);
  }

  async function reload() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await refreshPicking();
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  async function submit(epcs) {
    if (inFlight.current || needsReload || ready || !epcs.length) return;
    inFlight.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const result = await validatePickingSelection(epcs, value => onScan(order.id, value),
        current => setBatchProgress({ current, total: epcs.length }));
      setNotice({
        text: `${result.succeeded} berhasil · ${result.failures.length} ditolak.${result.unattempted ? ` ${result.unattempted} EPC belum diproses.` : ''}`,
        error: Boolean(result.failures.length || result.interrupted),
        failures: result.failures,
        interrupted: result.interrupted,
      });
    } catch (error) {
      setNotice({ text: error.message, error: true });
      notify?.(error.message, 'error');
    } finally {
      setBatchProgress(null);
      await refreshPicking();
      setBusy(false);
      inFlight.current = false;
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="picking-dialog-title" onCancel={event => { event.preventDefault(); if (!inFlight.current) close(); }} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-auto rounded-2xl bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-900/50">
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-blue-700">{columns.find(column => column.status === order.status)?.label}</p>
            <h2 id="picking-dialog-title" className="break-all text-xl font-bold text-slate-900">{order.order_number}</h2>
          </div>
          <button className={secondary} disabled={busy} onClick={close}>Tutup</button>
        </div>
        <Progress order={order} />
        {!ready && (
          simulationMode ? (
            <div className="space-y-2">
              <button type="button" className={secondary} disabled={busy || candidates.loading} onClick={reload}>Muat Ulang Stok</button>
              {candidates.loading && <p role="status" className="text-xs text-slate-600">Memuat daftar EPC…</p>}
              {candidates.error && <p role="alert" className="text-sm text-red-800">{candidates.error}</p>}
              <CandidateChecklist lines={candidates.lines ?? order.lines} loaded={candidates.lines !== null}
                selected={selection} setSelected={setSelection}
                disabled={busy || needsReload || candidates.loading}
                rackBoxes={rackBoxes}
                onUnpackBox={handleUnpackBoxInPicking}
                unpackingBoxId={unpackingBoxId} />
              <p className="text-xs text-slate-600" aria-live="polite">{selection.length} EPC dipilih</p>
              <button type="button" className={primary} disabled={busy || needsReload || candidates.loading || !selection.length}
                onClick={() => submit(selection)}>
                <ScanLine size={16} /> Validasi Scan ({selection.length} EPC)
              </button>
            </div>
          ) : (
            <form
              className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5"
              onSubmit={async (e) => {
                e.preventDefault();
                const clean = hardwareEpc.trim().toUpperCase();
                if (!clean) return;
                await submit([clean]);
                setHardwareEpc('');
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-emerald-800">
                  Mode Hardware Live: Pindai EPC tag barang langsung menggunakan RFID Reader.
                </p>
                {isWebSerialSupported() && (
                  <button
                    type="button"
                    onClick={togglePickingSerial}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      pickingSerialConnected
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-50'
                    }`}
                  >
                    {pickingSerialConnected ? 'USB Serial Aktif (Putus)' : 'Konek USB Serial'}
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={hardwareEpc}
                  onChange={(e) => setHardwareEpc(e.target.value.toUpperCase())}
                  placeholder="Scan / masukkan 24 digit EPC..."
                  maxLength={24}
                  disabled={busy || needsReload}
                  className={input + ' font-mono'}
                />
                <button
                  type="submit"
                  className={primary + ' shrink-0'}
                  disabled={busy || needsReload || !hardwareEpc.trim()}
                >
                  <ScanLine size={16} /> Validasi Scan
                </button>
              </div>
            </form>
          )
        )}
        {batchProgress && <p role="status" className="text-sm text-slate-600">Memvalidasi EPC {batchProgress.current}/{batchProgress.total}…</p>}
        {needsReload && <p role="alert" className="text-sm text-red-800">Data terakhir pesanan belum dapat diperiksa. Muat ulang data sebelum memvalidasi EPC lagi.</p>}
        {notice && (
          <div role={notice.error ? 'alert' : 'status'} className={`space-y-1 rounded-lg px-3 py-2 text-sm ${notice.error ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'}`}>
            <p>{notice.text}</p>
            {notice.failures?.length > 0 && <ul className="list-disc space-y-1 pl-4">
              {notice.failures.map(failure => <li key={failure.epc} className="break-words">{failure.epc} · {failure.message}</li>)}
            </ul>}
            {notice.interrupted && <p className="break-words">Validasi berhenti pada {notice.interrupted.epc}. {notice.interrupted.message} Periksa riwayat scan untuk memastikan hasil EPC ini.</p>}
          </div>
        )}
        <ScanHistory lines={order.lines} />
      </div>
    </dialog>
  );
}

export default function PickingPackingPage({ searchQuery = '', showNotification, simulationMode = true, switchTab, lastEvent }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [packingStatus, setPackingStatus] = useState('');
  const [dialog, setDialog] = useState(null);
  const [unreconciledOrders, setUnreconciledOrders] = useState([]);
  const [expandedColumns, setExpandedColumns] = useState({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [products, setProducts] = useState([]);
  const [productsError, setProductsError] = useState('');
  const [availability, setAvailability] = useState(null);
  const [availabilityRevision, setAvailabilityRevision] = useState(0);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);
  const [newOrderForm, setNewOrderForm] = useState({
    order_number: `ORD-PICK-2026-${Math.floor(100 + Math.random() * 900)}`,
    product_id: '',
    requested_qty: 1,
  });
  const listRequest = useRef(null);
  const createInFlight = useRef(false);
  const productId = newOrderForm.product_id;
  const currentAvailability = availability?.productId === productId ? availability : null;
  const availableQty = currentAvailability?.quantity;
  const requestedQty = Number(newOrderForm.requested_qty);
  const validQuantity = Number.isInteger(requestedQty) && requestedQty > 0;
  const canCreate = validQuantity && availableQty !== undefined && requestedQty <= availableQty
    && newOrderForm.order_number.trim().length > 0;

  const load = useCallback(async () => {
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setError('');
    try {
      const data = await pickingRequest('/orders', { signal: controller.signal });
      if (controller.signal.aborted) return false;
      if (!Array.isArray(data)) throw new Error('Format daftar pesanan tidak valid.');
      setOrders(data);
      setUnreconciledOrders([]);
      return true;
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
      return false;
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => { load(); return () => listRequest.current?.abort(); }, [load]);

  async function reloadOrder(orderId) {
    if (!await load()) {
      setUnreconciledOrders(previous => previous.includes(orderId) ? previous : [...previous, orderId]);
    }
  }

  async function scan(orderId, epc) {
    const response = await pickingRequest('/scan', { body: { order_id: orderId, epc } });
    if (response?.order?.id !== orderId || !Array.isArray(response.order.lines)
      || response.scan?.order_id !== orderId || response.scan.epc !== epc.trim().toUpperCase()) {
      throw new Error('Respons validasi EPC tidak lengkap.');
    }
    updateOrder(response.order);
    return response.order;
  }

  function updateOrder(updated) {
    listRequest.current?.abort();
    setLoading(false);
    setOrders(previous => previous.map(order => order.id === updated.id ? updated : order));
  }

  async function cancelOrder(order, body) {
    const data = await pickingRequest(`/orders/${encodeURIComponent(order.id)}/cancel`, { body });
    if (data?.id !== order.id || data.status !== 'DIBATALKAN' || !data.cancellation) {
      throw new Error('Respons pembatalan belum lengkap. Muat ulang pesanan untuk memeriksa status.');
    }
    updateOrder({ ...order, ...data });
    setPackingStatus('');
    setStatus('DIBATALKAN');
    setDialog(null);
    showNotification?.('Pesanan picking dibatalkan.', 'success');
    void load();
  }

  useEffect(() => {
    if (!showCreateModal) return;
    let current = true;
    inboundRequest('/products').then(prodList => {
      if (!current) return;
      if (!Array.isArray(prodList)) throw new Error('Format daftar produk tidak valid.');
      setProducts(prodList);
      setNewOrderForm(previous => prodList.some(product => product.id === previous.product_id) ? previous
        : { ...previous, product_id: prodList[0]?.id ?? '' });
    }).catch(error => {
      if (current) setProductsError(error.message);
    });
    return () => { current = false; };
  }, [showCreateModal]);

  useEffect(() => {
    if (!showCreateModal || !productId) return;
    const controller = new AbortController();
    pickingRequest(`/availability?product_id=${encodeURIComponent(productId)}`, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (data?.product_id !== productId || !Number.isInteger(data.available_qty) || data.available_qty < 0) {
        throw new Error('Format informasi stok Picking tidak valid.');
      }
      setAvailability({ productId, quantity: data.available_qty });
    }).catch(error => {
      if (!controller.signal.aborted) setAvailability({ productId, error: error.message });
    });
    return () => controller.abort();
  }, [showCreateModal, productId, availabilityRevision]);

  function openCreateOrderModal() {
    setProductsError('');
    setCreateError('');
    setAvailability(null);
    setShowCreateModal(true);
  }

  function refreshAvailability() {
    setAvailability(null);
    setAvailabilityRevision(revision => revision + 1);
  }

  async function handleCreatePickingOrder(event) {
    event.preventDefault();
    if (!canCreate || createInFlight.current) return;
    createInFlight.current = true;
    setCreating(true);
    setCreateError('');
    try {
      await pickingRequest('/orders', {
        body: {
          order_number: newOrderForm.order_number.trim(),
          lines: [
            {
              product_id: newOrderForm.product_id,
              requested_qty: requestedQty,
            },
          ],
        },
      });
      showNotification?.(`Pesanan picking ${newOrderForm.order_number} berhasil dibuat!`, 'success');
      setShowCreateModal(false);
      setNewOrderForm({
        order_number: `ORD-PICK-2026-${Math.floor(100 + Math.random() * 900)}`,
        product_id: products[0]?.id || '',
        requested_qty: 1,
      });
      await load();
    } catch (err) {
      setCreateError(err.message || 'Gagal membuat pesanan Picking.');
      refreshAvailability();
    } finally {
      createInFlight.current = false;
      setCreating(false);
    }
  }

  const terms = [searchQuery, search].join(' ').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = orders.filter(order => {
    if (packingStatus && (order.status !== 'SIAP_PACKING' || order.packing_status !== packingStatus)) return false;
    const searchable = [order.order_number, ...order.lines.flatMap(line => [line.sku, line.product_name])].join(' ').toLowerCase();
    return terms.every(term => searchable.includes(term));
  });
  const selected = dialog && orders.find(order => order.id === dialog.id);
  const openOrder = (id, mode) => setDialog({ id, mode });
  const closeOrder = () => setDialog(null);
  const history = status === 'DIBATALKAN';

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-foreground">
            <ClipboardList className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Picking &amp; Packing</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Pantau progres pengambilan barang, checklist packing, hingga serah terima kurir.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={primary} onClick={openCreateOrderModal}>
            <Plus size={16} /> Buat Pesanan Picking
          </button>
          <button className={secondary} disabled={loading} onClick={load}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Muat Ulang
          </button>
        </div>
      </header>
      <div className="flex flex-wrap gap-3">
        <label className="relative min-w-48 flex-1">
          <span className="sr-only">Cari nomor pesanan, SKU, atau produk</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
          <input className={`${input} pl-9`} placeholder="Cari nomor pesanan, SKU, atau produk" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <label>
          <span className="sr-only">Filter status packing</span>
          <select className={input} value={packingStatus} onChange={event => {
            setPackingStatus(event.target.value);
            if (event.target.value) setStatus('SIAP_PACKING');
          }}>
            <option value="">Semua Packing</option>
            <option value="MENUNGGU_PACKING">Menunggu Packing</option>
            <option value="SELESAI_PACKING">Packing Selesai</option>
          </select>
        </label>
        <label>
          <span className="sr-only">Filter status picking</span>
          <select className={input} value={status} onChange={event => {
            setStatus(event.target.value);
            if (event.target.value !== 'SIAP_PACKING') setPackingStatus('');
          }}>
            <option value="">Semua status</option>
            {columns.map(column => <option key={column.status} value={column.status}>{column.label}</option>)}
            <option value="DIBATALKAN">Dibatalkan</option>
          </select>
        </label>
      </div>
      {loading && <p className="text-sm text-slate-600" role="status">Memuat pesanan…</p>}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}{orders.length > 0 ? ' Daftar menampilkan hasil terakhir.' : ''}</p>}
      {!history && !loading && !error && !orders.length && <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Belum ada pesanan picking.</p>}
      {(orders.length > 0 || (!loading && !error)) && (history
        ? <CancelledOrders orders={matches.filter(order => order.status === 'DIBATALKAN')} open={openOrder} />
        : (
        <Tabs defaultValue="kanban" className="space-y-4">
          <TabsList>
            <TabsTrigger value="kanban">Papan Kanban</TabsTrigger>
            <TabsTrigger value="shipped" className="gap-1.5">
              <span>Tabel Pengiriman</span>
              <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10px]">
                {matches.filter(order => order.status === 'DIKIRIM').length}
              </Badge>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="kanban" className="mt-0">
            <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
              {columns.filter(column => !status || status === column.status).map(column => {
                const cards = matches.filter(order => order.status === column.status);
                const isExpanded = Boolean(expandedColumns[column.status]);
                const visibleCards = isExpanded ? cards : cards.slice(0, 5);
                const Icon = column.icon;
                return (
                  <section key={column.status} aria-label={column.label} className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
                      <span className={`rounded-lg p-1.5 ${column.tone}`}><Icon size={17} /></span>
                      {column.label} <span className="ml-auto text-xs text-slate-500">{cards.length}</span>
                    </h3>
                    <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
                      {visibleCards.map(order => <OrderCard key={order.id} order={order} column={column} open={openOrder} switchTab={switchTab} />)}
                      {!cards.length && <p className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-500">Tidak ada pesanan pada kolom ini.</p>}
                    </div>
                    {cards.length > 5 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedColumns(prev => ({
                            ...prev,
                            [column.status]: !prev[column.status],
                          }))
                        }
                        className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                      >
                        {isExpanded
                          ? 'Tampilkan Ringkas (5 Terbaru)'
                          : `Tampilkan Semua (${cards.length} Order)`}
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="shipped" className="mt-0">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base flex items-center gap-2">
                      <Send className="h-4 w-4 text-violet-600" />
                      Tabel Order Dikirim / Kurir
                    </CardTitle>
                    <CardDescription>
                      Daftar lengkap pesanan yang sudah diserahkan ke kurir atau keluar gerbang RFID (dilengkapi pencarian &amp; paginasi).
                    </CardDescription>
                  </div>
                  <Badge variant="secondary" className="font-mono">
                    {matches.filter(order => order.status === 'DIKIRIM').length} Order
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <DataTable
                  data={matches.filter(order => order.status === 'DIKIRIM')}
                  columns={[
                    {
                      accessorKey: 'order_number',
                      header: 'Nomor Pesanan',
                      cell: ({ row }) => (
                        <span className="font-mono font-semibold text-foreground">
                          {row.original.order_number}
                        </span>
                      ),
                    },
                    {
                      id: 'products',
                      header: 'Produk / SKU',
                      cell: ({ row }) => (
                        <div className="space-y-0.5 text-xs">
                          {row.original.lines.map(line => (
                            <div key={line.product_id} className="text-muted-foreground">
                              <span className="font-medium text-foreground">{line.product_name}</span>{' '}
                              <span className="font-mono">({line.sku})</span>
                            </div>
                          ))}
                        </div>
                      ),
                    },
                    {
                      id: 'total_qty',
                      header: 'Total Unit',
                      cell: ({ row }) => {
                        const picked = row.original.lines.reduce((s, l) => s + Number(l.picked_qty || 0), 0);
                        const req = row.original.lines.reduce((s, l) => s + Number(l.requested_qty || 0), 0);
                        return (
                          <span className="font-mono text-xs font-semibold">
                            {picked}/{req} unit
                          </span>
                        );
                      },
                    },
                    {
                      accessorKey: 'shipping_stage',
                      header: 'Status Gerbang',
                      cell: ({ row }) => {
                        const exited = row.original.shipping_stage === 'EXITED';
                        return (
                          <Badge
                            variant="outline"
                            className={
                              exited
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                            }
                          >
                            {exited ? 'Keluar Gerbang RFID' : 'Diserahkan ke Kurir'}
                          </Badge>
                        );
                      },
                    },
                    {
                      id: 'actions',
                      header: 'Aksi',
                      cell: ({ row }) => (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => openOrder(row.original.id, 'detail')}
                        >
                          Detail
                        </Button>
                      ),
                    },
                  ]}
                  searchPlaceholder="Cari nomor pesanan, SKU, atau produk..."
                  emptyMessage="Belum ada pesanan yang berstatus Dikirim / Kurir."
                  defaultPageSize={10}
                />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ))}
      {selected && dialog.mode === 'cancel' && (
        <CancellationDialog key={selected.id} order={selected} close={closeOrder} onSubmit={body => cancelOrder(selected, body)} />
      )}
      {selected && dialog.mode === 'scan' && (
        <OrderDialog key={selected.id} order={selected} close={closeOrder} onScan={scan} onReload={reloadOrder}
          needsReload={unreconciledOrders.includes(selected.id)} notify={showNotification} simulationMode={simulationMode} lastEvent={lastEvent} />
      )}
      {selected && (dialog.mode === 'detail' || dialog.mode === 'packing') && (
        <PackingDetailsDialog key={`${selected.id}:${dialog.mode}`} orderId={selected.id} orderNumber={selected.order_number}
          mode={dialog.mode} close={closeOrder} onOrderChange={updateOrder} notify={showNotification} />
      )}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div className="max-h-[90dvh] w-full max-w-md overflow-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            role="dialog" aria-modal="true" aria-labelledby="create-picking-title">
            <div className="mb-4 flex items-center justify-between">
              <h3 id="create-picking-title" className="text-lg font-bold text-slate-900">Buat Pesanan Picking Baru</h3>
              <button type="button" aria-label="Tutup" className={secondary} disabled={creating} onClick={() => setShowCreateModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreatePickingOrder} className="space-y-4">
              <div>
                <label htmlFor="picking-order-number" className="mb-1 block text-xs font-semibold uppercase text-slate-600">Nomor Pesanan (Order Number)</label>
                <input
                  id="picking-order-number"
                  type="text"
                  required
                  maxLength={80}
                  disabled={creating}
                  className={input}
                  value={newOrderForm.order_number}
                  onChange={e => setNewOrderForm({ ...newOrderForm, order_number: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="picking-product" className="mb-1 block text-xs font-semibold uppercase text-slate-600">Pilih Barang / SKU</label>
                <select
                  id="picking-product"
                  required
                  disabled={creating}
                  className={input}
                  value={newOrderForm.product_id}
                  onChange={e => {
                    setNewOrderForm({ ...newOrderForm, product_id: e.target.value });
                    setCreateError('');
                    setAvailability(null);
                  }}
                >
                  <option value="">-- Pilih Produk --</option>
                  {products.map(p => (
                    <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                  ))}
                </select>
                {productsError && <p role="alert" className="mt-2 text-xs text-red-800">{productsError}</p>}
                {productId && !currentAvailability && <p role="status" className="mt-2 text-xs text-slate-600">Memeriksa stok Picking…</p>}
                {currentAvailability?.error && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <p role="alert" className="text-xs text-red-800">{currentAvailability.error}</p>
                    <button type="button" className={secondary} disabled={creating} onClick={refreshAvailability}>Periksa Ulang Stok</button>
                  </div>
                )}
                {availableQty !== undefined && <p role="status" className="mt-2 text-sm font-semibold text-slate-700">Stok tersedia untuk Picking · {availableQty} unit</p>}
                {availableQty === 0 && <p className="mt-1 text-xs text-amber-900">SKU ini belum memiliki unit yang memenuhi syarat Picking.</p>}
              </div>
              <div>
                <label htmlFor="picking-quantity" className="mb-1 block text-xs font-semibold uppercase text-slate-600">Jumlah Unit Diminta</label>
                <input
                  id="picking-quantity"
                  type="number"
                  required
                  min="1"
                  step="1"
                  max={availableQty ?? 2147483647}
                  disabled={creating}
                  className={input}
                  value={newOrderForm.requested_qty}
                  onChange={e => setNewOrderForm({ ...newOrderForm, requested_qty: e.target.value })}
                />
                {!validQuantity && <p className="mt-2 text-xs text-red-800">Jumlah unit harus berupa bilangan bulat positif.</p>}
                {validQuantity && availableQty !== undefined && requestedQty > availableQty && (
                  <div className="mt-2 space-y-2">
                    <p className="text-xs text-amber-900">Stok tidak mencukupi. Diminta {requestedQty} unit, tersedia {availableQty} unit.</p>
                    {availableQty > 0 && <button type="button" className={secondary} disabled={creating}
                      onClick={() => setNewOrderForm(previous => ({ ...previous, requested_qty: availableQty }))}>
                      Gunakan jumlah tersedia ({availableQty} unit)
                    </button>}
                  </div>
                )}
              </div>
              {createError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{createError}</p>}
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button type="button" className={secondary} disabled={creating} onClick={() => setShowCreateModal(false)}>Batal</button>
                <button type="submit" disabled={creating || !canCreate} className={primary}>
                  {creating ? 'Menyimpan…' : 'Simpan Pesanan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
