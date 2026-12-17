import crypto from 'crypto';
import { FastifyInstance } from 'fastify';
import { db, isPostgresConnected, memoryStore } from '../../config/db';
import { mqttClient, publishRealtimeEvent } from '../../config/mqtt';
import { processHardwareRfidEvent, HardwareSource } from '../../config/hardwareMqttBridge';
import { errorResponse, okResponse } from '../../shared';
import { authenticate, requireRoles } from '../../middleware/auth';

export async function registerAuditSettingsRoutes(app: FastifyInstance) {
  // 7. GET Riwayat Audit Log Keamanan Sistem
  app.get('/api/audit-logs', async (request) => {
    const { role, action } = (request.query as { role?: string; action?: string }) || {};
    let rawLogs: Array<Record<string, unknown>> = [];

    if (isPostgresConnected) {
      const res = await db.query(`
        WITH combined AS (
          (
            SELECT
              a.*,
              COALESCE(u.full_name, NULLIF(a.payload->>'full_name', ''), NULLIF(a.payload->>'username', ''), 'System Admin') AS user_name,
              COALESCE(u.role, NULLIF(a.payload->>'role', ''), 'ADMIN') AS user_role
            FROM audit_logs a
            LEFT JOIN users u ON a.user_id = u.id
            ORDER BY a.created_at DESC
            LIMIT 450
          )
          UNION
          (
            SELECT
              a.*,
              COALESCE(u.full_name, NULLIF(a.payload->>'full_name', ''), NULLIF(a.payload->>'username', ''), 'System Admin') AS user_name,
              COALESCE(u.role, NULLIF(a.payload->>'role', ''), 'ADMIN') AS user_role
            FROM audit_logs a
            LEFT JOIN users u ON a.user_id = u.id
            WHERE a.action IN ('USER_LOGIN', 'USER_LOGOUT')
            ORDER BY a.created_at DESC
            LIMIT 50
          )
        )
        SELECT * FROM combined
        ORDER BY created_at DESC
        LIMIT 500
      `);
      rawLogs = res.rows;
    } else {
      rawLogs = memoryStore.audit_logs as unknown as Array<Record<string, unknown>>;
    }

    const ACTION_LABELS: Record<string, string> = {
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
      CREATE_ASSET: 'Tambah Aset',
      UPDATE_ASSET: 'Ubah Aset',
      TOGGLE_ASSET_STATUS: 'Ubah Status Aset',
      DELETE_ASSET: 'Hapus Aset',
      LOAN_ASSET: 'Pinjam Aset',
      RETURN_ASSET: 'Kembalikan Aset',
      MAINTENANCE_ASSET: 'Servis Aset',
      CREATE_LOCATION: 'Tambah Rak',
      UPDATE_LOCATION: 'Ubah Rak',
      EXPAND_RACK: 'Expand Kapasitas Rak',
      DELETE_LOCATION: 'Hapus Rak',
      RESOLVE_ALARM: 'Selesaikan Alarm',
      CANCEL_PICKING_ORDER: 'Batal Order Picking',
      UPDATE_SYSTEM_SETTINGS: 'Ubah Pengaturan',
      SYSTEM_BACKUP: 'Backup Database',
      SYSTEM_RESTORE: 'Restore Database',
      SYSTEM_RESET: 'Reset Data Sistem',
    };

    const resolveLegacyAction = (rawAction: unknown, rawPath: unknown): string => {
      const act = String(rawAction || '').toUpperCase();
      const pathStr = String(rawPath || '').toLowerCase();
      if (ACTION_LABELS[act]) return act;

      const src = `${act} ${pathStr}`;
      if (src.includes('ASSETS')) {
        if (act.startsWith('DELETE_') || src.includes('delete /api/assets')) return 'DELETE_ASSET';
        if (act.includes('TOGGLE') || pathStr.endsWith('/toggle')) return 'TOGGLE_ASSET_STATUS';
        if (act.includes('LOAN') || pathStr.endsWith('/loan')) return 'LOAN_ASSET';
        if (act.includes('RETURN') || pathStr.endsWith('/return')) return 'RETURN_ASSET';
        if (act.includes('MAINTENANCE') || pathStr.endsWith('/maintenance')) return 'MAINTENANCE_ASSET';
        if (act.startsWith('PUT_') || act.startsWith('PATCH_')) return 'UPDATE_ASSET';
        if (act.startsWith('POST_')) return 'CREATE_ASSET';
      }
      if (src.includes('LOCATIONS')) {
        if (act.includes('EXPAND') || pathStr.endsWith('/expand')) return 'EXPAND_RACK';
        if (act.startsWith('DELETE_')) return 'DELETE_LOCATION';
        if (act.startsWith('PUT_') || act.startsWith('PATCH_')) return 'UPDATE_LOCATION';
        if (act.startsWith('POST_')) return 'CREATE_LOCATION';
      }
      if (src.includes('ALARMS') && src.includes('RESOLVE')) return 'RESOLVE_ALARM';
      if (src.includes('PICKING') && src.includes('CANCEL')) return 'CANCEL_PICKING_ORDER';
      if (src.includes('PUTAWAY')) return 'PUTAWAY_RACK';
      return act;
    };

    const FRIENDLY_NOTE_BY_ACTION: Record<string, string> = {
      CREATE_ASSET: 'Menambahkan data aset perusahaan baru',
      UPDATE_ASSET: 'Memperbarui data aset perusahaan',
      TOGGLE_ASSET_STATUS: 'Mengubah status aktif/nonaktif aset perusahaan',
      DELETE_ASSET: 'Menghapus data aset perusahaan',
      LOAN_ASSET: 'Mencatat peminjaman aset perusahaan',
      RETURN_ASSET: 'Mencatat pengembalian aset perusahaan',
      MAINTENANCE_ASSET: 'Mencatat jadwal/biaya servis aset perusahaan',
      CREATE_LOCATION: 'Menambahkan rak penyimpanan baru',
      UPDATE_LOCATION: 'Memperbarui konfigurasi rak penyimpanan',
      EXPAND_RACK: 'Memperluas kapasitas maksimum rak penyimpanan',
      DELETE_LOCATION: 'Menghapus rak penyimpanan kosong',
      RESOLVE_ALARM: 'Menyelesaikan insiden alarm gerbang',
      CANCEL_PICKING_ORDER: 'Membatalkan pesanan picking',
    };

    const formatFriendlyDetails = (resolvedAction: string, payloadObj: Record<string, unknown>, actorName: string): string => {
      const rawNote = typeof payloadObj.note === 'string' ? payloadObj.note.trim() : '';
      const isRawApiNote = /^(GET|POST|PUT|PATCH|DELETE)\s+\/api\//i.test(rawNote);
      if (rawNote && !isRawApiNote) {
        return rawNote;
      }
      if (FRIENDLY_NOTE_BY_ACTION[resolvedAction]) {
        return FRIENDLY_NOTE_BY_ACTION[resolvedAction];
      }
      if (resolvedAction === 'USER_LOGIN') return `${actorName} berhasil masuk ke aplikasi`;
      if (resolvedAction === 'USER_LOGOUT') return `${actorName} keluar dari aplikasi`;
      if (resolvedAction === 'OUTBOUND_HANDOFF') {
        const count = Array.isArray(payloadObj.units) ? payloadObj.units.length : 0;
        return count > 0 ? `Serah terima ${count} unit barang keluar` : 'Serah terima barang keluar';
      }
      if (typeof payloadObj.message === 'string' && payloadObj.message.trim()) {
        return payloadObj.message.trim();
      }
      if (typeof payloadObj.reason === 'string' && payloadObj.reason.trim()) {
        return `Alasan: ${payloadObj.reason.trim()}`;
      }
      if (typeof payloadObj.warehouse_name === 'string') {
        return `Memperbarui pengaturan gudang (${payloadObj.warehouse_name})`;
      }
      return ACTION_LABELS[resolvedAction] || 'Aktivitas sistem tercatat';
    };

    const normalized = rawLogs.map((log) => {
      const payloadObj =
        typeof log.payload === 'object' && log.payload !== null
          ? (log.payload as Record<string, unknown>)
          : {};
      const actorRole = String(payloadObj.role || log.user_role || 'ADMIN');
      const actorUsername = String(log.user_name || payloadObj.username || 'admin_wms');
      const rawActionKey = String(log.action || '').toUpperCase();
      const actionKey = resolveLegacyAction(rawActionKey, payloadObj.path || payloadObj.note);
      const cleanedFallback = actionKey
        .replace(/_[0-9A-F]{8}(?:_[0-9A-F]{4}){3}_[0-9A-F]{12}/gi, '')
        .replace(/_/g, ' ')
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const actionLabel = ACTION_LABELS[actionKey] || cleanedFallback || 'Aktivitas Sistem';
      const details = formatFriendlyDetails(actionKey, payloadObj, actorUsername);
      const ignoredKeys = new Set([
        'username',
        'full_name',
        'role',
        'note',
        'method',
        'path',
        'password',
        'password_hash',
        'token',
      ]);
      const extraInfo: Record<string, string> = {};
      for (const [k, v] of Object.entries(payloadObj)) {
        if (ignoredKeys.has(k) || v === null || v === undefined || v === '') continue;
        if (Array.isArray(v)) {
          extraInfo[k] = `${v.length} item`;
        } else if (typeof v === 'object') {
          extraInfo[k] = JSON.stringify(v);
        } else {
          extraInfo[k] = String(v);
        }
      }
      return {
        id: log.id,
        actor_username: actorUsername,
        actor_role: actorRole,
        action: actionKey,
        action_label: actionLabel,
        details,
        method: typeof payloadObj.method === 'string' ? payloadObj.method : null,
        path: typeof payloadObj.path === 'string' ? payloadObj.path : null,
        extra_info: extraInfo,
        created_at: log.created_at,
      };
    });

    let filtered =
      role && role !== 'ALL'
        ? normalized.filter((l) => l.actor_role.toUpperCase().includes(role.toUpperCase()))
        : normalized;

    if (action && action !== 'ALL') {
      const targetAction = action.toUpperCase();
      filtered = filtered.filter((l) => String(l.action || '').toUpperCase() === targetAction);
    }

    return { status: 'ok', success: true, data: filtered };
  });

  // 8. GET & PUT Pengaturan Sistem Gudang & Parameter RFID (Tersimpan Permanen di PostgreSQL)
  let settingsTableReady = false;
  async function ensureSystemSettingsTable() {
    if (settingsTableReady || !isPostgresConnected) return;
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.system_settings (
        id TEXT PRIMARY KEY DEFAULT 'default',
        warehouse_name TEXT NOT NULL DEFAULT 'Gudang Utama Jakarta Pusat',
        rfid_frequency TEXT NOT NULL DEFAULT '920 - 923 MHz (Indonesia)',
        rfid_gate_power_dbm INTEGER NOT NULL DEFAULT 29,
        anti_collision_mode TEXT NOT NULL DEFAULT 'Dense Reader Mode (M=4) - EPCglobal Gen2',
        alarm_siren_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        updated_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      INSERT INTO public.system_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;
    `);
    settingsTableReady = true;
  }

  app.get('/api/settings', async () => {
    if (isPostgresConnected) {
      try {
        await ensureSystemSettingsTable();
        const res = await db.query(
          `SELECT warehouse_name, rfid_frequency, rfid_gate_power_dbm, anti_collision_mode, alarm_siren_enabled, updated_by, updated_at
           FROM public.system_settings WHERE id = 'default' LIMIT 1`
        );
        if (res.rows.length > 0) {
          return { status: 'ok', success: true, data: res.rows[0] };
        }
      } catch (err: any) {
        console.error('[Settings GET Error]:', err.message);
      }
    }

    const s = memoryStore.settings as Record<string, unknown>;
    const enriched = {
      ...s,
      warehouse_name: s.warehouse_name || 'Gudang Utama Jakarta Pusat',
      rfid_frequency: s.rfid_frequency || '920 - 923 MHz (Indonesia)',
      rfid_gate_power_dbm: s.rfid_gate_power_dbm ?? 29,
      anti_collision_mode:
        s.anti_collision_mode || 'Dense Reader Mode (M=4) - EPCglobal Gen2',
      alarm_siren_enabled: s.alarm_siren_enabled ?? true,
    };
    return { status: 'ok', success: true, data: enriched };
  });

  app.put('/api/settings', { preHandler: [authenticate, requireRoles('ADMIN', 'SUPERVISOR')] }, async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const warehouseName = String(body.warehouse_name || 'Gudang Utama Jakarta Pusat').trim();
    const rfidFrequency = String(body.rfid_frequency || '920 - 923 MHz (Indonesia)').trim();
    const powerDbm = Math.max(15, Math.min(33, Number(body.rfid_gate_power_dbm ?? 29) || 29));
    const antiCollision = String(
      body.anti_collision_mode || 'Dense Reader Mode (M=4) - EPCglobal Gen2'
    ).trim();
    const alarmSiren = body.alarm_siren_enabled !== false;
    const updatedBy = String(body.updated_by || 'admin_wms').trim();

    let savedSettings: Record<string, unknown> = {
      ...memoryStore.settings,
      warehouse_name: warehouseName,
      rfid_frequency: rfidFrequency,
      rfid_gate_power_dbm: powerDbm,
      anti_collision_mode: antiCollision,
      alarm_siren_enabled: alarmSiren,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    };

    if (isPostgresConnected) {
      try {
        await ensureSystemSettingsTable();
        const updRes = await db.query(
          `INSERT INTO public.system_settings (
             id, warehouse_name, rfid_frequency, rfid_gate_power_dbm,
             anti_collision_mode, alarm_siren_enabled, updated_by, updated_at
           )
           VALUES ('default', $1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (id) DO UPDATE SET
             warehouse_name = EXCLUDED.warehouse_name,
             rfid_frequency = EXCLUDED.rfid_frequency,
             rfid_gate_power_dbm = EXCLUDED.rfid_gate_power_dbm,
             anti_collision_mode = EXCLUDED.anti_collision_mode,
             alarm_siren_enabled = EXCLUDED.alarm_siren_enabled,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()
           RETURNING warehouse_name, rfid_frequency, rfid_gate_power_dbm, anti_collision_mode, alarm_siren_enabled, updated_by, updated_at`,
          [warehouseName, rfidFrequency, powerDbm, antiCollision, alarmSiren, updatedBy]
        );
        savedSettings = updRes.rows[0];

        await db.query(
          `INSERT INTO public.audit_logs (user_name, action, entity_type, payload, created_at)
           VALUES ($1, 'UPDATE_SYSTEM_SETTINGS', 'SYSTEM', $2::jsonb, NOW())`,
          [
            updatedBy,
            JSON.stringify({
              role: 'ADMIN',
              note: `Memperbarui pengaturan gudang (${warehouseName}) & daya antena ${powerDbm} dBm`,
            }),
          ]
        ).catch(() => {});
      } catch (err: any) {
        console.error('[Settings PUT Error]:', err.message);
        return reply.code(500).send({
          status: 'error',
          success: false,
          message: `Gagal menyimpan pengaturan ke database: ${err.message}`,
        });
      }
    }

    memoryStore.settings = {
      ...memoryStore.settings,
      ...savedSettings,
    };

    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: 1,
      user_name: updatedBy,
      action: 'UPDATE_SYSTEM_SETTINGS',
      payload: {
        role: 'ADMIN',
        note: `Memperbarui pengaturan gudang (${warehouseName}) & daya antena ${powerDbm} dBm`,
      },
      created_at: new Date().toISOString(),
    });

    publishRealtimeEvent('digiwms/settings/updated', {
      event: 'SYSTEM_SETTINGS_UPDATED',
      settings: savedSettings,
    });

    return { status: 'ok', success: true, data: savedSettings };
  });

  // 9a. POST Bridge Pembacaan Perangkat Keras RFID (Serial/USB/Local Bridge -> MQTT & Gate)
  app.post('/api/hardware/rfid-event', async (request, reply) => {
    const body = (request.body as Record<string, unknown>) || {};
    const source = String(body.source || '').toLowerCase() as HardwareSource;
    if (!['encoder', 'pos', 'picking', 'gate'].includes(source)) {
      return reply
        .status(400)
        .send(errorResponse('Parameter source wajib berupa encoder, pos, picking, atau gate.'));
    }
    const result = await processHardwareRfidEvent({
      source,
      epc: String(body.epc || ''),
      rssi: typeof body.rssi === 'number' ? body.rssi : undefined,
      antenna_id: body.antenna_id ? String(body.antenna_id) : undefined,
      device_id: body.device_id ? String(body.device_id) : undefined,
    });
    if (result.status === 'INVALID_EPC') {
      return reply.status(400).send(errorResponse(result.message || 'EPC tidak valid.', result));
    }
    return okResponse(result);
  });

  // 9. POST Tes Broadcast Pesan Real-time via EMQX MQTT
  app.post('/api/mqtt/test-publish', async (request) => {
    const body = (request.body as Record<string, unknown>) || {};
    const topic = String(body.topic || 'digiwms/rfid/gate-alarm');
    const payload = (body.payload as Record<string, unknown>) || {
      message: String(body.message || 'Ping Real-time dari Dashboard Orang 4!'),
    };

    publishRealtimeEvent(topic, {
      event: 'MANUAL_BROADCAST_ORANG4',
      ...payload,
      sender: 'Modul Orang 4 (Dashboard & Server)',
    });

    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: 1,
      user_name: String(payload.operator || 'Sarah Jenkins'),
      action: 'MQTT_TEST_BROADCAST',
      payload: {
        role: 'SUPERVISOR',
        note: `Broadcast paket uji MQTT ke topik ${topic}`,
      },
      created_at: new Date().toISOString(),
    });

    return {
      status: 'ok',
      success: true,
      topic,
      payload,
      emqxConnected: Boolean(mqttClient?.connected),
    };
  });

  // ============================================================================
  // BACKUP, RESTORE & RESET DATABASE SISTEM (Khusus ADMIN)
  // ============================================================================
  const BACKUP_TABLES = [
    'system_settings',
    'locations',
    'products',
    'goods_receipts',
    'goods_receipt_lines',
    'tags',
    'items',
    'boxes',
    'stock_movements',
    'sales',
    'picking_orders',
    'picking_order_lines',
    'picking_scans',
    'picking_packing',
    'picking_packing_events',
    'picking_cancellations',
    'gate_passes',
    'gate_events',
    'alarms',
    'stocktake_sessions',
    'assets',
    'asset_loans',
    'asset_maintenances',
  ] as const;

  const RESET_TRANSACTION_TABLES = [
    'asset_maintenances',
    'asset_loans',
    'assets',
    'stocktake_sessions',
    'alarms',
    'gate_events',
    'gate_passes',
    'picking_cancellations',
    'picking_packing_events',
    'picking_packing',
    'picking_scans',
    'picking_order_lines',
    'picking_orders',
    'sales',
    'stock_movements',
    'boxes',
    'items',
    'tags',
    'goods_receipt_lines',
    'goods_receipts',
  ] as const;

  const USER_FK_COLUMNS = new Set([
    'encoded_by',
    'verified_by',
    'performed_by',
    'cashier_or_pic',
    'authorized_by',
    'resolved_by',
    'conducted_by',
    'approved_by',
    'scanned_by',
    'checked_by',
    'completed_by',
  ]);

  const toAuditUserId = (rawId: unknown): string | null => {
    const val = String(rawId || '').trim();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      ? val
      : null;
  };

  // 10A. GET /api/system/backup — Ekspor Backup JSON Seluruh Data Master & Transaksi
  app.get('/api/system/backup', { preHandler: [authenticate, requireRoles('ADMIN')] }, async (request, reply) => {
    const exportedAt = new Date().toISOString();
    const actorUsername = request.user?.username || 'admin';

    if (isPostgresConnected) {
      const tables: Record<string, unknown[]> = {};
      let totalRows = 0;
      let tableCount = 0;

      for (const tableName of BACKUP_TABLES) {
        const regRes = await db.query('SELECT to_regclass($1) AS tbl', [`public.${tableName}`]);
        if (!regRes.rows[0]?.tbl) continue;

        const rowRes = await db.query(`SELECT * FROM public."${tableName}"`);
        tables[tableName] = rowRes.rows;
        tableCount += 1;
        totalRows += rowRes.rows.length;
      }

      await db
        .query(
          `INSERT INTO public.audit_logs (user_id, action, entity_type, payload)
           VALUES ($1, 'SYSTEM_BACKUP', 'SYSTEM', $2::jsonb)`,
          [
            toAuditUserId(request.user?.id),
            JSON.stringify({
              username: actorUsername,
              role: request.user?.role || 'ADMIN',
              table_count: tableCount,
              total_rows: totalRows,
              note: `Backup database JSON (${tableCount} tabel, ${totalRows} baris data)`,
            }),
          ]
        )
        .catch(() => {});

      return {
        status: 'ok',
        success: true,
        data: {
          format: 'digiwms_backup_v1',
          version: '1.0',
          exported_at: exportedAt,
          exported_by: actorUsername,
          summary: {
            table_count: tableCount,
            total_rows: totalRows,
          },
          tables,
        },
      };
    }

    const { users: _users, audit_logs: _logs, ...memTables } = memoryStore as unknown as Record<string, unknown>;
    const normalizedTables: Record<string, unknown[]> = {};
    let totalRows = 0;
    for (const [k, v] of Object.entries(memTables)) {
      if (Array.isArray(v)) {
        normalizedTables[k] = v;
        totalRows += v.length;
      }
    }
    return reply.send({
      status: 'ok',
      success: true,
      data: {
        format: 'digiwms_backup_v1',
        version: '1.0',
        exported_at: exportedAt,
        exported_by: actorUsername,
        summary: {
          table_count: Object.keys(normalizedTables).length,
          total_rows: totalRows,
        },
        tables: normalizedTables,
      },
    });
  });

  // 10B. POST /api/system/restore — Restore Backup JSON dalam 1 Transaksi Atomik
  app.post(
    '/api/system/restore',
    { preHandler: [authenticate, requireRoles('ADMIN')], bodyLimit: 50 * 1024 * 1024 },
    async (request, reply) => {
      const rawBody = (request.body as Record<string, any>) || {};
      const payloadData = rawBody.backup && typeof rawBody.backup === 'object' ? rawBody.backup : rawBody;

      if (payloadData?.format !== 'digiwms_backup_v1' || !payloadData?.tables || typeof payloadData.tables !== 'object') {
        return reply.code(400).send({
          status: 'error',
          success: false,
          message: 'Format file backup tidak valid! Gunakan file JSON berformat digiwms_backup_v1.',
        });
      }

      const tablesData = payloadData.tables as Record<string, any[]>;
      const actorUsername = request.user?.username || 'admin';

      if (!isPostgresConnected) {
        let restoredRows = 0;
        for (const [key, rows] of Object.entries(tablesData)) {
          if (key === 'users' || key === 'audit_logs') continue;
          if (Array.isArray(rows) && key in memoryStore && Array.isArray((memoryStore as any)[key])) {
            (memoryStore as any)[key] = rows;
            restoredRows += rows.length;
          }
        }
        return {
          status: 'ok',
          success: true,
          message: `Restore in-memory selesai (${restoredRows} baris data dipulihkan).`,
          data: { restored_rows: restoredRows },
        };
      }

      const client = await db.connect();
      client.on('error', (err) => console.error('[Restore PG Client Error]:', err.message));
      let currentTable = 'inisialisasi';
      try {
        await client.query('BEGIN');
        await client.query('SET CONSTRAINTS ALL DEFERRED');

        const existingTables: string[] = [];
        for (const tableName of BACKUP_TABLES) {
          const regRes = await client.query('SELECT to_regclass($1) AS tbl', [`public.${tableName}`]);
          if (regRes.rows[0]?.tbl) {
            existingTables.push(tableName);
          }
        }

        const validUserRes = await client.query('SELECT id::text AS id FROM public.users');
        const validUserIds = new Set<string>(validUserRes.rows.map((r: any) => String(r.id)));

        if (existingTables.length > 0) {
          currentTable = 'truncate';
          const truncateSql = `TRUNCATE TABLE ${existingTables.map((t) => `public."${t}"`).join(', ')} CASCADE`;
          await client.query(truncateSql);
        }

        const cancelledPickingOrderIds: string[] = [];
        let restoredRows = 0;
        let restoredTables = 0;

        const orderBoxesTopologically = (boxRows: any[]): any[] => {
          const idSet = new Set(boxRows.map((b) => String(b?.id || '')).filter(Boolean));
          const placed = new Set<string>();
          const remaining = boxRows.map((b) =>
            b && b.parent_box_id && !idSet.has(String(b.parent_box_id))
              ? { ...b, parent_box_id: null }
              : b
          );
          const ordered: any[] = [];
          let guard = 0;
          while (remaining.length > 0 && guard <= remaining.length + 5) {
            guard += 1;
            let progressed = false;
            for (let i = 0; i < remaining.length; ) {
              const row = remaining[i];
              const pId = row?.parent_box_id ? String(row.parent_box_id) : null;
              if (!pId || placed.has(pId)) {
                ordered.push(row);
                if (row?.id) placed.add(String(row.id));
                remaining.splice(i, 1);
                progressed = true;
              } else {
                i += 1;
              }
            }
            if (!progressed) break;
          }
          for (const left of remaining) {
            ordered.push({ ...left, parent_box_id: null });
          }
          return ordered;
        };

        for (const tableName of existingTables) {
          currentTable = tableName;
          let rows = Array.isArray(tablesData[tableName]) ? tablesData[tableName] : [];
          if (rows.length === 0) continue;

          if (tableName === 'boxes') {
            rows = orderBoxesTopologically(rows);
          }

          const colRes = await client.query(
            `SELECT column_name, data_type
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER'`,
            [tableName]
          );
          const colTypes = new Map<string, string>();
          colRes.rows.forEach((c: any) => colTypes.set(c.column_name, String(c.data_type || '').toLowerCase()));

          const colKeySet = new Set<string>();
          for (const r of rows) {
            if (!r || typeof r !== 'object') continue;
            for (const k of Object.keys(r)) {
              if (colTypes.has(k)) colKeySet.add(k);
            }
          }
          const tableCols = Array.from(colKeySet);
          if (tableCols.length === 0) continue;

          restoredTables += 1;
          const quotedCols = tableCols.map((c) => `"${c}"`).join(', ');
          const chunkSize = Math.max(1, Math.min(80, Math.floor(2000 / tableCols.length)));

          for (let start = 0; start < rows.length; start += chunkSize) {
            const chunk = rows.slice(start, start + chunkSize).filter((r) => r && typeof r === 'object');
            if (chunk.length === 0) continue;

            const flatVals: unknown[] = [];
            const tuplesSql: string[] = [];

            for (const rawRow of chunk) {
              const tuplePlaceholders: string[] = [];
              for (const k of tableCols) {
                let val: unknown = rawRow[k];

                if (tableName === 'picking_orders' && k === 'status' && val === 'DIBATALKAN') {
                  if (rawRow.id) cancelledPickingOrderIds.push(String(rawRow.id));
                  val = 'SEDANG_DIAMBIL';
                }

                if (USER_FK_COLUMNS.has(k) && val !== null && val !== undefined) {
                  if (!validUserIds.has(String(val))) {
                    val = null;
                  }
                }

                const dtype = colTypes.get(k) || '';
                if ((dtype === 'json' || dtype === 'jsonb') && val !== null && val !== undefined && typeof val !== 'string') {
                  val = JSON.stringify(val);
                }

                flatVals.push(val === undefined ? null : val);
                tuplePlaceholders.push(`$${flatVals.length}`);
              }
              tuplesSql.push(`(${tuplePlaceholders.join(', ')})`);
            }

            await client.query(
              `INSERT INTO public."${tableName}" (${quotedCols}) VALUES ${tuplesSql.join(', ')}`,
              flatVals
            );
            restoredRows += chunk.length;
          }
        }

        if (cancelledPickingOrderIds.length > 0) {
          currentTable = 'picking_orders (restore SIB/DIBATALKAN)';
          await client.query(
            `UPDATE public.picking_orders SET status = 'DIBATALKAN' WHERE id = ANY($1::uuid[])`,
            [cancelledPickingOrderIds]
          );
        }

        currentTable = 'commit';
        await client.query('COMMIT');

        await db
          .query(
            `INSERT INTO public.audit_logs (user_id, action, entity_type, payload)
             VALUES ($1, 'SYSTEM_RESTORE', 'SYSTEM', $2::jsonb)`,
            [
              toAuditUserId(request.user?.id),
              JSON.stringify({
                username: actorUsername,
                role: request.user?.role || 'ADMIN',
                restored_tables: restoredTables,
                restored_rows: restoredRows,
                backup_exported_at: payloadData.exported_at || null,
                note: `Restore database dari backup (${restoredTables} tabel, ${restoredRows} baris dipulihkan)`,
              }),
            ]
          )
          .catch(() => {});

        return {
          status: 'ok',
          success: true,
          message: `Restore database berhasil! ${restoredRows} baris data dari ${restoredTables} tabel telah dipulihkan.`,
          data: {
            restored_tables: restoredTables,
            restored_rows: restoredRows,
          },
        };
      } catch (err: any) {
        await client.query('ROLLBACK').catch(() => {});
        console.error(`[System Restore Error @ ${currentTable}]:`, err);
        return reply.code(500).send({
          status: 'error',
          success: false,
          message: `Gagal melakukan restore pada tabel ${currentTable}: ${err?.message || 'Kesalahan transaksi SQL'}`,
        });
      } finally {
        client.release();
      }
    }
  );

  // 10C. POST /api/system/reset — Reset Data Operasional / Master Produk (Khusus ADMIN)
  app.post('/api/system/reset', { preHandler: [authenticate, requireRoles('ADMIN')] }, async (request, reply) => {
    const body = (request.body as { confirm?: string; mode?: 'transactions' | 'all' }) || {};
    const expectedResetCode = String(process.env.RESET_CONFIRM_CODE || '').trim();
    if (!expectedResetCode) {
      return reply.code(503).send({
        status: 'error',
        success: false,
        message: 'Kode konfirmasi reset belum dikonfigurasi. Atur RESET_CONFIRM_CODE pada file .env server.',
      });
    }

    const confirmText = String(body.confirm || '').trim();
    const mode = body.mode === 'all' ? 'all' : 'transactions';

    const confirmBuf = Buffer.from(confirmText, 'utf8');
    const expectedBuf = Buffer.from(expectedResetCode, 'utf8');
    const isCodeValid =
      confirmBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(confirmBuf, expectedBuf);

    if (!isCodeValid) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: 'Kode konfirmasi reset salah. Periksa kembali nilai RESET_CONFIRM_CODE pada server.',
      });
    }

    const actorUsername = request.user?.username || 'admin';

    if (!isPostgresConnected) {
      const mem = memoryStore as any;
      for (const k of RESET_TRANSACTION_TABLES) {
        if (Array.isArray(mem[k])) mem[k] = [];
      }
      if (mode === 'all') {
        memoryStore.products = [];
      } else {
        memoryStore.products = memoryStore.products.map((p) => ({ ...p, current_stock: 0 }));
      }
      return {
        status: 'ok',
        success: true,
        message:
          mode === 'all'
            ? 'Reset transaksi dan master produk berhasil (mode memori).'
            : 'Reset seluruh data transaksi berhasil (mode memori).',
        data: { mode, tables_cleared: [] },
      };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const candidates: string[] = [...RESET_TRANSACTION_TABLES];
      if (mode === 'all') {
        candidates.push('products');
      }

      const existingClearTables: string[] = [];
      for (const tableName of candidates) {
        const regRes = await client.query('SELECT to_regclass($1) AS tbl', [`public.${tableName}`]);
        if (regRes.rows[0]?.tbl) {
          existingClearTables.push(tableName);
        }
      }

      if (existingClearTables.length > 0) {
        await client.query(
          `TRUNCATE TABLE ${existingClearTables.map((t) => `public."${t}"`).join(', ')} CASCADE`
        );
      }

      if (mode === 'transactions') {
        const prodCheck = await client.query('SELECT to_regclass($1) AS tbl', ['public.products']);
        if (prodCheck.rows[0]?.tbl) {
          await client.query('UPDATE public.products SET current_stock = 0, updated_at = NOW()');
        }
      }

      const locCheck = await client.query('SELECT to_regclass($1) AS tbl', ['public.locations']);
      if (locCheck.rows[0]?.tbl) {
        await client.query(
          `UPDATE public.locations SET current_items_count = 0, capacity_status = 'Longgar', updated_at = NOW()`
        );
      }

      await client.query('COMMIT');

      await db
        .query(
          `INSERT INTO public.audit_logs (user_id, action, entity_type, payload)
           VALUES ($1, 'SYSTEM_RESET', 'SYSTEM', $2::jsonb)`,
          [
            toAuditUserId(request.user?.id),
            JSON.stringify({
              username: actorUsername,
              role: request.user?.role || 'ADMIN',
              mode,
              tables_cleared: existingClearTables,
              note:
                mode === 'all'
                  ? `Reset total transaksi & master produk (${existingClearTables.length} tabel dikosongkan)`
                  : `Reset data transaksi operasional (${existingClearTables.length} tabel dikosongkan, master produk dipertahankan)`,
            }),
          ]
        )
        .catch(() => {});

      return {
        status: 'ok',
        success: true,
        message:
          mode === 'all'
            ? `Reset Total berhasil: ${existingClearTables.length} tabel (termasuk Master Produk) dikosongkan. Akun User & Rak tetap aman.`
            : `Reset Transaksi berhasil: ${existingClearTables.length} tabel transaksi dibersihkan. Akun User, Rak & Master Produk tetap tersimpan.`,
        data: {
          mode,
          tables_cleared: existingClearTables,
        },
      };
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[System Reset Error]:', err);
      return reply.code(500).send({
        status: 'error',
        success: false,
        message: `Gagal mereset data database: ${err?.message || 'Kesalahan transaksi SQL'}`,
      });
    } finally {
      client.release();
    }
  });

  // ============================================================================
  // MODUL ORANG 4 (FASE 2): GATE PASS SECURITY ENGINE & OUTBOUND VERIFICATION
  // ============================================================================

}
