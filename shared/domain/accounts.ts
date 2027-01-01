export interface PersonAccount { type: 'person'; phone: string; email: string }
export interface BusinessData { businessName: string; category: string; address: string; city: string; slug: string }
export type BusinessAccount = Omit<PersonAccount, 'type'> & BusinessData & { type: 'business' };
export type Account = PersonAccount | BusinessAccount;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/**
 * Exige formato internacional (+54...). Los números argentinos quedan siempre como +549 y 10 dígitos,
 * para que `+54 11...` y `+54 9 11...` sean la misma cuenta.
 */
export function normalizePhone(phone: string): string {
  const clean = phone.replace(/[\s()\-.]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(clean)) throw new Error('Ingresá el número con código de país, por ejemplo +54.');
  if (!clean.startsWith('+54')) return clean;
  const national = clean.slice(3).replace(/^9/, '').replace(/^0/, '');
  if (!/^[1-8]\d{9}$/.test(national)) throw new Error('Revisá el número: después del +54 9 van 10 dígitos (área sin 0 y número sin 15).');
  return `+549${national}`;
}

/** La base de datos además necesita índices únicos en teléfono, mail y slug. */
export function assertUnique(candidate: { phone: string; email: string }, existing: { phone: string; email: string }[]) {
  if (existing.some((a) => normalizePhone(a.phone) === normalizePhone(candidate.phone))) throw new Error('Ese número ya está registrado.');
  if (existing.some((a) => normalizeEmail(a.email) === normalizeEmail(candidate.email))) throw new Error('Ese mail ya está registrado.');
}

/** Persona a comercio. No existe el camino inverso. */
export function upgradeToBusiness(account: Account, data: BusinessData): BusinessAccount {
  if (account.type === 'business') throw new Error('Tu cuenta ya es de comercio.');
  if (Object.values(data).some((value) => !value.trim())) throw new Error('Completá todos los datos del comercio.');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(data.slug)) throw new Error('El enlace solo admite minúsculas, números y guiones.');
  return { ...account, ...data, type: 'business' };
}

/** De la agenda, solo quienes tienen cuenta. Los bloqueos valen en ambos sentidos. */
export function matchContacts(
  agendaPhones: string[], users: { id: string; phone: string }[], blockedIds: Set<string>,
): string[] {
  const agenda = new Set<string>();
  for (const phone of agendaPhones) {
    try { agenda.add(normalizePhone(phone)); } catch { /* número sin formato internacional */ }
  }
  return users.filter((u) => agenda.has(u.phone) && !blockedIds.has(u.id)).map((u) => u.id);
}

/** Los comercios aparecen en el mapa solo cuando se busca un producto o servicio. */
export const shouldSearchMap = (query: string) => query.trim().length > 0;
