import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, Package, Plus, Printer, Radio, RefreshCw, Tag, Truck, Volume2, VolumeX, Wifi } from 'lucide-react';
import { inboundRequest, newEpc, newSku, normalizeTag, productForm, receivedLines, selectedProductId, tagTypeDetailField } from './api';
import { connectWebSerialReader, isWebSerialSupported } from '../../utils/rfidHardware';
import { printRfidLabels } from '../../utils/printRfidLabels';
import { DataTable } from '@/components/ui/data-table';
import { Button } from '@/components/ui/button';

const inputClass = 'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const typeOptions = ['STANDARD_LABEL', 'ON_METAL', 'HARD_TAG'];
const tagStatuses = ['UNASSIGNED', 'ENCODED', 'IN_STOCK', 'RESERVED', 'AUTHORIZED_OUT', 'EXITED', 'DAMAGED'];
const labels = { MENUNGGU_VERIFIKASI: 'Menunggu Verifikasi', SELESAI: 'Selesai', DIBATALKAN: 'Dibatalkan', MENUNGGU_TAGGING: 'Menunggu Tagging', SEDANG_TAGGING: 'Sedang Tagging', SELESAI_TAGGING: 'Tagging Selesai', STANDARD_LABEL: 'Label Biasa (UHF)', ON_METAL: 'On Metal', HARD_TAG: 'Hard Tag' };
const display = value => value === undefined || value === null || value === '' ? '—' : (labels[value] || String(value));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dateText = value => value ? String(value).slice(0, 10) : '—';
const pathFor = kind => kind === 'product' ? '/products' : kind === 'grn' ? '/inbound/grn' : '/tags';
function Field({ label, children }) { return <label className="block text-sm text-slate-600"><span className="block text-xs font-semibold mb-1">{label}</span>{children}</label>; }
function Badge({ value }) { return <span className={`inline-block text-xs px-2.5 py-1 rounded-lg font-semibold ${['DIBATALKAN', 'DAMAGED'].includes(value) ? 'bg-rose-50 text-rose-700' : value === 'MENUNGGU_VERIFIKASI' ? 'bg-amber-50 text-amber-700' : 'bg-cyan-50 text-cyan-700'}`}>{display(value)}</span>; }
const emptyLine = () => ({ product_id: '', received_qty: 1, input_mode: 'PCS', box_count: 1, inner_box_count: 10, qty_per_box: 12 });
const MAX_TAG_BATCH = 500;
const BOX_QTY_PRESETS = [
  { value: 6, label: '½ Lusin (6)' },
  { value: 12, label: '1 Lusin (12)' },
  { value: 20, label: '1 Kodi (20)' },
  { value: 24, label: '2 Lusin (24)' },
];

function resolveLineMode(line) {
  if (line?.input_mode === 'MASTER' || line?.input_mode === 'INNER' || line?.input_mode === 'PCS') {
    return line.input_mode;
  }
  if (line?.box_level === 'MASTER' || Number(line?.inner_box_count) > 0) return 'MASTER';
  if (line?.box_level === 'INNER' || Number(line?.box_count) > 0) return 'INNER';
  return 'PCS';
}

function formatLinePackLabel(line) {
  const boxes = Number(line?.box_count || 0);
  if (boxes <= 0) return '';
  const inner = Number(line?.inner_box_count || 0);
  const qtyPer = Number(line?.qty_per_box || 1);
  if (line?.box_level === 'MASTER' || inner > 0) {
    return `${boxes} Master Carton (${inner || 1} Inner × ${qtyPer} Pcs)`;
  }
  return `${boxes} Inner Box × ${qtyPer} Pcs`;
}

