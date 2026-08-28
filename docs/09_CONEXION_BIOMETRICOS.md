# Conectar y configurar biométricos (dominio + túnel)

> Cómo hacer que un equipo ZKTeco empuje sus marcas al receptor de V2, tanto en
> la misma red (LAN) como desde otra sucursal (por dominio con túnel
> Cloudflare). Incluye cómo verificar que las marcas llegan y el troubleshooting
> de las trampas ya conocidas.

---

## 0. Cómo funciona (leer una vez)

El biométrico **no responde, empuja**: es el cliente, nosotros el servidor. Cada
pocos segundos hace peticiones HTTP salientes a `/iclock/*` del receptor
(puerto **8000**). Por eso:

- No hace falta abrir puertos hacia el equipo; el equipo sale hacia nosotros.
- Solo hay que darle una **dirección alcanzable** (IP en LAN, o dominio si está
  en otra red) y ponerlo en **modo ADMS**.
- La primera vez que contacta, el equipo se **auto-registra** y aparece en la
  web en **Equipos**, en una sucursal "Sin asignar" (`SIN`). Ahí le pones su
  sucursal y, si aplica, su horario propio.

```
Biométrico ── HTTP saliente ──► receptor :8000 ──► Postgres
   (marca)      /iclock/cdata                        (marcacion)
```

---

## 1. Antes de tocar hardware: probar el receptor solo

Cero riesgo, confirma que el receptor funciona antes de configurar un equipo real.

```bash
# el receptor debe responder OK
curl "http://localhost:8000/iclock/getrequest?SN=PRUEBA"      # -> OK
curl http://localhost:8000/healthz                            # -> {"ok":true}

# simular un equipo completo (marcas, histórico, nombres)
pnpm fake-device -- --sn FAKE001 --server http://localhost:8000 --empleados 5 --marcar-ahora
```

Si en el **dashboard → Últimas marcaciones** aparecen las marcas de `FAKE001`,
el receptor está sano. Recién entonces conectá un equipo real.

---

## 2. Escenario A — Equipo en la MISMA red (LAN)

El caso más simple y el mejor para "revisar la conexión": el equipo y la PC que
corre V2 están en la misma red.

### 2.1 Datos que necesitás

- **IP de la PC** donde corre `docker compose up`. En esta PC es
  `192.168.0.16` (verificar con `ip addr` o `ipconfig`; usá la de la red local,
  no la de Docker `172.17.x` ni Tailscale `100.x`).
- **Puerto**: `8000` (ya mapeado a la LAN en `docker/compose.yml`).

### 2.2 Abrir el puerto 8000 en el firewall de la PC

```bash
# Linux (ufw)
sudo ufw allow 8000/tcp

# Windows (PowerShell como admin)
New-NetFirewallRule -DisplayName "Asistencia ADMS" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow
```

Verificá desde otra máquina de la red:
`curl "http://192.168.0.16:8000/iclock/getrequest?SN=PRUEBA"` → debe dar `OK`.

### 2.3 Configurar el equipo (pantalla táctil)

`Menú → Comunicación / Ajustes de Red → Conf. Srvr. de Nube` (Cloud Server / ADMS):

| Campo | Valor (LAN) |
|-------|-------------|
| Modo de Servidor | **ADMS** |
| Habilitar Nombre de Dominio | **OFF** |
| Dirección del Servidor | **192.168.0.16** (la IP de la PC) |
| Puerto del Servidor | **8000** |
| Habilitar Servidor Proxy | OFF |

> El menú **"Conexión a PC"** (puerto TCP 4370, SDK directo) **no se toca** — no
> se usa, viene deshabilitado de fábrica.

**Guardar y reiniciar el equipo.** Marcá una vez.

---

## 3. Escenario B — Equipo REMOTO (otra sucursal) por dominio + túnel

Cuando el equipo está en otra red y no comparte LAN con la PC/servidor. Se usa
un **túnel de Cloudflare**: el equipo llega a un dominio, Cloudflare lo enruta a
`cloudflared` que corre junto a V2, y este lo entrega a `localhost:8000`.

> **IMPORTANTE — no pises producción.** El dominio `dms.gemmatex.store` hoy
> apunta al NAS (V1) por su túnel `Asistencia-LLOJETA`. Para **probar V2 sin
> cortar V1**, usá un **subdominio y túnel aparte** (ej. `dms-dev.gemmatex.store`).
> Solo cuando decidas el corte definitivo se repunta `dms` a V2 (ver doc 07 § 4).

### 3.1 Crear el túnel de dev (una vez)

1. Cloudflare → **Zero Trust → Networks → Tunnels → Create a tunnel** → tipo
   **Cloudflared** → nombre `asistencia-dev`. Copiá su **token**.
2. Correr `cloudflared` junto a V2 (agregar al `docker/compose.yml`):
   ```yaml
   cloudflared-dev:
     image: cloudflare/cloudflared:latest
     restart: unless-stopped
     command: tunnel --no-autoupdate run --token <TOKEN_DEV>
     network_mode: host   # para alcanzar localhost:8000
   ```
   `docker compose up -d cloudflared-dev`. En el dashboard el túnel debe quedar
   **Healthy**.

