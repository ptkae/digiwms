export function okResponse<T>(data: T, message?: string) {
  return {
    status: 'ok' as const,
    success: true as const,
    ...(message ? { message } : {}),
    data,
  };
}

export function errorResponse(message: string, extra?: Record<string, unknown>) {
  return {
    ...(extra || {}),
    status: 'error' as const,
    success: false as const,
    message,
  };
}
