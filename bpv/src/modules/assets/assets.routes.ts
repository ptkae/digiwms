import { FastifyInstance } from 'fastify';
import { db, isPostgresConnected } from '../../config/db';
import { okResponse, errorResponse, isValidUuid } from '../../shared';
import { authenticate, requireRoles } from '../../middleware/auth';

interface MemoryAsset {
  id: string;
  asset_code: string;
  name: string;
  category: string;
  epc: string | null;
  location_code: string;
  pic_name: string;
  status: 'TERSEDIA' | 'DIPINJAM' | 'MAINTENANCE' | 'NONAKTIF';
  acquisition_date: string;
  acquisition_cost: number;
  useful_life_years: number;
  salvage_value: number;
  created_at: string;
}

interface MemoryAssetLoan {
  id: string;
  asset_id: string;
  borrower_name: string;
  department: string;
  borrowed_at: string;
  due_date: string | null;
  returned_at: string | null;
  condition_notes: string;
}

interface MemoryAssetMaintenance {
  id: string;
  asset_id: string;
  service_type: string;
  cost: number;
  performed_by: string;
  notes: string;
  performed_at: string;
}

const memoryAssets: MemoryAsset[] = [];
const memoryLoans: MemoryAssetLoan[] = [];
const memoryMaintenances: MemoryAssetMaintenance[] = [];

let assetTablesReady = false;

