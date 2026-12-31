import { PLANS } from './plans.ts';

/** Vendedores que atienden turnos en Premium: los del plan, o más si el dueño de la app lo amplía. */
export const staffLimit = (extended: number | null) => Math.max(PLANS.premium.maxSellersPerBranch, extended ?? 0);

/** `branchId` null: sucursal principal. */
export interface StaffMember { id: string; businessId: string; name: string; branchId?: string | null }
export type Slot = { staffId: string | null; staffName: string | null };

/**
 * Quién atiende un turno. `others` son los turnos sin cancelar a esa misma fecha y hora.
 * Sin empleados (planes Gratis y Starter) entra uno solo por horario.
 * Devuelve null si no hay lugar.
 */
export function assignStaff(
  team: { id: string; name: string }[], others: { staffId: string | null }[], requested: string | null,
): Slot | null {
  if (others.length >= Math.max(team.length, 1)) return null;
  if (team.length === 0) return { staffId: null, staffName: null };
  const busy = new Set(others.map((o) => o.staffId));
  const member = team.find((m) => !busy.has(m.id) && (requested === null || m.id === requested));
  return member ? { staffId: member.id, staffName: member.name } : null;
}
