import { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { db, isPostgresConnected } from '../../config/db';
import { authenticate, requireRoles } from '../../middleware/auth';
import { publishRealtimeEvent } from '../../config/mqtt';
import { pendingPosBoxEpcs } from '../gate-authorization';

export async function registerPosSalesRoutes(app: FastifyInstance) {
  // 1. GET Riwayat Penjualan POS
  app.get(
    '/api/pos/sales',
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

      try {
        const result = await db.query(`
          SELECT
            s.id,
            s.invoice_or_resi AS invoice_no,
            s.order_type,
            s.customer_or_destination AS customer_name,
            s.total_items,
            s.total_amount,
            s.payment_status,
            s.shipping_status,
            s.created_at
          FROM sales s
          WHERE s.order_type = 'POS'
          ORDER BY s.created_at DESC
          LIMIT 50
        `);

        return reply.send({
          success: true,
          count: result.rows.length,
          data: result.rows,
        });
      } catch (error) {
        request.log.error(error, 'Gagal mengambil riwayat penjualan POS');

        return reply.code(500).send({
          success: false,
          message: 'Gagal mengambil riwayat penjualan POS.',
        });
      }
    }
  );

  // 2. GET Detail Barang dan EPC berdasarkan Invoice POS
app.get(
  '/api/pos/sales/:invoice_no/items',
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

    try {
      const { invoice_no } = request.params as {
        invoice_no: string;
      };

      const saleResult = await db.query(
        `
        SELECT
        id,
        invoice_or_resi,
        customer_or_destination,
        total_items,
        total_amount,
        payment_status,
        payment_method,
        cashier_or_pic,
        created_at
        FROM public.sales
        WHERE invoice_or_resi = $1
        AND order_type = 'POS'
        LIMIT 1
        `,
        [invoice_no]
      );

      if (saleResult.rows.length === 0) {
        return reply.code(404).send({
          success: false,
          message: 'Invoice POS tidak ditemukan.',
        });
      }

      const itemsResult = await db.query(
        `
        SELECT
          sm.id AS movement_id,
          sm.tag_id,
          sm.product_id,
          sm.sku,
          p.name AS product_name,
          p.unit_price,
          sm.qty_change,
          sm.qty_label,
          b.box_code,
          b.box_level,
          b.inner_box_count,
          b.qty_per_inner,
          b.qty_per_box,
          b.master_epc,
          (ABS(sm.qty_change) * COALESCE(p.unit_price, 0)) AS subtotal,
          COALESCE(t.epc, b.master_epc, sm.qty_label) AS epc,
          COALESCE(t.status, b.status, 'SHIPPED') AS tag_status,
          CASE
            WHEN sm.tag_id IS NOT NULL THEN (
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
                INNER JOIN public.sales s ON s.id = pri.sale_id
                WHERE s.invoice_or_resi = sm.reference_doc
                  AND pri.tag_id = sm.tag_id
                  AND (
                    pri.inspection_result IN ('GOOD', 'DAMAGED')
                    OR pri.follow_up_result IS NOT NULL
                  )
              )
            )
            ELSE FALSE
          END AS already_returned
        FROM public.stock_movements sm
        LEFT JOIN public.tags t ON t.id = sm.tag_id
        LEFT JOIN public.products p ON p.id = sm.product_id
        LEFT JOIN public.boxes b
          ON sm.tag_id IS NULL
         AND (
           b.box_code = substring(sm.qty_label FROM '\(([^)]+)\)')
           OR b.box_code = split_part(sm.qty_label, ' ', 1)
           OR b.master_epc = sm.qty_label
         )
        WHERE sm.movement_type = 'POS_SALE'
          AND sm.reference_doc = $1
        ORDER BY sm.created_at ASC
        `,
        [invoice_no]
      );

      let responseItems = itemsResult.rows;

      const pickingOrderRes = await db.query(
        `SELECT status FROM public.picking_orders WHERE order_number = $1 LIMIT 1`,
        [invoice_no]
      );
      const pickingStatus = pickingOrderRes.rows[0]?.status ?? null;
      const gatePassRes = await db.query(
        `SELECT pass_code FROM public.gate_passes WHERE reference_resi = $1 ORDER BY created_at DESC LIMIT 1`,
        [invoice_no]
      );
      const gatePassCode = gatePassRes.rows[0]?.pass_code ?? null;

      if (responseItems.length === 0 && pickingStatus) {
        const scannedPickingItems = await db.query(
          `
          SELECT
            ps.id AS movement_id,
            ps.tag_id,
            ps.product_id,
            p.sku,
            p.name AS product_name,
            p.unit_price,
            -1 AS qty_change,
            '1 UNIT (Picking & Packing)' AS qty_label,
            NULL AS box_code,
            NULL AS box_level,
            NULL AS inner_box_count,
            NULL AS qty_per_inner,
            NULL AS qty_per_box,
            NULL AS master_epc,
            COALESCE(p.unit_price, 0) AS subtotal,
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
                INNER JOIN public.sales s ON s.id = pri.sale_id
                WHERE s.invoice_or_resi = o.order_number
                  AND pri.tag_id = ps.tag_id
                  AND (
                    pri.inspection_result IN ('GOOD', 'DAMAGED')
                    OR pri.follow_up_result IS NOT NULL
                  )
              )
            ) AS already_returned
          FROM public.picking_orders o
          INNER JOIN public.picking_scans ps ON ps.order_id = o.id AND ps.released_at IS NULL
          INNER JOIN public.tags t ON t.id = ps.tag_id
          INNER JOIN public.products p ON p.id = ps.product_id
          WHERE o.order_number = $1
          ORDER BY ps.epc ASC
          `,
          [invoice_no]
        );

        if (scannedPickingItems.rows.length > 0) {
          responseItems = scannedPickingItems.rows;
        } else {
          const pickingItemsResult = await db.query(
            `
            SELECT
              CONCAT(o.id, ':', pol.product_id) AS id,
              pol.product_id,
              p.sku,
              p.name AS product_name,
              p.unit_price,
              -pol.requested_qty AS qty_change,
              CONCAT(pol.requested_qty, ' UNIT (Picking & Packing)') AS qty_label,
              NULL AS box_code,
              NULL AS box_level,
              NULL AS inner_box_count,
              NULL AS qty_per_inner,
              NULL AS qty_per_box,
              NULL AS master_epc,
              (pol.requested_qty * COALESCE(p.unit_price, 0)) AS subtotal,
              CONCAT('PICKING:', o.status) AS epc,
              o.status AS tag_status,
              FALSE AS already_returned
            FROM public.picking_orders o
            INNER JOIN public.picking_order_lines pol ON pol.order_id = o.id
            INNER JOIN public.products p ON p.id = pol.product_id
            WHERE o.order_number = $1
            ORDER BY p.sku ASC
            `,
            [invoice_no]
          );
          responseItems = pickingItemsResult.rows;
        }
      }

      return reply.send({
        success: true,
        data: {
          invoice: {
            ...saleResult.rows[0],
            fulfillment_mode: pickingStatus ? 'PICKING_PACKING' : 'DIRECT_GATE_PASS',
            picking_status: pickingStatus,
            gate_pass_code: gatePassCode,
          },
          items: responseItems,
        },
      });
    } catch (error) {
      request.log.error(error, 'Gagal mengambil detail invoice POS');

      return reply.code(500).send({
        success: false,
        message: 'Gagal mengambil detail invoice POS.',
      });
    }
  }
);

  // 2. POST Scan RFID untuk POS
  app.post(
    '/api/pos/scan',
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

      try {
        const { epc } = request.body as { epc?: string };

        if (!epc || !epc.trim()) {
          return reply.code(400).send({
            success: false,
            message: 'EPC RFID wajib diisi.',
          });
        }

        const result = await db.query(
          `
          SELECT
            t.id AS tag_id,
            t.epc,
            t.status AS tag_status,
            i.id AS item_id,
            i.status AS item_status,
            p.id AS product_id,
            p.sku,
            p.name AS product_name,
            p.category,
            p.unit_price,
            l.code AS rack_code,
            l.location_type
          FROM tags t
          INNER JOIN items i ON i.tag_id = t.id
          INNER JOIN products p ON p.id = i.product_id
          INNER JOIN locations l ON l.id = i.location_id
          WHERE t.epc = $1
          LIMIT 1
          `,
          [epc.trim()]
        );

        if (result.rows.length === 0) {
          // Cek apakah EPC / kode yang discan adalah Master Box atau Inner Box
          const boxResult = await db.query(
            `
            SELECT
              b.id AS box_id,
              b.box_code,
              b.master_epc,
              COALESCE(b.box_level, 'INNER') AS box_level,
              b.qty_per_box,
              b.status AS box_status,
              p.id AS product_id,
              p.sku,
              p.name AS product_name,
              p.category,
              p.unit_price,
              l.code AS rack_code
            FROM public.boxes b
            INNER JOIN public.products p ON p.id = b.product_id
            LEFT JOIN public.locations l ON l.id = b.location_id
            WHERE UPPER(b.master_epc) = UPPER($1) OR UPPER(b.box_code) = UPPER($1)
            LIMIT 1
            `,
            [epc.trim()]
          );

          if (boxResult.rows.length === 0) {
            return reply.code(404).send({
              success: false,
              message: 'RFID / Kode Box tidak ditemukan atau barang belum memiliki lokasi.',
            });
          }

          const box = boxResult.rows[0];
          const boxStatus = String(box.box_status || '').toUpperCase();
          if (!['IN_RACK', 'SEALED'].includes(boxStatus)) {
            return reply.code(409).send({
              success: false,
              message: `Box ${box.box_code} berstatus ${boxStatus} dan tidak tersedia untuk transaksi POS.`,
            });
          }

          return reply.send({
            success: true,
            message: `Box ${box.box_code} (${box.qty_per_box} unit) berhasil dibaca.`,
            data: {
              is_box: true,
              box_id: box.box_id,
              box_code: box.box_code,
              box_level: box.box_level,
              qty_per_box: Number(box.qty_per_box),
              epc: box.master_epc,
              product_id: box.product_id,
              sku: box.sku,
              name: box.product_name,
              category: box.category,
              price: Number(box.unit_price),
              rack_code: box.rack_code || 'INB01',
            },
          });
        }

        const item = result.rows[0];

        if (
          item.tag_status !== 'IN_STOCK' ||
          item.item_status !== 'IN_STOCK' ||
          item.location_type !== 'RACK'
        ) {
          return reply.code(409).send({
            success: false,
            message: 'Barang tidak tersedia untuk transaksi POS.',
          });
        }

        return reply.send({
          success: true,
          message: 'RFID berhasil dibaca.',
          data: {
            epc: item.epc,
            tag_id: item.tag_id,
            item_id: item.item_id,
            product_id: item.product_id,
            sku: item.sku,
            name: item.product_name,
            category: item.category,
            price: Number(item.unit_price),
            rack_code: item.rack_code,
          },
        });
      } catch (error) {
        request.log.error(error, 'Gagal memindai RFID POS');

        return reply.code(500).send({
          success: false,
          message: 'Terjadi kesalahan saat memindai RFID.',
        });
      }
    }
  );


  // 3. POST Checkout POS
  app.post(
    '/api/pos/checkout',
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

      const body = (request.body ?? {}) as {
        customer_name?: string;
        payment?: string;
        fulfillment_mode?: string;
        items?: Array<{
          epc?: string;
          epcs?: string[];
          box_epcs?: string[];
        }>;
      };

      const customerName = body.customer_name?.trim();
      const payment = body.payment?.toUpperCase();
      const fulfillmentMode =
        String(body.fulfillment_mode || 'DIRECT_GATE_PASS').toUpperCase() === 'PICKING_PACKING'
          ? 'PICKING_PACKING'
          : 'DIRECT_GATE_PASS';

      if (!customerName) {
        return reply.code(400).send({
          success: false,
          message: 'Nama pelanggan wajib diisi.',
        });
      }

      if (!['CASH', 'QRIS'].includes(payment || '')) {
        return reply.code(400).send({
          success: false,
          message: 'Metode pembayaran harus CASH atau QRIS.',
        });
      }

      if (!Array.isArray(body.items) || body.items.length === 0) {
        return reply.code(400).send({
          success: false,
          message: 'Keranjang POS masih kosong.',
        });
      }

      // Ambil EPC satuan dan EPC Box dari setiap item keranjang.
      const epcs = body.items.flatMap((item) => [
        ...(Array.isArray(item.epcs) ? item.epcs : []),
        ...(item.epc ? [item.epc] : []),
      ]).map((epc) => epc.trim()).filter(Boolean);

      const boxEpcs = body.items.flatMap((item) =>
        Array.isArray(item.box_epcs) ? item.box_epcs : []
      ).map((epc) => epc.trim()).filter(Boolean);

      if (epcs.length === 0 && boxEpcs.length === 0) {
        return reply.code(400).send({
          success: false,
          message: 'Tidak ada EPC RFID atau Box dalam keranjang.',
        });
      }

      if (new Set(epcs).size !== epcs.length || new Set(boxEpcs).size !== boxEpcs.length) {
        return reply.code(400).send({
          success: false,
          message: 'Terdapat EPC duplikat dalam keranjang.',
        });
      }

      const user = request.user as {
        id?: string;
        full_name?: string;
      };

      const cashierId = user?.id;

      if (
        !cashierId ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          cashierId
        )
      ) {
        return reply.code(401).send({
          success: false,
          message: 'Identitas kasir tidak valid. Silakan login kembali.',
        });
      }

      const client = await db.connect();
      let committed = false;
      let invoiceNo = '';

      try {
        await client.query('BEGIN');

        // Pastikan akun kasir masih aktif.
        const cashierResult = await client.query(
          `SELECT id, full_name
           FROM public.users
           WHERE id = $1 AND is_active = TRUE`,
          [cashierId]
        );

        if (cashierResult.rows.length === 0) {
          await client.query('ROLLBACK');
          return reply.code(401).send({
            success: false,
            message: 'Akun kasir tidak ditemukan atau tidak aktif.',
          });
        }

        const cashierName = cashierResult.rows[0].full_name;

        // Kunci data RFID satuan dan Box selama proses checkout.
        let itemRows: any[] = [];
        if (epcs.length > 0) {
          const itemResult = await client.query(
            `
            SELECT
              t.id AS tag_id,
              t.epc,
              t.status AS tag_status,
              i.id AS item_id,
              i.status AS item_status,
              p.id AS product_id,
              p.sku,
              p.name AS product_name,
              p.unit_price,
              l.id AS location_id,
              l.code AS rack_code,
              l.location_type
            FROM public.tags t
            INNER JOIN public.items i ON i.tag_id = t.id
            INNER JOIN public.products p ON p.id = i.product_id
            INNER JOIN public.locations l ON l.id = i.location_id
            WHERE t.epc = ANY($1::text[])
            FOR UPDATE OF t, i
            `,
            [epcs]
          );

          if (itemResult.rows.length !== epcs.length) {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              success: false,
              message: 'Ada RFID yang tidak ditemukan atau tidak memiliki data barang lengkap.',
            });
          }

          const invalidItem = itemResult.rows.find(
            (item) =>
              item.tag_status !== 'IN_STOCK' ||
              item.item_status !== 'IN_STOCK' ||
              item.location_type !== 'RACK'
          );

          if (invalidItem) {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              success: false,
              message: `Barang dengan EPC ${invalidItem.epc} sudah tidak tersedia untuk dijual.`,
            });
          }
          itemRows = itemResult.rows;
        }

        let boxRows: any[] = [];
        if (boxEpcs.length > 0) {
          const boxQuery = await client.query(
            `
            SELECT
              b.id AS box_id,
              b.box_code,
              b.master_epc,
              b.qty_per_box,
              b.status AS box_status,
              b.location_id,
              p.id AS product_id,
              p.sku,
              p.name AS product_name,
              p.unit_price,
              l.code AS rack_code
            FROM public.boxes b
            INNER JOIN public.products p ON p.id = b.product_id
            LEFT JOIN public.locations l ON l.id = b.location_id
            WHERE b.master_epc = ANY($1::text[])
            FOR UPDATE OF b
            `,
            [boxEpcs]
          );

          if (boxQuery.rows.length !== boxEpcs.length) {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              success: false,
              message: 'Ada Box EPC yang tidak ditemukan di database.',
            });
          }

          const invalidBox = boxQuery.rows.find(
            (b) => !['IN_RACK', 'SEALED'].includes(String(b.box_status || '').toUpperCase())
          );
          if (invalidBox) {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              success: false,
              message: `Box ${invalidBox.box_code} berstatus ${invalidBox.box_status} dan tidak tersedia untuk dijual.`,
            });
          }
          boxRows = boxQuery.rows;
        }

        const totalQty =
          itemRows.length +
          boxRows.reduce((sum, b) => sum + Number(b.qty_per_box || 0), 0);

        const totalAmount =
          itemRows.reduce((total, item) => total + Number(item.unit_price), 0) +
          boxRows.reduce(
            (total, b) => total + Number(b.qty_per_box || 0) * Number(b.unit_price),
            0
          );

        invoiceNo = `POS-${Date.now()}-${randomUUID()
        .slice(0, 8)
        .toUpperCase()}`;

        // Simpan transaksi penjualan.
        const saleResult = await client.query(
          `
          INSERT INTO public.sales (
            id,
            invoice_or_resi,
            order_type,
            customer_or_destination,
            total_items,
            total_amount,
            payment_status,
            payment_method,
            cashier_or_pic
          )
          VALUES ($1, $2, 'POS', $3, $4, $5, 'PAID', $6, $7)
          RETURNING *
          `,
          [
            randomUUID(),
            invoiceNo,
            customerName,
            totalQty,
            totalAmount,
            payment,
            cashierId,
          ]
        );

        const sale = saleResult.rows[0];

        let pickingOrderId: string | null = null;

        if (fulfillmentMode === 'PICKING_PACKING') {
          const productQtyMap = new Map<string, number>();
          for (const item of itemRows) {
            productQtyMap.set(item.product_id, (productQtyMap.get(item.product_id) || 0) + 1);
          }
          for (const b of boxRows) {
            const boxQty = Number(b.qty_per_box || 0);
            if (boxQty > 0) {
              productQtyMap.set(b.product_id, (productQtyMap.get(b.product_id) || 0) + boxQty);
            }
          }

          const pickingOrderRes = await client.query<{ id: string }>(
            `INSERT INTO public.picking_orders (order_number, status)
             VALUES ($1, 'MENUNGGU_PICKING')
             RETURNING id`,
            [invoiceNo]
          );
          pickingOrderId = pickingOrderRes.rows[0]?.id ?? null;

          const productIds = Array.from(productQtyMap.keys());
          const quantities = Array.from(productQtyMap.values());
          if (pickingOrderId && productIds.length > 0) {
            await client.query(
              `INSERT INTO public.picking_order_lines (order_id, product_id, requested_qty)
               SELECT $1::uuid, line.product_id, line.quantity
               FROM unnest($2::uuid[], $3::int[]) AS line(product_id, quantity)`,
              [pickingOrderId, productIds, quantities]
            );
          }

          await client.query('COMMIT');
          committed = true;

          return reply.code(201).send({
            success: true,
            message: 'Checkout berhasil. Order diteruskan ke Picking & Packing.',
            data: {
              invoice_no: invoiceNo,
              sale_id: sale.id,
              customer_name: customerName,
              total_items: totalQty,
              total_amount: totalAmount,
              payment_method: payment,
              payment_status: 'PAID',
              fulfillment_mode: 'PICKING_PACKING',
              picking_order_id: pickingOrderId,
              picking_order_number: invoiceNo,
              items: [
                ...itemRows.map((item) => ({
                  epc: item.epc,
                  sku: item.sku,
                  product_name: item.product_name,
                  price: Number(item.unit_price),
                  rack_code: item.rack_code,
                })),
                ...boxRows.map((b) => ({
                  epc: b.master_epc,
                  box_code: b.box_code,
                  qty_per_box: Number(b.qty_per_box),
                  sku: b.sku,
                  product_name: b.product_name,
                  price: Number(b.unit_price),
                  rack_code: b.rack_code || 'INB01',
                })),
              ],
              gate_pass: null,
            },
          });
        }

        // Catat pengurangan stok melalui ledger (item satuan).
        for (const item of itemRows) {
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
              $1, $2, 'POS_SALE', $3, $4, $5,
              $6, 'POS', -1, 'UNIT', $7, $8, $9, $10, NULL
            )
            `,
            [
              randomUUID(),
              `POS-${randomUUID()}`,
              item.product_id,
              item.sku,
              item.tag_id,
              item.rack_code,
              invoiceNo,
              cashierName,
              cashierId,
              item.location_id,
            ]
          );
        }

        // Catat pengurangan stok melalui ledger (Box).
        for (const b of boxRows) {
          const boxQty = Number(b.qty_per_box || 0);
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
              $1, $2, 'POS_SALE', $3, $4, NULL,
              $5, 'POS', $6, $7, $8, $9, $10, $11, NULL
            )
            `,
            [
              randomUUID(),
              `POS-BOX-${randomUUID()}`,
              b.product_id,
              b.sku,
              b.rack_code || 'INB01',
              -boxQty,
              `${boxQty} UNIT (${b.box_code})`,
              invoiceNo,
              cashierName,
              cashierId,
              b.location_id || null,
            ]
          );
        }

        if (epcs.length > 0) {
          await client.query(
            `
            UPDATE public.tags
            SET status = 'RESERVED', updated_at = NOW()
            WHERE epc = ANY($1::text[])
            `,
            [epcs]
          );
        }

        if (boxEpcs.length > 0) {
          await client.query(
            `
            UPDATE public.boxes
            SET status = 'SHIPPED'
            WHERE master_epc = ANY($1::text[])
            `,
            [boxEpcs]
          );
        }

        await client.query('COMMIT');
        committed = true;

        // Minta Orang 4 menerbitkan Gate Pass.
        const allGateEpcs = [...epcs, ...boxEpcs];
        request.log.info('MULAI MEMANGGIL ENDPOINT GATE PASS');

        const gatePassResponse = await app.inject({
          method: 'POST',
          url: '/api/gate-passes/generate',
          payload: {
            sale_id: sale.id,
            reference_resi: invoiceNo,
            reference_type: 'POS',
            customer_or_destination: customerName,
            courier: null,
            epc_list: allGateEpcs,
            authorized_by: cashierId,
            valid_hours: 4,
          },
        });

        request.log.info({
          statusCode: gatePassResponse.statusCode,
          body: gatePassResponse.body,
        }, 'HASIL PEMANGGILAN GATE PASS');


        let gatePassResult: any;

        try {
          gatePassResult = gatePassResponse.json();
        } catch {
          gatePassResult = null;
        }

        if (
          gatePassResponse.statusCode < 200 ||
          gatePassResponse.statusCode >= 300 ||
          !gatePassResult?.success
        ) {
          request.log.error(
            {
              invoiceNo,
              gatePassStatus: gatePassResponse.statusCode,
              gatePassBody: gatePassResponse.body,
            },
            'Penjualan berhasil, tetapi Gate Pass gagal diterbitkan.'
          );

          return reply.code(502).send({
            success: false,
            sale_created: true,
            gate_pass_issued: false,
            message:
              'Penjualan berhasil dicatat, tetapi Gate Pass gagal diterbitkan. Jangan ulangi checkout. Hubungi petugas untuk menerbitkan Gate Pass.',
            data: {
              invoice_no: invoiceNo,
              sale_id: sale.id,
              total_items: totalQty,
              total_amount: totalAmount,
              payment_method: payment,
            },
          });
        }

        return reply.code(201).send({
          success: true,
          message: 'Checkout berhasil dan Gate Pass berhasil diterbitkan.',
          data: {
            invoice_no: invoiceNo,
            sale_id: sale.id,
            customer_name: customerName,
            total_items: totalQty,
            total_amount: totalAmount,
            payment_method: payment,
            payment_status: 'PAID',
            items: [
              ...itemRows.map((item) => ({
                epc: item.epc,
                sku: item.sku,
                product_name: item.product_name,
                price: Number(item.unit_price),
                rack_code: item.rack_code,
              })),
              ...boxRows.map((b) => ({
                epc: b.master_epc,
                box_code: b.box_code,
                qty_per_box: Number(b.qty_per_box),
                sku: b.sku,
                product_name: b.product_name,
                price: Number(b.unit_price),
                rack_code: b.rack_code || 'INB01',
              })),
            ],
            gate_pass: gatePassResult.data,
          },
        });
      } catch (error) {
        if (!committed) {
          await client.query('ROLLBACK').catch(() => undefined);
        }

        request.log.error(error, 'Gagal melakukan checkout POS');

        return reply.code(500).send({
        success: false,
        sale_created: committed,
        message: committed
          ? 'Penjualan sudah tercatat, tetapi terjadi kesalahan setelah transaksi disimpan. Periksa status Gate Pass sebelum melakukan tindakan lanjutan.'
          : 'Checkout gagal. Transaksi database telah dibatalkan.',
        data: committed
          ? {
              invoice_no: invoiceNo,
            }
          : null,
      });
      } finally {
        client.release();
      }
    }

  );


  // 5. POST Simulasi Desktop RFID Reader untuk POS
  app.post(
    '/api/pos/rfid-reader/simulate',
    {
      preHandler: [
        authenticate,
        requireRoles('KASIR', 'KASIR_POS', 'SUPERVISOR'),
      ],
    },
    async (request, reply) => {
      const body = request.body as { epc?: string };
      const epc = body.epc?.trim();

      if (!epc) {
        return reply.code(400).send({
          success: false,
          message: 'EPC RFID wajib diisi.',
        });
      }

      publishRealtimeEvent('wms/pos/live-scan', {
        event: 'POS_RFID_SCANNED',
        epc,
        device: 'DESKTOP-RFID-SIM-01',
      });

      return reply.send({
        success: true,
        message: 'EPC berhasil dikirim ke MQTT live-scan.',
        data: { epc },
      });
    }
  );
}
