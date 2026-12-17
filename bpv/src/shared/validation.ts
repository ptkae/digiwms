export const EPC_HEX_24_REGEX = /^[0-9A-F]{24}$/;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeEpc(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
}

export function isValidEpc(raw: unknown): boolean {
  return EPC_HEX_24_REGEX.test(normalizeEpc(raw));
}

export function isValidUuid(raw: unknown): boolean {
  return UUID_REGEX.test(String(raw || '').trim());
}
