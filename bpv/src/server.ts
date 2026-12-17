import Fastify from 'fastify';
import cors from '@fastify/cors';
import dotenv from 'dotenv';
import path from 'path';
import { checkDatabaseConnection } from './config/db';
import { initMqttClient } from './config/mqtt';
import { registerActivityAuditHook } from './config/auditHook';
import { inboundRoutes } from './modules/inbound';
import { pickingRoutes } from './modules/picking';
import { inventoryRoutes, outboundRoutes } from './modules/inventory';
import { opnameRoutes, posRoutes } from './modules/pos-opname';
import { adminGateRoutes } from './modules/admin-gate';
import { assetsRoutes } from './modules/assets';

const isolatedDevelopment = process.env.DIGIWMS_LOCAL_DEV === '1';

if (!isolatedDevelopment) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

process.on('uncaughtException', (err) => {
  console.error('[Process Uncaught Exception]:', err.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Process Unhandled Rejection]:', reason);
});

const app = Fastify({ logger: false });
const PORT = isolatedDevelopment ? 5102 : Number(process.env.PORT) || 5000;

async function bootstrap() {
  // 1. Aktifkan CORS agar Frontend Web & Handheld App bisa mengakses API
  if (isolatedDevelopment) {
    const origin = process.env.DIGIWMS_DEV_FRONTEND_ORIGIN;

    if (
      !origin ||
      !/^http:\/\/localhost:[0-9]+$/.test(origin) ||
      !process.env.DIGIWMS_DEV_SERVICE_ID
    ) {
      throw new Error('Jalankan backend Development melalui npm run dev pada frontend.');
    }

    app.addHook('onRequest', async (request, reply) => {
      if (request.headers.origin && request.headers.origin !== origin) {
        return reply.code(403).send({
          success: false,
          message: 'Origin frontend Development tidak dikenal.',
        });
      }
    });

    await app.register(cors, { origin });

    app.get('/api/dev/ready', async (request, reply) => {
      if (request.headers['x-digiwms-dev-probe'] !== process.env.DIGIWMS_DEV_SERVICE_ID) {
        return reply.code(404).send();
      }

      return { ready: true };
    });
  } else {
    await app.register(cors, { origin: true });
  }

  // Root & Favicon handler agar tidak muncul 404 saat diakses langsung dari browser
  app.get('/', async () => ({
    status: 'OK',
    service: 'DIGI WMS Backend API Server',
    docs: '/api/health',
  }));

  app.get('/favicon.ico', async (_req, reply) => reply.code(204).send());

  // 2. Daftarkan Activity Audit Hook & seluruh modul domain DIGI WMS
  registerActivityAuditHook(app);
  await app.register(inboundRoutes);    // Master SKU, GRN & Tag RFID
  await app.register(pickingRoutes);    // Picking & Packing
  await app.register(inventoryRoutes);  // Rak, Putaway & Stock Ledger
  await app.register(opnameRoutes);     // Stock Opname Handheld
  await app.register(posRoutes);        // Kasir POS & Retur
  await app.register(adminGateRoutes);  // Dashboard, Auth/RBAC, Audit, Gate & Master Box
  await app.register(assetsRoutes);     // Manajemen Aset, Peminjaman, Maintenance & Penyusutan
  await app.register(outboundRoutes);   // Outbound & Mutasi Stok

  // 3. Cek Koneksi Database PostgreSQL & Inisialisasi Broker EMQX
  await checkDatabaseConnection();
  if (!isolatedDevelopment) initMqttClient();

  // 4. Jalankan HTTP Server
  await app.listen({
    port: PORT,
    host: isolatedDevelopment ? '127.0.0.1' : '0.0.0.0',
  });

  console.log('==============================================================');
  console.log(`🚀 DIGI WMS Backend API Aktif di: http://localhost:${PORT}`);
  console.log(`📡 Cek Status Sistem         : http://localhost:${PORT}/api/health`);
  console.log('==============================================================');
}

bootstrap().catch((err) => {
  console.error('Gagal menjalankan server DIGI WMS:', err);
  process.exit(1);
});
