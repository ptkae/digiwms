
import { Pool } from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import dns from 'node:dns';

// Memuat konfigurasi environment dari beberapa kemungkinan lokasi.
// dotenv tidak menimpa variabel yang sudah tersedia di process.env.
const isolatedDevelopment = process.env.DIGIWMS_LOCAL_DEV === '1';
const localDatabase = isolatedDevelopment ? require('../../scripts/dev-db.cjs') : undefined;
const localIdentity = localDatabase?.readIdentity(process.env.DIGIWMS_DEV_IDENTITY_FILE);
if (localIdentity) {
  localDatabase.verifyPidFile(localIdentity);
  process.env.JWT_SECRET = localIdentity.jwtSecret;
} else {
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
}

// Mengutamakan IPv4 untuk koneksi Supabase.
dns.setDefaultResultOrder('ipv4first');

// Gunakan DATABASE_URL dari environment; jika tidak tersedia,
// gunakan PostgreSQL Docker lokal untuk pengembangan.
const databaseUrl =
  process.env.DATABASE_URL ||
  'postgresql://digiwms:digiwms_pass@localhost:6543/digiwms_db';

// Koneksi PostgreSQL: gunakan Neon Serverless (WebSocket Port 443) jika memakai Neon/cPanel,
// selain itu gunakan pg Pool biasa untuk Supabase atau Local/Docker.
const isNeonServerless =
  !localIdentity &&
  (databaseUrl.includes('neon.tech') || process.env.USE_NEON_WS === 'true');

function createDatabasePool(): Pool {
  if (isNeonServerless) {
    const neon = require('@neondatabase/serverless');
    const ws = require('ws');
    neon.neonConfig.webSocketConstructor = ws;
    console.log('[Database] Menggunakan driver @neondatabase/serverless (WebSocket Port 443)');
    return new neon.Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
    }) as unknown as Pool;
  }

  return new Pool(
    localIdentity
      ? localDatabase.dbOptions(localIdentity)
      : {
          connectionString: databaseUrl,
          max: 15,
          idleTimeoutMillis: 20000,
          connectionTimeoutMillis: 15000,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
          ssl:
            databaseUrl.includes('supabase.com') ||
            databaseUrl.includes('sslmode=require')
              ? { rejectUnauthorized: false }
              : undefined,
        }
  );
}

export const db: Pool = createDatabasePool();

// Auto-retry sekali jika koneksi idle diputus oleh Supabase Supavisor Pooler
const rawPoolQuery = db.query.bind(db) as (...args: any[]) => Promise<any>;
(db as any).query = async (...args: any[]) => {
  try {
    return await rawPoolQuery(...args);
  } catch (err: any) {
    const msg = String(err?.message || '');
    const code = String(err?.code || '');
    const isTransientDisconnect =
      typeof args[0] === 'string' &&
      (msg.includes('Connection terminated') ||
        msg.includes('connection error') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('socket hang up') ||
        code === 'ECONNRESET' ||
        code === '57P01' ||
        code === '08006' ||
        code === '08003');
    if (isTransientDisconnect) {
      console.warn('[PostgreSQL] Koneksi pool terputus saat idle, mencoba ulang query otomatis...');
      return await rawPoolQuery(...args);
    }
    throw err;
  }
};

// Menangani error pada koneksi pool PostgreSQL.
db.on('error', (error) => {
  console.error('[PostgreSQL] Unexpected pool error:', error);
});

export let isPostgresConnected = false;

/**
 * In-Memory Fallback Store
 * Dipertahankan untuk kompatibilitas modul lain.
 */