export async function ensureAssetTables() {
  if (assetTablesReady || !isPostgresConnected) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.assets (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      asset_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Operasional Gudang',
      epc TEXT,
      location_code TEXT NOT NULL DEFAULT 'GUDANG-UTAMA',
      pic_name TEXT NOT NULL DEFAULT 'Admin Gudang',
      status TEXT NOT NULL DEFAULT 'TERSEDIA',
      acquisition_date DATE NOT NULL DEFAULT CURRENT_DATE,
      acquisition_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
      useful_life_years INTEGER NOT NULL DEFAULT 5,
      salvage_value NUMERIC(14,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS epc TEXT;
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS location_code TEXT NOT NULL DEFAULT 'GUDANG-UTAMA';
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS pic_name TEXT NOT NULL DEFAULT 'Admin Gudang';
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'TERSEDIA';
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS acquisition_date DATE NOT NULL DEFAULT CURRENT_DATE;
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS acquisition_cost NUMERIC(14,2) NOT NULL DEFAULT 0;
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS useful_life_years INTEGER NOT NULL DEFAULT 5;
    ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS salvage_value NUMERIC(14,2) NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS public.asset_loans (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      asset_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
      borrower_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'Operasional',
      borrowed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      due_date DATE,
      returned_at TIMESTAMPTZ,
      condition_notes TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS public.asset_maintenances (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      asset_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
      service_type TEXT NOT NULL,
      cost NUMERIC(14,2) NOT NULL DEFAULT 0,
      performed_by TEXT NOT NULL DEFAULT 'Teknisi',
      notes TEXT DEFAULT '',
      performed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  assetTablesReady = true;
}

export function computeDepreciation(asset: {
  acquisition_date: string | Date;
  acquisition_cost: number | string;
  useful_life_years: number | string;
  salvage_value: number | string;
}) {
  const cost = Math.max(0, Number(asset.acquisition_cost || 0));
  const salvage = Math.min(cost, Math.max(0, Number(asset.salvage_value || 0)));
  const lifeYears = Math.max(1, Number(asset.useful_life_years || 5));
  const depreciableBase = Math.max(0, cost - salvage);
  const annualDepreciation = depreciableBase / lifeYears;

  const acqDate = new Date(asset.acquisition_date || Date.now());
  const now = new Date();
  const elapsedMonths = Math.max(
    0,
    (now.getFullYear() - acqDate.getFullYear()) * 12 + (now.getMonth() - acqDate.getMonth())
  );
  const elapsedYears = Math.min(lifeYears, elapsedMonths / 12);
  const accumulatedDepreciation = Math.min(
    depreciableBase,
    Math.round(annualDepreciation * elapsedYears)
  );
  const bookValue = Math.max(salvage, Math.round(cost - accumulatedDepreciation));

  return {
    annual_depreciation: Math.round(annualDepreciation),
    accumulated_depreciation: accumulatedDepreciation,
    book_value: bookValue,
  };
}

export async function assetsRoutes(app: FastifyInstance) {
  // 1. GET Daftar Aset + Nilai Penyusutan & Ringkasan KPI
  app.get('/api/assets', async () => {
    let rows: Array<Record<string, any>> = [];
    let activeLoansByAsset = new Map<string, Record<string, any>>();

    if (isPostgresConnected) {
      await ensureAssetTables();
      const res = await db.query('SELECT * FROM public.assets ORDER BY created_at DESC');
      rows = res.rows;
      const loanRes = await db.query(
        'SELECT * FROM public.asset_loans WHERE returned_at IS NULL ORDER BY borrowed_at DESC'
      );
      for (const l of loanRes.rows) {
        if (!activeLoansByAsset.has(String(l.asset_id))) {
          activeLoansByAsset.set(String(l.asset_id), l);
        }
      }
    } else {
      rows = memoryAssets;
      for (const l of memoryLoans) {
        if (!l.returned_at && !activeLoansByAsset.has(l.asset_id)) {
          activeLoansByAsset.set(l.asset_id, l);
        }
      }
    }

    const enriched: Array<Record<string, any>> = rows.map((row) => {
      const dep = computeDepreciation(row as any);
      const activeLoan = activeLoansByAsset.get(String(row.id)) || null;
      return {
        ...row,
        acquisition_cost: Number(row.acquisition_cost || 0),
        useful_life_years: Number(row.useful_life_years || 5),
        salvage_value: Number(row.salvage_value || 0),
        ...dep,
        active_loan: activeLoan,
      };
    });

    const summary = {
      total_assets: enriched.length,
      available_count: enriched.filter((a) => a.status === 'TERSEDIA').length,
      borrowed_count: enriched.filter((a) => a.status === 'DIPINJAM').length,
      maintenance_count: enriched.filter((a) => a.status === 'MAINTENANCE').length,
      total_acquisition_value: enriched.reduce((s, a) => s + a.acquisition_cost, 0),
      total_accumulated_depreciation: enriched.reduce((s, a) => s + a.accumulated_depreciation, 0),
      total_book_value: enriched.reduce((s, a) => s + a.book_value, 0),
    };

    return okResponse({ items: enriched, summary });
  });

  const canMutateAssets = [authenticate, requireRoles('ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'OPERATOR')];

  // 2. POST Tambah Aset Baru
  app.post('/api/assets', { preHandler: canMutateAssets }, async (request, reply) => {
    const body = (request.body as Record<string, any>) || {};
    const name = String(body.name || '').trim();
    if (!name) {
      return reply.status(400).send(errorResponse('Nama aset wajib diisi.'));
    }
    const assetCode =
      String(body.asset_code || '').trim().toUpperCase() ||
      `AST-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const category = String(body.category || 'Operasional Gudang').trim();
    const epc = body.epc ? String(body.epc).trim().toUpperCase() : null;
    const locationCode = String(body.location_code || 'GUDANG-UTAMA').trim();
    const picName = String(body.pic_name || 'Admin Gudang').trim();
    const acquisitionDate = String(body.acquisition_date || new Date().toISOString().slice(0, 10));
    const acquisitionCost = Math.max(0, Number(body.acquisition_cost || 0));
    const usefulLifeYears = Math.max(1, Number(body.useful_life_years || 5));
    const salvageValue = Math.min(acquisitionCost, Math.max(0, Number(body.salvage_value || 0)));

    if (isPostgresConnected) {
      await ensureAssetTables();
      try {
        const res = await db.query(
          `INSERT INTO public.assets
            (asset_code, name, category, epc, location_code, pic_name, status, acquisition_date, acquisition_cost, useful_life_years, salvage_value)
           VALUES ($1, $2, $3, $4, $5, $6, 'TERSEDIA', $7, $8, $9, $10)
           RETURNING *`,
          [
            assetCode,
            name,
            category,
            epc,
            locationCode,
            picName,
            acquisitionDate,
            acquisitionCost,
            usefulLifeYears,
            salvageValue,
          ]
        );
        return reply.status(201).send(okResponse(res.rows[0], 'Aset berhasil didaftarkan.'));
      } catch (err: any) {
        if (err?.code === '23505') {
          return reply.status(409).send(errorResponse('Kode aset atau EPC sudah terdaftar.'));
        }
        return reply.status(500).send(errorResponse(err?.message || 'Gagal mendaftarkan aset.'));
      }
    }

    const created: MemoryAsset = {
      id: `ast-${Date.now()}`,
      asset_code: assetCode,
      name,
      category,
      epc,
      location_code: locationCode,
      pic_name: picName,
      status: 'TERSEDIA',
      acquisition_date: acquisitionDate,
      acquisition_cost: acquisitionCost,
      useful_life_years: usefulLifeYears,
      salvage_value: salvageValue,
      created_at: new Date().toISOString(),
    };
    memoryAssets.unshift(created);
    return reply.status(201).send(okResponse(created, 'Aset berhasil didaftarkan.'));
  });

  // 3. POST Pinjam Aset (Check-out)
  app.post('/api/assets/:id/checkout', { preHandler: canMutateAssets }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body as Record<string, any>) || {};
    const borrowerName = String(body.borrower_name || '').trim();
    const department = String(body.department || 'Operasional').trim();
    const dueDate = body.due_date ? String(body.due_date) : null;
    const notes = String(body.notes || '').trim();

    if (!borrowerName) {
      return reply.status(400).send(errorResponse('Nama peminjam wajib diisi.'));
    }

    if (isPostgresConnected) {
      if (!isValidUuid(id)) return reply.status(400).send(errorResponse('ID aset tidak valid.'));
      await ensureAssetTables();
      const assetRes = await db.query('SELECT * FROM public.assets WHERE id = $1', [id]);
      const asset = assetRes.rows[0];
      if (!asset) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
      if (asset.status !== 'TERSEDIA') {
        return reply.status(409).send(errorResponse(`Aset sedang berstatus ${asset.status}.`));
      }
      await db.query("UPDATE public.assets SET status = 'DIPINJAM', updated_at = NOW() WHERE id = $1", [id]);
      const loanRes = await db.query(
        `INSERT INTO public.asset_loans (asset_id, borrower_name, department, due_date, condition_notes)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [id, borrowerName, department, dueDate, notes]
      );
      return okResponse(loanRes.rows[0], 'Peminjaman aset berhasil dicatat.');
    }

    const asset = memoryAssets.find((a) => a.id === id);
    if (!asset) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
    if (asset.status !== 'TERSEDIA') {
      return reply.status(409).send(errorResponse(`Aset sedang berstatus ${asset.status}.`));
    }
    asset.status = 'DIPINJAM';
    const loan: MemoryAssetLoan = {
      id: `loan-${Date.now()}`,
      asset_id: id,
      borrower_name: borrowerName,
      department,
      borrowed_at: new Date().toISOString(),
      due_date: dueDate,
      returned_at: null,
      condition_notes: notes,
    };
    memoryLoans.unshift(loan);
    return okResponse(loan, 'Peminjaman aset berhasil dicatat.');
  });

  // 4. POST Pengembalian Aset (Check-in)
  app.post('/api/assets/:id/return', { preHandler: canMutateAssets }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body as Record<string, any>) || {};
    const conditionNotes = String(body.condition_notes || 'Kondisi baik').trim();

    if (isPostgresConnected) {
      if (!isValidUuid(id)) return reply.status(400).send(errorResponse('ID aset tidak valid.'));
      await ensureAssetTables();
      await db.query("UPDATE public.assets SET status = 'TERSEDIA', updated_at = NOW() WHERE id = $1", [id]);
      await db.query(
        `UPDATE public.asset_loans
         SET returned_at = NOW(), condition_notes = COALESCE(NULLIF($2, ''), condition_notes)
         WHERE asset_id = $1 AND returned_at IS NULL`,
        [id, conditionNotes]
      );
      return okResponse({ id, status: 'TERSEDIA' }, 'Aset berhasil dikembalikan.');
    }

    const asset = memoryAssets.find((a) => a.id === id);
    if (!asset) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
    asset.status = 'TERSEDIA';
    for (const loan of memoryLoans) {
      if (loan.asset_id === id && !loan.returned_at) {
        loan.returned_at = new Date().toISOString();
        loan.condition_notes = conditionNotes;
      }
    }
    return okResponse({ id, status: 'TERSEDIA' }, 'Aset berhasil dikembalikan.');
  });

  // 5. POST Catat Maintenance Aset
  app.post('/api/assets/:id/maintenance', { preHandler: canMutateAssets }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body as Record<string, any>) || {};
    const serviceType = String(body.service_type || '').trim();
    const cost = Math.max(0, Number(body.cost || 0));
    const performedBy = String(body.performed_by || 'Teknisi Internal').trim();
    const notes = String(body.notes || '').trim();
    const nextStatus = body.set_status === 'TERSEDIA' ? 'TERSEDIA' : 'MAINTENANCE';

    if (!serviceType) {
      return reply.status(400).send(errorResponse('Jenis maintenance wajib diisi.'));
    }

    if (isPostgresConnected) {
      if (!isValidUuid(id)) return reply.status(400).send(errorResponse('ID aset tidak valid.'));
      await ensureAssetTables();
      const res = await db.query(
        `INSERT INTO public.asset_maintenances (asset_id, service_type, cost, performed_by, notes)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [id, serviceType, cost, performedBy, notes]
      );
      await db.query('UPDATE public.assets SET status = $2, updated_at = NOW() WHERE id = $1', [
        id,
        nextStatus,
      ]);
      return reply.status(201).send(okResponse(res.rows[0], 'Catatan maintenance tersimpan.'));
    }

    const asset = memoryAssets.find((a) => a.id === id);
    if (!asset) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
    asset.status = nextStatus;
    const m: MemoryAssetMaintenance = {
      id: `mnt-${Date.now()}`,
      asset_id: id,
      service_type: serviceType,
      cost,
      performed_by: performedBy,
      notes,
      performed_at: new Date().toISOString(),
    };
    memoryMaintenances.unshift(m);
    return reply.status(201).send(okResponse(m, 'Catatan maintenance tersimpan.'));
  });

  // 6. GET Riwayat Peminjaman & Maintenance satu Aset
  app.get('/api/assets/:id/history', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (isPostgresConnected) {
      if (!isValidUuid(id)) return reply.status(400).send(errorResponse('ID aset tidak valid.'));
      await ensureAssetTables();
      const [loans, maintenances] = await Promise.all([
        db.query('SELECT * FROM public.asset_loans WHERE asset_id = $1 ORDER BY borrowed_at DESC', [id]),
        db.query('SELECT * FROM public.asset_maintenances WHERE asset_id = $1 ORDER BY performed_at DESC', [id]),
      ]);
      return okResponse({ loans: loans.rows, maintenances: maintenances.rows });
    }
    return okResponse({
      loans: memoryLoans.filter((l) => l.asset_id === id),
      maintenances: memoryMaintenances.filter((m) => m.asset_id === id),
    });
  });

  // 7. PUT / PATCH Perbarui Detail Aset
  const updateAssetHandler = async (request: any, reply: any) => {
    const { id } = request.params as { id: string };
    const body = (request.body as Record<string, any>) || {};
    const name = String(body.name || '').trim();
    if (!name) {
      return reply.status(400).send(errorResponse('Nama aset wajib diisi.'));
    }

    const assetCode = String(body.asset_code || '').trim().toUpperCase();
    if (!assetCode) {
      return reply.status(400).send(errorResponse('Kode aset wajib diisi.'));
    }

    const category = String(body.category || 'Operasional Gudang').trim();
    const epc = body.epc ? String(body.epc).trim().toUpperCase() : null;
    const locationCode = String(body.location_code || 'GUDANG-UTAMA').trim();
    const picName = String(body.pic_name || 'Admin Gudang').trim();
    const acquisitionDate = String(body.acquisition_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const acquisitionCost = Math.max(0, Number(body.acquisition_cost ?? 0));
    const usefulLifeYears = Math.max(1, Math.trunc(Number(body.useful_life_years ?? 5) || 5));
    const salvageValue = Math.min(acquisitionCost, Math.max(0, Number(body.salvage_value ?? 0)));

    const allowedStatuses = new Set(['TERSEDIA', 'DIPINJAM', 'MAINTENANCE', 'NONAKTIF']);
    const requestedStatus = body.status !== undefined ? String(body.status).trim().toUpperCase() : null;
    if (requestedStatus !== null && !allowedStatuses.has(requestedStatus)) {
      return reply.status(400).send(errorResponse('Status aset harus TERSEDIA, DIPINJAM, MAINTENANCE, atau NONAKTIF.'));
    }

    if (isPostgresConnected) {
      if (!isValidUuid(id)) return reply.status(400).send(errorResponse('ID aset tidak valid.'));
      await ensureAssetTables();
      try {
        const res = await db.query(
          `UPDATE public.assets
           SET asset_code = $1,
               name = $2,
               category = $3,
               epc = $4,
               location_code = $5,
               pic_name = $6,
               status = COALESCE($7, status),
               acquisition_date = $8,
               acquisition_cost = $9,
               useful_life_years = $10,
               salvage_value = $11,
               updated_at = NOW()
           WHERE id = $12
           RETURNING *`,
          [
            assetCode,
            name,
            category,
            epc,
            locationCode,
            picName,
            requestedStatus,
            acquisitionDate,
            acquisitionCost,
            usefulLifeYears,
            salvageValue,
            id,
          ]
        );
        if (res.rows.length === 0) {
          return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
        }
        return reply.send(okResponse(res.rows[0], 'Detail aset berhasil diperbarui.'));
      } catch (err: any) {
        if (err?.code === '23505') {
          return reply.status(409).send(errorResponse('Kode aset atau EPC sudah terdaftar pada aset lain.'));
        }
        return reply.status(500).send(errorResponse(err?.message || 'Gagal memperbarui detail aset.'));
      }
    }

    const asset = memoryAssets.find((a) => a.id === id);
    if (!asset) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
    if (memoryAssets.some((a) => a.id !== id && (a.asset_code === assetCode || (epc && a.epc === epc)))) {
      return reply.status(409).send(errorResponse('Kode aset atau EPC sudah terdaftar pada aset lain.'));
    }

    asset.asset_code = assetCode;
    asset.name = name;
    asset.category = category;
    asset.epc = epc;
    asset.location_code = locationCode;
    asset.pic_name = picName;
    if (requestedStatus) asset.status = requestedStatus as MemoryAsset['status'];
    asset.acquisition_date = acquisitionDate;
    asset.acquisition_cost = acquisitionCost;
    asset.useful_life_years = usefulLifeYears;
    asset.salvage_value = salvageValue;

    return reply.send(okResponse(asset, 'Detail aset berhasil diperbarui.'));
  };

  app.put('/api/assets/:id', { preHandler: canMutateAssets }, updateAssetHandler);
  app.patch('/api/assets/:id', { preHandler: canMutateAssets }, updateAssetHandler);

  // 8. PATCH Nonaktifkan / Aktifkan Aset
  app.patch('/api/assets/:id/toggle', { preHandler: canMutateAssets }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (isPostgresConnected) {
      if (!isValidUuid(id)) return reply.status(400).send(errorResponse('ID aset tidak valid.'));
      await ensureAssetTables();
      const cur = await db.query('SELECT id, asset_code, status FROM public.assets WHERE id = $1 LIMIT 1', [id]);
      if (cur.rows.length === 0) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
      if (cur.rows[0].status === 'DIPINJAM') {
        return reply.status(409).send(errorResponse('Aset sedang dipinjam dan tidak dapat dinonaktifkan sebelum dikembalikan.'));
      }
      const nextStatus = cur.rows[0].status === 'NONAKTIF' ? 'TERSEDIA' : 'NONAKTIF';
      const upd = await db.query(
        'UPDATE public.assets SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
        [id, nextStatus]
      );
      return reply.send(
        okResponse(upd.rows[0], `Aset ${upd.rows[0].asset_code} sekarang berstatus ${nextStatus}.`)
      );
    }

    const asset = memoryAssets.find((a) => a.id === id);
    if (!asset) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
    if (asset.status === 'DIPINJAM') {
      return reply.status(409).send(errorResponse('Aset sedang dipinjam dan tidak dapat dinonaktifkan sebelum dikembalikan.'));
    }
    asset.status = asset.status === 'NONAKTIF' ? 'TERSEDIA' : 'NONAKTIF';
    return reply.send(okResponse(asset, `Aset ${asset.asset_code} sekarang berstatus ${asset.status}.`));
  });

  // 9. DELETE Hapus Aset
  app.delete('/api/assets/:id', { preHandler: canMutateAssets }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (isPostgresConnected) {
      if (!isValidUuid(id)) return reply.status(400).send(errorResponse('ID aset tidak valid.'));
      await ensureAssetTables();
      const cur = await db.query('SELECT id, asset_code, status FROM public.assets WHERE id = $1 LIMIT 1', [id]);
      if (cur.rows.length === 0) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
      if (cur.rows[0].status === 'DIPINJAM') {
        return reply.status(409).send(errorResponse('Aset sedang dipinjam dan tidak dapat dihapus sebelum dikembalikan.'));
      }
      await db.query('DELETE FROM public.assets WHERE id = $1', [id]);
      return reply.send(okResponse({ id }, `Aset ${cur.rows[0].asset_code} berhasil dihapus.`));
    }

    const idx = memoryAssets.findIndex((a) => a.id === id);
    if (idx === -1) return reply.status(404).send(errorResponse('Aset tidak ditemukan.'));
    if (memoryAssets[idx].status === 'DIPINJAM') {
      return reply.status(409).send(errorResponse('Aset sedang dipinjam dan tidak dapat dihapus sebelum dikembalikan.'));
    }
    const [removed] = memoryAssets.splice(idx, 1);
    return reply.send(okResponse({ id }, `Aset ${removed.asset_code} berhasil dihapus.`));
  });
}