### 3.2 DNS + ruta del túnel (ingress)

3. DNS de `gemmatex.store` en Cloudflare → **Add record**: `CNAME`, nombre
   `dms-dev`, destino `<tunnel-id>.cfargotunnel.com`, **Proxied (naranja)**.
4. Ingress (con `--token` el `config.yml` local se ignora; se configura por API
   o dashboard). Por API:
   ```bash
   curl -X PUT \
     "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/cfd_tunnel/<TUNNEL_ID>/configurations" \
     -H "Authorization: Bearer <API_TOKEN con permiso Cloudflare Tunnel:Edit>" \
     -H "Content-Type: application/json" \
     -d '{"config":{"ingress":[
            {"hostname":"dms-dev.gemmatex.store","service":"http://localhost:8000"},
            {"service":"http_status:404"}]}}'
   ```
   (Cuenta Gemmatex: Account ID `df4030489bd89bf278494fe1fb6b32f2`.)
5. Verificar: `curl https://dms-dev.gemmatex.store/iclock/getrequest?SN=PRUEBA`
   → `OK` con `Server: cloudflare`.

### 3.3 Configurar el equipo remoto

Mismo menú **Conf. Srvr. de Nube**:

| Campo | Valor (remoto) |
|-------|----------------|
| Modo de Servidor | **ADMS** |
| Habilitar Nombre de Dominio | **ON** |
| Dirección del Servidor | **dms-dev.gemmatex.store** |
| Puerto del Servidor | *(desaparece al activar dominio; usa 80, Cloudflare pone el HTTPS)* |
| Habilitar Servidor Proxy | OFF |

**Guardar y reiniciar.** Todos los equipos remotos pueden usar el **mismo
dominio** — se distinguen por su número de serie (SN).

---

## 4. Verificar que llegan las marcas (web de V2)

Conectar el equipo es **plug-and-play**: al primer contacto se auto-registra,
se detecta su protocolo (clásico o PUSH 3.x por el `pushver` del handshake /
registry) y se encola solo el **setup inicial**: importación del histórico
completo de marcas y, en 3.x, de **todos los registrados con su nombre**. No
hay que apretar nada.

1. **Dashboard → Últimas marcaciones** (se refresca cada 30 s): tras marcar,
   la marca aparece en <5 s.
2. **Equipos**: el equipo nuevo figura con estado **online**, su última señal y
   el conteo de marcas (el histórico entra solo en ~10-30 s tras el primer
   contacto). Al principio cae en la sucursal **SIN (Sin asignar)**.
3. **Asignarle sucursal** (y horario propio si aplica): en Equipos → botón
   **Editar** del equipo → elegir sucursal. Los empleados auto-creados desde
   ese equipo **se mudan con él** a la nueva sucursal (los PIN en conflicto se
   informan en la auditoría). Si esa sucursal tiene un horario distinto, se lo
   asignás ahí mismo (los empleados que marcan en ese equipo lo heredan).
4. **Histórico** (Equipos → botón **Histórico**) queda como re-importación
   manual: re-encola la consulta correcta para el firmware del equipo
   (idempotente, sin duplicados). En el modal del equipo ves los comandos
   pasar a `ack_ok`.

---

## 4b. Equipos validados en producción

Estado verificado el **2026-08-26**, con el flujo plug-and-play completo
(auto-registro → detección de protocolo → importación de histórico y
registrados → asignación de sucursal con mudanza de empleados):

| Equipo (SN) | Modelo / firmware | Protocolo | Validado |
|-------------|-------------------|-----------|----------|
| `SPK7250200016` (La Paz - Illampu) | — | **Push clásico** (ATTLOG/OPERLOG, `Stamp=9999`) | ✔ en producción desde el arranque de V2; 23k+ marcas |
| `UDP3245100078` (Almacén Central) | — | **Push clásico** | ✔ en producción; 3.5k+ marcas |
| `NYU7252200456` (Santa Cruz) | **SenseFace 2A**, `Ver 3.1.0S-20241113` | **PUSH 3.1.2** (`registry` + `querydata`, marcas por `rtlog`, histórico por `tablename=transaction`) | ✔ 2026-08-26: registro, marcas en tiempo real, histórico y nombres de registrados |
| `BWS5252200178` / `BWS5252200024` | **M2F PRO-UD** | **PUSH 2.4.1** (anuncia `pushver` pero usa tablas clásicas ATTLOG/OPERLOG; **rechaza la sintaxis 3.x con `Return=-1004`** — la detección va por versión mayor, no por presencia de pushver) | ✔ 2026-08-26: auto-registro y marcas en tiempo real; histórico por sintaxis clásica |

