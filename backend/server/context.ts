import type { IncomingMessage } from 'node:http';
import type { Limiter } from './limits.ts';
import type { Business, Store, User } from './store.ts';
import { HttpError } from './validate.ts';

export interface Context {
  store: Store;
  limiter: Limiter;
  now: () => Date;
  readBody: (request: IncomingMessage, maxBytes?: number) => Promise<Record<string, unknown>>;
  requireUser: (request: IncomingMessage) => Promise<{ user: User }>;
  requireBusiness: (request: IncomingMessage) => Promise<Business>;
  adminPhones: string[];
  messageKey?: Buffer;
}

export async function requireAdmin({ requireUser, adminPhones }: Context, request: IncomingMessage) {
  const { user } = await requireUser(request);
  if (!adminPhones.includes(user.phone)) throw new HttpError(403, 'No tenés permiso para hacer esto.');
  return user;
}

export const query = (request: IncomingMessage) => new URL(request.url!, 'http://localhost').searchParams;
