# Poner tousapp en un VPS de Contabo

Son dos etapas: primero la dejás andando **en modo de prueba** (la ves solo vos y los SMS son simulados) y después la **publicás** con tu dominio y SMS reales.

Necesitás un VPS con **Ubuntu 24.04** (con 4 GB de RAM alcanza para empezar). Para publicar, además, un dominio y una cuenta paga de Twilio.

Reemplazá `IP` por la dirección de tu servidor y `+54911XXXXXXXX` por tu número.

## 1. Entrar al servidor

Contabo te manda la IP y el usuario en el correo **"Your login data!"**. La contraseña es la que elegiste al comprar (se puede cambiar desde el panel). Desde tu compu:

```bash
ssh root@IP
```

## 2. Bajar el proyecto

En el servidor:

```bash
apt-get update && apt-get install -y git
git clone -b claude/postgres-y-web https://github.com/rydermichel2-boop/cloudet.git tousapp
cd tousapp
```

Si más adelante pasás todo a `main`, sacá `-b claude/postgres-y-web`. Hoy el repositorio es público; si lo hacés privado, el servidor va a necesitar una [clave de despliegue](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) de solo lectura.

## 3. Preparar el servidor (una sola vez)

```bash
sh deploy/setup-vps.sh +54911XXXXXXXX
```

Instala Docker, prende el firewall y las actualizaciones de seguridad, y crea el archivo `.env` con claves nuevas. El número que pasás es el que entra como **dueño de la app**.

**Guardá una copia de `.env` fuera del servidor.** Sin `MESSAGE_ENCRYPTION_KEY` los mensajes guardados no se pueden leer. Desde tu compu:

```bash
scp root@IP:tousapp/.env tousapp.env
```

## 4. Levantarla en modo de prueba

```bash
sh deploy/deploy.sh
```

La primera vez tarda unos minutos. Para verla, desde tu compu abrí un túnel y dejalo abierto:

```bash
ssh -L 8080:localhost:8080 root@IP
```

Entrá a <http://localhost:8080> y registrate. El código "por SMS" aparece en el servidor:

```bash
cd tousapp && docker compose logs -f api
```

## 5. Publicarla

1. En tu proveedor de DNS creá un registro **A** del dominio a la IP del servidor. **No crees un registro AAAA** (IPv6): con esta configuración, todos los que entren por IPv6 parecerían la misma persona y compartirían el límite de códigos.
2. Dejá lista la cuenta de Twilio: pasos en [README, "SMS reales con Twilio"](README.md#sms-reales-con-twilio).
3. En el servidor, `nano .env`: poné `SMS_MODE=twilio` y completá las líneas que empiezan con `#` (sacándoles el `#`):

   ```
   SITE_ADDRESS=tu-dominio.com
   COMPOSE_FILE=compose.yaml:compose.prod.yaml
   TWILIO_ACCOUNT_SID=AC...
   TWILIO_API_KEY_SID=SK...
   TWILIO_API_KEY_SECRET=...
   TWILIO_FROM=+1...
   ```

4. Mandate un mensaje de prueba y, si llega, publicá:

   ```bash
   docker compose run --rm --no-deps --build api node --experimental-strip-types backend/sms-test.ts +54911XXXXXXXX
   sh deploy/deploy.sh
   ```

Entrá a `https://tu-dominio.com`. El certificado se pide y se renueva solo.

Las cuentas que hayas creado probando siguen ahí. Para empezar de cero **antes de tener usuarios reales**: `docker compose down -v && sh deploy/deploy.sh` (borra toda la base).

## Cerrar el ingreso con contraseña (recomendado)

Los servidores reciben intentos de adivinar la contraseña todo el tiempo. Con una clave SSH se puede desactivar. En tu compu:

```bash
ssh-keygen -t ed25519
ssh-copy-id root@IP                 # Linux o Mac
```

En Windows (PowerShell), en lugar de `ssh-copy-id`:

```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@IP "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
```

**Antes de seguir, abrí otra ventana y comprobá que `ssh root@IP` entra sin pedir la contraseña del servidor.** Recién entonces, en el servidor:

```bash
echo 'PasswordAuthentication no' > /etc/ssh/sshd_config.d/00-tousapp.conf
systemctl restart ssh
```

Si te quedás afuera, podés entrar por el acceso VNC de Contabo.

El panel de Contabo también tiene un [firewall propio](https://contabo.com/blog/vps-security-checklist/). Si lo activás, permití TCP 22, 80 y 443, y UDP 443.

## Día a día

| Para | Comando (en `tousapp/`) |
|---|---|
| Actualizar a la última versión | `sh deploy/deploy.sh` |
| Ver si todo está prendido | `docker compose ps` |
| Ver errores | `docker compose logs --tail 100 api web` |
| Restaurar una copia | `sh deploy/restore.sh backups/ARCHIVO.dump` |

La base se copia sola una vez por día en `backups/`, **en el mismo servidor**. Bajalas seguido a otra máquina: `scp "root@IP:tousapp/backups/*.dump" .`

## Antes de abrirla al público

- **Mapas:** los servidores gratuitos de OpenStreetMap pueden cortar a un servicio comercial. Ver [README, "Mapa y cercanía"](README.md#mapa-y-cercanía).
- **Legales:** vas a guardar teléfonos, correos y mensajes. Conviene tener política de privacidad y términos, y revisar lo que pide la Ley 25.326 de datos personales.
- **Gasto en SMS:** dejá apagada la recarga automática de Twilio.