Algoritmos biométricos de la flota (de `OPTIONS`/registry): SenseFace 2A y
M2F PRO-UD comparten **ZKFinger v13** (huella, plantillas `Type=1
MajorVer=13`) y **cara de luz visible v40.1 / ZKFace 4.0** (`Type=9
MajorVer=40 MinorVer=1`) → sus plantillas son **compatibles entre sí**. Los
equipos empujan `BIODATA` espontáneamente al enrolar (hoy se descarta — no
guardamos biometría, ADR de privacidad).

Ambas generaciones conviven en el mismo receptor sin configuración por
equipo: la detección es automática. Un firmware desconocido no se pierde
en silencio — sus rutas/tablas quedan logueadas con preview
(`iclock_desconocido` / `push_ignorado`) para diagnosticarlo.

## 5. Troubleshooting (trampas ya conocidas)

| Síntoma | Causa probable | Solución |
|---------|----------------|----------|
| El equipo no aparece en Equipos | No llega al receptor | Desde la red del equipo: `curl http://<ip-o-dominio>:8000/iclock/getrequest?SN=X`. Si no da `OK`, revisá firewall (LAN) o el túnel (remoto). |
| `curl dms-dev...` da timeout / IP interna `fd10:` | El dominio no está bien en Cloudflare o el CNAME no es Proxied | El dominio debe estar como zona en Cloudflare y el registro `dms-dev` en **nube naranja**. |
| El túnel no toma la ruta del `config.yml` | Con `--token`, cloudflared ignora el archivo local | Configurar el ingress por API/dashboard (paso 3.2.4). |
| `cloudflared` no alcanza `localhost:8000` | Container aislado de la red del host | `network_mode: host` en el servicio cloudflared. |
| Llegan marcas pero con hora corrida (**+1h exacta** visto en M2F PRO-UD) | Los firmwares 2.x sincronizan su reloj con el header `Date` del servidor y lo pasan a local con el `TimeZone=` del handshake; si el servidor no lo manda usan la zona del equipo (los M2F vienen en GMT-3). Corregir el reloj a mano NO sirve: se re-sincroniza. | Resuelto: el receptor manda `TimeZone` según la zona de la sucursal. Además mide el desfase en cada marca (`clockOffsetS`) y Equipos muestra la etiqueta roja "Reloj ±X". Detalle en doc 14 § 10.1. |
| Dos personas con el mismo PIN se mezclan | Están en sucursales distintas pero el equipo no tiene su sucursal asignada | En Equipos, asigná cada equipo a su sucursal. En V2 el empleado es único por `(empresa, sucursal, pin)` — sin prefijos, a diferencia de V1. |
| Marcas duplicadas al reimportar | — | No pasa: hay `UNIQUE(dispositivo, pin, punch_time)`. Reimportar es idempotente. |
| Equipo **online pero con 0 marcas** y `ultimo_getrequest` vacío (visto con **SenseFace 2A**) | Firmware con protocolo **PUSH 3.x** (`pushver=3.1.2`): tras el handshake hace `POST /iclock/registry` y, si recibe 404, reintenta el registro para siempre — nunca llama a `/getrequest` ni empuja marcas | Resuelto en el receptor: responde `RegistryCode=` al registry y el intercambio `/iclock/push`. Estos equipos ademas empujan las marcas como **`table=rtlog`** (eventos `clave=valor` con TAB, uno por POST) en vez de ATTLOG — tambien ingerido; `rtstate` (puerta/sensor) se ignora. Se prueba con `pnpm fake-device -- --pushver3 --marcar-ahora`. Si otro firmware usa rutas o tablas nuevas, quedan logueadas como `iclock_desconocido` / `push_ignorado` con preview (nunca un 404 silencioso). |
| El boton **Historico** no trae nada en un equipo PUSH 3.x (`ack_error` con `Return=-629`) | El firmware 3.x rechaza la sintaxis vieja `DATA QUERY ATTLOG` / `USERINFO` | Resuelto: el boton detecta el firmware (por `PushVersion` en la info del registry) y encola `DATA QUERY tablename=user,...` + `tablename=transaction,...`. El equipo responde por `POST /iclock/querydata`: la tabla `user` **crea/renombra a todos los registrados** y `transaction` trae el historico (con `time_second` en la codificacion ZK de acceso: meses fijos de 31 dias). En estos comandos el `Return` del ACK es el **conteo** de registros (>=0 = OK). |

---

## 6. Resumen de decisión rápida

- **¿Equipo en la misma red que V2?** → Escenario A (IP:8000). Lo más rápido
  para revisar la conexión.
- **¿Equipo en otra sucursal / otra red?** → Escenario B (dominio + túnel).
  Para **probar sin cortar V1**, usá `dms-dev.gemmatex.store` con un túnel
  aparte; nunca toques `dms.gemmatex.store` hasta el corte definitivo.
- **¿Solo querés confirmar que el receptor funciona?** → `pnpm fake-device`
  (paso 1), sin hardware ni dominio.

Referencia del protocolo y la historia de estos equipos:
`../BIOMETRICO-V1/docs/PROTOCOLO_ADMS_ZK.md` y
`../BIOMETRICO-V1/docs/MULTI_SUCURSAL_Y_TUNEL.md`.
