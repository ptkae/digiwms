export function isWebSerialSupported() {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export function extractHexEpcs(chunk) {
  const matches = String(chunk || '')
    .toUpperCase()
    .match(/[0-9A-F]{24}/g);
  return matches ? [...new Set(matches)] : [];
}

/**
 * Menghubungkan browser langsung ke USB-Serial UHF RFID Reader melalui WebSerial API.
 * Mendukung reader yang mengirim baris EPC 24-digit Hexadecimal (mis. 9600/115200 bps).
 */
export async function connectWebSerialReader({
  onEpc,
  onError,
  onDisconnect,
  baudRate = 115200,
}) {
  if (!isWebSerialSupported()) {
    throw new Error('Browser tidak mendukung WebSerial. Gunakan Chrome atau Edge versi terbaru.');
  }

  const port = await navigator.serial.requestPort();
  await port.open({ baudRate });

  let active = true;
  let buffer = '';
  const decoder = new TextDecoderStream();
  const readableClosed = port.readable.pipeTo(decoder.writable).catch(() => {});
  const reader = decoder.readable.getReader();

  (async () => {
    try {
      while (active) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += value;
          const lines = buffer.split(/[\r\n,;]+/);
          buffer = lines.pop() || '';
          for (const line of lines) {
            const epcs = extractHexEpcs(line);
            for (const epc of epcs) {
              onEpc?.(epc);
            }
          }
          // Jika reader mengirim 24 hex tanpa newline
          if (buffer.length >= 24) {
            const inlineEpcs = extractHexEpcs(buffer);
            if (inlineEpcs.length > 0) {
              for (const epc of inlineEpcs) onEpc?.(epc);
              buffer = '';
            }
          }
        }
      }
    } catch (err) {
      if (active) onError?.(err);
    } finally {
      reader.releaseLock();
      await readableClosed;
      if (active) onDisconnect?.();
    }
  })();

  return {
    disconnect: async () => {
      active = false;
      try {
        await reader.cancel();
      } catch {
        // ignore cancel error
      }
      try {
        await port.close();
      } catch {
        // ignore close error
      }
      onDisconnect?.();
    },
  };
}
