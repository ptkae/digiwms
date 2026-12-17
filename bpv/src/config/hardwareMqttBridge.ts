import type { MqttClient } from 'mqtt';
import { db, isPostgresConnected, memoryStore } from './db';
import { publishRealtimeEvent } from './mqtt';
import { EPC_HEX_24_REGEX, normalizeEpc } from '../shared';

export type HardwareSource = 'encoder' | 'pos' | 'picking' | 'gate';

export interface HardwareRfidInput {
  source: HardwareSource;
  epc: string;
  rssi?: number;
  antenna_id?: string;
  device_id?: string;
}

export const normalizeHardwareEpc = normalizeEpc;

async function handleHardwareGateRead(input: HardwareRfidInput) {
  const epc = normalizeHardwareEpc(input.epc);
  const rssi = typeof input.rssi === 'number' ? input.rssi : -45;
  const antennaId = input.antenna_id || 'GATE-ANT-01';

  // Filter pantulan rak dekat pintu (Cross-read RSSI lemah)
  if (rssi < -72) {
    return {
      status: 'CROSS_READ_FILTERED',
      epc,
      rssi,
      message: `Sinyal lemah (${rssi} dBm) diabaikan sebagai cross-read rak dekat pintu.`,
    };
  }

  let tagStatus: string | null = null;
  let tagId: string | number | null = null;
  let isBox = false;
  let boxId: string | number | null = null;

  if (isPostgresConnected) {
    const tagRes = await db.query('SELECT id, status FROM tags WHERE epc = $1 LIMIT 1', [epc]);
    if (tagRes.rows[0]) {
      tagId = tagRes.rows[0].id;
      tagStatus = String(tagRes.rows[0].status || '').toUpperCase();
    } else {
      const boxRes = await db.query('SELECT id, status FROM boxes WHERE master_epc = $1 LIMIT 1', [epc]);
      if (boxRes.rows[0]) {
        isBox = true;
        boxId = boxRes.rows[0].id;
        tagStatus = String(boxRes.rows[0].status || '').toUpperCase();
      }
    }
  } else {
    const t = memoryStore.tags.find((x) => x.epc === epc);
    if (t) {
      tagId = t.id;
      tagStatus = String(t.status || '').toUpperCase();
    }
  }

  const authorized =
    (!isBox && tagStatus === 'AUTHORIZED_OUT') ||
    (isBox && tagStatus === 'SHIPPED');

  if (authorized) {
    if (isPostgresConnected) {
      if (!isBox && tagId) {
        await db.query("UPDATE tags SET status = 'EXITED', updated_at = NOW() WHERE id = $1", [tagId]);
      }
      await db.query(
        `INSERT INTO gate_events (tag_id, epc, event_type, antenna_id, rssi, notes)
         VALUES ($1, $2, 'ALLOWED', $3, $4, $5)`,
        [tagId, epc, antennaId, rssi, `Hardware Gate Exit (${input.device_id || 'PORTAL-01'})`]
      );
    } else if (!isBox && tagId) {
      const t = memoryStore.tags.find((x) => x.id === tagId);
      if (t) t.status = 'EXITED';
      memoryStore.gate_events.unshift({
        id: memoryStore.gate_events.length + 1,
        epc,
        event_type: 'ALLOWED',
        antenna_id: antennaId,
        rssi,
        created_at: new Date().toISOString(),
      });
    }

    publishRealtimeEvent('wms/gate/exit', {
      epc,
      box_id: boxId,
      status: 'EXITED',
      antenna_id: antennaId,
      rssi,
      source: 'hardware',
    });

    return {
      status: 'ALLOWED_EXIT',
      epc,
      rssi,
      message: `Barang sah (${epc}) melewati gerbang keluar.`,
    };
  }

  // Barang tidak memiliki otorisasi keluar (IN_STOCK / RESERVED / ENCODED / IN_RACK / Unknown)
  if (isPostgresConnected) {
    await db.query(
      `INSERT INTO alarms (epc, severity, message, status)
       VALUES ($1, 'CRITICAL', $2, 'OPEN')`,
      [
        epc,
        `ALARM GERBANG HARDWARE: EPC ${epc} (${tagStatus || 'TIDAK TERDAFTAR'}) terdeteksi di ${antennaId} tanpa otorisasi keluar!`,
      ]
    );
    await db.query(
      `INSERT INTO gate_events (tag_id, epc, event_type, antenna_id, rssi, notes)
       VALUES ($1, $2, 'ALARM_TRIGGERED', $3, $4, $5)`,
      [tagId, epc, antennaId, rssi, `Breach terdeteksi oleh ${input.device_id || 'PORTAL-01'}`]
    );
  } else {
    memoryStore.alarms.unshift({
      id: memoryStore.alarms.length + 1,
      epc,
      severity: 'CRITICAL',
      message: `ALARM GERBANG HARDWARE: EPC ${epc} (${tagStatus || 'UNKNOWN'}) tanpa otorisasi keluar!`,
      status: 'OPEN',
      created_at: new Date().toISOString(),
    });
  }

  publishRealtimeEvent('wms/gate/alarm', {
    epc,
    severity: 'CRITICAL',
    status: 'BREACH_ALARM',
    tag_status: tagStatus || 'UNKNOWN',
    antenna_id: antennaId,
    rssi,
    source: 'hardware',
  });

  return {
    status: 'BREACH_ALARM',
    epc,
    tag_status: tagStatus || 'UNKNOWN',
    rssi,
    message: `Alarm CRITICAL dipicu untuk EPC ${epc}.`,
  };
}