function ReceiptLineFields({ lines, products, onChange, expected }) {
  function edit(index, field, value) {
    onChange(lines.map((line, position) => position === index ? { ...line, [field]: value } : line));
  }
  function patchLine(index, patch) {
    onChange(lines.map((line, position) => position === index ? { ...line, ...patch } : line));
  }
  const totalMaster = lines.reduce((sum, l) => sum + (resolveLineMode(l) === 'MASTER' ? Number(l.box_count) || 0 : 0), 0);
  const totalInner = lines.reduce((sum, l) => {
    const m = resolveLineMode(l);
    if (m === 'INNER') return sum + (Number(l.box_count) || 0);
    if (m === 'MASTER') return sum + (Number(l.box_count) || 0) * (Number(l.inner_box_count) || 0);
    return sum;
  }, 0);

  return <div className="space-y-3">
    <h4 className="text-sm font-semibold text-slate-800">{expected ? 'Hasil hitung fisik per SKU' : 'Rincian penerimaan (Satuan / Inner Box / Master Carton)'}</h4>
    {lines.map((line, index) => {
      const mode = expected ? 'PCS' : resolveLineMode(line);
      const isMaster = mode === 'MASTER';
      const isInner = mode === 'INNER';
      const isPackaged = isMaster || isInner;
      const calcTotal = (bCount, iCount, perInner) =>
        isMaster ? (Number(bCount) || 0) * (Number(iCount) || 0) * (Number(perInner) || 0) : (Number(bCount) || 0) * (Number(perInner) || 0);

      return <div className="rounded-lg border border-slate-200 p-3 space-y-2.5" key={index}>
        {!expected && <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => patchLine(index, { input_mode: 'PCS', box_count: 0, inner_box_count: 0, qty_per_box: 1 })}
              className={`px-2.5 py-1 rounded transition-colors ${mode === 'PCS' ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Satuan (Pcs)
            </button>
            <button
              type="button"
              onClick={() => {
                const bCount = Math.max(1, Number(line.box_count) || 1);
                const perBox = Math.max(1, Number(line.qty_per_box) || 12);
                patchLine(index, { input_mode: 'INNER', box_count: bCount, inner_box_count: 0, qty_per_box: perBox, received_qty: bCount * perBox });
              }}
              className={`px-2.5 py-1 rounded transition-colors ${isInner ? 'bg-white text-blue-700 shadow-sm font-semibold' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Inner Box
            </button>
            <button
              type="button"
              onClick={() => {
                const cCount = Math.max(1, Number(line.box_count) || 1);
                const iCount = Math.max(1, Number(line.inner_box_count) || 10);
                const perInner = Math.max(1, Number(line.qty_per_box) || 12);
                patchLine(index, { input_mode: 'MASTER', box_count: cCount, inner_box_count: iCount, qty_per_box: perInner, received_qty: cCount * iCount * perInner });
              }}
              className={`px-2.5 py-1 rounded transition-colors ${isMaster ? 'bg-white text-indigo-700 shadow-sm font-semibold' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Master Carton
            </button>
          </div>
          <button type="button" disabled={lines.length === 1} className={buttonClass + ' text-rose-700 py-1 px-2'} onClick={() => onChange(lines.filter((_, position) => index !== position))}>
            Hapus baris {index + 1}
          </button>
        </div>}

        <div className={`grid grid-cols-1 items-end gap-2 ${isMaster ? 'sm:grid-cols-[1fr_5.5rem_6rem_6rem]' : isInner ? 'sm:grid-cols-[1fr_6.5rem_7rem]' : 'sm:grid-cols-[1fr_8rem]'}`}>
          {expected ? <p className="text-sm font-medium text-slate-700">
            {expected[index].sku} · {expected[index].product_name}<br />
            Draft {expected[index].received_qty} unit
            {formatLinePackLabel(expected[index]) && ` (${formatLinePackLabel(expected[index])})`}
          </p>
            : <Field label={`Produk / SKU ${index + 1}`}><select required className={inputClass} value={String(line.product_id)} onChange={event => edit(index, 'product_id', event.target.value)}>
              <option value="">Pilih produk</option>
              {products.map(product => <option value={product.id} key={product.id}>{product.sku} — {product.name}</option>)}
            </select></Field>}

          {isPackaged ? <>
            <Field label={isMaster ? 'Jml Karton' : 'Jml Inner Box'}><input type="number" className={inputClass} required min="1" max="100000" step="1"
              value={line.box_count ?? 1} onChange={event => {
                const raw = event.target.value;
                const bCount = raw === '' ? '' : Math.max(0, Math.trunc(Number(raw) || 0));
                patchLine(index, { box_count: bCount, received_qty: calcTotal(bCount, line.inner_box_count, line.qty_per_box) });
              }} /></Field>
            {isMaster && (
              <Field label="Inner / Karton"><input type="number" className={inputClass} required min="1" max="100000" step="1"
                value={line.inner_box_count ?? 10} onChange={event => {
                  const raw = event.target.value;
                  const iCount = raw === '' ? '' : Math.max(0, Math.trunc(Number(raw) || 0));
                  patchLine(index, { inner_box_count: iCount, received_qty: calcTotal(line.box_count, iCount, line.qty_per_box) });
                }} /></Field>
            )}
            <Field label="Isi / Inner (Pcs)"><input type="number" className={inputClass} required min="1" max="100000" step="1"
              value={line.qty_per_box ?? 12} onChange={event => {
                const raw = event.target.value;
                const perInner = raw === '' ? '' : Math.max(0, Math.trunc(Number(raw) || 0));
                patchLine(index, { qty_per_box: perInner, received_qty: calcTotal(line.box_count, line.inner_box_count, perInner) });
              }} /></Field>
          </> : (
            <Field label={`Jumlah ${expected ? 'fisik' : 'diterima'} ${index + 1}`}><input type="number" className={inputClass} required min="1" max="2147483647" step="1"
              value={line.received_qty} onChange={event => edit(index, 'received_qty', event.target.value)} /></Field>
          )}
        </div>

        {isPackaged && <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-slate-500 mr-1">Isi/Inner:</span>
            {BOX_QTY_PRESETS.map(preset => (
              <button
                key={preset.value}
                type="button"
                onClick={() => {
                  const bCount = Math.max(1, Number(line.box_count) || 1);
                  const iCount = isMaster ? Math.max(1, Number(line.inner_box_count) || 10) : 0;
                  patchLine(index, {
                    qty_per_box: preset.value,
                    box_count: bCount,
                    ...(isMaster ? { inner_box_count: iCount } : {}),
                    received_qty: isMaster ? bCount * iCount * preset.value : bCount * preset.value,
                  });
                }}
                className={`px-2 py-0.5 rounded border font-medium transition-colors ${
                  Number(line.qty_per_box) === preset.value
                    ? (isMaster ? 'border-indigo-400 bg-indigo-50 text-indigo-700' : 'border-blue-400 bg-blue-50 text-blue-700')
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <span className={`font-semibold px-2 py-0.5 rounded-md border ${
            isMaster
              ? 'text-indigo-700 bg-indigo-50 border-indigo-200'
              : 'text-blue-700 bg-blue-50 border-blue-200'
          }`}>
            Total = {Number(line.received_qty) || 0} Pcs ({isMaster
              ? `${line.box_count || 0} Karton × ${line.inner_box_count || 0} Inner × ${line.qty_per_box || 0} Pcs`
              : `${line.box_count || 0} Inner × ${line.qty_per_box || 0} Pcs`})
          </span>
        </div>}
      </div>;
    })}
    {!expected && <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" disabled={lines.length >= 200} className={buttonClass + ' bg-slate-100'} onClick={() => onChange([...lines, emptyLine()])}>Tambah baris SKU</button>
      <strong className="text-sm" aria-live="polite">
        Total {lines.reduce((sum, line) => sum + (Number(line.received_qty) || 0), 0)} unit
        {(totalMaster > 0 || totalInner > 0) &&
          ` (${totalMaster > 0 ? `${totalMaster} Karton · ` : ''}${totalInner} Inner Box)`}
      </strong>
    </div>}
  </div>;
}

function ReceiptProgress({ row }) {
  if (!row.lines?.length) return <p className="my-3 text-sm text-slate-500">Rincian SKU belum tercatat.</p>;
  return <section className="mt-4 rounded-xl border border-slate-200 p-3">
    <h4 className="text-sm font-semibold">Progres Tagging RFID &amp; Master Box</h4>
    <ul className="mt-2 space-y-1.5 text-sm">
      {row.lines.map(line => {
        const packLabel = formatLinePackLabel(line);
        const isMasterLine = line.box_level === 'MASTER' || Number(line.inner_box_count) > 0;
        return <li className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-1 last:border-0 last:pb-0" key={line.id}>
          <div>
            <span>{line.sku} · {line.product_name}</span>
            {packLabel && (
              <span className={`ml-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                isMasterLine ? 'bg-indigo-50 text-indigo-700' : 'bg-blue-50 text-blue-700'
              }`}>
                {packLabel}
              </span>
            )}
          </div>
          <div className="text-right">
            <span className="font-semibold">{line.tagged_qty}/{line.received_qty} unit</span>
            {Number(line.boxed_qty) > 0 && (
              <span className="block text-[10px] text-slate-500">
                Tag satuan: {line.tagged_unit_qty ?? 0} · Master Box: {line.boxed_qty}
              </span>
            )}
          </div>
        </li>;
      })}
    </ul>
    <p className="mt-2 border-t pt-2 text-sm font-semibold">
      Total {row.tagging_progress.tagged}/{row.tagging_progress.total} unit
      {Number(row.tagging_progress?.boxed_units) > 0 && (
        <span className="ml-2 text-xs font-normal text-slate-500">
          ({row.tagging_progress.tagged_units ?? 0} tag + {row.tagging_progress.boxed_units} box)
        </span>
      )}
    </p>
  </section>;
}
function Modal({ title, children, close, busy }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    return () => previous?.focus();
  }, []);
  const onKeyDown = event => {
    if (event.key === 'Escape' && !busy) close();
    if (event.key !== 'Tab') return;
    const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')];
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };
  return <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
    <div ref={dialogRef} tabIndex={-1} onKeyDown={onKeyDown} role="dialog" aria-modal="true" aria-labelledby="inbound-modal-title" className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
      <div className="flex justify-between items-center gap-4 mb-5"><h3 id="inbound-modal-title" className="font-bold text-lg text-slate-900">{title}</h3><button type="button" aria-label="Tutup dialog" disabled={busy} onClick={close} className={buttonClass}>✕</button></div>{children}
    </div>
  </div>;
}

const initialEncoderSim = () => ({
  status: 'idle',
  total: 0,
  current: 0,
  rssi: -42,
  logs: [],
  encodedTags: [],
});

function playEncoderBeep(type = 'ok') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type === 'ok' ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(type === 'ok' ? 1320 : 380, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    // Abaikan jika browser memblokir AudioContext
  }
}

