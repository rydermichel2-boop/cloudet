// Límites en memoria: alcanzan para una sola instancia y se reinician con el servidor.
export const LIMITS = {
  smsPerPhone: { max: 5, ms: 3_600_000 },
  smsPerIp: { max: 10, ms: 3_600_000 },
  loginFailuresPerIp: { max: 30, ms: 15 * 60_000 },
  contactSyncPerUser: { max: 10, ms: 3_600_000 },
} as const;

export function createLimiter(now: () => Date) {
  const windows = new Map<string, { count: number; until: number }>();
  let nextCleanup = 0;
  const current = (key: string) => {
    const window = windows.get(key);
    return window && now().getTime() < window.until ? window : null;
  };
  return {
    full: (name: keyof typeof LIMITS, key: string) => (current(`${name}:${key}`)?.count ?? 0) >= LIMITS[name].max,
    add(name: keyof typeof LIMITS, key: string) {
      const time = now().getTime();
      // Se descartan las ventanas vencidas para que la memoria no crezca sin fin.
      if (time >= nextCleanup) {
        for (const [k, w] of windows) if (w.until <= time) windows.delete(k);
        nextCleanup = time + 60_000;
      }
      const window = current(`${name}:${key}`);
      if (window) window.count++;
      else windows.set(`${name}:${key}`, { count: 1, until: time + LIMITS[name].ms });
    },
  };
}
export type Limiter = ReturnType<typeof createLimiter>;
