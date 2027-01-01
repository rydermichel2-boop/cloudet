# tousapp

Reglas de planes, destacados, cupones, pedidos, turnos, reseñas, cuentas, contactos y código SMS.

Probar (Node 22.6 o superior): `npm test`

El servidor cubre lo que figura abajo. Hay pantallas web (React y Vite); todavía no hay app móvil.

## Decisiones tomadas al programar
- Pedidos y turnos suman el estado `cancelled`. Reprogramar no cambia el estado.
- Los cupones redondean al peso entero.
- Pasada la gracia sin pago, la cuenta pasa a Gratis.
- El mes de reservas se calcula con hora de Argentina.
- La baja a Gratis devuelve qué sobra, pero no borra nada.
- Los contactos guardados sin código de país (+54) todavía no se reconocen.
- `+54 11...`, `+54 9 11...` y `+54 011...` son el mismo número. Los argentinos se guardan como `+549` y 10 dígitos.
- Un cliente puede tener hasta 5 turnos por venir en cada comercio, para que una sola persona no llene la agenda.
- Un turno cuyo horario ya pasó no se puede mover ni cancelar, así no se recupera cupo del mes.
- En la búsqueda, un mismo comercio ocupa como mucho 10 resultados.

## Falta
App móvil, Getnet, avisos push, chat en tiempo real (Socket.IO),
tipos compartidos con Zod y Redis. Para instalarla en un VPS: [DESPLIEGUE.md](DESPLIEGUE.md).

## Etapa 1: base, API y registro

### Probar (Node 22.6 o más)

```bash
npm install
npm run prisma:generate
npm test
export AUTH_SECRET=$(openssl rand -hex 32) MESSAGE_ENCRYPTION_KEY=$(openssl rand -hex 32)
SMS_MODE=console npm run dev   # API en el puerto 3000
npm run web                    # en otra terminal: http://localhost:5173
```

Para ver el panel de administración en la web, definí `ADMIN_PHONES` (con +54) antes de `npm run dev` y entrá con ese número.

Sin `DATABASE_URL` los datos se guardan en memoria. El código SMS se muestra en la consola.

### Con PostgreSQL

```bash
npm install
npm run prisma:generate
export DATABASE_URL=postgresql://usuario:clave@localhost:5432/tousapp
npm run db:migrate
npm run dev   # con las mismas variables de arriba

# Los tests contra PostgreSQL VACÍAN la base indicada: usá una aparte.
TEST_DATABASE_URL=postgresql://usuario:clave@localhost:5432/tousapp_test npm run test:db
```

Prisma usa el adaptador `pg` (`engineType = "client"`), sin motor de consultas binario.

### Probar en el VPS con Docker

El paso a paso para Contabo, con los guiones que preparan el servidor, está en [DESPLIEGUE.md](DESPLIEGUE.md).

Es un entorno de prueba: por defecto el SMS es simulado (los códigos se ven en los registros) y la web solo escucha en el propio servidor. No la abras a internet así.

```bash
cp .env.example .env   # completá POSTGRES_PASSWORD, AUTH_SECRET, MESSAGE_ENCRYPTION_KEY y ADMIN_PHONES
docker compose up -d --build
docker compose logs -f api                        # códigos SMS
ssh -L 8080:localhost:8080 usuario@tu-servidor    # desde tu compu; después abrí http://localhost:8080
```

Los datos quedan en el volumen `db-data`. `docker compose down -v` los borra (las copias de `backups/` quedan).

### Copias de seguridad

El servicio `backup` copia la base al arrancar y después una vez por día en `backups/`. Guarda 14 días (se cambia con `BACKUP_KEEP_DAYS`).

```bash
ls -l backups/                  # ver las copias
docker compose logs backup      # ver si alguna falló
sudo sh deploy/restore.sh backups/tousapp-AAAAMMDD-HHMMSS.dump
```

Restaurar no borra la base actual: la deja como `tousapp_anterior_FECHA`. Cuando ya no la necesites: `docker compose exec db dropdb -U tousapp tousapp_anterior_FECHA`.

Dos cosas que esto no cubre:

- Las copias quedan en el mismo servidor. Si se pierde el disco, se pierden: bajalas seguido a otra máquina. Son de `root` y tienen datos personales.
- El archivo `.env` no entra en la copia. Guardalo aparte: sin `MESSAGE_ENCRYPTION_KEY` los mensajes guardados no se pueden leer.

### Publicar con dominio y HTTPS

Antes hay que configurar los SMS reales (abajo): con SMS simulado la API no arranca en este modo.

1. En tu proveedor de DNS, apuntá el dominio a la IP del VPS (registro A).
2. Abrí los puertos 80 y 443 del servidor.
3. En `.env`: `SITE_ADDRESS=tu-dominio.com` y `COMPOSE_FILE=compose.yaml:compose.prod.yaml`.
4. `docker compose up -d --build`