function RfidEncoderSimulator({ sim, soundEnabled, onToggleSound, copiedEpc, onCopyEpc }) {
  const isWriting = sim.status === 'writing';
  const isDone = sim.status === 'done';
  const isError = sim.status === 'error';
  const pct = sim.total > 0 ? Math.min(100, Math.round((sim.current / sim.total) * 100)) : 0;
  const latestTag = sim.encodedTags[0] || null;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-950 text-slate-100 p-4 space-y-3 shadow-inner">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              isWriting
                ? 'bg-sky-400 animate-ping'
                : isDone
                ? 'bg-emerald-400'
                : isError
                ? 'bg-rose-400'
                : 'bg-emerald-400/80'
            }`}
          />
          <Radio className={`h-4 w-4 ${isWriting ? 'text-sky-400 animate-pulse' : 'text-emerald-400'}`} />
          <div>
            <p className="text-xs font-bold tracking-wide text-white">
              USB Desktop RFID Encoder (Simulasi)
            </p>
            <p className="text-[10px] text-slate-400">
              UHF 920–923 MHz · EPCglobal Gen2 ·{' '}
              {isWriting ? 'Menulis chip EPC...' : isDone ? 'Penulisan selesai' : isError ? 'Terjadi kendala' : 'Siap menulis tag'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[10px] font-mono text-emerald-300">
            <Wifi className="h-3 w-3" />
            {sim.rssi} dBm
          </span>
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Matikan suara beep' : 'Nyalakan suara beep'}
            className="inline-flex items-center gap-1 rounded-md bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[10px] text-slate-200 transition-colors"
          >
            {soundEnabled ? <Volume2 className="h-3 w-3 text-emerald-400" /> : <VolumeX className="h-3 w-3 text-slate-400" />}
            <span>{soundEnabled ? 'Beep On' : 'Mute'}</span>
          </button>
        </div>
      </div>

      {sim.status !== 'idle' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-slate-300">
              {isWriting ? `Menulis Tag ${sim.current} / ${sim.total}` : `Selesai ${sim.current} / ${sim.total} Tag`}
            </span>
            <span className={isDone ? 'text-emerald-400 font-bold' : 'text-sky-400 font-bold'}>{pct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-150 ${isDone ? 'bg-emerald-500' : isError ? 'bg-rose-500' : 'bg-sky-500'}`}
              style={{ width: `${pct}%` }}
            />
          </div>

          {sim.logs.length > 0 && (
            <div className="max-h-28 overflow-y-auto rounded-lg bg-slate-900/90 border border-slate-800 p-2.5 font-mono text-[10px] space-y-1">
              {sim.logs.map((entry, idx) => (
                <div key={`${entry.epc}-${idx}`} className="flex items-center justify-between gap-2">
                  <span className={entry.ok ? 'text-emerald-300 truncate' : 'text-rose-300 truncate'}>
                    [{entry.time}] {entry.ok ? 'WRITE' : 'FAIL'} {entry.epc} → {entry.message}
                  </span>
                  {entry.ok && <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isDone && latestTag && (
        <div className="rounded-xl border border-emerald-500/40 bg-white text-slate-900 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-100 text-emerald-700">
                <Radio className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  Pratinjau Label Tag RFID
                </p>
                <p className="text-xs font-bold text-slate-900">
                  {latestTag.product_name || 'Produk Terdaftar'}
                </p>
              </div>
            </div>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
              {display(latestTag.type)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[10px] text-slate-500 uppercase font-semibold">EPC 96-Bit (Hex)</p>
              <p className="font-mono text-xs font-bold tracking-wider text-slate-900">{latestTag.epc}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onCopyEpc(latestTag.epc)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors"
              >
                {copiedEpc === latestTag.epc ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                <span>{copiedEpc === latestTag.epc ? 'Tersalin!' : 'Salin EPC'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  printRfidLabels(
                    sim.encodedTags.map((t) => ({
                      epc: t.epc,
                      productName: t.product_name,
                      badge: display(t.type),
                    })),
                    { title: 'Cetak Label Tag RFID', size: 'tag' }
                  )
                }
                className="inline-flex items-center gap-1 rounded-md bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors"
              >
                <Printer className="h-3 w-3" />
                <span>Cetak Label{sim.encodedTags.length > 1 ? ` (${sim.encodedTags.length})` : ''}</span>
              </button>
            </div>
          </div>

          {sim.encodedTags.length > 1 && (
            <div className="pt-2 border-t border-slate-200">
              <p className="text-[10px] font-semibold text-slate-500 mb-1.5">
                Daftar EPC Batch ({sim.encodedTags.length} tag siap Putaway):
              </p>
              <div className="max-h-24 overflow-y-auto space-y-1">
                {sim.encodedTags.map((item) => (
                  <div key={item.epc} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1 text-[11px] font-mono">
                    <span className="truncate">{item.epc}</span>
                    <button
                      type="button"
                      onClick={() => onCopyEpc(item.epc)}
                      className="text-blue-600 hover:underline text-[10px] font-sans font-semibold shrink-0"
                    >
                      {copiedEpc === item.epc ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function InboundTaggingPage({ activeMenu = 'penerimaan', lastEvent, searchQuery = '', showNotification, simulationMode = true, switchTab }) {
  const [products, setProducts] = useState([]), [grns, setGrns] = useState([]), [tags, setTags] = useState([]);
  const [stock, setStock] = useState({ ledger: null, racks: null });
  const [loading, setLoading] = useState(true), [loadErrors, setLoadErrors] = useState([]);
  const [localSearch, setLocalSearch] = useState(''), [filter, setFilter] = useState(''), [typeFilter, setTypeFilter] = useState('');
  const [modal, setModal] = useState(null), [form, setForm] = useState({}), [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(null);
  const [encoderSim, setEncoderSim] = useState(initialEncoderSim);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [copiedEpc, setCopiedEpc] = useState('');
  const [serialConnected, setSerialConnected] = useState(false);
  const serialConnRef = useRef(null);

  useEffect(() => {
    if (
      !simulationMode &&
      modal?.action === 'form' &&
      modal?.kind === 'tag' &&
      !modal?.row &&
      lastEvent?.topic === 'wms/encoder/live-read' &&
      lastEvent?.payload?.epc
    ) {
      const readEpc = String(lastEvent.payload.epc).trim().toUpperCase();
      setForm((prev) => ({ ...prev, epc_custom: readEpc }));
      notify(`EPC dibaca dari Encoder MQTT: ${readEpc}`, 'info');
    }
  }, [lastEvent, simulationMode, modal]);

  const toggleSerialEncoder = async () => {
    if (serialConnected && serialConnRef.current) {
      await serialConnRef.current.disconnect();
      serialConnRef.current = null;
      setSerialConnected(false);
      return;
    }
    try {
      const conn = await connectWebSerialReader({
        onEpc: (epc) => {
          setForm((prev) => ({ ...prev, epc_custom: epc }));
          if (soundEnabled) playEncoderBeep('ok');
          notify(`EPC terbaca dari USB Serial: ${epc}`, 'info');
        },
        onError: (err) => notify(err?.message || 'Koneksi USB Serial terputus.', 'error'),
        onDisconnect: () => {
          serialConnRef.current = null;
          setSerialConnected(false);
        },
      });
      serialConnRef.current = conn;
      setSerialConnected(true);
      notify('USB Serial RFID Encoder terhubung!', 'success');
    } catch (err) {
      notify(err?.message || 'Gagal membuka port USB Serial.', 'error');
    }
  };
  const [customCategories, setCustomCategories] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('digiwms_custom_categories') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  const [addingCategory, setAddingCategory] = useState(false), [newCatInput, setNewCatInput] = useState('');
  const busyRef = useRef(false), fetchVersion = useRef(0), mounted = useRef(true);
  const notify = (message, type = 'success') => { setNotice({ message, type }); showNotification?.(message, type); };
  const fetchData = useCallback(async () => {
    const version = ++fetchVersion.current;
    setLoading(true);
    const results = await Promise.allSettled(['/products', '/inbound/grn', '/tags'].map(path => inboundRequest(path)));
    if (!mounted.current || version !== fetchVersion.current) return;
    const setters = [setProducts, setGrns, setTags], names = ['Master Produk', 'GRN', 'RFID'];
    const errors = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled' && Array.isArray(result.value)) setters[index](index === 2 ? result.value.map(normalizeTag) : result.value);
      else errors.push(`${names[index]}: ${result.reason?.message || 'Format daftar tidak valid.'}`);
    });
    setLoadErrors(errors); setLoading(false);
  }, []);
  useEffect(() => { mounted.current = true; fetchData(); return () => { mounted.current = false; fetchVersion.current++; }; }, [fetchData, lastEvent]);
  useEffect(() => {
    if (activeMenu !== 'stok') return;
    let current = true;
    setStock({ ledger: null, racks: null, rackLocations: null });
    Promise.allSettled([inboundRequest('/inventory/stock'), inboundRequest('/inventory/stock-by-rack')]).then(([ledger, racks]) => {
      if (!current) return;
      const available = new Map();
      const rackLocations = new Map();
      if (racks.status === 'fulfilled' && Array.isArray(racks.value)) {
        for (const row of racks.value) {
          const key = String(row.product_id);
          available.set(key, (available.get(key) ?? 0) + Number(row.quantity));
          if (row.rack_code) {
            const set = rackLocations.get(key) ?? new Set();
            set.add(row.rack_code);
            rackLocations.set(key, set);
          }
        }
      }
      setStock({
        ledger: ledger.status === 'fulfilled' && Array.isArray(ledger.value) ? new Map(ledger.value.map(row => [row.sku, row.current_stock])) : null,
        staging: ledger.status === 'fulfilled' && Array.isArray(ledger.value) ? new Map(ledger.value.map(row => [row.sku, Number(row.staging_stock ?? 0)])) : null,
        racks: racks.status === 'fulfilled' && Array.isArray(racks.value) ? available : null,
        rackLocations: racks.status === 'fulfilled' && Array.isArray(racks.value)
          ? new Map([...rackLocations.entries()].map(([k, set]) => [k, [...set].sort().join(', ')]))
          : null,
      });
    });
    return () => { current = false; };
  }, [activeMenu, lastEvent, products]);
  useEffect(() => { setLocalSearch(''); setFilter(''); setTypeFilter(''); if (!busyRef.current) { setModal(null); setFormError(''); } }, [activeMenu]);
  const close = () => { if (!busyRef.current) { setModal(null); setFormError(''); setEncoderSim(initialEncoderSim()); } };
  const copyEpc = (epc) => {
    navigator.clipboard?.writeText(epc).catch(() => {});
    setCopiedEpc(epc);
    setTimeout(() => setCopiedEpc((prev) => (prev === epc ? '' : prev)), 1500);
  };
  const change = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const openForm = (kind, row) => {
    setFormError('');
    setEncoderSim(initialEncoderSim());
    setForm(kind === 'product' ? productForm(row ?? (products.some(product => 'default_location_code' in product) ? { default_location_code: '' } : {})) : kind === 'grn' ? {
      po_number: row?.po_number ?? '',
      supplier_name: row?.supplier_name ?? '',
      receipt_date: row ? dateText(row.receipt_date) : today(),
      lines: row?.lines?.length
        ? row.lines.map(l => {
            const mode = resolveLineMode(l);
            return {
              ...l,
              input_mode: mode,
              box_count: mode !== 'PCS' ? Math.max(1, Number(l.box_count) || 1) : 0,
              inner_box_count: mode === 'MASTER' ? Math.max(1, Number(l.inner_box_count) || 10) : 10,
              qty_per_box: mode !== 'PCS' ? Math.max(1, Number(l.qty_per_box) || 12) : 12,
            };
          })
        : [emptyLine()],
    } : { product_id: row?.product_id ?? '', type: row ? row.type ?? '' : 'STANDARD_LABEL', epc_custom: '', batch_qty: 1, inbound_purpose: row ? 'SPECIAL' : 'RECEIPT', grn_id: '', grn_line_id: '', ...(row?.status === 'UNASSIGNED' ? { status: 'ENCODED' } : {}) });
    setModal({ action: 'form', kind, row });
  };
  const details = async (kind, row) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { const data = await inboundRequest(`${pathFor(kind)}/${encodeURIComponent(row.id)}`); setFormError(''); setModal({ action: 'detail', kind, row: kind === 'tag' ? normalizeTag(data) : data }); }
    catch (error) { notify(error.message, 'error'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const action = (kind, row, operation) => {
    setForm(operation === 'verify' ? { lines: row.lines.map(line => ({ product_id: line.product_id, received_qty: '' })) } : { reason: '', epc: '' });
    setFormError('');
    setModal({ action: operation, kind, row });
  };
  const submit = async event => {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setFormError('');
    try {
      const { kind, row, action: operation } = modal;
      let path = pathFor(kind), method, payload;
      if (operation === 'form') {
        payload = { ...form };
        if (kind === 'product') { payload.price = Number(form.price); payload.min_stock_alert = Number(form.min_stock_alert); }
        if (kind === 'grn') payload.lines = receivedLines(products, form.lines);
        if (kind === 'tag') {
          delete payload.batch_qty;
          if (row || form.inbound_purpose !== 'RECEIPT') payload.product_id = selectedProductId(products, form.product_id);
          else delete payload.product_id;
          if (row || form.inbound_purpose !== 'RECEIPT') { delete payload.grn_id; delete payload.grn_line_id; }
          if (row) delete payload.epc_custom;
          else { payload.epc_custom = form.epc_custom.trim().toUpperCase(); payload.mode = simulationMode ? 'simulation' : 'hardware'; }
        }
        method = row ? (kind === 'tag' ? 'PATCH' : 'PUT') : 'POST';
        path += row ? `/${encodeURIComponent(row.id)}` : kind === 'tag' ? '/encode' : '';
      } else {
        path += `/${encodeURIComponent(row.id)}`;
        method = operation === 'delete' ? 'DELETE' : operation === 'replace' ? 'POST' : 'PATCH';
        if (operation !== 'delete') path += `/${operation}`;
        if (operation === 'verify') payload = { lines: receivedLines(products, form.lines) };
        if (['cancel', 'deactivate'].includes(operation)) payload = { reason: form.reason.trim() };
        if (operation === 'replace') payload = { reason: form.reason.trim(), epc: form.epc.trim().toUpperCase() };
      }
      let batchQty = 1;
      if (kind === 'tag' && operation === 'form' && !row) {
        const requestedQty = Math.max(1, Math.trunc(Number(form.batch_qty) || 1));
        if (form.inbound_purpose === 'RECEIPT') {
          const liveReceipt = grns.find(g => String(g.id) === String(form.grn_id));
          const liveLine = liveReceipt?.lines?.find(l => String(l.id) === String(form.grn_line_id));
          if (!liveLine) {
            throw new Error('Pilih baris SKU GRN yang valid sebelum melakukan tagging.');
          }
          const liveRemaining = Math.max(0, Number(liveLine.received_qty || 0) - Number(liveLine.tagged_qty || 0));
          if (liveRemaining <= 0) {
            throw new Error('Kuota tagging untuk baris SKU ini sudah terpenuhi.');
          }
          if (requestedQty > liveRemaining) {
            throw new Error(`Jumlah tag batch (${requestedQty}) melebihi sisa kuota penerimaan (${liveRemaining} unit).`);
          }
          batchQty = Math.min(MAX_TAG_BATCH, liveRemaining, requestedQty);
        } else {
          batchQty = Math.min(MAX_TAG_BATCH, requestedQty);
        }
      }
      if (kind === 'tag' && operation === 'form' && !row) {
        const selectedProd =
          form.inbound_purpose === 'RECEIPT'
            ? grns.find(g => String(g.id) === String(form.grn_id))?.lines?.find(l => String(l.id) === String(form.grn_line_id))
            : products.find(p => String(p.id) === String(form.product_id));
        const prodLabel = selectedProd ? `${selectedProd.sku} — ${selectedProd.product_name || selectedProd.name}` : 'SKU Terpilih';
        setEncoderSim({ status: 'writing', total: batchQty, current: batchQty > 1 ? Math.max(1, Math.floor(batchQty * 0.25)) : 0, rssi: -41, logs: [], encodedTags: [] });
        let created = 0;

        if (batchQty > 1) {
          const bulkPayload = { ...payload, count: batchQty };
          delete bulkPayload.epc_custom;
          let handledByBulk = false;
          try {
            const bulkRes = await inboundRequest('/tags/encode/bulk', 'POST', bulkPayload);
            const createdTags = Array.isArray(bulkRes?.tags) ? bulkRes.tags : [];
            created = Number(bulkRes?.count ?? createdTags.length) || batchQty;
            handledByBulk = true;
            const nowTime = new Date().toLocaleTimeString('id-ID', { hour12: false });
            const logs = createdTags
              .slice(-50)
              .reverse()
              .map(t => ({ epc: t.epc, ok: true, time: nowTime, message: 'CRC OK ✓' }));
            const encodedTags = createdTags
              .slice()
              .reverse()
              .map(t => ({ epc: t.epc, product_name: prodLabel, type: form.type }));
            if (soundEnabled) playEncoderBeep('ok');
            setEncoderSim({ status: 'done', total: batchQty, current: created, rssi: -42, logs, encodedTags });
          } catch (bulkErr) {
            const msg = String(bulkErr?.message || '');
            const isNotFound = msg.includes('tidak ditemukan') || msg.includes('404');
            if (!isNotFound) {
              if (soundEnabled) playEncoderBeep('err');
              const nowTime = new Date().toLocaleTimeString('id-ID', { hour12: false });
              setEncoderSim(prev => ({
                ...prev,
                status: 'error',
                logs: [{ epc: 'BATCH', ok: false, time: nowTime, message: msg || 'Gagal tulis batch' }, ...prev.logs],
              }));
              throw bulkErr;
            }
          }

          if (!handledByBulk) {
            for (let idx = 0; idx < batchQty; idx += 1) {
              const requestedEpc = newEpc();
              try {
                const res = await inboundRequest(path, method, { ...payload, epc_custom: requestedEpc });
                const finalEpc = res?.epc || res?.data?.epc || requestedEpc;
                created += 1;
                const nowTime = new Date().toLocaleTimeString('id-ID', { hour12: false });
                const rssiVal = -39 - Math.floor(Math.random() * 6);
                setEncoderSim(prev => ({
                  ...prev,
                  current: created,
                  rssi: rssiVal,
                  logs: [{ epc: finalEpc, ok: true, time: nowTime, message: 'CRC OK ✓' }, ...prev.logs].slice(0, 50),
                  encodedTags: [{ epc: finalEpc, product_name: prodLabel, type: form.type }, ...prev.encodedTags],
                }));
              } catch (loopErr) {
                if (soundEnabled) playEncoderBeep('err');
                const nowTime = new Date().toLocaleTimeString('id-ID', { hour12: false });
                setEncoderSim(prev => ({
                  ...prev,
                  status: 'error',
                  logs: [{ epc: requestedEpc, ok: false, time: nowTime, message: loopErr.message || 'Gagal tulis' }, ...prev.logs],
                }));
                throw loopErr;
              }
            }
            if (soundEnabled) playEncoderBeep('ok');
            setEncoderSim(prev => ({ ...prev, status: 'done', rssi: -42 }));
          }
        } else {
          const requestedEpc = form.epc_custom.trim() ? form.epc_custom.trim().toUpperCase() : newEpc();
          try {
            const res = await inboundRequest(path, method, { ...payload, epc_custom: requestedEpc });
            const finalEpc = res?.epc || res?.data?.epc || requestedEpc;
            created = 1;
            if (soundEnabled) playEncoderBeep('ok');
            const nowTime = new Date().toLocaleTimeString('id-ID', { hour12: false });
            setEncoderSim(prev => ({
              ...prev,
              status: 'done',
              current: 1,
              rssi: -42,
              logs: [{ epc: finalEpc, ok: true, time: nowTime, message: 'CRC OK ✓' }, ...prev.logs].slice(0, 50),
              encodedTags: [{ epc: finalEpc, product_name: prodLabel, type: form.type }, ...prev.encodedTags],
            }));
          } catch (singleErr) {
            if (soundEnabled) playEncoderBeep('err');
            const nowTime = new Date().toLocaleTimeString('id-ID', { hour12: false });
            setEncoderSim(prev => ({
              ...prev,
              status: 'error',
              logs: [{ epc: requestedEpc, ok: false, time: nowTime, message: singleErr.message || 'Gagal tulis' }, ...prev.logs],
            }));
            throw singleErr;
          }
        }
        notify(batchQty > 1 ? `Registrasi batch berhasil: ${created} tag RFID simulasi dibuat sekaligus.` : 'Tag RFID simulasi berhasil ditulis & didaftarkan.');
      } else {
        await inboundRequest(path, method, payload);
        setModal(null);
        notify('Perubahan berhasil disimpan.');
      }
      await fetchData();
    } catch (error) { setFormError(error.message); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const kind = activeMenu === 'stok' ? 'product' : activeMenu === 'penerimaan' ? 'grn' : 'tag';
  const titles = { product: 'Inventaris Stok Barang Gudang', grn: 'Manajemen Penerimaan Barang (Inbound & GRN)', tag: 'Manajemen Tag RFID UHF & Encoding' };
  const descriptions = { product: 'Kelola master SKU dan lihat stok yang tercatat pada sistem gudang.', grn: 'Catat surat jalan supplier, verifikasi penerimaan, dan pantau status RFID.', tag: 'Mode simulasi: registrasi EPC 96-bit dan tautkan produk. Encoding chip fisik memerlukan reader dan konfirmasi perangkat.' };
  const PageIcon = kind === 'product' ? Package : kind === 'grn' ? Truck : Tag;
  const source = kind === 'product' ? products : kind === 'grn' ? grns : tags;
  const categories = useMemo(
    () =>
      [
        ...new Set([
          ...products.map((row) => row.category).filter(Boolean),
          ...customCategories,
        ]),
      ].sort(),
    [products, customCategories]
  );
  const supplierSuggestions = useMemo(
    () =>
      [...new Set(grns.map((row) => String(row.supplier_name || '').trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'id-ID')
      ),
    [grns]
  );
  const addCustomCategory = () => {
    const trimmed = newCatInput.trim();
    if (!trimmed) return;
    const next = [...new Set([...customCategories, trimmed])];
    setCustomCategories(next);
    try {
      localStorage.setItem('digiwms_custom_categories', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    change('category', trimmed);
    setNewCatInput('');
    setAddingCategory(false);
  };
  const rowActions = useCallback(row => <div className="flex flex-wrap justify-end gap-2.5 min-w-36">
    <button type="button" disabled={busy} onClick={() => details(kind, row)} className="text-xs font-medium text-primary hover:underline disabled:opacity-50">Detail</button>
    {(kind === 'product' || (kind === 'grn' && row.status === 'MENUNGGU_VERIFIKASI' && row.has_sku_lines) || (kind === 'tag' && ['UNASSIGNED', 'ENCODED'].includes(row.status))) && <button type="button" disabled={busy} onClick={() => openForm(kind, row)} className="text-xs font-medium text-primary hover:underline disabled:opacity-50">Edit</button>}
    {kind === 'product' && <button type="button" disabled={busy} onClick={() => action(kind, row, 'delete')} className="text-xs font-medium text-destructive hover:underline">Hapus</button>}
    {kind === 'grn' && row.status === 'MENUNGGU_VERIFIKASI' && <>{row.has_sku_lines && <button type="button" disabled={busy} onClick={() => action(kind, row, 'verify')} className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline">Verifikasi</button>}<button type="button" disabled={busy} onClick={() => action(kind, row, 'cancel')} className="text-xs font-medium text-destructive hover:underline">Batalkan</button></>}
    {kind === 'grn' && row.status === 'SELESAI' && row.tagging_progress && row.tagging_progress.tagged < row.tagging_progress.total && switchTab && <>
      <button type="button" onClick={() => switchTab('rfid-tag')} className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">Lanjut Tagging →</button>
      <button type="button" onClick={() => switchTab('master-box')} className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">+ Master Box →</button>
    </>}
    {kind === 'tag' && ['UNASSIGNED', 'ENCODED'].includes(row.status) && <button type="button" disabled={busy} onClick={() => action(kind, row, 'deactivate')} className="text-xs font-medium text-destructive hover:underline">Tandai Rusak</button>}
    {kind === 'tag' && row.status === 'ENCODED' && row.inbound_purpose && <button type="button" disabled={busy} onClick={() => action(kind, row, 'replace')} className="text-xs font-medium text-primary hover:underline">Ganti EPC</button>}
    {kind === 'tag' && <button type="button" onClick={() => printRfidLabels([{ epc: row.epc, sku: row.sku, productName: row.product_name, badge: display(row.type) }], { title: `Label RFID ${row.epc}`, size: 'tag' })} className="text-xs font-medium text-slate-700 hover:underline">Cetak Label</button>}
    {kind === 'tag' && row.status === 'ENCODED' && switchTab && <button type="button" onClick={() => switchTab('penyimpanan')} className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">Putaway →</button>}
  </div>, [busy, kind, switchTab]);

  const tableColumns = useMemo(() => {
    if (kind === 'product') {
      return [
        { accessorKey: 'sku', header: 'SKU / Kode', cell: ({ row }) => <span className="font-mono font-semibold text-foreground">{row.original.sku}</span> },
        { accessorKey: 'name', header: 'Nama Barang', cell: ({ row }) => <span title={row.original.name || ''} className="block max-w-[200px] sm:max-w-[260px] truncate font-medium text-foreground">{row.original.name}</span> },
        { accessorKey: 'category', header: 'Kategori' },
        {
          id: 'location_rack',
          header: 'Lokasi / Rak',
          accessorFn: row => row.default_location_code || stock.rackLocations?.get(String(row.id)) || '',
          cell: ({ row }) => {
            const actual = stock.rackLocations?.get(String(row.original.id));
            return display(row.original.default_location_code || actual);
          },
        },
        { id: 'ledger_stock', header: 'Saldo Ledger (Total)', accessorFn: row => Number(stock.ledger?.get(row.sku) ?? 0), cell: ({ row }) => <span className="font-semibold">{display(stock.ledger?.get(row.original.sku))}</span> },
        { id: 'rack_stock', header: 'Siap di Rak (In-Rack)', accessorFn: row => Number(stock.racks?.get(String(row.id)) ?? 0), cell: ({ row }) => <span className="font-semibold text-emerald-700 dark:text-emerald-400">{display(stock.racks && (stock.racks.get(String(row.original.id)) ?? 0))}</span> },
        { id: 'staging_stock', header: 'Staging / Belum Putaway', accessorFn: row => Number(stock.staging?.get(row.sku) ?? 0), cell: ({ row }) => {
          const val = stock.staging?.get(row.original.sku);
          return <span className={val > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}>{display(val)}</span>;
        } },
        { id: 'min_stock', header: 'Minimum Stok', accessorFn: row => Number(row.min_stock_alert ?? row.min_stock_threshold ?? 0), cell: ({ row }) => display(row.original.min_stock_alert ?? row.original.min_stock_threshold) },
        { id: 'price', header: 'Harga Satuan', accessorFn: row => Number(row.price ?? row.unit_price ?? 0), cell: ({ row }) => <span className="whitespace-nowrap">Rp {Number(row.original.price ?? row.original.unit_price ?? 0).toLocaleString('id-ID')}</span> },
        { id: 'actions', header: 'Aksi', enableSorting: false, enableHiding: false, cell: ({ row }) => rowActions(row.original) },
      ];
    }
    if (kind === 'grn') {
      return [
        { accessorKey: 'po_number', header: 'No. PO / Ref', cell: ({ row }) => <span className="font-mono font-semibold">{row.original.po_number}</span> },
        { accessorKey: 'supplier_name', header: 'Supplier', cell: ({ row }) => <span className="font-medium">{row.original.supplier_name}</span> },
        { accessorKey: 'receipt_date', header: 'Tanggal Masuk', cell: ({ row }) => <span className="whitespace-nowrap font-mono">{dateText(row.original.receipt_date)}</span> },
        {
          accessorKey: 'total_qty',
          header: 'Jumlah Unit',
          cell: ({ row }) => {
            const rowLines = Array.isArray(row.original.lines) ? row.original.lines : [];
            const masterCount = rowLines.reduce(
              (sum, l) => sum + (resolveLineMode(l) === 'MASTER' ? Number(l.box_count || 0) : 0),
              0
            );
            const innerCount = rowLines.reduce(
              (sum, l) => sum + (resolveLineMode(l) === 'INNER' ? Number(l.box_count || 0) : 0),
              0
            );
            const parts = [
              masterCount > 0 ? `${masterCount} Master Carton` : '',
              innerCount > 0 ? `${innerCount} Inner Box` : '',
            ].filter(Boolean);
            return (
              <div>
                <span>{row.original.total_qty} Unit</span>
                {parts.length > 0 && (
                  <span className="block text-[10px] font-medium text-blue-600 dark:text-blue-400">
                    ({parts.join(' · ')})
                  </span>
                )}
              </div>
            );
          },
        },
        { accessorKey: 'rfid_tagging_status', header: 'Status RFID', cell: ({ row }) => <Badge value={row.original.rfid_tagging_status} /> },
        { accessorKey: 'status', header: 'Status Penerimaan', cell: ({ row }) => <Badge value={row.original.status} /> },
        { id: 'actions', header: 'Aksi', enableSorting: false, enableHiding: false, cell: ({ row }) => rowActions(row.original) },
      ];
    }
    return [
      { accessorKey: 'epc', header: 'EPC Tag (Hex)', cell: ({ row }) => <span className="font-mono font-semibold">{row.original.epc}</span> },
      { accessorKey: 'product_name', header: 'Barang / SKU', cell: ({ row }) => <div className="max-w-[200px] sm:max-w-[260px]"><p title={display(row.original.product_name)} className="font-medium truncate">{display(row.original.product_name)}</p><span className="text-[11px] text-muted-foreground font-mono">{display(row.original.sku)}</span></div> },
      { accessorKey: 'type', header: 'Tipe Tag', cell: ({ row }) => row.original.type ? display(row.original.type) : row.original.type_label },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Badge value={row.original.status} /> },
      { accessorKey: 'created_at', header: 'Tanggal Registrasi', cell: ({ row }) => <span className="whitespace-nowrap font-mono">{dateText(row.original.created_at)}</span> },
      { id: 'actions', header: 'Aksi', enableSorting: false, enableHiding: false, cell: ({ row }) => rowActions(row.original) },
    ];
  }, [kind, stock, rowActions]);

  const tableFilters = useMemo(() => {
    if (kind === 'product') {
      return [{ key: 'category', label: 'Kategori', options: categories.map(c => ({ value: c, label: c })) }];
    }
    if (kind === 'grn') {
      return [
        { key: 'status', label: 'Status', options: ['MENUNGGU_VERIFIKASI', 'SELESAI', 'DIBATALKAN'].map(v => ({ value: v, label: display(v) })) },
        { key: 'rfid_tagging_status', label: 'Status RFID', options: ['MENUNGGU_TAGGING', 'SEDANG_TAGGING', 'SELESAI_TAGGING'].map(v => ({ value: v, label: display(v) })) },
      ];
    }
    return [
      { key: 'status', label: 'Status', options: tagStatuses.map(v => ({ value: v, label: display(v) })) },
      { key: 'type', label: 'Tipe Tag', options: typeOptions.map(v => ({ value: v, label: display(v) })) },
    ];
  }, [kind, categories]);

  const productSelector = <Field label="Produk / SKU"><select aria-label="Produk / SKU" required className={inputClass} value={String(form.product_id ?? '')} onChange={e => change('product_id', e.target.value)}><option value="">Pilih produk</option>{products.map(row => <option key={row.id} value={String(row.id)}>{row.sku} — {row.name}</option>)}</select></Field>;
  const selectedReceipt = grns.find(row => String(row.id) === String(form.grn_id));
  const selectedReceiptLine = selectedReceipt?.lines?.find(line => String(line.id) === String(form.grn_line_id));
  const remainingLineQuota =
    !modal?.row && form.inbound_purpose === 'RECEIPT' && selectedReceiptLine
      ? Math.max(0, Number(selectedReceiptLine.received_qty || 0) - Number(selectedReceiptLine.tagged_qty || 0))
      : null;
  const maxBatchQty = remainingLineQuota !== null ? Math.min(MAX_TAG_BATCH, remainingLineQuota) : MAX_TAG_BATCH;
  const textField = (key, label, attributes = {}) => <Field label={label}><input className={inputClass} required value={form[key] ?? ''} onChange={event => change(key, event.target.value)} {...attributes} /></Field>;
  const modalTitle = modal && (modal.action === 'detail' ? 'Detail ' : modal.action === 'form' ? `${modal.row ? 'Edit' : 'Tambah'} ` : '') + (modal.action === 'delete' ? 'Hapus Produk' : modal.action === 'verify' ? 'Verifikasi Penerimaan' : modal.action === 'cancel' ? 'Batalkan GRN' : modal.action === 'deactivate' ? 'Tandai Tag Rusak' : modal.action === 'replace' ? 'Ganti EPC Simulasi' : modal.kind === 'product' ? 'Master Produk / SKU' : modal.kind === 'grn' ? 'Penerimaan GRN' : 'Tag RFID — Simulasi');
  const detailFields = modal?.kind === 'product' ? [['id', 'ID Produk'], ['sku', 'SKU'], ['name', 'Nama Barang'], ['category', 'Kategori'], ['price', 'Harga'], ['min_stock_alert', 'Minimum Stok'], ['current_stock', 'Stok Tercatat'], ['default_location_code', 'Lokasi Default']] : modal?.kind === 'grn' ? [['id', 'ID GRN'], ['po_number', 'Nomor PO'], ['supplier_name', 'Supplier'], ['receipt_date', 'Tanggal'], ['total_qty', 'Jumlah Unit'], ['status', 'Status'], ['rfid_tagging_status', 'Status RFID'], ['verified_at', 'Waktu Verifikasi']] : [['id', 'ID Tag'], ['epc', 'EPC'], [tagTypeDetailField(modal?.row), 'Tipe'], ['status', 'Status'], ['product_id', 'ID Produk'], ['sku', 'SKU'], ['product_name', 'Produk'], ['grn_id', 'ID GRN'], ['created_at', 'Tanggal Registrasi']];

  return <div className="space-y-6">
    <div data-tour="inbound-header" className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-foreground">
          <PageIcon className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{titles[kind]}</h2>
          <p className="text-sm text-muted-foreground mt-0.5 max-w-2xl">{descriptions[kind]}</p>
          {kind === 'product' && <p className="text-xs text-muted-foreground mt-1">Tersedia di Rak menghitung item IN_STOCK. Unit RESERVED tetap tercakup dalam saldo ledger sampai ada mutasi keluar.</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {kind === 'product' && (
          <Button type="button" variant="outline" size="sm" disabled={busy || loading} onClick={() => openForm('tag')}>
            <Tag className="h-4 w-4" />
            Registrasi Tag
          </Button>
        )}
        <Button type="button" size="sm" disabled={busy || loading} onClick={() => openForm(kind)}>
          {kind === 'tag' ? <Tag className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {kind === 'product' ? 'Tambah SKU Barang' : kind === 'grn' ? 'Catat Penerimaan Baru' : 'Registrasi Tag Simulasi'}
        </Button>
      </div>
    </div>
    {notice && <div role="status" className={`p-3.5 rounded-lg border text-xs font-medium ${notice.type === 'error' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'}`}>{notice.message}</div>}
    {loadErrors.length > 0 && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 text-destructive p-3.5 text-xs">{loadErrors.map(error => <p key={error}>{error}</p>)}<p className="mt-1">Data yang tampil mungkin belum mutakhir. Gunakan Muat Ulang.</p></div>}
    {kind === 'tag' && <div className="rounded-lg border bg-muted/40 text-muted-foreground p-3.5 text-xs flex flex-wrap gap-3"><span className="font-mono">UNASSIGNED → ENCODED (meja penerimaan)</span><span className="font-mono">→ IN_STOCK (putaway) → RESERVED → AUTHORIZED_OUT → EXITED</span><span>DAMAGED: EPC dan riwayat tetap tersimpan.</span></div>}
    <div data-tour="inbound-table" aria-busy={loading}>
      {loading ? (
        <div className="rounded-md border bg-card p-10 text-center text-sm text-muted-foreground">Memuat data dari backend...</div>
      ) : (
        <DataTable
          key={kind}
          data={source}
          columns={tableColumns}
          externalSearch={searchQuery}
          searchPlaceholder={kind === 'product' ? 'Cari SKU atau nama barang...' : kind === 'grn' ? 'Cari No. PO atau supplier...' : 'Cari EPC, SKU, atau barang...'}
          dateField={kind === 'grn' ? 'receipt_date' : kind === 'tag' ? 'created_at' : null}
          initialSorting={kind === 'grn' ? [{ id: 'receipt_date', desc: true }] : kind === 'tag' ? [{ id: 'created_at', desc: true }] : [{ id: 'sku', desc: false }]}
          filters={tableFilters}
          emptyMessage={loadErrors.length ? 'Data belum dapat ditampilkan.' : 'Belum ada data yang sesuai.'}
          toolbarActions={
            <Button type="button" variant="outline" size="sm" disabled={loading || busy} onClick={fetchData} className="h-8 gap-1.5 text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              Muat Ulang
            </Button>
          }
        />
      )}
    </div>
    {modal && <Modal title={modalTitle} close={close} busy={busy}>
      {modal.action === 'detail' ? <><dl className="space-y-3">{detailFields.map(([key, label]) => <div key={key} className="grid grid-cols-3 gap-3 text-sm"><dt className="text-slate-500">{label}</dt><dd className="col-span-2 break-words font-medium">{display(modal.row[key])}</dd></div>)}</dl>
        {modal.kind === 'grn' && <ReceiptProgress row={modal.row} />}
        {Array.isArray(modal.row.audit_history) && <div className="mt-6 border-t pt-4"><h4 className="font-semibold text-sm mb-3">Riwayat Perubahan</h4>{modal.row.audit_history.length ? <ul className="space-y-3 text-xs text-slate-600">{modal.row.audit_history.map((entry, index) => <li className="break-words" key={entry.id ?? index}>{entry.action} · {display(entry.created_at)}{entry.actor_id && <p>Petugas {entry.actor_id}</p>}{entry.reason && <p className="mt-1">Alasan: {entry.reason}</p>}</li>)}</ul> : <p className="text-xs text-slate-500">Belum ada riwayat perubahan.</p>}</div>}
      </> : <form onSubmit={submit} className="space-y-4"><fieldset disabled={busy} className="space-y-4">
        {modal.action === 'form' ? modal.kind === 'product' ? <>
          <Field label="SKU / Kode Barang">
            <div className="flex gap-2">
              <input className={inputClass + ' font-mono min-w-0'} required maxLength={50} placeholder="SKU-AKS-1234" value={form.sku ?? ''} onChange={event => change('sku', event.target.value.toUpperCase())} />
              <button type="button" onClick={() => change('sku', newSku(form.category, form.name))} className={`${buttonClass} bg-slate-200 hover:bg-slate-300 text-slate-800 whitespace-nowrap`}>Generate</button>
            </div>
          </Field>
          {textField('name', 'Nama Barang', { maxLength: 150 })}
          <div className="block text-sm text-slate-600">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold">Kategori</span>
              <button type="button" onClick={() => setAddingCategory(prev => !prev)} className="text-xs font-semibold text-blue-600 hover:text-blue-700">
                {addingCategory ? 'Batal' : '+ Tambah Kategori Baru'}
              </button>
            </div>
            {addingCategory ? (
              <div className="flex gap-2">
                <input type="text" maxLength={100} placeholder="Ketik nama kategori baru..." className={inputClass + ' min-w-0'} value={newCatInput} onChange={e => setNewCatInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCustomCategory(); } }} autoFocus />
                <button type="button" onClick={addCustomCategory} className={`${buttonClass} bg-blue-600 text-white whitespace-nowrap`}>Simpan</button>
              </div>
            ) : (
              <>
                <input required list="inbound-categories" maxLength={100} placeholder="Pilih atau ketik kategori..." className={inputClass} value={form.category} onChange={e => change('category', e.target.value)} />
                <datalist id="inbound-categories">{categories.map(category => <option key={category} value={category} />)}</datalist>
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">{textField('price', 'Harga Satuan (Rp)', { type: 'number', min: 0, max: 9999999999.99, step: '0.01' })}{textField('min_stock_alert', 'Minimum Stok', { type: 'number', min: 0, max: 2147483647, step: 1 })}</div>
          {'default_location_code' in form && textField('default_location_code', 'Lokasi Default (opsional)', { required: false, maxLength: 100 })}
        </> : modal.kind === 'grn' ? <>
          {textField('po_number', 'Nomor PO / Surat Jalan', { maxLength: 50 })}
          <Field label="Nama Supplier">
            <input
              className={inputClass}
              required
              maxLength={150}
              list="inbound-suppliers"
              autoComplete="off"
              placeholder="Pilih supplier yang sudah ada atau ketik baru..."
              value={form.supplier_name ?? ''}
              onChange={event => change('supplier_name', event.target.value)}
            />
            <datalist id="inbound-suppliers">
              {supplierSuggestions.map(supplier => (
                <option key={supplier} value={supplier} />
              ))}
            </datalist>
            {supplierSuggestions.length > 0 && (() => {
              const q = String(form.supplier_name || '').trim().toLowerCase();
              const matched = supplierSuggestions
                .filter(s => !q || s.toLowerCase().includes(q))
                .filter(s => s.toLowerCase() !== q)
                .slice(0, 6);
              if (matched.length === 0) return null;
              return (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-slate-500">Rekomendasi:</span>
                  {matched.map(supplier => (
                    <button
                      key={supplier}
                      type="button"
                      onClick={() => change('supplier_name', supplier)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition-colors"
                    >
                      {supplier}
                    </button>
                  ))}
                </div>
              );
            })()}
          </Field>
          {textField('receipt_date', 'Tanggal Penerimaan', { type: 'date' })}
          <ReceiptLineFields lines={form.lines} products={products} onChange={lines => change('lines', lines)} />
        </> : <>
          {!modal.row ? (
            simulationMode ? (
              <RfidEncoderSimulator
                sim={encoderSim}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((prev) => !prev)}
                copiedEpc={copiedEpc}
                onCopyEpc={copyEpc}
              />
            ) : (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold">Mode Hardware Live (USB Serial / EMQX MQTT)</p>
                    <p className="text-[11px] opacity-90">
                      Tempelkan tag ke Desktop RFID Encoder untuk mengisi EPC otomatis.
                    </p>
                  </div>
                  {isWebSerialSupported() && (
                    <button
                      type="button"
                      onClick={toggleSerialEncoder}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
                        serialConnected
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-50'
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      <span>{serialConnected ? 'USB Serial Terhubung (Putus)' : 'Konek USB Serial'}</span>
                    </button>
                  )}
                </div>
              </div>
            )
          ) : (
            <div className="bg-cyan-50 p-3 rounded-xl text-xs text-cyan-800">Edit metadata / tujuan registrasi Tag RFID simulasi.</div>
          )}
          {(!modal.row || modal.row.status === 'UNASSIGNED') && <Field label="Jenis registrasi"><select required className={inputClass} value={form.inbound_purpose} onChange={event => change('inbound_purpose', event.target.value)}>
            {!modal.row && <option value="RECEIPT">Penerimaan GRN</option>}
            <option value="ASSET">Aset tanpa GRN — Supervisor</option>
            <option value="SPECIAL">Skenario khusus — Supervisor</option>
          </select></Field>}
          {!modal.row && form.inbound_purpose === 'RECEIPT' ? <>
            <Field label="GRN terverifikasi"><select required className={inputClass} value={form.grn_id} onChange={event => setForm(previous => ({ ...previous, grn_id: event.target.value, grn_line_id: '', batch_qty: 1 }))}>
              <option value="">Pilih GRN</option>{grns.filter(row => row.status === 'SELESAI' && row.has_sku_lines).map(row => <option key={row.id} value={row.id} disabled={Boolean(row.tagging_progress && row.tagging_progress.tagged >= row.tagging_progress.total)}>{row.po_number} — {row.supplier_name}{row.tagging_progress ? ` (${row.tagging_progress.tagged}/${row.tagging_progress.total})` : ''}</option>)}
            </select></Field>
            <Field label="Baris SKU GRN"><select required className={inputClass} disabled={!selectedReceipt} value={form.grn_line_id} onChange={event => {
              const nextLineId = event.target.value;
              const nextLine = selectedReceipt?.lines?.find(l => String(l.id) === String(nextLineId));
              const nextRem = nextLine ? Math.max(0, Number(nextLine.received_qty || 0) - Number(nextLine.tagged_qty || 0)) : null;
              setForm(previous => ({
                ...previous,
                grn_line_id: nextLineId,
                batch_qty: nextRem !== null && nextRem > 0 ? Math.min(Number(previous.batch_qty) || 1, Math.min(MAX_TAG_BATCH, nextRem)) : 1,
              }));
            }}>
              <option value="">Pilih baris SKU</option>{selectedReceipt?.lines.map(line => <option key={line.id} value={line.id} disabled={Number(line.tagged_qty || 0) >= Number(line.received_qty || 0)}>{line.sku} — {line.product_name} · {line.tagged_qty}/{line.received_qty}</option>)}
            </select></Field>
          </> : productSelector}
          <Field label="Tipe Tag"><select aria-label="Tipe Tag" required className={inputClass} value={form.type} onChange={e => change('type', e.target.value)}><option value="">Pilih tipe tag</option>{typeOptions.map(type => <option key={type} value={type}>{display(type)}</option>)}</select></Field>
          {!modal.row && <>
            <Field label={remainingLineQuota !== null ? `Jumlah Tag Batch (1 - ${Math.max(1, maxBatchQty)} · sisa kuota ${remainingLineQuota})` : `Jumlah Tag Batch (1 - ${MAX_TAG_BATCH})`}><div className="flex items-center gap-2"><input type="number" min={1} max={Math.max(1, maxBatchQty)} required disabled={remainingLineQuota === 0} className={inputClass + ' w-28'} value={form.batch_qty ?? 1} onChange={e => {
              const raw = e.target.value;
              if (raw === '') { change('batch_qty', ''); return; }
              const parsed = Math.trunc(Number(raw));
              if (!Number.isFinite(parsed)) return;
              const clamped = maxBatchQty > 0 ? Math.min(maxBatchQty, Math.max(1, parsed)) : 1;
              change('batch_qty', clamped);
            }} /><span className="text-[11px] text-slate-500">{remainingLineQuota === 0 ? 'Kuota tagging untuk baris SKU ini sudah penuh.' : Number(form.batch_qty) > 1 ? `Auto-generate ${form.batch_qty} EPC unik sekaligus` : 'Mode satuan (bisa isi EPC manual)'}</span></div></Field>
            {remainingLineQuota === 0 && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">Kuota tagging baris SKU ini sudah penuh ({selectedReceiptLine?.tagged_qty}/{selectedReceiptLine?.received_qty}). Pilih baris SKU atau GRN lain.</p>}
            {Number(form.batch_qty || 1) <= 1 && remainingLineQuota !== 0 && <Field label="EPC 96-bit — 24 Digit Hexadecimal"><div className="flex gap-2"><input className={inputClass + ' font-mono min-w-0'} value={form.epc_custom} onChange={e => change('epc_custom', e.target.value.toUpperCase())} pattern="[0-9A-Fa-f]{24}" maxLength={24} placeholder={simulationMode ? 'Kosongkan untuk generate di backend' : 'Scan EPC dari reader fisik...'} />{simulationMode && <button type="button" onClick={() => change('epc_custom', newEpc())} className={`${buttonClass} bg-slate-200`}>Generate</button>}</div></Field>}
          </>}
        </> : <>
          <p className="text-sm text-slate-600">{modal.action === 'delete' ? `Hapus produk ${modal.row.sku}? Backend akan menolak jika memiliki relasi transaksi.` : modal.action === 'verify' ? `Konfirmasi penerimaan fisik ${modal.row.po_number}? Setelah verifikasi, data penting GRN dikunci. Status RFID tetap mengikuti proses tagging.` : modal.action === 'cancel' ? `Batalkan ${modal.row.po_number}? Riwayat GRN tetap tersimpan. Penerimaan dengan transaksi stok harus melalui reversal terotorisasi.` : modal.action === 'replace' ? `Ganti EPC simulasi ${modal.row.epc} sebelum Putaway. EPC lama dan alasannya tersimpan.` : `Tandai EPC ${modal.row.epc} sebagai DAMAGED? EPC dan seluruh riwayat tetap disimpan.`}</p>
          {modal.action === 'verify' && <ReceiptLineFields lines={form.lines} expected={modal.row.lines} products={products} onChange={lines => change('lines', lines)} />}
          {modal.action === 'replace' && textField('epc', 'EPC pengganti', { required: false, pattern: '[0-9A-Fa-f]{24}', maxLength: 24, placeholder: 'Kosongkan untuk generate di backend' })}
          {['cancel', 'deactivate', 'replace'].includes(modal.action) && <Field label="Alasan (wajib)"><textarea required maxLength={1000} rows={3} className={inputClass} value={form.reason} onChange={e => change('reason', e.target.value)} /></Field>}
        </>}
      </fieldset>
        {formError && <p role="alert" className="p-3 bg-rose-50 text-rose-700 rounded-xl text-sm">{formError}</p>}
        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
          {modal.action === 'form' && modal.kind === 'tag' && !modal.row && encoderSim.status === 'done' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setEncoderSim(initialEncoderSim());
                  setForm(prev => {
                    const next = { ...prev, epc_custom: '' };
                    if (prev.inbound_purpose === 'RECEIPT') {
                      if (remainingLineQuota !== null && remainingLineQuota <= 0) {
                        next.grn_line_id = '';
                        next.batch_qty = 1;
                      } else if (remainingLineQuota !== null) {
                        next.batch_qty = Math.min(Number(prev.batch_qty) || 1, Math.min(MAX_TAG_BATCH, remainingLineQuota));
                      }
                    }
                    return next;
                  });
                }}
                className={`${buttonClass} bg-slate-100 text-slate-700 hover:bg-slate-200`}
              >
                Encode Lagi
              </button>
              <button
                type="button"
                onClick={close}
                className={`${buttonClass} bg-emerald-600 text-white hover:bg-emerald-700`}
              >
                Selesai &amp; Tutup
              </button>
              {switchTab && (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    switchTab('penyimpanan');
                  }}
                  className={`${buttonClass} bg-blue-600 text-white hover:bg-blue-700`}
                >
                  Lanjut Putaway ke Rak →
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={close} className={`${buttonClass} bg-slate-100 text-slate-700`}>Batal</button>
              <button type="submit" disabled={busy || (modal.action === 'form' && modal.kind === 'tag' && !modal.row && remainingLineQuota === 0)} className={`${buttonClass} bg-blue-600 text-white`}>
                {busy
                  ? 'Menulis Chip EPC...'
                  : modal.action === 'form'
                  ? modal.kind === 'tag' && !modal.row
                    ? 'Mulai Write EPC (Simulasi)'
                    : modal.kind === 'tag'
                    ? 'Simpan Perubahan Tag'
                    : 'Simpan'
                  : 'Konfirmasi'}
              </button>
            </>
          )}
        </div>
      </form>}
    </Modal>}
  </div>;
}
