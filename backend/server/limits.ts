// Límites en memoria: alcanzan para una sola instancia y se reinician con el servidor.
export const LIMITS = {
  smsPerPhone: { max: 5, ms: 3_600_000 },
  smsPerIp: { max: 10, ms: 3_600_000 },
  loginFailuresPerIp: { max: 30, ms: 15 * 60_000 },
  loginFailuresPerPhone: { max: 5, ms: 15 * 60_000 },
  requestsPerUser: { max: 300, ms: 60_000 },
  messagesPerUser: { max: 60, ms: 60_000 },
  photosPerUser: { max: 100, ms: 86_400_000 },
  contactSyncPerUser: { max: 10, ms: 3_600_000 },
} as const;

export function createLimiter(now: () => Date) {
  const windows = new Map<string, { count: number; until: number }>();
  let nextCleanup = 0;
  const current = (key: string) => {
    const window = windows.get(key);
    return window && now().getTime() < window.until ? window : null;
  };
  const full = (name: keyof typeof LIMITS, key: string) => (current(`${name}:${key}`)?.count ?? 0) >= LIMITS[name].max;
  function add(name: keyof typeof LIMITS, key: string) {
    const time = now().getTime();
    // Se descartan las ventanas vencidas para que la memoria no crezca sin fin.
    if (time >= nextCleanup) {
      for (const [k, w] of windows) if (w.until <= time) windows.delete(k);
      nextCleanup = time + 60_000;
    }
    const window = current(`${name}:${key}`);
    if (window) window.count++;
    else windows.set(`${name}:${key}`, { count: 1, until: time + LIMITS[name].ms });
  }
  return {
    full,
    add,
    /** Cuenta el uso en el mismo paso, así los pedidos simultáneos no lo esquivan. False: sin cupo. */
    take(name: keyof typeof LIMITS, key: string) {
      if (full(name, key)) return false;
      add(name, key);
      return true;
    },
    refund(name: keyof typeof LIMITS, key: string) {
      const window = current(`${name}:${key}`);
      if (window) window.count--;
    },
    clear: (name: keyof typeof LIMITS, key: string) => void windows.delete(`${name}:${key}`),
  };
}
export type Limiter = ReturnType<typeof createLimiter>;
