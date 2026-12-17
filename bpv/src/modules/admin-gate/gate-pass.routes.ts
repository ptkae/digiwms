import { FastifyInstance } from 'fastify';
import crypto from 'crypto';
import { db, isPostgresConnected, memoryStore } from '../../config/db';
import { publishRealtimeEvent } from '../../config/mqtt';
import { GateAuthorizationError, lockGateAuthorization, recordGateAuthorization } from '../gate-authorization';
import { uuidPattern } from '../picking/contract';

export async function registerGatePassRoutes(app: FastifyInstance) {
  // 10. GET Daftar Gate Pass (MVP 2 - Orang 4)
  app.get('/api/gate-passes', async (request) => {
    const query = (request.query as Record<string, string>) || {};
    const statusFilter = query.status?.toUpperCase();
    const search = query.search?.toLowerCase();

    if (isPostgresConnected) {
      try {
        let sql = `
          SELECT 
            gp.id,
            gp.pass_code,
            gp.sale_id,
            gp.reference_resi,
            gp.authorized_by,
            u.full_name AS authorized_by_name,
            gp.status,
            gp.valid_until,
            gp.used_at,
            gp.created_at,
            s.order_type,
            s.customer_or_destination,
            s.courier,
            s.total_items,
            s.total_amount
          FROM gate_passes gp
          LEFT JOIN sales s ON gp.sale_id = s.id
          LEFT JOIN users u ON gp.authorized_by = u.id
          WHERE 1=1
        `;
        const params: unknown[] = [];

        if (statusFilter && ['ACTIVE', 'USED', 'EXPIRED', 'REVOKED', 'CANCELLED'].includes(statusFilter)) {
          params.push(statusFilter);
          sql += ` AND gp.status = $${params.length}`;
        }

        if (search) {
          params.push(`%${search}%`);
          sql += ` AND (LOWER(gp.pass_code) LIKE $${params.length} OR LOWER(COALESCE(gp.reference_resi, '')) LIKE $${params.length} OR LOWER(COALESCE(s.customer_or_destination, '')) LIKE $${params.length})`;
        }

        sql += ` ORDER BY gp.created_at DESC LIMIT 100`;

        const res = await db.query(sql, params);
        return {
          status: 'ok',
          success: true,
          count: res.rows.length,
          data: res.rows,
        };
      } catch (err: any) {
        console.error('[Orang 4 Gate Pass List Error]:', err.message);
      }
    }

    // In-memory Fallback
    let list = ((memoryStore.gate_passes as Array<Record<string, unknown>>) || []);
    if (statusFilter) {
      list = list.filter((gp) => String(gp.status).toUpperCase() === statusFilter);
    }
    if (search) {
      list = list.filter(
        (gp) =>
          String(gp.pass_code).toLowerCase().includes(search) ||
          String(gp.reference_resi || '').toLowerCase().includes(search) ||
          String(gp.customer_or_destination || '').toLowerCase().includes(search)
      );
    }

    return {
      status: 'ok',
      success: true,
      count: list.length,
      data: list,
    };
  });

  // 10B. GET Daftar EPC Barang yang Siap Melewati Gerbang (Dari Meja Packing & Meja Kasir POS)

  // 11. POST Terbitkan Gate Pass Baru (MVP 2 - Orang 4)
  app.post('/api/gate-passes/generate', async (request, reply) => {
    const body = (request.body as Record<string, any>) || {};
    const {
      sale_id,
      reference_resi: rawReference,
      reference_type = 'OUTBOUND_SHIPMENT',
      customer_or_destination,
      courier,
      epc_list: rawEpcs = [],
      authorized_by,
      valid_hours = 24,
    } = body;

    const reference_resi = typeof rawReference === 'string' ? rawReference.trim() : '';
    if ((!reference_resi && !sale_id) || (sale_id && (typeof sale_id !== 'string' || !uuidPattern.test(sale_id)))
      || !Array.isArray(rawEpcs) || rawEpcs.some(epc => typeof epc !== 'string' || !epc.trim())) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: 'Isi nomor resi/invoice atau sale_id dan daftar EPC yang valid untuk menerbitkan Gate Pass.',
      });
    }

    const epc_list = [...new Set(rawEpcs.map(epc => epc.trim().toUpperCase()))];
    const uniqueId = crypto.randomUUID();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const pass_code = `GP-${Date.now().toString().slice(-4)}-${randomSuffix}`;
    const validUntilDate = new Date(Date.now() + Number(valid_hours) * 3600 * 1000);
    if (!Number.isFinite(validUntilDate.valueOf()) || Number(valid_hours) <= 0) {
      return reply.code(400).send({ status: 'error', success: false, message: 'Masa berlaku Gate Pass tidak valid.' });
    }

    let createdPass: Record<string, any>;

    if (isPostgresConnected) {
      let client;
      try {
        client = await db.connect();
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '5s'");
        const authorization = await lockGateAuthorization(client, {
          saleId: sale_id || null, reference: reference_resi, epcs: epc_list,
        });
        const insertRes = await client.query(
          `INSERT INTO public.gate_passes (id, pass_code, sale_id, reference_resi, authorized_by, status, valid_until, created_at)
           VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, NOW())
           RETURNING *`,
          [uniqueId, pass_code, authorization.saleId, authorization.reference, authorized_by || null, validUntilDate]
        );
        createdPass = insertRes.rows[0];
        if (authorization.tags.length) {
          await client.query(
            `UPDATE public.tags SET status = 'AUTHORIZED_OUT', updated_at = NOW() WHERE id = ANY($1::uuid[])`,
            [authorization.tags.map(tag => tag.tag_id)]
          );
          await client.query(
            `UPDATE public.items SET status = 'AUTHORIZED_OUT', updated_at = NOW() WHERE id = ANY($1::uuid[])`,
            [authorization.tags.map(tag => tag.item_id)]
          );
        }
        await recordGateAuthorization(client, createdPass.id, authorization.units, authorization.reference);
        if (authorization.saleId && authorization.units.length) {
          await client.query(
            `UPDATE public.sales SET shipping_status = 'GATE_PASS_ISSUED' WHERE id = $1`,
            [authorization.saleId]
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client?.query('ROLLBACK').catch(() => undefined);
        const code = (error as { code?: string } | null)?.code ?? '';
        const conflict = ['55P03', '40P01', '40001', '23505'].includes(code);
        const expected = error instanceof GateAuthorizationError;
        if (!expected && !conflict) request.log.error({ code }, 'Penerbitan Gate Pass gagal');
        return reply.code(expected ? error.statusCode : conflict ? 409 : 500).send({
          status: 'error',
          success: false,
          message: expected ? error.message : conflict
            ? 'Penerbitan Gate Pass berbenturan dengan transaksi lain. Muat ulang data dan coba kembali.'
            : 'Gagal menerbitkan Gate Pass.',
        });
      } finally {
        client?.release();
      }
    } else {
      createdPass = {
        id: uniqueId,
        pass_code,
        sale_id: sale_id || null,
        reference_resi: reference_resi || `REF-${randomSuffix}`,
        authorized_by: authorized_by || null,
        status: 'ACTIVE',
        valid_until: validUntilDate.toISOString(),
        used_at: null,
        created_at: new Date().toISOString(),
        order_type: reference_type,
        customer_or_destination: customer_or_destination || 'Tujuan Terdaftar',
        courier: courier || 'Kurir Outbound',
        total_items: epc_list.length || 1,
      };

      if (!memoryStore.gate_passes) memoryStore.gate_passes = [];
      (memoryStore.gate_passes as Array<Record<string, unknown>>).unshift(createdPass);

      if (Array.isArray(epc_list) && epc_list.length > 0) {
        memoryStore.tags.forEach((t) => {
          if (epc_list.includes(t.epc)) {
            t.status = 'AUTHORIZED_OUT';
          }
        });
      }
    }

    // Catat ke Audit Log
    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: 4,
      user_name: 'Security Gatekeeper (Orang 4)',
      action: 'GENERATE_GATE_PASS',
      payload: {
        pass_code,
        reference_resi,
        epc_count: epc_list.length,
      },
      created_at: new Date().toISOString(),
    });

    // Publikasi Real-time MQTT
    publishRealtimeEvent('wms/gate/pass', {
      event: 'GATE_PASS_GENERATED',
      pass_code,
      reference_resi,
      status: 'ACTIVE',
      valid_until: validUntilDate.toISOString(),
      timestamp: new Date().toISOString(),
    });

    return reply.code(201).send({
      status: 'ok',
      success: true,
      message: `Gate Pass resmi ${pass_code} berhasil diterbitkan!`,
      data: createdPass,
    });
  });

  // 12. GET Verifikasi Keabsahan Gate Pass (Scanner Satpam / Reader Gerbang)
  app.get('/api/gate-passes/:code/verify', async (request, reply) => {
    const { code } = request.params as { code: string };

    let pass: Record<string, any> | null = null;
    let associatedSales: Record<string, any> | null = null;

    if (isPostgresConnected) {
      try {
        const gpRes = await db.query(
          `SELECT 
            gp.id,
            gp.pass_code,
            gp.sale_id,
            gp.reference_resi,
            gp.authorized_by,
            u.full_name AS authorized_by_name,
            gp.status,
            gp.valid_until,
            gp.used_at,
            gp.created_at,
            s.order_type,
            s.customer_or_destination,
            s.courier,
            s.total_items,
            s.total_amount
           FROM gate_passes gp
           LEFT JOIN sales s ON gp.sale_id = s.id
           LEFT JOIN users u ON gp.authorized_by = u.id
           WHERE gp.pass_code = $1 OR gp.reference_resi = $1 OR gp.id::text = $1
           LIMIT 1`,
          [code]
        );

        if (gpRes.rows.length > 0) {
          const foundRow = gpRes.rows[0];
          pass = foundRow;
          if (foundRow.sale_id) {
            associatedSales = {
              order_type: foundRow.order_type,
              destination: foundRow.customer_or_destination,
              courier: foundRow.courier,
              total_items: foundRow.total_items,
              total_amount: foundRow.total_amount,
            };
          }
        }
      } catch (err: any) {
        console.error('[Orang 4 Gate Pass Verify Error]:', err.message);
      }
    } else {
      const found = ((memoryStore.gate_passes as Array<Record<string, any>>) || []).find(
        (gp: any) => gp.pass_code === code || gp.reference_resi === code || gp.id === code
      );
      if (found) {
        pass = found;
      }
    }

    if (!pass) {
      return reply.code(404).send({
        status: 'error',
        success: false,
        is_valid: false,
        verification_status: 'NOT_FOUND',
        message: `Nomor Gate Pass "${code}" tidak ditemukan dalam sistem!`,
      });
    }

    const now = new Date();
    const validUntil = pass.valid_until ? new Date(pass.valid_until) : null;
    const isExpired = validUntil && validUntil < now;

    if (pass.status === 'USED') {
      return reply.send({
        status: 'warn',
        success: false,
        is_valid: false,
        verification_status: 'ALREADY_USED',
        message: `PERINGATAN: Gate Pass ${pass.pass_code} sudah pernah digunakan keluar pada ${pass.used_at || 'sebelumnya'}!`,
        data: pass,
      });
    }

    if (pass.status === 'REVOKED' || pass.status === 'CANCELLED') {
      return reply.send({
        status: 'warn',
        success: false,
        is_valid: false,
        verification_status: 'REVOKED',
        message: `PERINGATAN: Gate Pass ${pass.pass_code} telah dibatalkan (REVOKED)! Izin keluar ditolak.`,
        data: pass,
      });
    }

    if (isExpired) {
      return reply.send({
        status: 'warn',
        success: false,
        is_valid: false,
        verification_status: 'EXPIRED',
        message: `PERINGATAN: Masa berlaku Gate Pass ${pass.pass_code} sudah habis!`,
        data: pass,
      });
    }

    return reply.send({
      status: 'ok',
      success: true,
      is_valid: true,
      verification_status: 'AUTHORIZED',
      message: `Gate Pass ${pass.pass_code} SAH & AKTIF. Izin melintas gerbang disetujui!`,
      data: pass,
      details: associatedSales,
    });
  });

  // 13. POST Konfirmasi Barang Keluar Gerbang (Status -> USED & Tag -> EXITED)
  app.post('/api/gate-passes/:code/scan-out', async (request, reply) => {
    const { code } = request.params as { code: string };
    const body = (request.body as Record<string, any>) || {};
    const {
      gate_id = 'GATE-01',
      antenna_info = 'Antena 1 & 2 (Portal Keluar)',
      rssi = '-55 dBm',
      scanned_epcs,
      epc_list,
      epcs,
      epc,
      operator_name = 'Komandan Hendra (Gate)',
    } = body;

    const rawEpcsInput = Array.isArray(scanned_epcs)
      ? scanned_epcs
      : Array.isArray(epc_list)
      ? epc_list
      : Array.isArray(epcs)
      ? epcs
      : typeof epc === 'string' && epc.trim()
      ? [epc.trim()]
      : [];

    if (
      rawEpcsInput.some(
        (item: unknown) => typeof item !== 'string' || !item.trim()
      )
    ) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: 'Format daftar EPC yang dipindai tidak valid.',
      });
    }

    const normalizedInputEpcs: string[] = rawEpcsInput.map((item: string) =>
      item.trim().toUpperCase()
    );

    if (new Set(normalizedInputEpcs).size !== normalizedInputEpcs.length) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: 'Terdapat EPC duplikat dalam daftar scan-out.',
      });
    }

    let updatedPass: Record<string, any> | null = null;

    if (isPostgresConnected) {
      const client = await db.connect();
      let txStarted = false;

      try {
        await client.query('BEGIN');
        txStarted = true;
        await client.query("SET LOCAL lock_timeout = '5s'");

        // 1. Cari & kunci Gate Pass agar tidak dapat diproses paralel
        const findRes = await client.query(
          `SELECT *
           FROM public.gate_passes
           WHERE pass_code = $1 OR reference_resi = $1 OR id::text = $1
           ORDER BY created_at DESC
           LIMIT 1
           FOR UPDATE`,
          [code]
        );

        if (findRes.rows.length === 0) {
          await client.query('ROLLBACK');
          txStarted = false;
          return reply.code(404).send({
            status: 'error',
            success: false,
            message: `Gate Pass "${code}" tidak ditemukan!`,
          });
        }

        const pass = findRes.rows[0];

        if (pass.status === 'USED') {
          await client.query('ROLLBACK');
          txStarted = false;
          return reply.code(409).send({
            status: 'error',
            success: false,
            message: `Gate Pass ${pass.pass_code} sudah pernah digunakan keluar!`,
          });
        }

        if (pass.status === 'REVOKED' || pass.status === 'CANCELLED') {
          await client.query('ROLLBACK');
          txStarted = false;
          return reply.code(409).send({
            status: 'error',
            success: false,
            message: `Gate Pass ${pass.pass_code} telah dibatalkan (REVOKED) dan tidak boleh keluar gerbang!`,
          });
        }

        if (pass.status !== 'ACTIVE') {
          await client.query('ROLLBACK');
          txStarted = false;
          return reply.code(409).send({
            status: 'error',
            success: false,
            message: `Gate Pass ${pass.pass_code} tidak berstatus ACTIVE (status saat ini: ${pass.status}).`,
          });
        }

        if (pass.valid_until && new Date(pass.valid_until) < new Date()) {
          await client.query('ROLLBACK');
          txStarted = false;
          return reply.code(409).send({
            status: 'error',
            success: false,
            message: `Masa berlaku Gate Pass ${pass.pass_code} sudah habis!`,
          });
        }

        // 2. Ambil dokumen acuan transaksi (reference_resi / invoice_or_resi)
        let referenceDoc: string | null = pass.reference_resi || null;
        if (!referenceDoc && pass.sale_id) {
          const saleRes = await client.query(
            `SELECT invoice_or_resi FROM public.sales WHERE id = $1 LIMIT 1`,
            [pass.sale_id]
          );
          referenceDoc = saleRes.rows[0]?.invoice_or_resi || null;
        }

        // 3. Cek daftar EPC yang terdaftar pada dokumen Gate Pass ini di stock_movements
        const docMovementsRes = referenceDoc
          ? await client.query(
              `SELECT
                 t.id AS tag_id,
                 t.epc,
                 SUM(CASE WHEN sm.qty_change < 0 THEN ABS(sm.qty_change) ELSE 0 END)::INT AS sold_qty,
                 SUM(CASE WHEN sm.qty_change > 0 OR sm.movement_type ILIKE '%RETURN%' THEN ABS(sm.qty_change) ELSE 0 END)::INT AS returned_qty,
                 SUM(sm.qty_change)::INT AS net_qty
               FROM public.stock_movements sm
               INNER JOIN public.tags t ON t.id = sm.tag_id
               WHERE sm.reference_doc = $1
               GROUP BY t.id, t.epc`,
              [referenceDoc]
            )
          : { rows: [] };

        const docMovementMap = new Map<
          string,
          { tag_id: string; epc: string; sold_qty: number; returned_qty: number; net_qty: number }
        >();
        for (const row of docMovementsRes.rows) {
          docMovementMap.set(String(row.epc).trim(), {
            tag_id: row.tag_id,
            epc: String(row.epc).trim(),
            sold_qty: Number(row.sold_qty || 0),
            returned_qty: Number(row.returned_qty || 0),
            net_qty: Number(row.net_qty || 0),
          });
        }

        // Daftar EPC yang benar-benar sah terdaftar dan belum diretur pada Gate Pass ini
        const activeRegisteredEpcs = Array.from(docMovementMap.values())
          .filter((m) => m.sold_qty > 0 && m.returned_qty === 0 && m.net_qty < 0)
          .map((m) => m.epc);

        // Tentukan EPC yang akan divalidasi:
        // - Jika caller mengirim scanned_epcs, wajib validasi seluruh EPC yang dikirim.
        // - Jika caller tidak mengirim scanned_epcs (mis. klik cepat dari UI tanpa daftar EPC),
        //   gunakan activeRegisteredEpcs dari dokumen Gate Pass jika dokumen tersebut tercatat di stock_movements.
        const { rows: [manifest] } = await client.query<{
          units: Array<{ epc: string; tag_id?: string; box_id?: string }>; created_at: Date;
        }>(`
          SELECT payload->'units' AS units, created_at FROM public.audit_logs
          WHERE action = 'GATE_PASS_AUTHORIZATION' AND entity_id = $1
          ORDER BY created_at DESC, id DESC LIMIT 1`, [pass.id]);
        const passUnits = new Map(manifest?.units.map(unit => [unit.epc, unit]));
        if (manifest && normalizedInputEpcs.some(epc => !passUnits.has(epc))) {
          throw new GateAuthorizationError(409, 'Ada EPC yang tidak tercantum pada Gate Pass ini.');
        }
        const remainingUnits = manifest ? (await client.query<{ epc: string }>(`
          SELECT DISTINCT epc FROM public.gate_events WHERE gate_pass_id = $1
            AND direction = 'OUT' AND authorization_status = 'AUTHORIZED_OUT'`, [pass.id])).rows : [];
        const alreadyScanned = new Set(remainingUnits.map(row => row.epc));
        let epcsToProcess: string[] = normalizedInputEpcs;
        if (manifest && epcsToProcess.length === 0) {
          epcsToProcess = manifest.units.filter(unit => !alreadyScanned.has(unit.epc)).map(unit => unit.epc);
        } else if (!manifest && epcsToProcess.length === 0 && docMovementMap.size > 0) {
          if (activeRegisteredEpcs.length === 0) {
            await client.query('ROLLBACK');
            txStarted = false;
            return reply.code(409).send({
              status: 'error',
              success: false,
              message: `Seluruh barang pada Gate Pass ${pass.pass_code} telah diretur atau tidak ada EPC yang sah untuk keluar gerbang.`,
            });
          }
          epcsToProcess = activeRegisteredEpcs;
        }

        if (epcsToProcess.length > 0) {
          // 4. Kunci baris tags & items untuk seluruh EPC yang dipindai
          const tagItemsRes = await client.query(
            `SELECT
               t.id AS tag_id,
               t.epc,
               t.status AS tag_status,
               i.id AS item_id,
               i.status AS item_status,
               p.name AS product_name
             FROM public.tags t
             LEFT JOIN public.items i ON i.tag_id = t.id
             LEFT JOIN public.products p ON p.id = i.product_id
             WHERE t.epc = ANY($1::text[])
             ORDER BY t.epc
             FOR UPDATE OF t`,
            [epcsToProcess]
          );

          const tagItemMap = new Map<string, Record<string, any>>();
          for (const row of tagItemsRes.rows) {
            tagItemMap.set(String(row.epc).trim(), row);
          }

          // Cek juga di tabel boxes (untuk penjualan/pengiriman berbasis Master Box / Inner Box)
          const boxItemsRes = await client.query(
            `SELECT
               b.id AS box_id,
               b.box_code,
               b.master_epc,
               b.qty_per_box,
               b.status AS box_status,
               p.name AS product_name
             FROM public.boxes b
             INNER JOIN public.products p ON p.id = b.product_id
             WHERE b.master_epc = ANY($1::text[])
             ORDER BY b.master_epc FOR UPDATE OF b`,
            [epcsToProcess]
          );

          const boxItemMap = new Map<string, Record<string, any>>();
          for (const b of boxItemsRes.rows) {
            boxItemMap.set(String(b.master_epc).trim(), b);
          }

          // Cek apakah sudah pernah tercatat keluar di gate_events
          const exitedEventsRes = await client.query(
            `SELECT DISTINCT epc
             FROM public.gate_events
             WHERE epc = ANY($1::text[])
               AND direction = 'OUT'
               AND authorization_status = 'AUTHORIZED_OUT'
               AND ($2::timestamptz IS NULL OR event_time >= $2)`,
            [epcsToProcess, manifest?.created_at ?? null]
          );
          const alreadyExitedEpcs = new Set(
            exitedEventsRes.rows.map((r) => String(r.epc).trim())
          );

          if (manifest) {
            if (epcsToProcess.some(epc => {
              const unit = passUnits.get(epc);
              return unit?.tag_id ? unit.tag_id !== tagItemMap.get(epc)?.tag_id
                : unit?.box_id !== boxItemMap.get(epc)?.box_id;
            })) {
              throw new GateAuthorizationError(409, 'Identitas EPC telah berubah. Periksa barang dan Gate Pass.');
            }
          }
          const { rows: superseded } = await client.query(`
            SELECT 1 FROM public.audit_logs newer
            JOIN public.gate_passes selected ON selected.id = $1
            LEFT JOIN LATERAL (
              SELECT created_at, id FROM public.audit_logs
              WHERE action = 'GATE_PASS_AUTHORIZATION' AND entity_id = selected.id::text
              ORDER BY created_at DESC, id DESC LIMIT 1
            ) original ON true
            CROSS JOIN LATERAL jsonb_array_elements(newer.payload->'units') AS unit(value)
            WHERE newer.action = 'GATE_PASS_AUTHORIZATION' AND newer.entity_id <> selected.id::text
              AND (CASE WHEN original.id IS NULL THEN newer.created_at >= selected.created_at
                ELSE (newer.created_at, newer.id) > (original.created_at, original.id) END)
              AND unit.value->>'epc' = ANY($2::text[])
            LIMIT 1`, [pass.id, epcsToProcess]);
          if (superseded.length) {
            throw new GateAuthorizationError(409, 'Otorisasi EPC telah berubah. Gunakan Gate Pass yang terbaru.');
          }

          for (const scannedEpc of epcsToProcess) {
            const tagRow = tagItemMap.get(scannedEpc);
            const boxRow = boxItemMap.get(scannedEpc);

            // Jika EPC milik Box (Master/Inner Box), validasi khusus Box
            if (!tagRow && boxRow) {
              if (manifest && boxRow.box_status !== 'SHIPPED') {
                throw new GateAuthorizationError(409, `Box ${boxRow.box_code} tidak lagi siap keluar.`);
              }
              if (alreadyExitedEpcs.has(scannedEpc)) {
                await client.query('ROLLBACK');
                txStarted = false;
                return reply.code(409).send({
                  status: 'error',
                  success: false,
                  message: `Scan-Out ditolak: Box ${boxRow.box_code} (${scannedEpc}) sudah pernah keluar gerbang.`,
                });
              }
              continue;
            }

            // Validasi 0: EPC harus ada di database (tags atau boxes)
            if (!tagRow) {
              await client.query('ROLLBACK');
              txStarted = false;
              return reply.code(404).send({
                status: 'error',
                success: false,
                message: `Scan-Out ditolak: EPC ${scannedEpc} tidak terdaftar di sistem RFID.`,
              });
            }

            const docRecord = docMovementMap.get(scannedEpc);

            // Validasi 1: Jika EPC sudah memiliki catatan retur pada dokumen ini, tolak!
            if (docRecord && (docRecord.returned_qty > 0 || docRecord.net_qty >= 0)) {
              await client.query('ROLLBACK');
              txStarted = false;
              return reply.code(409).send({
                status: 'error',
                success: false,
                message: `Scan-Out ditolak: EPC ${scannedEpc} sudah diretur dan tidak terdaftar pada Gate Pass aktif ${pass.pass_code}.`,
              });
            }

            // Validasi 2: Setiap EPC harus benar-benar terdaftar pada Gate Pass yang digunakan
            if (!manifest && docMovementMap.size > 0 && (!docRecord || docRecord.sold_qty <= 0)) {
              await client.query('ROLLBACK');
              txStarted = false;
              return reply.code(409).send({
                status: 'error',
                success: false,
                message: `Scan-Out ditolak: EPC ${scannedEpc} tidak terdaftar pada Gate Pass ${pass.pass_code} (${referenceDoc}).`,
              });
            }

            // Validasi 2b: Bahkan jika Gate Pass dibuat manual tanpa stock_movements,
            // cek apakah EPC ini milik dokumen lain atau sudah pernah diretur sebagai stok aktif
            if (!manifest && docMovementMap.size === 0 && referenceDoc) {
              const otherDocRes = await client.query(
                `SELECT reference_doc, movement_type
                 FROM public.stock_movements
                 WHERE tag_id = $1
                 ORDER BY created_at DESC
                 LIMIT 1`,
                [tagRow.tag_id]
              );
              const lastMove = otherDocRes.rows[0];
              if (
                lastMove &&
                (String(lastMove.movement_type).toUpperCase().includes('RETURN') ||
                  (lastMove.reference_doc &&
                    lastMove.reference_doc !== referenceDoc &&
                    ['POS_SALE', 'OUTBOUND_SHIPMENT'].includes(
                      String(lastMove.movement_type).toUpperCase()
                    )))
              ) {
                await client.query('ROLLBACK');
                txStarted = false;
                return reply.code(409).send({
                  status: 'error',
                  success: false,
                  message: `Scan-Out ditolak: EPC ${scannedEpc} tidak terdaftar pada Gate Pass ${pass.pass_code}.`,
                });
              }
            }

            // Validasi 3: Pastikan EPC belum pernah digunakan untuk proses keluar (EXITED)
            if (
              tagRow.tag_status === 'EXITED' ||
              tagRow.item_status === 'EXITED' ||
              alreadyExitedEpcs.has(scannedEpc)
            ) {
              await client.query('ROLLBACK');
              txStarted = false;
              return reply.code(409).send({
                status: 'error',
                success: false,
                message: `Scan-Out ditolak: EPC ${scannedEpc} sudah pernah digunakan untuk proses keluar gerbang (EXITED).`,
              });
            }

            // Validasi 4: Tolak EPC yang statusnya IN_STOCK atau belum diotorisasi keluar
            if (
              tagRow.tag_status === 'IN_STOCK' ||
              tagRow.tag_status !== 'AUTHORIZED_OUT'
            ) {
              await client.query('ROLLBACK');
              txStarted = false;
              return reply.code(409).send({
                status: 'error',
                success: false,
                message: `Scan-Out ditolak: EPC ${scannedEpc} berstatus ${tagRow.tag_status} (barang masih IN_STOCK atau sudah diretur).`,
              });
            }

            // Jika item_status IN_STOCK padahal tidak terdaftar sebagai item keluar yang sah di dokumen ini, tolak
            if (tagRow.item_status === 'IN_STOCK' && !docRecord) {
              await client.query('ROLLBACK');
              txStarted = false;
              return reply.code(409).send({
                status: 'error',
                success: false,
                message: `Scan-Out ditolak: Barang dengan EPC ${scannedEpc} masih berstatus IN_STOCK di gudang dan tidak terdaftar pada Gate Pass ${pass.pass_code}.`,
              });
            }
          }

          updatedPass = pass;
          const scanned = new Set([...alreadyScanned, ...epcsToProcess]);
          if (!manifest || manifest.units.every(unit => scanned.has(unit.epc))) {
            const { rows: [usedPass] } = await client.query(`
              UPDATE public.gate_passes SET status = 'USED', used_at = NOW()
              WHERE id = $1 AND status = 'ACTIVE' RETURNING *`, [pass.id]);
            if (!usedPass) throw new Error(`Gagal memperbarui status Gate Pass ${pass.pass_code}.`);
            updatedPass = usedPass;
          }

          // 6. Perbarui status tags menjadi EXITED & items menjadi EXITED
          await client.query(
            `UPDATE public.tags
             SET status = 'EXITED', updated_at = NOW()
             WHERE epc = ANY($1::text[])`,
            [epcsToProcess]
          );

          await client.query(
            `UPDATE public.items i
             SET status = 'EXITED',
                 location_id = NULL,
                 updated_at = NOW()
             FROM public.tags t
             WHERE i.tag_id = t.id
               AND t.epc = ANY($1::text[])`,
            [epcsToProcess]
          );

          // 7. Catat Gate Events dalam transaksi yang sama
          for (const scannedEpc of epcsToProcess) {
            const tagRow = tagItemMap.get(scannedEpc);
            const boxRow = boxItemMap.get(scannedEpc);
            const itemNameLabel = tagRow?.product_name
              ? `${tagRow.product_name} (${pass.pass_code})`
              : boxRow?.product_name
              ? `${boxRow.product_name} - ${boxRow.box_code} (${boxRow.qty_per_box} unit)`
              : `Barang Gate Pass ${pass.pass_code}`;
            await client.query(
              `INSERT INTO public.gate_events (
                 id, gate_id, epc, tag_id, item_name, antenna_info, rssi,
                 direction, authorization_status, action_taken, gate_pass_id, event_time
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, 'OUT', 'AUTHORIZED_OUT', 'Lolos Verifikasi Gate Pass Resmi', $8, clock_timestamp())`,
              [
                crypto.randomUUID(),
                gate_id,
                scannedEpc,
                tagRow?.tag_id || null,
                itemNameLabel,
                antenna_info,
                rssi,
                pass.id,
              ]
            );
          }
        } else {
          // Fallback hanya untuk Gate Pass manual tanpa EPC sama sekali
          const updatePassRes = await client.query(
            `UPDATE public.gate_passes
             SET status = 'USED', used_at = NOW()
             WHERE id = $1 AND status = 'ACTIVE'
             RETURNING *`,
            [pass.id]
          );
          updatedPass = updatePassRes.rows[0];

          await client.query(
            `INSERT INTO public.gate_events (
               id, gate_id, epc, item_name, antenna_info, rssi,
               direction, authorization_status, action_taken, gate_pass_id, event_time
             )
             VALUES ($1, $2, $3, $4, $5, $6, 'OUT', 'AUTHORIZED_OUT', 'Lolos Verifikasi Gate Pass Resmi', $7, NOW())`,
            [
              crypto.randomUUID(),
              gate_id,
              'ALL_ITEMS',
              `Muatan Outbound: ${pass.reference_resi || pass.pass_code}`,
              antenna_info,
              rssi,
              pass.id,
            ]
          );
        }

        if (updatedPass?.status === 'USED' && (!manifest || manifest.units.length)) {
          await client.query(
            `UPDATE public.sales
             SET shipping_status = 'SHIPPED / TELAH KELUAR'
             WHERE id = $1 OR invoice_or_resi = $2`,
            [pass.sale_id || null, referenceDoc || pass.reference_resi || null]
          );
        }

        await client.query('COMMIT');
        txStarted = false;
      } catch (err: any) {
        if (txStarted) {
          await client.query('ROLLBACK').catch(() => undefined);
        }
        if (err instanceof GateAuthorizationError) {
          return reply.code(err.statusCode).send({ status: 'error', success: false, message: err.message });
        }
        if (['55P03', '40P01', '40001'].includes(err.code)) {
          return reply.code(409).send({ status: 'error', success: false, message: 'Gate Pass sedang diproses. Ulangi scan.' });
        }
        console.error('[Orang 4 Gate Scan-Out Error]:', err.message);
        return reply.code(500).send({
          status: 'error',
          success: false,
          message: `Gagal mencatat konfirmasi keluar gerbang: ${err.message}`,
        });
      } finally {
        client.release();
      }
    } else {
      const foundIndex = ((memoryStore.gate_passes as Array<Record<string, any>>) || []).findIndex(
        (gp: any) => gp.pass_code === code || gp.reference_resi === code || gp.id === code
      );

      if (foundIndex === -1) {
        return reply.code(404).send({
          status: 'error',
          success: false,
          message: `Gate Pass "${code}" tidak ditemukan!`,
        });
      }

      const pass = (memoryStore.gate_passes as Array<Record<string, any>>)[foundIndex];
      if (pass.status === 'USED') {
        return reply.code(409).send({
          status: 'error',
          success: false,
          message: `Gate Pass ${pass.pass_code} sudah pernah digunakan keluar!`,
        });
      }
      if (pass.status === 'REVOKED' || pass.status === 'CANCELLED') {
        return reply.code(409).send({
          status: 'error',
          success: false,
          message: `Gate Pass ${pass.pass_code} telah dibatalkan (REVOKED) dan tidak boleh keluar gerbang!`,
        });
      }

      for (const scannedEpc of normalizedInputEpcs) {
        const tag = memoryStore.tags.find((t) => t.epc === scannedEpc);
        if (!tag) {
          return reply.code(404).send({
            status: 'error',
            success: false,
            message: `Scan-Out ditolak: EPC ${scannedEpc} tidak terdaftar di sistem RFID.`,
          });
        }
        if (tag.status === 'EXITED') {
          return reply.code(409).send({
            status: 'error',
            success: false,
            message: `Scan-Out ditolak: EPC ${scannedEpc} sudah pernah digunakan untuk proses keluar gerbang (EXITED).`,
          });
        }
        if (tag.status === 'IN_STOCK' || tag.status !== 'AUTHORIZED_OUT') {
          return reply.code(409).send({
            status: 'error',
            success: false,
            message: `Scan-Out ditolak: EPC ${scannedEpc} berstatus ${tag.status} (barang masih IN_STOCK atau sudah diretur).`,
          });
        }
      }

      pass.status = 'USED';
      pass.used_at = new Date().toISOString();
      updatedPass = pass;

      if (normalizedInputEpcs.length > 0) {
        memoryStore.tags.forEach((t) => {
          if (normalizedInputEpcs.includes(t.epc)) {
            t.status = 'EXITED';
          }
        });
      }

      memoryStore.gate_events.unshift({
        id: crypto.randomUUID(),
        gate_id,
        epc: normalizedInputEpcs.join(', ') || 'ALL_ITEMS',
        item_name: `Muatan Outbound: ${pass.reference_resi || pass.pass_code}`,
        antenna_info,
        rssi,
        direction: 'OUT',
        authorization_status: 'AUTHORIZED_OUT',
        action_taken: 'Lolos Verifikasi Gate Pass Resmi',
        gate_pass_id: pass.id,
        event_time: new Date().toISOString(),
      });
    }

    // Publikasi Real-time MQTT
    publishRealtimeEvent('wms/gate/exit', {
      event: 'GATE_EXIT_CONFIRMED',
      pass_code: updatedPass?.pass_code,
      gate_id,
      operator_name,
      timestamp: new Date().toISOString(),
    });

    return reply.send({
      status: 'ok',
      success: true,
      message: `Konfirmasi berhasil! Barang telah resmi keluar melewati ${gate_id}. Status Gate Pass kini: ${updatedPass?.status}.`,
      data: updatedPass,
    });
  });

  // 14. GET Riwayat Log Aktivitas Lintasan Gerbang RFID

  // Mendukung POST (UI Gate Security) & PATCH (Integrasi Retur POS Orang 3)
  const handleCancelGatePass = async (request: any, reply: any) => {
    const { code } = request.params as { code: string };
    const body = (request.body as Record<string, any>) || {};
    const reason = String(body.reason || 'Dibatalkan oleh petugas keamanan gerbang').trim();
    const cancelledBy = String(body.cancelled_by || 'Petugas Keamanan Gerbang').trim();

    let revokedPass: Record<string, any> | null = null;

    if (isPostgresConnected) {
      try {
        const findRes = await db.query(
          `SELECT * FROM gate_passes WHERE pass_code = $1 OR reference_resi = $1 OR id::text = $1 LIMIT 1`,
          [code]
        );

        if (findRes.rows.length === 0) {
          return reply.code(404).send({
            status: 'error',
            success: false,
            message: `Gate Pass "${code}" tidak ditemukan!`,
          });
        }

        const pass = findRes.rows[0];
        if (pass.status === 'USED') {
          return reply.code(400).send({
            status: 'error',
            success: false,
            message: `Gate Pass ${pass.pass_code} sudah digunakan keluar gerbang dan tidak dapat dibatalkan!`,
          });
        }
        if (pass.status === 'REVOKED') {
          return reply.code(400).send({
            status: 'error',
            success: false,
            message: `Gate Pass ${pass.pass_code} sudah berstatus dibatalkan (REVOKED).`,
          });
        }

        const updateRes = await db.query(
          `UPDATE gate_passes SET status = 'REVOKED' WHERE id = $1 RETURNING *`,
          [pass.id]
        );
        revokedPass = updateRes.rows[0];
      } catch (err: any) {
        console.error('[Orang 4 Gate Pass Cancel Error]:', err.message);
        return reply.code(500).send({
          status: 'error',
          success: false,
          message: `Gagal membatalkan Gate Pass: ${err.message}`,
        });
      }
    } else {
      const foundIndex = ((memoryStore.gate_passes as Array<Record<string, any>>) || []).findIndex(
        (gp: any) => gp.pass_code === code || gp.reference_resi === code || gp.id === code
      );

      if (foundIndex === -1) {
        return reply.code(404).send({
          status: 'error',
          success: false,
          message: `Gate Pass "${code}" tidak ditemukan!`,
        });
      }

      const pass = (memoryStore.gate_passes as Array<Record<string, any>>)[foundIndex];
      if (pass.status === 'USED') {
        return reply.code(400).send({
          status: 'error',
          success: false,
          message: `Gate Pass ${pass.pass_code} sudah digunakan keluar gerbang dan tidak dapat dibatalkan!`,
        });
      }
      if (pass.status === 'REVOKED') {
        return reply.code(400).send({
          status: 'error',
          success: false,
          message: `Gate Pass ${pass.pass_code} sudah berstatus dibatalkan (REVOKED).`,
        });
      }

      pass.status = 'REVOKED';
      revokedPass = pass;
    }

    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: 4,
      user_name: cancelledBy,
      action: 'REVOKE_GATE_PASS',
      payload: {
        pass_code: revokedPass?.pass_code,
        reference_resi: revokedPass?.reference_resi,
        reason,
      },
      created_at: new Date().toISOString(),
    });

    publishRealtimeEvent('wms/gate/pass', {
      event: 'GATE_PASS_REVOKED',
      pass_code: revokedPass?.pass_code,
      status: 'REVOKED',
      reason,
      cancelled_by: cancelledBy,
      timestamp: new Date().toISOString(),
    });

    return reply.send({
      status: 'ok',
      success: true,
      message: `Gate Pass ${revokedPass?.pass_code} berhasil dibatalkan (REVOKED).`,
      data: revokedPass,
    });
  };

  app.post('/api/gate-passes/:code/cancel', handleCancelGatePass);
  app.patch('/api/gate-passes/:code/cancel', handleCancelGatePass);

}
