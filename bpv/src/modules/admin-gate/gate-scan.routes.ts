import { FastifyInstance } from 'fastify';
import { db, isPostgresConnected, memoryStore } from '../../config/db';
import { publishRealtimeEvent } from '../../config/mqtt';
import { GateAuthorizationError } from '../gate-authorization';

export async function registerGateScanRoutes(app: FastifyInstance) {
  app.get('/api/gate/ready-epcs', async () => {
    if (!isPostgresConnected) {
      return { status: 'ok', success: true, data: { ready: [], in_stock: [] } };
    }

    try {
      const res = await db.query(`
        SELECT
          t.id AS tag_id,
          t.epc,
          t.status AS tag_status,
          i.id AS item_id,
          i.status AS item_status,
          p.sku,
          p.name AS product_name,
          l.code AS rack_code,
          COALESCE(
            (
              SELECT sm.reference_doc
              FROM public.stock_movements sm
              WHERE sm.tag_id = t.id AND sm.qty_change < 0
              ORDER BY sm.created_at DESC
              LIMIT 1
            ),
            (
              SELECT po.order_number
              FROM public.picking_scans ps
              JOIN public.picking_orders po ON po.id = ps.order_id
              WHERE ps.tag_id = t.id AND ps.released_at IS NULL
              ORDER BY ps.scanned_at DESC
              LIMIT 1
            )
          ) AS reference_doc,
          CASE
            WHEN EXISTS (
              SELECT 1 FROM public.stock_movements sm
              WHERE sm.tag_id = t.id AND sm.movement_type = 'POS_SALE'
            ) THEN 'MEJA_KASIR_POS'
            WHEN EXISTS (
              SELECT 1 FROM public.picking_scans ps
              WHERE ps.tag_id = t.id AND ps.released_at IS NULL
            ) THEN 'MEJA_PACKING'
            ELSE 'OUTBOUND_GUDANG'
          END AS source_channel
        FROM public.tags t
        INNER JOIN public.items i ON i.tag_id = t.id
        INNER JOIN public.products p ON p.id = i.product_id
        LEFT JOIN public.locations l ON l.id = i.location_id
        WHERE t.status IN ('AUTHORIZED_OUT', 'IN_STOCK', 'RESERVED')
        ORDER BY
          CASE WHEN t.status = 'AUTHORIZED_OUT' THEN 0 ELSE 1 END,
          t.updated_at DESC
      `);

      const boxRes = await db.query(`
        SELECT
          b.id AS box_id,
          b.box_code,
          b.master_epc AS epc,
          CASE WHEN b.status = 'SHIPPED' THEN 'AUTHORIZED_OUT' ELSE 'IN_STOCK' END AS tag_status,
          CASE WHEN b.status = 'SHIPPED' THEN 'AUTHORIZED_OUT' ELSE 'IN_STOCK' END AS item_status,
          p.sku,
          (p.name || ' [' || b.box_code || ' · ' || b.qty_per_box || 'u]') AS product_name,
          l.code AS rack_code,
          (
            SELECT sm.reference_doc
            FROM public.stock_movements sm
            WHERE sm.product_id = b.product_id AND sm.qty_change < 0
              AND (sm.qty_label LIKE '%' || b.box_code || '%' OR sm.reference_doc = b.box_code)
            ORDER BY sm.created_at DESC
            LIMIT 1
          ) AS reference_doc,
          CASE
            WHEN EXISTS (
              SELECT 1 FROM public.stock_movements sm
              WHERE sm.product_id = b.product_id AND sm.movement_type = 'POS_SALE'
                AND sm.qty_label LIKE '%' || b.box_code || '%'
            ) THEN 'MEJA_KASIR_POS'
            ELSE 'OUTBOUND_GUDANG'
          END AS source_channel
        FROM public.boxes b
        INNER JOIN public.products p ON p.id = b.product_id
        LEFT JOIN public.locations l ON l.id = b.location_id
        WHERE b.status IN ('SHIPPED', 'IN_RACK')
          AND NOT EXISTS (
            SELECT 1 FROM public.gate_events ge
            WHERE ge.epc = b.master_epc AND ge.direction = 'OUT' AND ge.authorization_status = 'AUTHORIZED_OUT'
          )
      `).catch(() => ({ rows: [] }));

      const ready = [
        ...res.rows.filter((r) => r.tag_status === 'AUTHORIZED_OUT'),
        ...boxRes.rows.filter((r) => r.tag_status === 'AUTHORIZED_OUT'),
      ];
      const in_stock = [
        ...res.rows.filter((r) => r.tag_status !== 'AUTHORIZED_OUT'),
        ...boxRes.rows.filter((r) => r.tag_status !== 'AUTHORIZED_OUT'),
      ];

      return {
        status: 'ok',
        success: true,
        data: {
          ready,
          in_stock,
        },
      };
    } catch (err: any) {
      console.error('[Orang 4 Ready EPCs Error]:', err.message);
      return { status: 'error', success: false, data: { ready: [], in_stock: [] } };
    }
  });

  // 10C. POST Sensor Antena Gerbang Membaca EPC Barang Secara Langsung (Otomatis Lolos / Alarm Breach)
  app.post('/api/gate/scan-epc', async (request, reply) => {
    const body = (request.body as Record<string, any>) || {};
    const rawEpc = String(body.epc || '').trim();
    const gate_id = String(body.gate_id || 'GATE-01');
    const antenna_info = String(body.antenna_info || 'Antena 1 & 2 (Portal Gerbang RFID)');
    const rssi = String(body.rssi || '-48 dBm');
    const operator_name = String(body.operator_name || 'Sensor Antena Gerbang Otomatis');

    if (!rawEpc) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: 'Kode EPC RFID barang wajib diisi!',
      });
    }

    if (!isPostgresConnected) {
      return reply.code(503).send({
        status: 'error',
        success: false,
        message: 'Database PostgreSQL belum terhubung.',
      });
    }

    const client = await db.connect();
    let txStarted = false;

    try {
      await client.query('BEGIN');
      txStarted = true;
      await client.query("SET LOCAL lock_timeout = '5s'");

      // 1. Cari tag & item berdasarkan EPC
      const tagRes = await client.query(
        `SELECT
           t.id AS tag_id,
           t.epc,
           t.status AS tag_status,
           i.id AS item_id,
           i.status AS item_status,
           p.sku,
           p.name AS product_name,
           l.code AS rack_code
         FROM public.tags t
         LEFT JOIN public.items i ON i.tag_id = t.id
         LEFT JOIN public.products p ON p.id = i.product_id
         LEFT JOIN public.locations l ON l.id = i.location_id
         WHERE t.epc = $1
         LIMIT 1
         FOR UPDATE OF t`,
        [rawEpc]
      );

      if (tagRes.rows.length === 0) {
        // Fallback: Cek apakah EPC yang melintasi gerbang adalah Master EPC Box / Kode Box
        const boxRes = await client.query(
          `SELECT
             b.id AS box_id,
             b.box_code,
             b.master_epc AS epc,
             b.status AS box_status,
             b.qty_per_box,
             p.sku,
             p.name AS product_name,
             l.code AS rack_code
           FROM public.boxes b
           INNER JOIN public.products p ON p.id = b.product_id
           LEFT JOIN public.locations l ON l.id = b.location_id
           WHERE UPPER(BTRIM(b.master_epc)) = UPPER($1)
              OR UPPER(BTRIM(b.box_code)) = UPPER($1)
           LIMIT 1
           FOR UPDATE OF b`,
          [rawEpc]
        );

        if (boxRes.rows.length > 0) {
          const boxRow = boxRes.rows[0];
          const alreadyExited = await client.query(
            `SELECT 1 FROM public.gate_events
             WHERE epc = $1 AND direction = 'OUT' AND authorization_status = 'AUTHORIZED_OUT'
             LIMIT 1`,
            [boxRow.epc]
          );
          if (alreadyExited.rows.length > 0) {
            await client.query('ROLLBACK');
            txStarted = false;
            return reply.code(409).send({
              status: 'warn',
              success: false,
              gate_action: 'ALREADY_EXITED',
              message: `Box ${boxRow.box_code} (${boxRow.product_name}) sudah pernah keluar gerbang sebelumnya (EXITED).`,
            });
          }

          if (boxRow.box_status !== 'SHIPPED') {
            const eventId = crypto.randomUUID();
            const alarmId = crypto.randomUUID();
            const breachNote = `TERDETEKSI BOX BELUM BAYAR / BELUM DIOTORISASI (${boxRow.box_code} · ${boxRow.box_status} di Rak ${boxRow.rack_code || '-'}) melintasi ${gate_id}!`;

            await client.query(
              `INSERT INTO public.gate_events (
                 id, gate_id, epc, tag_id, item_name, antenna_info, rssi,
                 direction, authorization_status, action_taken, event_time
               )
               VALUES ($1, $2, $3, NULL, $4, $5, $6, 'OUT', 'UNAUTHORIZED', 'SIRENE DARURAT AKTIF - BOX BELUM BAYAR/OUTBOUND', NOW())`,
              [eventId, gate_id, boxRow.epc, `${boxRow.product_name} [${boxRow.box_code}]`, antenna_info, rssi]
            );
            await client.query(
              `INSERT INTO public.alarms (
                 id, gate_event_id, epc, item_name, severity, siren_triggered, wa_notified, status, notes, created_at
               )
               VALUES ($1, $2, $3, $4, 'CRITICAL', true, false, 'ACTIVE', $5, NOW())`,
              [alarmId, eventId, boxRow.epc, `${boxRow.product_name} [${boxRow.box_code}]`, breachNote]
            );
            await client.query('COMMIT');
            txStarted = false;

            publishRealtimeEvent('wms/gate/alarm', {
              event: 'SECURITY_BREACH_ALARM',
              severity: 'CRITICAL',
              epc: boxRow.epc,
              item_name: `${boxRow.product_name} [${boxRow.box_code}]`,
              gate_id,
              timestamp: new Date().toISOString(),
            });

            return reply.code(403).send({
              status: 'alarm',
              success: false,
              alarm_triggered: true,
              gate_action: 'ALARM_SIREN',
              message: `🚨 ALARM SIRINE MENYALA! Box ${boxRow.box_code} (${boxRow.product_name}) masih berstatus ${boxRow.box_status} (belum bayar di Kasir / belum diterbitkan Outbound)!`,
            });
          }

          const eventId = crypto.randomUUID();
          await client.query(
            `INSERT INTO public.gate_events (
               id, gate_id, epc, tag_id, item_name, antenna_info, rssi,
               direction, authorization_status, action_taken, event_time
             )
             VALUES ($1, $2, $3, NULL, $4, $5, $6, 'OUT', 'AUTHORIZED_OUT', 'Lolos Sensor RFID Gerbang (Box Terotorisasi)', clock_timestamp())`,
            [eventId, gate_id, boxRow.epc, `${boxRow.product_name} [${boxRow.box_code} · ${boxRow.qty_per_box}u]`, antenna_info, rssi]
          );
          await client.query('COMMIT');
          txStarted = false;

          return reply.send({
            status: 'ok',
            success: true,
            gate_action: 'GREEN_LIGHT_OPEN',
            message: `🟢 LAMPU HIJAU — GERBANG TERBUKA! Box ${boxRow.box_code} (${boxRow.product_name} · ${boxRow.qty_per_box} unit) SAH & resmi keluar (EXITED).`,
            data: {
              epc: boxRow.epc,
              box_code: boxRow.box_code,
              sku: boxRow.sku,
              product_name: boxRow.product_name,
              new_status: 'EXITED',
            },
          });
        }

        await client.query('ROLLBACK');
        txStarted = false;
        return reply.code(404).send({
          status: 'error',
          success: false,
          message: `EPC "${rawEpc}" tidak terdaftar di database RFID gudang!`,
        });
      }

      const tagRow = tagRes.rows[0];

      // 2. Cek jika EPC sudah pernah keluar (EXITED)
      if (tagRow.tag_status === 'EXITED' || tagRow.item_status === 'EXITED') {
        await client.query('ROLLBACK');
        txStarted = false;
        return reply.code(409).send({
          status: 'warn',
          success: false,
          gate_action: 'ALREADY_EXITED',
          message: `Barang EPC ${rawEpc} (${tagRow.product_name || tagRow.sku}) sudah pernah keluar gerbang sebelumnya (EXITED).`,
        });
      }

      // 3. Cek apakah EPC ini sudah diretur atau masih IN_STOCK / RESERVED (BELUM DIOTORISASI KELUAR)
      if (tagRow.tag_status !== 'AUTHORIZED_OUT') {
        // Picu ALARM KEAMANAN OTOMATIS karena barang melintasi gerbang tanpa selesai Kasir / Packing!
        const eventId = crypto.randomUUID();
        const alarmId = crypto.randomUUID();
        const breachNote = `TERDETEKSI BARANG BELUM BAYAR / BELUM PACKING (${tagRow.tag_status} di Rak ${tagRow.rack_code || '-'}) melintasi ${gate_id}!`;

        await client.query(
          `INSERT INTO public.gate_events (
             id, gate_id, epc, tag_id, item_name, antenna_info, rssi,
             direction, authorization_status, action_taken, event_time
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'OUT', 'UNAUTHORIZED', 'SIRENE DARURAT AKTIF - BARANG BELUM BAYAR/PACKING', NOW())`,
          [
            eventId,
            gate_id,
            rawEpc,
            tagRow.tag_id,
            `${tagRow.product_name || 'Barang Gudang'} (${tagRow.sku || rawEpc})`,
            antenna_info,
            rssi,
          ]
        );

        await client.query(
          `INSERT INTO public.alarms (
             id, gate_event_id, epc, item_name, severity, siren_triggered, wa_notified, status, notes, created_at
           )
           VALUES ($1, $2, $3, $4, 'CRITICAL', true, false, 'ACTIVE', $5, NOW())`,
          [
            alarmId,
            eventId,
            rawEpc,
            `${tagRow.product_name || 'Barang Gudang'} (${tagRow.sku || rawEpc})`,
            breachNote,
          ]
        );

        await client.query('COMMIT');
        txStarted = false;

        publishRealtimeEvent('wms/gate/alarm', {
          event: 'SECURITY_BREACH_ALARM',
          severity: 'CRITICAL',
          epc: rawEpc,
          item_name: tagRow.product_name,
          gate_id,
          timestamp: new Date().toISOString(),
        });

        return reply.code(403).send({
          status: 'alarm',
          success: false,
          alarm_triggered: true,
          gate_action: 'ALARM_SIREN',
          message: `🚨 ALARM SIRINE MENYALA! Barang EPC ${rawEpc} (${tagRow.product_name}) masih berstatus ${tagRow.tag_status} (belum bayar di Kasir / belum selesai Packing)!`,
          data: {
            epc: rawEpc,
            sku: tagRow.sku,
            product_name: tagRow.product_name,
            tag_status: tagRow.tag_status,
            event_id: eventId,
            alarm_id: alarmId,
          },
        });
      }

      // 4. EPC berstatus AUTHORIZED_OUT (Sah dari Meja Packing atau Meja Kasir POS)
      // Cari dokumen referensinya (dari stock_movements atau picking_scans)
      const refRes = await client.query(
        `SELECT COALESCE(
           (
             SELECT sm.reference_doc
             FROM public.stock_movements sm
             WHERE sm.tag_id = $1 AND sm.qty_change < 0
             ORDER BY sm.created_at DESC
             LIMIT 1
           ),
           (
             SELECT po.order_number
             FROM public.picking_scans ps
             JOIN public.picking_orders po ON po.id = ps.order_id
             WHERE ps.tag_id = $1 AND ps.released_at IS NULL
             ORDER BY ps.scanned_at DESC
             LIMIT 1
           )
         ) AS reference_doc`,
        [tagRow.tag_id]
      );
      let referenceDoc: string | null = refRes.rows[0]?.reference_doc || null;

      // Cari atau buat Gate Pass terkait secara otomatis di belakang layar
      let activePass: Record<string, any> | null = null;
      const { rows: [authorization] } = await client.query<{
        entity_id: string; units: Array<{ epc: string; tag_id?: string; box_id?: string }>;
      }>(`
        SELECT entity_id, payload->'units' AS units FROM public.audit_logs
        WHERE action = 'GATE_PASS_AUTHORIZATION' AND (payload->'tag_ids') ? $1::text
        ORDER BY created_at DESC, id DESC LIMIT 1`, [tagRow.tag_id]);
      if (authorization) {
        const { rows: [pass] } = await client.query(`
          SELECT * FROM public.gate_passes WHERE id = $1 AND status = 'ACTIVE' AND valid_until > now()
          FOR UPDATE NOWAIT`, [authorization.entity_id]);
        if (!pass || !authorization.units.some(unit => unit.tag_id === tagRow.tag_id && unit.epc === rawEpc)) {
          throw new GateAuthorizationError(409, 'EPC ini tidak memiliki Gate Pass aktif yang cocok.');
        }
        activePass = pass;
        referenceDoc = pass.reference_resi;
      } else if (referenceDoc) {
        const gpRes = await client.query(
          `SELECT * FROM public.gate_passes
           WHERE reference_resi = $1 AND status = 'ACTIVE'
           ORDER BY created_at DESC LIMIT 1
           FOR UPDATE NOWAIT`,
          [referenceDoc]
        );
        activePass = gpRes.rows[0] || null;
      }

      if (!activePass) {
        const autoPassCode = `GP-AUTO-${Math.floor(1000 + Math.random() * 9000)}`;
        const insertGp = await client.query(
          `INSERT INTO public.gate_passes (pass_code, reference_resi, status, valid_until, used_at, created_at)
           VALUES ($1, $2, 'USED', NOW() + INTERVAL '24 hours', NOW(), NOW())
           RETURNING *`,
          [autoPassCode, referenceDoc || `EPC-${rawEpc.slice(-6)}`]
        );
        activePass = insertGp.rows[0];
      }

      // Ubah status EPC ini menjadi EXITED
      await client.query(
        `UPDATE public.tags SET status = 'EXITED', updated_at = NOW() WHERE id = $1`,
        [tagRow.tag_id]
      );
      await client.query(
        `UPDATE public.items SET status = 'EXITED', location_id = NULL, updated_at = NOW() WHERE tag_id = $1`,
        [tagRow.tag_id]
      );

      // Cek apakah semua EPC lain pada dokumen yang sama sudah EXITED; jika sudah, tandai Gate Pass USED & Sales SHIPPED
      if (referenceDoc && activePass?.status === 'ACTIVE') {
        const remainingAuthRes = authorization ? await client.query(`
          SELECT count(*)::int AS remaining
          FROM jsonb_to_recordset($1::jsonb) AS unit(epc text, tag_id uuid, box_id uuid)
          WHERE unit.epc <> $2 AND (
            EXISTS (SELECT 1 FROM public.tags t WHERE t.id = unit.tag_id AND t.status = 'AUTHORIZED_OUT')
            OR (unit.box_id IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM public.gate_events g WHERE g.gate_pass_id = $3 AND g.epc = unit.epc
                AND g.direction = 'OUT' AND g.authorization_status = 'AUTHORIZED_OUT'
            ))
          )`, [JSON.stringify(authorization.units), rawEpc, activePass.id]) : await client.query(
          `SELECT COUNT(*)::int AS remaining
           FROM public.tags t
           WHERE t.status = 'AUTHORIZED_OUT'
             AND (
               EXISTS (
                 SELECT 1 FROM public.stock_movements sm
                 WHERE sm.tag_id = t.id AND sm.reference_doc = $1 AND sm.qty_change < 0
               )
               OR EXISTS (
                 SELECT 1 FROM public.picking_scans ps
                 JOIN public.picking_orders po ON po.id = ps.order_id
                 WHERE ps.tag_id = t.id AND po.order_number = $1 AND ps.released_at IS NULL
               )
             )`,
          [referenceDoc]
        );

        const remainingCount = Number(remainingAuthRes.rows[0]?.remaining || 0);
        if (remainingCount === 0 && activePass) {
          const updGp = await client.query(
            `UPDATE public.gate_passes SET status = 'USED', used_at = NOW() WHERE id = $1 RETURNING *`,
            [activePass.id]
          );
          activePass = updGp.rows[0] || activePass;

          await client.query(
            `UPDATE public.sales
             SET shipping_status = 'SHIPPED / TELAH KELUAR'
             WHERE id = $1 OR invoice_or_resi = $2`,
            [activePass?.sale_id || null, referenceDoc]
          );
        }
      }

      // Catat ke gate_events
      const eventId = crypto.randomUUID();
      await client.query(
        `INSERT INTO public.gate_events (
           id, gate_id, epc, tag_id, item_name, antenna_info, rssi,
           direction, authorization_status, action_taken, gate_pass_id, event_time
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'OUT', 'AUTHORIZED_OUT', 'Lolos Sensor RFID Gerbang (Otomatis via EPC)', $8, clock_timestamp())`,
        [
          eventId,
          gate_id,
          rawEpc,
          tagRow.tag_id,
          `${tagRow.product_name || 'Barang'} (${referenceDoc || activePass?.pass_code || '-'})`,
          antenna_info,
          rssi,
          activePass?.id || null,
        ]
      );

      await client.query('COMMIT');
      txStarted = false;

      publishRealtimeEvent('wms/gate/exit', {
        event: 'GATE_EXIT_CONFIRMED',
        epc: rawEpc,
        pass_code: activePass?.pass_code || null,
        reference_doc: referenceDoc,
        gate_id,
        operator_name,
        timestamp: new Date().toISOString(),
      });

      return reply.send({
        status: 'ok',
        success: true,
        gate_action: 'GREEN_LIGHT_OPEN',
        message: `🟢 LAMPU HIJAU — GERBANG TERBUKA! EPC ${rawEpc} (${tagRow.product_name}) dari dokumen ${referenceDoc || activePass?.pass_code || '-'} SAH & resmi keluar (EXITED).`,
        data: {
          epc: rawEpc,
          sku: tagRow.sku,
          product_name: tagRow.product_name,
          reference_doc: referenceDoc,
          gate_pass: activePass,
          new_status: 'EXITED',
        },
      });
    } catch (err: any) {
      if (txStarted) {
        await client.query('ROLLBACK').catch(() => undefined);
      }
      if (err instanceof GateAuthorizationError || ['55P03', '40P01', '40001'].includes(err.code)) {
        return reply.code(409).send({ status: 'error', success: false, message: err instanceof GateAuthorizationError
          ? err.message : 'Gate Pass sedang diproses. Ulangi scan.' });
      }
      console.error('[Orang 4 Direct EPC Gate Scan Error]:', err.message);
      return reply.code(500).send({
        status: 'error',
        success: false,
        message: `Gagal memproses pembacaan EPC di gerbang: ${err.message}`,
      });
    } finally {
      client.release();
    }
  });


  app.get('/api/gate/events', async (request) => {
    const query = (request.query as Record<string, string>) || {};
    const limit = Number(query.limit) || 50;

    if (isPostgresConnected) {
      try {
        const res = await db.query(
          `SELECT 
            ge.id,
            ge.gate_id,
            ge.epc,
            ge.item_name,
            ge.antenna_info,
            ge.rssi,
            ge.direction,
            ge.authorization_status,
            ge.action_taken,
            ge.gate_pass_id,
            ge.event_time,
            gp.pass_code,
            gp.reference_resi
           FROM gate_events ge
           LEFT JOIN gate_passes gp ON ge.gate_pass_id = gp.id
           ORDER BY ge.event_time DESC
           LIMIT $1`,
          [limit]
        );
        return {
          status: 'ok',
          success: true,
          count: res.rows.length,
          data: res.rows,
        };
      } catch (err: any) {
        console.error('[Orang 4 Gate Events Error]:', err.message);
      }
    }

    const list = (memoryStore.gate_events || []).slice(0, limit);
    return {
      status: 'ok',
      success: true,
      count: list.length,
      data: list,
    };
  });

  // 15. POST Deteksi / Simulasi Pelanggaran Keamanan Gerbang (Anti-Theft Breach)
  app.post('/api/gate/alarm-breach', async (request, reply) => {
    const body = (request.body as Record<string, any>) || {};
    const {
      epc = 'E280-UNAUTH-9999',
      item_name = 'Barang Tanpa Izin Keluar',
      gate_id = 'GATE-01',
      antenna_info = 'Antena 1 (Gerbang Keluar)',
      rssi = '-42 dBm',
      notes = 'Terdeteksi melintasi gerbang tanpa status AUTHORIZED_OUT / tanpa Gate Pass sah',
    } = body;

    const eventId = crypto.randomUUID();
    const alarmId = crypto.randomUUID();

    if (isPostgresConnected) {
      try {
        await db.query(
          `INSERT INTO gate_events (id, gate_id, epc, item_name, antenna_info, rssi, direction, authorization_status, action_taken, event_time)
           VALUES ($1, $2, $3, $4, $5, $6, 'OUT', 'UNAUTHORIZED', 'SIRENE DARURAT DIAKTIFKAN - GERBANG DIKUNCI', NOW())`,
          [eventId, gate_id, epc, item_name, antenna_info, rssi]
        );

        await db.query(
          `INSERT INTO alarms (id, gate_event_id, epc, item_name, severity, siren_triggered, wa_notified, status, notes, created_at)
           VALUES ($1, $2, $3, $4, 'CRITICAL', true, false, 'ACTIVE', $5, NOW())`,
          [alarmId, eventId, epc, item_name, notes]
        );
      } catch (err: any) {
        console.error('[Orang 4 Alarm Breach Error]:', err.message);
      }
    } else {
      memoryStore.gate_events.unshift({
        id: eventId,
        gate_id,
        epc,
        item_name,
        antenna_info,
        rssi,
        direction: 'OUT',
        authorization_status: 'UNAUTHORIZED',
        action_taken: 'SIRENE DARURAT DIAKTIFKAN - GERBANG DIKUNCI',
        event_time: new Date().toISOString(),
      });

      if (!memoryStore.alarms) memoryStore.alarms = [];
      (memoryStore.alarms as Array<Record<string, unknown>>).unshift({
        id: alarmId,
        gate_event_id: eventId,
        epc,
        item_name,
        severity: 'CRITICAL',
        siren_triggered: true,
        wa_notified: false,
        status: 'ACTIVE',
        notes,
        created_at: new Date().toISOString(),
      });
    }

    // Broadcast Alarm via EMQX MQTT
    publishRealtimeEvent('wms/gate/alarm', {
      event: 'SECURITY_BREACH_ALARM',
      severity: 'CRITICAL',
      epc,
      item_name,
      gate_id,
      timestamp: new Date().toISOString(),
    });

    return reply.code(200).send({
      status: 'warn',
      success: true,
      alarm_triggered: true,
      message: '🚨 ALARM KEAMANAN DIAKTIFKAN: Deteksi barang keluar tanpa izin resmi!',
      data: {
        event_id: eventId,
        alarm_id: alarmId,
        epc,
        item_name,
        gate_id,
      },
    });
  });

  // 16. POST & PATCH Pembatalan / Pencabutan Gate Pass (Status ACTIVE -> REVOKED)
}