export const memoryStore = {
  users: [
    {
      id: 1,
      username: 'sarah.jenkins',
      password_hash:
        '$2b$10$Jyeai7wjGzfPzv24W058cuxSSapbSkEXa2opxwIA02mJnrVlMI9oq',
      full_name: 'Sarah Jenkins',
      role: 'SUPERVISOR',
      is_active: true,
      created_at: '2026-05-01T08:00:00.000Z',
    },
    {
      id: 2,
      username: 'admin.wms',
      password_hash:
        '$2b$10$d1.oqA8VE4yah4LNHPT93Ocho6tmG2fdpUNrp/yVwWziVuoiEL6Ne',
      full_name: 'Budi Santoso (Admin)',
      role: 'ADMIN',
      is_active: true,
      created_at: '2026-05-01T08:05:00.000Z',
    },
    {
      id: 3,
      username: 'operator.inbound',
      password_hash:
        '$2b$10$TGWOkgjXzuVNEwc2Vb9CpO9RZk4TQW6M8FZZa.9lxH7M487IkWBK2',
      full_name: 'Andi Pratama (Inbound)',
      role: 'WAREHOUSE_STAFF',
      is_active: true,
      created_at: '2026-05-02T09:00:00.000Z',
    },
    {
      id: 4,
      username: 'security.gate',
      password_hash:
        '$2b$10$AGmWAzwPRVCJseG9FCCA7.OFjcnejUeUnOqPLgKDzAxxpll.iLsgS',
      full_name: 'Komandan Hendra (Gate)',
      role: 'SECURITY',
      is_active: true,
      created_at: '2026-05-02T09:30:00.000Z',
    },
  ],

  audit_logs: [
    {
      id: 1,
      user_id: 2,
      user_name: 'Budi Santoso (Admin)',
      action: 'INIT_SYSTEM',
      payload: {
        role: 'ADMIN',
        note: 'Inisialisasi Server DIGI WMS & Broker EMQX',
      } as Record<string, unknown>,
      created_at: '2026-05-12T08:00:00.000Z',
    },
    {
      id: 2,
      user_id: 1,
      user_name: 'Sarah Jenkins',
      action: 'VERIFY_GRN',
      payload: {
        role: 'SUPERVISOR',
        po_number: 'PO-2026-8901',
        qty: 150,
        note: 'Verifikasi surat jalan PO-2026-8901 (150 unit)',
      } as Record<string, unknown>,
      created_at: '2026-05-12T09:30:00.000Z',
    },
    {
      id: 3,
      user_id: 1,
      user_name: 'Sarah Jenkins',
      action: 'UPDATE_RFID_SETTINGS',
      payload: {
        role: 'SUPERVISOR',
        rssi_threshold: '-65 dBm',
        freq: '920-923 MHz',
        note: 'Kalibrasi ambang batas RSSI gerbang ke -65 dBm',
      } as Record<string, unknown>,
      created_at: '2026-05-12T10:15:00.000Z',
    },
  ],

  gate_events: [] as Array<Record<string, unknown>>,

  gate_passes: [
    {
      id: '1da87db0-4b91-4d57-a5b8-cffb5cf1f15f',
      pass_code: 'GP-8839-OK',
      sale_id: null,
      reference_resi: 'JX-8839-2910',
      authorized_by: null,
      status: 'USED',
      valid_until: new Date(Date.now() + 86400000).toISOString(),
      used_at: new Date().toISOString(),
      created_at: new Date(Date.now() - 3600000).toISOString(),
      order_type: 'OUTBOUND_SHIPMENT',
      customer_or_destination: 'Surabaya Hub Logistik',
      courier: 'J&T Cargo',
      total_items: 2,
      total_amount: '450000.00',
    },
    {
      id: 'faa088ce-4eb9-48a1-94f8-c8c21fd79870',
      pass_code: 'GP-9920-OK',
      sale_id: null,
      reference_resi: 'JX-9920-1182',
      authorized_by: null,
      status: 'ACTIVE',
      valid_until: new Date(Date.now() + 86400000).toISOString(),
      used_at: null,
      created_at: new Date().toISOString(),
      order_type: 'OUTBOUND_SHIPMENT',
      customer_or_destination: 'Bandung Distribusi',
      courier: 'SiCepat Ekspres',
      total_items: 1,
      total_amount: '185000.00',
    },
    {
      id: '87b87dcb-c74e-4a85-aba0-d91a4d324299',
      pass_code: 'GP-POS-4448',
      sale_id: null,
      reference_resi: 'INV-POS-624448',
      authorized_by: null,
      status: 'ACTIVE',
      valid_until: new Date(Date.now() + 86400000).toISOString(),
      used_at: null,
      created_at: new Date().toISOString(),
      order_type: 'POS',
      customer_or_destination: 'Pelanggan Walk-In',
      courier: 'Bawa Pulang (In-Store)',
      total_items: 1,
      total_amount: '185000.00',
    },
  ] as Array<Record<string, unknown>>,

  alarms: [] as Array<Record<string, unknown>>,

  settings: {
    warehouse_name: 'Gudang Utama DIGI WMS — Jakarta Pusat',
    rfid_frequency: '920 - 923 MHz (Standar Kominfo Indonesia)',
    gate_rssi_threshold_dbm: -65,
    dedup_window_seconds: 5,
    default_min_stock_alert: 20,
    emqx_ws_url: 'ws://localhost:8083/mqtt',
    auto_low_stock_notif: true,
    updated_at: new Date().toISOString(),
  },

  products: [
    {
      id: 1,
      sku: 'SKU-012',
      name: 'Mouse Wireless Ergonomic',
      category: 'Aksesoris Komputer',
      min_stock_alert: 20,
      price: 185000,
    },
    {
      id: 2,
      sku: 'SKU-018',
      name: 'Keyboard Mechanical RGB',
      category: 'Periferal Gaming',
      min_stock_alert: 20,
      price: 650000,
    },
    {
      id: 3,
      sku: 'SKU-024',
      name: 'Kabel HDMI 2.0 4K Ultra',
      category: 'Kabel & Konektor',
      min_stock_alert: 20,
      price: 95000,
    },
    {
      id: 4,
      sku: 'SKU-031',
      name: 'USB Hub Type-C 7in1 Multi',
      category: 'Aksesoris Komputer',
      min_stock_alert: 20,
      price: 275000,
    },
    {
      id: 5,
      sku: 'SKU-042',
      name: 'Gaming Headset 7.1 Surround',
      category: 'Periferal Gaming',
      min_stock_alert: 20,
      price: 520000,
    },
    {
      id: 6,
      sku: 'SKU-055',
      name: 'SSD External 1TB NVMe Pro',
      category: 'Aksesoris Komputer',
      min_stock_alert: 20,
      price: 1450000,
    },
  ],

  locations: [
    {
      id: 1,
      zone_code: 'A1',
      rack_name: 'Rak A1-01',
      zone_description: 'Zona Aksesoris A',
      max_capacity: 500,
      status: 'OPTIMAL',
      items_count: 40,
    },
    {
      id: 2,
      zone_code: 'A2',
      rack_name: 'Rak A2-04',
      zone_description: 'Zona Aksesoris B',
      max_capacity: 500,
      status: 'OPTIMAL',
      items_count: 85,
    },
    {
      id: 3,
      zone_code: 'B1',
      rack_name: 'Rak B1-01',
      zone_description: 'Zona Periferal Gaming A',
      max_capacity: 700,
      status: 'PADAT',
      items_count: 140,
    },
    {
      id: 4,
      zone_code: 'B2',
      rack_name: 'Rak B2-01',
      zone_description: 'Zona Periferal Gaming B',
      max_capacity: 600,
      status: 'OPTIMAL',
      items_count: 120,
    },
    {
      id: 5,
      zone_code: 'C1',
      rack_name: 'Rak C1-01',
      zone_description: 'Zona Kabel & Konektor',
      max_capacity: 500,
      status: 'LONGGAR',
      items_count: 18,
    },
    {
      id: 6,
      zone_code: 'C3',
      rack_name: 'Rak C3-02',
      zone_description: 'Zona Kabel & Konektor B',
      max_capacity: 500,
      status: 'LONGGAR',
      items_count: 18,
    },
  ],

  goods_receipts: [
    {
      id: 1,
      po_number: 'PO-2026-8901',
      supplier_name: 'PT Logitech Indonesia',
      receipt_date: '2026-05-12',
      total_qty: 150,
      rfid_tagging_status: 'Semua Ter-encode',
      status: 'SELESAI',
    },
    {
      id: 2,
      po_number: 'PO-2026-8902',
      supplier_name: 'CV Corsair Global',
      receipt_date: '2026-05-12',
      total_qty: 85,
      rfid_tagging_status: 'Semua Ter-encode',
      status: 'SELESAI',
    },
    {
      id: 3,
      po_number: 'PO-2026-8903',
      supplier_name: 'PT Anker Technology',
      receipt_date: '2026-05-11',
      total_qty: 85,
      rfid_tagging_status: 'Menunggu Tagging',
      status: 'MENUNGGU_VERIFIKASI',
    },
  ],

  tags: [
    {
      id: 1,
      epc: 'E280-1160-2000-012A',
      type: 'STANDARD_LABEL',
      status: 'IN_STOCK',
      last_rssi: '-58 dBm',
      sku: 'SKU-012',
      product_name: 'Mouse Wireless Ergonomic',
      rack_name: 'Rak A1-01',
    },
    {
      id: 2,
      epc: 'E280-1160-2000-018B',
      type: 'ON_METAL',
      status: 'IN_STOCK',
      last_rssi: '-54 dBm',
      sku: 'SKU-018',
      product_name: 'Keyboard Mechanical RGB',
      rack_name: 'Rak B2-01',
    },
    {
      id: 3,
      epc: 'E280-1160-2000-024C',
      type: 'STANDARD_LABEL',
      status: 'IN_STOCK',
      last_rssi: '-62 dBm',
      sku: 'SKU-024',
      product_name: 'Kabel HDMI 2.0 4K Ultra',
      rack_name: 'Rak C3-02',
    },
    {
      id: 4,
      epc: 'E280-1160-2000-031D',
      type: 'ON_METAL',
      status: 'IN_STOCK',
      last_rssi: '-51 dBm',
      sku: 'SKU-031',
      product_name: 'USB Hub Type-C 7in1 Multi',
      rack_name: 'Rak A1-01',
    },
    {
      id: 5,
      epc: 'E280-1160-2000-042E',
      type: 'STANDARD_LABEL',
      status: 'AUTHORIZED_OUT',
      last_rssi: '-55 dBm',
      sku: 'SKU-042',
      product_name: 'Gaming Headset 7.1 Surround',
      rack_name: 'Rak B2-01',
    },
    {
      id: 6,
      epc: 'E280-1160-2000-055F',
      type: 'ON_METAL',
      status: 'AUTHORIZED_OUT',
      last_rssi: '-49 dBm',
      sku: 'SKU-055',
      product_name: 'SSD External 1TB NVMe Pro',
      rack_name: 'Rak A2-04',
    },
  ],

  stock_movements: [
    {
      id: 1,
      tx_code: 'TX-1001',
      movement_type: 'INBOUND_GRN',
      product_id: 1,
      sku: 'SKU-012',
      product_name: 'Mouse Wireless Ergonomic',
      from_location: 'Supplier PO-2026-8901',
      to_location: 'Rak A1-01',
      qty: 15,
      reference_doc: 'PO-2026-8901',
      operator_name: 'Sarah Jenkins',
      created_at: new Date().toISOString(),
    },
    {
      id: 2,
      tx_code: 'TX-1002',
      movement_type: 'INBOUND_GRN',
      product_id: 2,
      sku: 'SKU-018',
      product_name: 'Keyboard Mechanical RGB',
      from_location: 'Supplier PO-2026-8902',
      to_location: 'Rak B2-01',
      qty: 20,
      reference_doc: 'PO-2026-8902',
      operator_name: 'Sarah Jenkins',
      created_at: new Date().toISOString(),
    },
    {
      id: 3,
      tx_code: 'TX-1003',
      movement_type: 'INBOUND_GRN',
      product_id: 3,
      sku: 'SKU-024',
      product_name: 'Kabel HDMI 2.0 4K Ultra',
      from_location: 'Supplier PO-2026-8901',
      to_location: 'Rak C3-02',
      qty: 18,
      reference_doc: 'PO-2026-8901',
      operator_name: 'Sarah Jenkins',
      created_at: new Date().toISOString(),
    },
    {
      id: 4,
      tx_code: 'TX-1004',
      movement_type: 'PUTAWAY',
      product_id: 4,
      sku: 'SKU-031',
      product_name: 'USB Hub Type-C 7in1 Multi',
      from_location: 'Zona Transit D2',
      to_location: 'Rak A1-01',
      qty: 25,
      reference_doc: 'PO-2026-8901',
      operator_name: 'Sarah Jenkins',
      created_at: new Date().toISOString(),
    },
    {
      id: 5,
      tx_code: 'TX-1005',
      movement_type: 'PUTAWAY',
      product_id: 5,
      sku: 'SKU-042',
      product_name: 'Gaming Headset 7.1 Surround',
      from_location: 'Zona Transit D2',
      to_location: 'Rak B2-01',
      qty: 120,
      reference_doc: 'PO-2026-8902',
      operator_name: 'Sarah Jenkins',
      created_at: new Date().toISOString(),
    },
    { id: 6,tx_code: 'TX-1006',movement_type: 'PUTAWAY',product_id: 6,sku: 'SKU-055',product_name: 'SSD External 1TB NVMe Pro',from_location: 'Zona Transit D2',to_location: 'Rak A2-04',qty: 85,reference_doc: 'PO-2026-8901',operator_name: 'Sarah Jenkins',created_at: new Date().toISOString(),},
  ],

  stocktake_sessions: [] as Array<Record<string, unknown>>,
};

