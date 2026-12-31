# tousapp: reglas de negocio

Reglas de planes, destacados, cupones, pedidos, turnos, reseñas, cuentas, contactos y código SMS.

Probar (Node 22.6 o superior): `npm test`

Estas funciones **no** están conectadas a rutas, base de datos ni pantallas.

## Decisiones tomadas al programar
- Pedidos y turnos suman el estado `cancelled`. Reprogramar no cambia el estado.
- Los cupones redondean al peso entero.
- Pasada la gracia sin pago, la cuenta pasa a Gratis.
- El mes de reservas se calcula con hora de Argentina.
- La baja a Gratis devuelve qué sobra, pero no borra nada.
- Los contactos guardados sin código de país (+54) todavía no se reconocen.

## Falta
Rutas, esquema Prisma y migraciones, pantallas web y móvil, chat con fotos, bloqueo y reportes,
persistencia de cupones y destacados, Getnet, push, calendario, mapa y despliegue en el VPS.

## Etapa 1: base, API y registro

### Probar (Node 22.6 o más, sin instalar nada)

```bash
npm test
AUTH_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") SMS_MODE=console npm run dev
```

Sin `DATABASE_URL` los datos se guardan en memoria. El código SMS se muestra en la consola.

### Con PostgreSQL

```bash
npm install
npm run prisma:generate
export DATABASE_URL=postgresql://usuario:clave@localhost:5432/tousapp
npm run db:migrate
```

### Rutas

| Método y ruta | Datos | Sesión |
|---|---|---|
| GET /api/health | | No |
| POST /api/auth/sms | phone, purpose (`register` o `reset`) | No |
| POST /api/auth/register | phone, email, password, code | No |
| POST /api/auth/login | phone, password | No |
| POST /api/auth/reset | phone, password, code | No |
| POST /api/auth/logout | | Sí |
| GET /api/me | | Sí |
| POST /api/me/business | businessName, category, address, city, slug | Sí |

La sesión va en `Authorization: Bearer <token>` y dura hasta cerrar sesión o cambiar la contraseña.

### Pendiente o sin probar

- `backend/server/prisma-store.ts` nunca se ejecutó. La migración SQL sí se aplicó en PostgreSQL 16, pero está escrita a mano: comparala con `prisma migrate diff`.
- La validación es propia; falta pasarla a Zod con tipos compartidos.
- No hay proveedor de SMS: la API no arranca en producción.
- Falta límite de SMS y de intentos por IP. El bloqueo de ingreso se guarda en memoria.
- No se hizo la verificación de tipos del backend (falta `@types/node`).
