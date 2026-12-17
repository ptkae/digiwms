import mqtt from 'mqtt';

const EMQX_WS_URL = import.meta.env.VITE_MQTT_WS_URL || 'ws://localhost:8083/mqtt';

export function createMqttSubscription(onEvent, onStatusChange, options = {}) {
  // Konek otomatis ke EMQX WS jika VITE_ENABLE_MQTT=true ATAU saat Mode Hardware Live aktif (forceEnable)
  const enableLiveWs = import.meta.env.VITE_ENABLE_MQTT === 'true' || Boolean(options.forceEnable);
  if (!enableLiveWs) {
    if (onStatusChange) onStatusChange(false);
    return { disconnect: () => {} };
  }

  const clientId = 'digiwms_web_' + Math.random().toString(16).substring(2, 8);
  let client = null;
  let disposed = false;

  // Tunda 120ms agar React StrictMode mount-unmount cepat tidak memutus WebSocket saat CONNECTING
  const timer = setTimeout(() => {
    if (disposed) return;
    client = mqtt.connect(EMQX_WS_URL, {
      clientId,
      clean: true,
      connectTimeout: 3000,
      reconnectPeriod: 0,
    });

    client.on('connect', () => {
      if (disposed) {
        client.end(true);
        return;
      }
      if (onStatusChange) onStatusChange(true);
      client.subscribe(['digiwms/#', 'wms/#'], { qos: 0 });
    });

    client.on('error', () => {
      if (!disposed && onStatusChange) onStatusChange(false);
      client?.end(true);
    });

    client.on('close', () => {
      if (!disposed && onStatusChange) onStatusChange(false);
    });

    client.on('message', (topic, payloadBuffer) => {
      if (disposed) return;
      try {
        const payload = JSON.parse(payloadBuffer.toString());
        if (onEvent) {
          onEvent({
            topic,
            payload,
            receivedAt: new Date().toLocaleTimeString('id-ID'),
          });
        }
      } catch {
        // Ignore malformed JSON
      }
    });
  }, 120);

  return {
    disconnect: () => {
      disposed = true;
      clearTimeout(timer);
      if (client) client.end(true);
    },
  };
}