export async function processHardwareRfidEvent(input: HardwareRfidInput) {
  const epc = normalizeHardwareEpc(input.epc);
  if (!EPC_HEX_24_REGEX.test(epc)) {
    return { status: 'INVALID_EPC', epc, message: 'Format EPC harus 24 digit Hexadecimal.' };
  }

  const basePayload = {
    epc,
    rssi: typeof input.rssi === 'number' ? input.rssi : -42,
    antenna_id: input.antenna_id || 'ANT-01',
    device_id: input.device_id || 'HARDWARE-READER',
    source: 'hardware',
  };

  if (input.source === 'encoder') {
    publishRealtimeEvent('wms/encoder/live-read', basePayload);
    return { status: 'PUBLISHED', topic: 'wms/encoder/live-read', epc };
  }

  if (input.source === 'pos') {
    publishRealtimeEvent('wms/pos/live-scan', basePayload);
    return { status: 'PUBLISHED', topic: 'wms/pos/live-scan', epc };
  }

  if (input.source === 'picking') {
    publishRealtimeEvent('wms/picking/live-scan', basePayload);
    return { status: 'PUBLISHED', topic: 'wms/picking/live-scan', epc };
  }

  return handleHardwareGateRead({ ...input, epc });
}

export function registerHardwareMqttBridge(client: MqttClient) {
  client.on('message', async (topic, payloadBuffer) => {
    try {
      const raw = payloadBuffer.toString().trim();
      const parsed = raw.startsWith('{') ? JSON.parse(raw) : { epc: raw };
      const epcList: string[] = Array.isArray(parsed.epcs)
        ? parsed.epcs
        : parsed.epc
        ? [String(parsed.epc)]
        : [];

      if (epcList.length === 0) return;

      let source: HardwareSource | null = null;
      if (topic.startsWith('wms/gate/') && topic.endsWith('/read')) source = 'gate';
      else if (topic === 'wms/pos/reader/scan') source = 'pos';
      else if (topic === 'wms/encoder/read') source = 'encoder';
      else if (topic === 'wms/picking/reader/scan') source = 'picking';

      if (!source) return;

      for (const epc of epcList) {
        await processHardwareRfidEvent({
          source,
          epc,
          rssi: typeof parsed.rssi === 'number' ? parsed.rssi : undefined,
          antenna_id: parsed.antenna_id ? String(parsed.antenna_id) : undefined,
          device_id: parsed.device_id ? String(parsed.device_id) : undefined,
        });
      }
    } catch (err: any) {
      console.error('[Hardware MQTT Bridge Error]:', err?.message || err);
    }
  });
}
