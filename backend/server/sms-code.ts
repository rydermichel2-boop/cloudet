import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const SMS_CODE = { digits: 6, ttlMinutes: 10, maxAttempts: 5 } as const;

export interface Challenge { codeHash: string; expiresAt: Date; attempts: number; used: boolean }

const hash = (code: string, secret: string) => createHmac('sha256', secret).update(code).digest('hex');

/** `code` se manda por SMS; solo se guarda `challenge`. */
export function createChallenge(secret: string, now: Date) {
  const code = String(randomInt(0, 10 ** SMS_CODE.digits)).padStart(SMS_CODE.digits, '0');
  const challenge: Challenge = {
    codeHash: hash(code, secret), expiresAt: new Date(now.getTime() + SMS_CODE.ttlMinutes * 60_000),
    attempts: 0, used: false,
  };
  return { code, challenge };
}

/** Guardá el `challenge` devuelto en una operación atómica para que no se salteen intentos. */
export function verifyCode(challenge: Challenge, code: string, secret: string, now: Date) {
  if (challenge.used || now > challenge.expiresAt || challenge.attempts >= SMS_CODE.maxAttempts) {
    return { ok: false, challenge };
  }
  const ok = timingSafeEqual(Buffer.from(hash(code, secret)), Buffer.from(challenge.codeHash));
  return { ok, challenge: { ...challenge, attempts: challenge.attempts + 1, used: ok } };
}
