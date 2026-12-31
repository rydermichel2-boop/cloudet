# tousapp

Reglas de planes, destacados, cupones, pedidos, turnos, reseñas, cuentas, contactos y código SMS.

Probar (Node 22.6 o superior): `npm test`

Por ahora solo las cuentas, el código SMS, el catálogo, los pedidos y los turnos están conectados a la API (ver Etapa 1).

## Decisiones tomadas al programar
- Pedidos y turnos suman el estado `cancelled`. Reprogramar no cambia el estado.
- Los cupones redondean al peso entero.
- Pasada la gracia sin pago, la cuenta pasa a Gratis.
- El mes de reservas se calcula con hora de Argentina.
- La baja a Gratis devuelve qué sobra, pero no borra nada.
- Los contactos guardados sin código de país (+54) todavía no se reconocen.

## Falta
Pantallas web y móvil, chat con fotos, bloqueo y reportes,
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
| GET /api/me/items | | Comercio |
| POST /api/me/items | kind (`product` o `service`), name, description, priceArs | Comercio |
| PUT /api/me/items/:id | los mismos datos | Comercio |
| DELETE /api/me/items/:id | | Comercio |
| GET /api/search?q=&city= | | Sí |
| POST /api/orders | items: [{itemId, quantity}] | Sí |
| GET /api/orders · GET /api/me/orders | compras propias · pedidos recibidos | Sí · Comercio |
| POST /api/orders/:id/status | status (`in_process`, `delivered`, `cancelled`) | Comprador o comercio |
| POST /api/bookings | itemId, startsAt (ISO con zona horaria), staffId opcional | Sí |
| GET /api/staff?itemId= | | Sí |
| GET y POST /api/me/staff | name | Comercio Premium |
| DELETE /api/me/staff/:id | | Comercio |
| GET /api/businesses/:slug/reviews | | Sí |
| PUT y DELETE /api/businesses/:slug/review | rating (1 a 5), comment | Quien compró o se atendió |
| GET /api/favorites | | Sí |
| PUT y DELETE /api/favorites/:slug | | Sí |
| PATCH /api/admin/businesses/:slug | sellerLimit (5 a 1000) | Dueño de la app |
| GET /api/bookings · GET /api/me/bookings | turnos propios · turnos recibidos | Sí · Comercio |
| PUT /api/bookings/:id | startsAt | Comprador o comercio |
| POST /api/bookings/:id/status | status (`done`, `cancelled`) | Comprador o comercio |

La sesión va en `Authorization: Bearer <token>` y dura hasta cerrar sesión o cambiar la contraseña.

### Pendiente o sin probar

- `backend/server/prisma-store.ts` nunca se ejecutó. Las migraciones SQL sí se aplicaron en PostgreSQL 16, pero están escritas a mano: comparala con `prisma migrate diff`.
- La validación es propia; falta pasarla a Zod con tipos compartidos.
- No hay proveedor de SMS: la API no arranca en producción.
- Falta límite de SMS y de intentos por IP. El bloqueo de ingreso se guarda en memoria.
- No se hizo la verificación de tipos del backend (falta `@types/node`).

### Catálogo

- Productos y servicios se cuentan por separado. El límite de 30 del plan Gratis es para productos; los servicios no tienen tope de cantidad: en Gratis se limitan por los 15 turnos por mes (se aplicará al programar los turnos).
- La búsqueda ignora mayúsculas y tildes, devuelve hasta 50 resultados y todavía no ordena por cercanía.
- No hay fotos ni forma de cambiar de plan.

### Pedidos y turnos

- Cada pedido es de un solo comercio; el precio lo calcula el servidor y queda copiado.
- El tope de turnos cuenta por mes del turno (hora de Argentina). Los cancelados no cuentan.
- Un comercio no admite dos turnos con la misma fecha y hora. En Premium atiende uno por empleado: el cliente puede elegirlo (`staffId`) o se asigna el primero libre. Todavía no hay duración por servicio ni horarios de atención.
- Los empleados son los vendedores: hasta 5, y el dueño de la app (`ADMIN_PHONES`) puede ampliar el tope de un comercio; queda en `AuditLog`. Todavía no tienen usuario propio ni hay sucursales.
- Nadie puede comprar ni reservar en su propio comercio. El comercio ve el teléfono de quien compra o reserva.
- Todavía no hay avisos, cupones ni reseñas.

### Reseñas y favoritos

- Reseña quien tiene un pedido entregado o un turno terminado en ese comercio. Una por cliente, se puede editar o borrar.
- No se muestra quién la escribió. Los favoritos son comercios.
