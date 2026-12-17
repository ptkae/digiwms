import { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { db, isPostgresConnected } from '../../config/db';
import { authenticate, requireRoles } from '../../middleware/auth';
import { publishRealtimeEvent } from '../../config/mqtt';
import { pendingPosBoxEpcs } from '../gate-authorization';

export async function registerPosReturnsRoutes(app: FastifyInstance) {
  // 4. POST Retur Barang POS
  app.post(
    '/api/pos/return',
    {
      preHandler: [
        authenticate,
        requireRoles('KASIR', 'KASIR_POS', 'SUPERVISOR'),
      ],
    },
    async (request, reply) => {
      if (!isPostgresConnected) {
        return reply.code(503).send({
          success: false,
          message: 'Database PostgreSQL belum terhubung.',
        });
      }

      const body = request.body as {
  invoice_no?: string;
  epc?: string;
  reason?: string;
  target_rack?: string;
  inspection_result?: 'GOOD' | 'DAMAGED' | 'NEEDS_INSPECTION';
  notes?: string;
};

      const invoiceNo = body.invoice_no?.trim();
      const epc = body.epc?.trim();
      const reason = body.reason?.trim();
      const targetRack = body.target_rack?.trim();
      const inspectionResult = body.inspection_result;
      const notes = body.notes?.trim() || null;

      if (!invoiceNo || !epc || !reason || !inspectionResult) {
        return reply.code(400).send({
          success: false,
          message:
            'Nomor invoice, EPC, alasan retur, dan hasil pemeriksaan wajib diisi.',
        });
      }

      if (!['GOOD', 'DAMAGED', 'NEEDS_INSPECTION'].includes(inspectionResult)) {
        return reply.code(400).send({
          success: false,
          message: 'Hasil pemeriksaan barang tidak valid.',
        });
      }

      if (inspectionResult === 'GOOD' && !targetRack) {
        return reply.code(400).send({
          success: false,
          message: 'Rak tujuan wajib diisi untuk barang dengan kondisi GOOD.',
        });
      }

      
      try {


        // Pastikan EPC tercatat dalam transaksi tersebut (POS langsung atau POS via Picking & Packing).
        const itemResult = await db.query(
          `
          SELECT
            sm.tag_id,
            sm.product_id,
            sm.sku,
            t.epc
          FROM public.stock_movements sm
          INNER JOIN public.tags t ON t.id = sm.tag_id
          WHERE sm.movement_type = 'POS_SALE'
            AND sm.reference_doc = $1
            AND t.epc = $2
          UNION ALL
          SELECT
            ps.tag_id,
            ps.product_id,
            p.sku,
            t.epc
          FROM public.picking_orders o
          INNER JOIN public.picking_scans ps ON ps.order_id = o.id AND ps.released_at IS NULL
          INNER JOIN public.tags t ON t.id = ps.tag_id
          INNER JOIN public.products p ON p.id = ps.product_id
          WHERE o.order_number = $1
            AND t.epc = $2
          LIMIT 1
          `,
          [invoiceNo, epc]
        );

        if (itemResult.rows.length === 0) {
          return reply.code(404).send({
            success: false,
            message: 'EPC tidak ditemukan dalam transaksi POS tersebut.',
          });
        }

        const returnedItem = itemResult.rows[0];

        // Ambil seluruh EPC yang tercatat dalam invoice POS.
        const invoiceItemsResult = await db.query(
          `
            SELECT
              sm.tag_id,
              t.epc,
              t.status AS tag_status,
              (
          EXISTS (
            SELECT 1
            FROM public.stock_movements rm
            WHERE rm.movement_type = 'RETURN_RESTOCK'
              AND rm.reference_doc = sm.reference_doc
              AND rm.tag_id = sm.tag_id
              )
              OR EXISTS (
                SELECT 1
                FROM public.pos_return_inspections pri
                WHERE pri.sale_id = (
                  SELECT s.id
                  FROM public.sales s
                  WHERE s.invoice_or_resi = sm.reference_doc
                    AND s.order_type = 'POS'
                  LIMIT 1
                )
                AND pri.tag_id = sm.tag_id
              )
            ) AS already_returned
            FROM public.stock_movements sm
            INNER JOIN public.tags t ON t.id = sm.tag_id
            WHERE sm.movement_type = 'POS_SALE'
              AND sm.reference_doc = $1
            UNION ALL
            SELECT
              ps.tag_id,
              t.epc,
              t.status AS tag_status,
              (
                EXISTS (
                  SELECT 1
                  FROM public.stock_movements rm
                  WHERE rm.movement_type = 'RETURN_RESTOCK'
                    AND rm.reference_doc = o.order_number
                    AND rm.tag_id = ps.tag_id
                )
                OR EXISTS (
                  SELECT 1
                  FROM public.pos_return_inspections pri
                  WHERE pri.sale_id = (
                    SELECT s.id
                    FROM public.sales s
                    WHERE s.invoice_or_resi = o.order_number
                      AND s.order_type = 'POS'
                    LIMIT 1
                  )
                  AND pri.tag_id = ps.tag_id
                )
              ) AS already_returned
            FROM public.picking_orders o
            INNER JOIN public.picking_scans ps ON ps.order_id = o.id AND ps.released_at IS NULL
            INNER JOIN public.tags t ON t.id = ps.tag_id
            WHERE o.order_number = $1
          `,
          [invoiceNo]
        );


        // Periksa apakah EPC sudah memiliki riwayat retur.
const previousInspection = await db.query(
  `
  SELECT
    pri.id,
    pri.inspection_result,
    pri.follow_up_result
  FROM public.pos_return_inspections pri
  INNER JOIN public.sales s ON s.id = pri.sale_id
  WHERE s.invoice_or_resi = $1
    AND pri.tag_id = $2
  ORDER BY pri.inspected_at DESC
  LIMIT 1
  `,
  [invoiceNo, returnedItem.tag_id]
);

let pendingFollowUp =
  previousInspection.rows.length > 0 &&
  previousInspection.rows[0].inspection_result === 'NEEDS_INSPECTION' &&
  previousInspection.rows[0].follow_up_result === null;

const alreadyRestocked = await db.query(
  `
  SELECT 1
  FROM public.stock_movements
  WHERE movement_type = 'RETURN_RESTOCK'
    AND reference_doc = $1
    AND tag_id = $2
  LIMIT 1
  `,
  [invoiceNo, returnedItem.tag_id]
);

if (
  alreadyRestocked.rows.length > 0 ||
  (previousInspection.rows.length > 0 && !pendingFollowUp)
) {
  return reply.code(409).send({
    success: false,
    message: 'Barang sudah pernah diretur atau pemeriksaan ulang sudah dilakukan.',
  });
}

        // Validasi rak tujuan hanya jika barang dinyatakan GOOD.
        let targetLocation: any = null;

        if (inspectionResult === 'GOOD') {
          const rackResult = await db.query(
            `
            SELECT id, code, location_type
            FROM public.locations
            WHERE code = $1
              AND location_type = 'RACK'
            LIMIT 1
            `,
            [targetRack]
          );

          if (rackResult.rows.length === 0) {
            return reply.code(404).send({
              success: false,
              message: 'Rak tujuan tidak ditemukan atau bukan lokasi rak.',
            });
          }

          targetLocation = rackResult.rows[0];
        }

        const user = request.user as {
        id?: string;
        full_name?: string;
          };

        if (!user?.id) {
          return reply.code(401).send({
            success: false,
            message: 'Identitas petugas tidak ditemukan.',
          });
        }
        
        
        // Proses restock dalam satu transaksi database.
        const client = await db.connect();
        let committed = false;
        let gatePassCancelled = false;
        let latestInvoiceItems: any = null;
        let lockedSaleData: any = null;

        try {
          await client.query('BEGIN');

          // Kunci transaksi penjualan agar retur invoice yang sama
          // tidak diproses bersamaan.
          // Kunci transaksi penjualan dan ambil data invoice.
            const lockedSale = await client.query(
              `
              SELECT
                id,
                invoice_or_resi,
                customer_or_destination
              FROM public.sales
              WHERE invoice_or_resi = $1
                AND order_type = 'POS'
              FOR UPDATE
              `,
              [invoiceNo]
            );

            if (lockedSale.rows.length === 0) {
              await client.query('ROLLBACK');

              return reply.code(404).send({
                success: false,
                message: 'Transaksi POS tidak ditemukan.',
              });
            }

            lockedSaleData = lockedSale.rows[0];

          // Ambil Gate Pass terbaru untuk invoice ini.
          const gatePassResult = await client.query(
            `
            SELECT pass_code, status
            FROM public.gate_passes
            WHERE reference_resi = $1
            ORDER BY created_at DESC
            LIMIT 1
            `,
            [invoiceNo]
          );

          if (gatePassResult.rows.length === 0) {
            await client.query('ROLLBACK');

            return reply.code(404).send({
              success: false,
              message: 'Gate Pass untuk transaksi ini tidak ditemukan.',
            });
          }

          const gatePass = gatePassResult.rows[0];

          // Validasi status Gate Pass.
          const allowedGatePassStatuses = [
            'ACTIVE',
            'USED',
            'REVOKED',
            'EXPIRED',
          ];

          if (!allowedGatePassStatuses.includes(gatePass.status)) {
            await client.query('ROLLBACK');

            return reply.code(409).send({
              success: false,
              message: `Status Gate Pass ${gatePass.status} tidak dapat diproses untuk retur.`,
            });
          }
          
          // Ambil ulang status EPC setelah invoice dikunci.
          latestInvoiceItems = await client.query(
            `
            SELECT
              sm.tag_id,
              t.epc,
              t.status AS tag_status,
              EXISTS (
                SELECT 1
                FROM public.stock_movements rm
                WHERE rm.movement_type = 'RETURN_RESTOCK'
                  AND rm.reference_doc = sm.reference_doc
                  AND rm.tag_id = sm.tag_id
              ) AS already_returned
            FROM public.stock_movements sm
            INNER JOIN public.tags t ON t.id = sm.tag_id
            WHERE sm.movement_type = 'POS_SALE'
              AND sm.reference_doc = $1
            UNION ALL
            SELECT
              ps.tag_id,
              t.epc,
              t.status AS tag_status,
              (
                EXISTS (
                  SELECT 1
                  FROM public.stock_movements rm
                  WHERE rm.movement_type = 'RETURN_RESTOCK'
                    AND rm.reference_doc = o.order_number
                    AND rm.tag_id = ps.tag_id
                )
                OR EXISTS (
                  SELECT 1
                  FROM public.pos_return_inspections pri
                  WHERE pri.sale_id = (
                    SELECT s.id
                    FROM public.sales s
                    WHERE s.invoice_or_resi = o.order_number
                      AND s.order_type = 'POS'
                    LIMIT 1
                  )
                  AND pri.tag_id = ps.tag_id
                )
              ) AS already_returned
            FROM public.picking_orders o
            INNER JOIN public.picking_scans ps ON ps.order_id = o.id AND ps.released_at IS NULL
            INNER JOIN public.tags t ON t.id = ps.tag_id
            WHERE o.order_number = $1
            `,
            [invoiceNo]
          );

          const remainingEpcs = latestInvoiceItems.rows
            .filter(
              (item: any) =>
                !item.already_returned &&
                item.tag_id !== returnedItem.tag_id &&
                item.tag_status === 'AUTHORIZED_OUT'
            )
            .map((item: any) => item.epc);
          remainingEpcs.push(...await pendingPosBoxEpcs(client, invoiceNo));

          const needsReplacementGatePass = remainingEpcs.length > 0;

          // Periksa ulang retur ganda di dalam transaksi.
          const duplicateCheck = await client.query(
            `
            SELECT
              id,
              inspection_result,
              follow_up_result
            FROM public.pos_return_inspections
            WHERE sale_id = $1
              AND tag_id = $2
            ORDER BY inspected_at DESC
            LIMIT 1
            FOR UPDATE
            `,
            [lockedSaleData.id, returnedItem.tag_id]
          );

          const restockCheck = await client.query(
            `
            SELECT id
            FROM public.stock_movements
            WHERE movement_type = 'RETURN_RESTOCK'
              AND reference_doc = $1
              AND tag_id = $2
            LIMIT 1
            `,
            [invoiceNo, returnedItem.tag_id]
          );

          pendingFollowUp =
            duplicateCheck.rows.length > 0 &&
            duplicateCheck.rows[0].inspection_result === 'NEEDS_INSPECTION' &&
            duplicateCheck.rows[0].follow_up_result === null;

          if (
            restockCheck.rows.length > 0 ||
            (duplicateCheck.rows.length > 0 && !pendingFollowUp)
          ) {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              success: false,
              message: 'Barang sudah pernah diretur atau pemeriksaan ulang sudah selesai.',
            });
          }

          // Kunci data RFID dan barang.
          const currentItem = await client.query(
            `
            SELECT
              t.id AS tag_id,
              t.epc,
              t.status AS tag_status,
              i.id AS item_id,
              i.status AS item_status,
              i.location_id
            FROM public.tags t
            INNER JOIN public.items i ON i.tag_id = t.id
            WHERE t.id = $1
            FOR UPDATE OF t, i
            `,
            [returnedItem.tag_id]
          );

          if (currentItem.rows.length === 0) {
            await client.query('ROLLBACK');
            return reply.code(404).send({
              success: false,
              message: 'Data barang atau RFID tidak ditemukan.',
            });
          }

          const item = currentItem.rows[0];

          if (!['AUTHORIZED_OUT', 'EXITED'].includes(item.tag_status)) {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              success: false,
              message: `Status RFID ${item.tag_status} tidak sesuai untuk proses retur.`,
            });
          }

        // Gate Pass aktif harus dibatalkan sebelum restock.
        if (gatePass.status === 'ACTIVE') {
          const cancelResponse = await app.inject({
            method: 'POST',
            url: `/api/gate-passes/${encodeURIComponent(gatePass.pass_code)}/cancel`,
            payload: {
              reason: 'Retur barang dari transaksi POS',
              cancelled_by: 'Petugas POS',
            },
          });

          let cancelResult: any;

          try {
            cancelResult = cancelResponse.json();
          } catch {
            cancelResult = null;
          }

          if (
            cancelResponse.statusCode < 200 ||
            cancelResponse.statusCode >= 300 ||
            !cancelResult?.success
          ) {
            request.log.error({
              statusCode: cancelResponse.statusCode,
              body: cancelResponse.body,
            }, 'Gagal membatalkan Gate Pass untuk retur POS');

            await client.query('ROLLBACK');

            return reply.code(502).send({
              success: false,
              message: 'Gate Pass gagal dibatalkan. Proses retur dihentikan.',
            });
          }
          gatePassCancelled = true;
        }

                      // Catat penambahan stok melalui ledger hanya jika barang GOOD.
                      if (inspectionResult === 'GOOD') {
                        await client.query(
                          `
                          INSERT INTO public.stock_movements (
                            id,
                            tx_code,
                            movement_type,
                            product_id,
                            sku,
                            tag_id,
                            from_location,
                            to_location,
                            qty_change,
                            qty_label,
                            reference_doc,
                            performed_by_name,
                            performed_by,
                            from_location_id,
                            to_location_id
                          )
                          VALUES (
                            $1, $2, 'RETURN_RESTOCK', $3, $4, $5,
                            'POS_RETURN', $6, 1, 'UNIT', $7, $8, $9, NULL, $10
                          )
                          `,
                          [
                            randomUUID(),
                            `RETURN-${randomUUID()}`,
                            returnedItem.product_id,
                            returnedItem.sku,
                            returnedItem.tag_id,
                            targetLocation.code,
                            invoiceNo,
                            user.full_name || 'Petugas POS',
                            user.id,
                            targetLocation.id,
                          ]
                        );
                      }
                      // Perbarui status tag dan barang berdasarkan hasil pemeriksaan.
            if (inspectionResult === 'GOOD') {
              // Barang GOOD boleh kembali menjadi stok aktif.
              await client.query(
                `
                UPDATE public.tags
                SET status = 'IN_STOCK',
                    updated_at = NOW()
                WHERE id = $1
                `,
                [returnedItem.tag_id]
              );

              await client.query(
                `
                UPDATE public.items
                SET status = 'IN_STOCK',
                    location_id = $1,
                    updated_at = NOW()
                WHERE id = $2
                `,
                [targetLocation.id, item.item_id]
              );
            } else {
              // Barang DAMAGED atau NEEDS_INSPECTION ditahan.
              await client.query(
                `
                UPDATE public.items
                SET status = 'RETURNED',
                    location_id = NULL,
                    updated_at = NOW()
                WHERE id = $1
                `,
                [item.item_id]
              );
            }

      // Simpan hasil pemeriksaan atau pemeriksaan ulang.
if (pendingFollowUp) {
  // Pemeriksaan kedua: pertahankan hasil awal dan isi follow_up_result.
  if (!['GOOD', 'DAMAGED'].includes(inspectionResult)) {
    await client.query('ROLLBACK');
    return reply.code(400).send({
      success: false,
      message: 'Pemeriksaan ulang hanya boleh menghasilkan GOOD atau DAMAGED.',
    });
  }

  await client.query(
    `
    UPDATE public.pos_return_inspections
    SET follow_up_result = $1,
        notes = CASE
          WHEN $2::text IS NOT NULL THEN
            COALESCE(notes || E'\\n', '') || $2
          ELSE notes
        END,
        updated_at = NOW()
    WHERE id = $3
    `,
    [
      inspectionResult,
      notes,
      previousInspection.rows[0].id,
    ]
  );
} else {
  // Pemeriksaan pertama: buat riwayat baru.
  await client.query(
    `
    INSERT INTO public.pos_return_inspections (
      id,
      sale_id,
      tag_id,
      inspection_result,
      reason,
      inspected_by,
      inspected_at,
      follow_up_result,
      notes,
      created_at,
      updated_at
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, NOW(), NULL, $7, NOW(), NOW()
    )
    `,
    [
      randomUUID(),
      lockedSaleData.id,
      returnedItem.tag_id,
      inspectionResult,
      reason,
      user.id,
      notes,
    ]
  );
}
    // Perbarui status invoice berdasarkan seluruh barang yang sudah diretur.
          await client.query(
            `
            UPDATE public.sales s
            SET shipping_status = CASE
              WHEN NOT EXISTS (
                SELECT 1
                FROM public.stock_movements sm
                WHERE sm.movement_type = 'POS_SALE'
                  AND sm.reference_doc = s.invoice_or_resi
                  AND NOT EXISTS (
                    SELECT 1
                    FROM public.stock_movements rm
                    WHERE rm.movement_type = 'RETURN_RESTOCK'
                      AND rm.reference_doc = sm.reference_doc
                      AND rm.tag_id = sm.tag_id
                  )
                  AND NOT EXISTS (
                    SELECT 1
                    FROM public.pos_return_inspections pri
                    WHERE pri.sale_id = s.id
                      AND pri.tag_id = sm.tag_id
                  )
              )
              THEN 'RETURNED'
              ELSE 'GATE_PASS_ISSUED'
            END
            WHERE s.invoice_or_resi = $1
              AND s.order_type = 'POS'
            `,
            [invoiceNo]
          );


          await client.query('COMMIT');
          committed = true;

          // Terbitkan Gate Pass pengganti untuk EPC yang masih tersisa.
          let replacementGatePass: any = null;
          let replacementGatePassIssued = true;

          if (needsReplacementGatePass) {
            try {
              const replacementResponse = await app.inject({
                method: 'POST',
                url: '/api/gate-passes/generate',
                payload: {
                  sale_id: lockedSaleData.id,
                  reference_resi: invoiceNo,
                  reference_type: 'POS',
                  customer_or_destination:
                    lockedSaleData.customer_or_destination,
                  courier: null,
                  epc_list: remainingEpcs,
                  authorized_by: user.id,
                  valid_hours: 4,
                },
              });

              try {
                replacementGatePass = replacementResponse.json();
              } catch {
                replacementGatePass = null;
              }

              if (
                replacementResponse.statusCode < 200 ||
                replacementResponse.statusCode >= 300 ||
                !replacementGatePass?.success
              ) {
                replacementGatePassIssued = false;

                request.log.error({
                  statusCode: replacementResponse.statusCode,
                  body: replacementResponse.body,
                }, 'Gagal menerbitkan Gate Pass pengganti untuk retur POS');
              }
            } catch (error) {
              replacementGatePassIssued = false;

              request.log.error(
                error,
                'Terjadi kesalahan saat menerbitkan Gate Pass pengganti'
              );
            }
          }

          return reply.send({
  success: true,
  message:
    needsReplacementGatePass && !replacementGatePassIssued
      ? 'Retur berhasil dicatat, tetapi Gate Pass pengganti gagal diterbitkan. Hubungi petugas.'
      : inspectionResult === 'GOOD'
        ? 'Retur berhasil dan barang dikembalikan ke stok.'
        : inspectionResult === 'DAMAGED'
          ? 'Retur berhasil. Barang dinyatakan rusak dan ditahan.'
          : 'Retur berhasil. Barang menunggu pemeriksaan lanjutan.',
  data: {
    invoice_no: invoiceNo,
    epc: returnedItem.epc,
    sku: returnedItem.sku,
    inspection_result: inspectionResult,
    movement_type:
      inspectionResult === 'GOOD' ? 'RETURN_RESTOCK' : null,
    qty_change: inspectionResult === 'GOOD' ? 1 : 0,
    tag_status:
      inspectionResult === 'GOOD' ? 'IN_STOCK' : item.tag_status,
    item_status:
      inspectionResult === 'GOOD' ? 'IN_STOCK' : 'RETURNED',
    target_rack:
      inspectionResult === 'GOOD' ? targetLocation.code : null,
    reason,
    notes,
    gate_pass_replacement_required: needsReplacementGatePass,
    gate_pass_replacement_issued: needsReplacementGatePass
      ? replacementGatePassIssued
      : null,
    gate_pass_replacement: replacementGatePass?.data || null,
  },
});
        } catch (error) {
  if (!committed) {
    await client.query('ROLLBACK').catch(() => undefined);
  }

  // Pulihkan Gate Pass jika pembatalan berhasil,
  // tetapi transaksi retur gagal.
  if (!committed && gatePassCancelled) {
    try {
      const recoveryEpcs = latestInvoiceItems.rows
        .filter(
          (item: any) =>
            !item.already_returned &&
            item.tag_status === 'AUTHORIZED_OUT'
        )
        .map((item: any) => item.epc);
      recoveryEpcs.push(...await pendingPosBoxEpcs(client, invoiceNo));

      if (recoveryEpcs.length > 0) {
        const recoveryResponse = await app.inject({
          method: 'POST',
          url: '/api/gate-passes/generate',
          payload: {
            sale_id: lockedSaleData.id,
            reference_resi: invoiceNo,
            reference_type: 'POS',
            customer_or_destination:
              lockedSaleData.customer_or_destination,
            courier: null,
            epc_list: recoveryEpcs,
            authorized_by: user.id,
            valid_hours: 4,
          },
        });

        const recoveryResult = recoveryResponse.json();

        if (
          recoveryResponse.statusCode < 200 ||
          recoveryResponse.statusCode >= 300 ||
          !recoveryResult?.success
        ) {
          request.log.error({
            statusCode: recoveryResponse.statusCode,
            body: recoveryResponse.body,
          }, 'Pemulihan Gate Pass setelah kegagalan retur tidak berhasil');
        }
      }
    } catch (recoveryError) {
      request.log.error(
        recoveryError,
        'Terjadi kesalahan saat memulihkan Gate Pass setelah kegagalan retur'
      );
    }
  }

  throw error;
} finally {
  client.release();
}

      } catch (error) {
        request.log.error(error, 'Gagal memvalidasi retur POS');

        return reply.code(500).send({
          success: false,
          message: 'Terjadi kesalahan saat memvalidasi retur.',
        });
      }

        }
  );

}