Caddy pide y renueva el certificado solo.

### SMS reales con Twilio

1. Creá la cuenta y pasala a paga. La de prueba solo manda [textos armados por Twilio](https://www.twilio.com/docs/usage/trials), no el código de tousapp.
2. Comprá un número que pueda mandar SMS a Argentina, o armá un Messaging Service. Quien recibe [no ve tu número](https://www.twilio.com/en-us/guidelines/ar/sms): llega desde un número corto al azar. Uno propio lleva de 6 a 15 semanas de trámite.
3. Contra el fraude por SMS (gente que pide códigos para generarte gasto): en la consola, en los permisos geográficos de mensajería dejá solo Argentina; evaluá activar [SMS Pumping Protection](https://www.twilio.com/docs/messaging/features/sms-pumping-protection-programmable-messaging) (fuera de EE. UU. y Canadá puede tener costo) y dejá apagada la recarga automática, para que el gasto quede acotado al saldo. Si el saldo se termina, nadie puede registrarse ni recuperar su contraseña.
4. En `.env` del servidor (las claves no van en el repositorio ni en un chat):

   ```
   SMS_MODE=twilio
   TWILIO_ACCOUNT_SID=AC...
   TWILIO_API_KEY_SID=SK...
   TWILIO_API_KEY_SECRET=...
   TWILIO_FROM=+1...
   ```

5. Mandate un mensaje de prueba y después reiniciá:

   ```bash
   docker compose run --rm --no-deps --build api node --experimental-strip-types backend/sms-test.ts +54911XXXXXXXX
   docker compose up -d --build
   ```

Sin Docker, con las mismas variables: `npm run sms:test -- +54911XXXXXXXX`.

Por defecto solo se mandan códigos a números +54 (`SMS_COUNTRY_CODES=+54,+598` para sumar países). El [precio de lista](https://www.twilio.com/en-us/sms/pricing/ar) en enero de 2027 es de USD 0,1034 por mensaje, más posibles cargos del operador, y el número desde USD 1,15 por mes.

### Rutas

| Método y ruta | Datos | Sesión |
|---|---|---|
| GET /api/health | falla si la base no responde | No |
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
| GET /api/search?q=&city=&lat=&lng= | `lat` y `lng` opcionales, juntos | Sí |
| PUT /api/me/location | latitude, longitude (los dos `null` para quitar) | Comercio |
| PUT /api/me/branches/:id | latitude, longitude (ídem) | Comercio |
| POST /api/orders | items: [{itemId, quantity}] | Sí |
| GET /api/orders · GET /api/me/orders | compras propias · pedidos recibidos | Sí · Comercio |
| POST /api/orders/:id/status | status (`in_process`, `delivered`, `cancelled`) | Comprador o comercio |
| POST /api/bookings | itemId, startsAt (ISO con zona horaria), staffId opcional | Sí |
| GET /api/staff?itemId= | | Sí |
| GET y POST /api/me/staff | name | Comercio Premium |
| DELETE /api/me/staff/:id | | Comercio |
| GET /api/businesses/:slug | | Sí |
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

- El mapa se probó con imágenes de prueba: falta verlo con los mapas reales de OpenStreetMap.
- GitHub comprueba en cada cambio (`.github/workflows/verificar.yml`) las pruebas en PostgreSQL 16, las migraciones, el despliegue con Docker y la preparación de un Ubuntu sin Docker. Falta verlo en un VPS real, con dominio propio.
- La validación es propia; falta pasarla a Zod con tipos compartidos.
- El envío por Twilio se probó con un Twilio simulado: falta probarlo con una cuenta real.
- Límites en memoria (se reinician con la API): 5 códigos por hora por número y 10 por IP; 5 ingresos fallidos cada 15 minutos por número y 30 por IP; por cuenta, 300 pedidos y 60 mensajes por minuto, 100 fotos por día y 10 sincronizaciones de agenda por hora. Detrás de un proxy inverso hay que definir `TRUST_PROXY=1`.
- Tipos: `npm run typecheck`.
- `npm run web:build` genera `web/dist`. La API no sirve esos archivos: en el VPS hace falta un proxy inverso (Caddy o Nginx) que los sirva y mande `/api` al backend.

### Catálogo

- Productos y servicios se cuentan por separado. El límite de 30 del plan Gratis es para productos; los servicios no tienen tope de cantidad: en Gratis se limitan por los 15 turnos por mes (se aplicará al programar los turnos).
- La búsqueda ignora mayúsculas y tildes, devuelve hasta 50 resultados con los destacados primero y, si el comprador comparte su ubicación, después los más cercanos.
- Los productos todavía no tienen fotos.

### Mapa y cercanía

- Cada comercio marca su local en **Mi comercio → Ubicación**, tocando el mapa o usando su ubicación si está ahí. No se convierten direcciones en coordenadas.
- El mapa aparece en la búsqueda, cuando hay resultados. Las sucursales se ven solo con Premium vigente.
- "Ordenar por cercanía" manda la ubicación del comprador redondeada a unos 100 m; no se guarda ni queda en registros. El navegador la entrega solo con HTTPS o en `localhost`.
- La distancia es en línea recta. Los comercios sin ubicación van al final. Se ordena entre las 500 coincidencias más nuevas.
- El filtro por ciudad mira la ciudad de la casa central: una sucursal de otra ciudad no aparece al filtrar por esa ciudad.
- En una base que ya existe hay que correr `npm run db:migrate` (migración `0009_locations`). Con Docker lo hace el servicio `migrate`.

**Antes de publicar: de dónde salen los mapas.** Hoy vienen de los servidores gratuitos de OpenStreetMap. Su [política de uso](https://operations.osmfoundation.org/policies/tiles/) no garantiza el servicio y advierte que a un servicio comercial le pueden cortar el acceso. Para publicar conviene un proveedor de mapas, pago o propio: se cambia en `web/src/map.tsx` (dirección y atribución) y en la `Content-Security-Policy` de `deploy/Caddyfile`. Quien provee los mapas ve la IP de cada usuario y la zona que está mirando.

### Pedidos y turnos

- Cada pedido es de un solo comercio; el precio lo calcula el servidor y queda copiado.
- El tope de turnos cuenta por mes del turno (hora de Argentina). Los cancelados no cuentan.
- Un comercio no admite dos turnos con la misma fecha y hora. En Premium atiende uno por empleado: el cliente puede elegirlo (`staffId`) o se asigna el primero libre. Todavía no hay duración por servicio ni horarios de atención.
- Los empleados son los vendedores: hasta 5, y el dueño de la app (`ADMIN_PHONES`) puede ampliar el tope de un comercio; queda en `AuditLog`. Todavía no tienen usuario propio.
- Nadie puede comprar ni reservar en su propio comercio. El comercio ve el teléfono de quien compra o reserva.
- Todavía no hay avisos push.

### Reseñas y favoritos

- Reseña quien tiene un pedido entregado o un turno terminado en ese comercio. Una por cliente, se puede editar o borrar.
- No se muestra quién la escribió. Los favoritos son comercios.

### Cupones, destacados y planes

| Método y ruta | Quién |
|---|---|
| GET, POST /api/me/coupons (percent, expiresAt, itemIds) · DELETE /api/me/coupons/:id | Comercio |
| `couponCode` opcional en POST /api/orders y /api/bookings | Comprador |
| GET, POST /api/me/featured (days, itemId, branchId) · DELETE /api/me/featured/:id | Comercio |
| PATCH /api/admin/featured/:id (status `active` o `rejected`) | Dueño de la app |
| GET /api/me/plan · POST /api/me/plan/downgrade (plan) · GET /api/me/products.csv | Comercio |
| PATCH /api/admin/plans/:slug (plan, paidUntil) | Dueño de la app |
| GET, POST /api/me/branches (name, address, city) · DELETE /api/me/branches/:id | Comercio Premium |
| GET /api/notifications · GET /api/bookings/:id/calendar.ics | Sesión |

- Sin Getnet, el dueño de la app confirma a mano los pagos de planes y destacados.
- Un cupón usado no se recupera aunque se cancele la compra.
- El servidor revisa cada hora los planes vencidos y las bajas. **La baja a Gratis borra productos y cancela turnos sobrantes.**
- Las sucursales tienen dirección y vendedores propios (`branchId` al crear el vendedor). Pedidos y catálogo son comunes a todas.

### Contactos y chat

| Método y ruta | Datos |
|---|---|
| POST /api/contacts/sync | phones (con código de país) |
| GET /api/contacts · PUT /api/contacts/:slug | agregar un comercio |
| PUT, DELETE /api/blocks/:userId | |
| POST /api/reports | userId, reason |
| GET /api/admin/reports · /api/admin/businesses · /api/admin/featured | dueño de la app |
| POST /api/messages | to, y text o image (base64) con mime; JPG, PNG o WebP hasta 2 MB |
| GET /api/messages?with=userId | últimos 100; las fotos vienen sin el contenido |
| GET /api/messages/:id/image | la foto, solo para quien la mandó o la recibió |
| GET /api/conversations | con quién hay mensajes |

- Los mensajes se cifran en el servidor con AES-256-GCM (`MESSAGE_ENCRYPTION_KEY`). No es cifrado de extremo a extremo.
- La agenda no se guarda. La sincronización permite saber qué números están registrados; se limita a 10 por hora.
- El chat se consulta pidiendo los mensajes; no hay entrega en tiempo real.