/**
 * Menghitung stok fallback berdasarkan seluruh mutasi.
 * qty_change digunakan untuk format ledger baru; qty tetap didukung
 * agar data fallback lama tidak rusak.
 * Tidak melakukan UPDATE ke products.current_stock.
 */
export function getCalculatedLedgerStock() {
  return memoryStore.products.map((p) => {
    const current_stock = memoryStore.stock_movements
      .filter((m) => m.product_id === p.id)
      .reduce((acc, m) => acc + Number(m.qty ?? 0), 0);

    return {
      product_id: p.id,
      sku: p.sku,
      product_name: p.name,
      category: p.category,
      min_stock_alert: p.min_stock_alert,
      current_stock,
      total_transactions: memoryStore.stock_movements.filter(
        (m) => m.product_id === p.id
      ).length,
      stock_status:
        current_stock <= p.min_stock_alert ? 'STOK_RENDAH' : 'AMAN',
    };
  });
}

/**
 * Memeriksa koneksi PostgreSQL.
 * Jika koneksi gagal, aplikasi tetap dapat menggunakan
 * In-Memory Ledger Store sebagai fallback.
 */
let reconnectTimer: ReturnType<typeof setInterval> | null = null;

function scheduleDatabaseReconnect() {
  if (reconnectTimer || isolatedDevelopment) return;
  reconnectTimer = setInterval(async () => {
    try {
      const res = await db.query('SELECT NOW() AS server_time');
      isPostgresConnected = true;
      if (reconnectTimer) {
        clearInterval(reconnectTimer);
        reconnectTimer = null;
      }
      console.log(
        `[PostgreSQL] Reconnect berhasil! Terhubung ke database pada: ${res.rows[0].server_time}`
      );
    } catch {
      // Masih offline, coba lagi di interval berikutnya
    }
  }, 15000);
  reconnectTimer.unref?.();
}

