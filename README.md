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