export async function checkDatabaseConnection(): Promise<boolean> {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (localIdentity) await localDatabase.verifyConnection(db, localIdentity);
      const res = await db.query('SELECT NOW() AS server_time');

      isPostgresConnected = true;
      if (reconnectTimer) {
        clearInterval(reconnectTimer);
        reconnectTimer = null;
      }

      console.log(
        `[PostgreSQL] Terhubung ke database pada: ${res.rows[0].server_time}`
      );

      return true;
    } catch (error) {
      if (attempt < maxAttempts && !isolatedDevelopment) {
        const delayMs = 1500 + (attempt - 1) * 1000;
        console.warn(`[PostgreSQL] Percobaan koneksi #${attempt} timeout/gagal, mencoba ulang dalam ${(delayMs / 1000).toFixed(1)}s...`);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      isPostgresConnected = false;
      if (isolatedDevelopment) throw new Error('Backend Development menolak database yang tidak terverifikasi.', { cause: error });

      const dbError = error as Error & {
        code?: string;
        address?: string;
        port?: number | string;
      };

      console.error('[PostgreSQL] Gagal terhubung:', {
        message: dbError.message,
        code: dbError.code,
        address: dbError.address,
        port: dbError.port,
      });

      console.log(
        `[Database] PostgreSQL (${
          process.env.DATABASE_URL?.includes('supabase')
            ? 'Supabase Cloud'
            : 'Local/Docker'
        }) belum terhubung. Menggunakan In-Memory Ledger Store sebagai fallback (auto-reconnect aktif tiap 15s).`
      );

      scheduleDatabaseReconnect();
      return false;
    }
  }
  return false;
}
