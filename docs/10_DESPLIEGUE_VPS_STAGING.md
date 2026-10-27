# Plan: desplegar V2 en el VPS como staging con datos reales

> **Objetivo:** correr V2 en el VPS Hostinger **en paralelo a V1**, alcanzable
> por los biométricos vía un subdominio propio, con **datos reales** cargados,
> para seguir iterando y validar contra producción **sin cortar V1 ni tocar los
> servicios existentes del VPS**. NO es el corte final (eso es el doc 07).

Estado al escribir: V1 corriendo en el NAS (oficina) + `dms.gemmatex.store`
(túnel → Llojeta).

## 0. Hallazgos reales del VPS (revisado por SSH 2026-08-17)

- **SO:** Ubuntu 24.04.4 LTS · 2 CPU · 7.8 GB RAM (**6.9 GB libres**) · disco 96 GB
  (**86 GB libres**). Sobra para V2.
- **Docker: NO instalado** → hay que instalarlo (único paso que toca el host).
- **nginx 1.24** en 80/443 con **6 vhosts**: `api-cartera.gemmatex.com`,
  `crm-api.gemmatex.store`, `gemmatex.store` (+www), `mundial.gemmatex.com`,
  `promo.gemmatex.store`, `sso.gemmatex.com`.
- **Postgres 16** en `127.0.0.1:5432` (solo localhost) con bases del negocio:
  `CATALOGO_GEMMA`, `DBCrmComercial`, `promo-sellos`, `sso_gemmatex`, `cartera`.
- **Apps Node** (gestionadas por `pm2-root.service`) escuchando en puertos
  **1012, 2106, 2600, 3000 y 8080**. Viven en `/root/Gemmatex/`. Backups en
  `/root/backups/`.
- **Firewall ufw: inactivo** → cualquier puerto publicado en `0.0.0.0` quedaría
  **abierto a internet**.
- **cloudflared: no está en el host** (el túnel de V1/Llojeta corre en el NAS).

### Consecuencias para el diseño (correcciones al plan)

1. **El puerto 8080 ya está ocupado** por una app Node. → V2 **no publica ningún
   puerto en el host**. Todo queda dentro de la red de Docker; `cloudflared`
   (como un servicio más del compose) es el único que sale a Cloudflare. Cero
   conflicto de puertos y cero superficie nueva en el VPS.
2. Con ufw inactivo, **no publicar nada** es doblemente importante — así no
   exponemos db/api/receptor/web a internet.
3. Instalar Docker es el único cambio en el host; verificar nginx + apps Node +
   Postgres justo después.

---

## 1. Arquitectura objetivo

```
                          Internet
                             │
              ┌──────────────┼───────────────┐
              ▼                              ▼
   dms.gemmatex.store              dms-v2.gemmatex.store   ← NUEVO subdominio
   (túnel V1, INTACTO)             (túnel V2, nuevo)
              │                              │
              ▼                              ▼
      NAS oficina (V1)            VPS: cloudflared → localhost:8081 (Caddy V2)
                                        │              ├── /iclock/* → receptor :8000
                                        │              ├── /api/*    → api :8080
                                        │              └── /         → web Angular
                                        ▼
                                  Docker aislado en el VPS
                                  (db + api + receptor + web)
                                  NO toca nginx / Postgres del negocio / node apps
```

Puntos clave:

- **Un solo subdominio `dms-v2.gemmatex.store`** entra por el túnel a **Caddy**,
  que enruta internamente: los biométricos empujan a `dms-v2.gemmatex.store/iclock/*`
  y las personas usan `https://dms-v2.gemmatex.store` para la web. Igual que el
  `:8081` local.
- **Túnel Cloudflare propio** (saliente): no usa 80/443, no choca con nginx.
- **Docker aislado**: contenedores y volumen propios; el Postgres del negocio y
  las apps Node no se tocan.
- `dms.gemmatex.store` **no se toca** → V1 sigue recibiendo de Llojeta.

---

## 2. Decisiones a cerrar (con recomendación)

| Decisión | Opciones | Recomendación |
|----------|----------|---------------|
| **Fuente de datos reales** | (a) Migrar `asistencia.db` de V1  ·  (b) Reconfigurar V2 desde cero y sacar solo marcas del equipo | **(a) migrar** = trae marcas reales **y** la config (horarios, áreas, tolerancias, feriados, usuarios, marcas manuales, sucursales). Es lo único que permite comparar reportes V1 vs V2 y confiar en el motor. El equipo solo tiene marcas + nombres. |
| **Quién despliega en el VPS** | (a) Vos con este runbook  ·  (b) Yo por SSH | **(a) vos** — instalar Docker toca tu servidor de producción; mejor que lo controles. Yo te acompaño comando por comando. |
| **Subdominio** | `dms-v2` · `asistencia-v2` · otro | `dms-v2.gemmatex.store` (corto, claro, paralelo a `dms`). |
| **Web pública o no** | Por el mismo subdominio (Caddy) · solo IP:puerto | Por el mismo subdominio (ya lo hace Caddy). |

> Recomendación combinada: **migrar la DB** como base + luego **conectar el
> biométrico y hacer un resync** como validación en vivo y top-up. La ingesta es
> idempotente (`UNIQUE(dispositivo,pin,punch_time)`): re-jalar marcas ya
> migradas **no duplica**, solo llena huecos.

---

## 3. Prerrequisitos (juntar antes de empezar)

- [ ] Acceso SSH al VPS (`root@31.97.164.171` o el usuario con sudo).
- [ ] Acceso al dashboard de Cloudflare (cuenta `Sistemas.gemmatex@gmail.com`,
      Account ID `df4030489bd89bf278494fe1fb6b32f2`) **o** un API token con
      permiso `Account · Cloudflare Tunnel · Edit`.
- [ ] Copia del **`asistencia.db`** del NAS (si migramos). En la oficina:
      `cp /volume1/docker/asistencia/data/asistencia.db ~/asistencia.db` y
      bajarlo/subirlo al VPS por `scp`.
- [ ] **`usuarios.json`**: mapeo `username → {email, rol}` de los usuarios de V1
      (son pocos), para el `migrate-v1`. Ej:
      ```json
      { "admin": { "email": "sistemas@gemmatex.com.bo", "rol": "admin" } }
      ```
- [ ] Clave fuerte para `SEED_ADMIN_PASSWORD` del `.env` de prod.

---

## 4. Ajuste necesario del compose para el VPS (¡importante!)

El `docker/compose.yml` actual publica el **receptor (:8000)** y la **web (:8081)**
en todas las interfaces — bien para la LAN de casa, pero en el VPS (puerto 8080
ya ocupado, ufw inactivo) **no publicamos ningún puerto al host**. Todo queda en
la red interna de Docker y **`cloudflared` es el único que sale**, apuntando al
servicio `web` (Caddy) por nombre de red. Override `docker/compose.prod.yml`:

```yaml
# docker/compose.prod.yml  — override para el VPS
#   docker compose -f docker/compose.yml -f docker/compose.prod.yml up -d --build
name: asistencia-v2
services:
  db:
    ports: !reset []          # sin publicar; solo la red interna de Docker
  api:
    ports: !reset []          # Caddy lo alcanza por la red (api:8080)
    environment:
      COOKIE_SECURE: 'true'   # HTTPS por Cloudflare
      LOG_FORMAT: json
  receptor:
    ports: !reset []          # Caddy lo alcanza por la red (receptor:8000)
  web:
    ports: !reset []          # sin publicar; cloudflared entra por la red (web:80)
  cloudflared:
    image: cloudflare/cloudflared:latest
    restart: unless-stopped
    command: tunnel --no-autoupdate run --token ${CF_TUNNEL_TOKEN}
    depends_on: [web]
```

Resultado: **V2 no abre ni un puerto en el VPS**. Caddy enruta internamente
(`/iclock/*`→receptor, `/api/*`→api, `/`→web) y `cloudflared` conecta
Cloudflare ↔ la red de Docker. Nada del host se toca.

> Este archivo se crea en el repo cuando aprobemos el plan; es un artefacto, no
> toca producción.

---

## 5. Runbook por fases (orden de ejecución)

### Fase A — Preparar el VPS

```bash
# 1. Instalar Docker (ÚNICO paso que toca el host; revisar que no reinicie servicios)
curl -fsSL https://get.docker.com | sh
docker --version && docker compose version

# 2. Clonar el repo
git clone git@github.com:DrawNess/ASISTENCIA_BIOMETRICOS-V2.git
cd ASISTENCIA_BIOMETRICOS-V2

# 3. .env de prod
cp .env.example .env
#   editar: SEED_ADMIN_PASSWORD=<clave fuerte>, TZ_DEFAULT=America/La_Paz,
#   COOKIE_SECURE=true, DB_PASSWORD=<clave fuerte>, CF_TUNNEL_TOKEN=<token del túnel>
```

### Fase B — Levantar V2 (aún sin tráfico)

```bash
docker compose -f docker/compose.yml -f docker/compose.prod.yml up -d --build
#   la api corre migrations + seed al arrancar
docker compose -f docker/compose.yml -f docker/compose.prod.yml ps   # servicios healthy
# como no publicamos puertos, se prueba desde dentro de la red de Docker:
docker compose -f docker/compose.yml -f docker/compose.prod.yml exec web wget -qO- http://api:8080/healthz   # {"ok":true}
```

> Verificar que lo del host sigue igual: `systemctl status nginx --no-pager | head -3`
> y `curl -sI https://gemmatex.store | head -1` deben responder como antes.

### Fase C — Túnel Cloudflare + subdominio `dms-v2`

1. Cloudflare → Zero Trust → Networks → Tunnels → **Create** → Cloudflared →
   nombre `asistencia-v2`. Copiar el **token** al `.env` (`CF_TUNNEL_TOKEN`) y
   `docker compose ... up -d cloudflared`. Debe quedar **Healthy**.
2. DNS de `gemmatex.store` → Add record: `CNAME` `dms-v2` →
   `<tunnel-id>.cfargotunnel.com`, **Proxied (naranja)**.
3. Ingress (con `--token` el `config.yml` se ignora; por API):
   ```bash
   curl -X PUT \
     "https://api.cloudflare.com/client/v4/accounts/df4030489bd89bf278494fe1fb6b32f2/cfd_tunnel/<TUNNEL_ID>/configurations" \
     -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: application/json" \
     -d '{"config":{"ingress":[
            {"hostname":"dms-v2.gemmatex.store","service":"http://web:80"},
            {"service":"http_status:404"}]}}'
   ```
   > `http://web:80` = el servicio Caddy dentro de la red de Docker (cloudflared
   > corre en esa misma red, no en el host).

### Fase D — Verificar que el receptor es alcanzable

```bash
curl -s https://dms-v2.gemmatex.store/healthz                       # {"ok":true}
curl -s "https://dms-v2.gemmatex.store/iclock/getrequest?SN=PRUEBA" # OK
```
Y abrir `https://dms-v2.gemmatex.store` → login con el admin del seed.

### Fase E — Cargar datos reales (si migramos la DB)

```bash
# subir asistencia.db + usuarios.json al VPS (scp), luego:
DATABASE_URL=postgresql://asistencia:<DB_PASSWORD>@localhost:5432/asistencia \
  docker compose exec api node -e "..."   # o correr el migrate-v1 dentro del container
# (el comando exacto lo afinamos: pnpm --filter @asistencia/migrate-v1 start -- \
#    --sqlite /ruta/asistencia.db --map /ruta/usuarios.json)
```
Al final imprime el cuadro de validación (conteos V1 vs V2).

### Fase F — Conectar el biométrico y resync (validación + top-up)

1. En el equipo de **oficina** (pantalla): Conf. Srvr. de Nube → Habilitar
   Nombre de Dominio **ON**, Dirección **dms-v2.gemmatex.store**. Guardar y
   reiniciar. *(Mientras dure, V1 no recibe de ese equipo; se recupera al
   revertir — ver Rollback.)*
2. En V2 → **Equipos**: aparece el equipo → asignarle sucursal → botón
   **Histórico** (encola `DATA QUERY ATTLOG`).
3. Ver en **Dashboard → Últimas marcaciones** que llegan; los comandos pasan a
   `ack_ok` en el modal del equipo.

### Fase G — Validar

- Comparar un **reporte de un mes conocido** en V1 vs V2 → mismos retrasos,
  horas y faltas (doc 07 § 3). Es el criterio de confianza del motor.

---

## 6. Qué NO se toca (garantías)

- ❌ nginx del VPS (no se edita ningún vhost; V2 no usa 80/443).
- ❌ Postgres del negocio (V2 tiene su propio Postgres en Docker).
- ❌ apps Node bare-metal del VPS.
- ❌ `dms.gemmatex.store` ni el túnel `Asistencia-LLOJETA` (V1 sigue igual).

---

## 7. Riesgos y mitigaciones

| Riesgo | Mitigación |
|--------|------------|
| Instalar Docker afecta iptables/servicios del VPS | Único paso sensible; hacerlo en ventana tranquila y verificar que nginx/apps siguen arriba justo después (`systemctl status nginx`, `curl` a los dominios). |
| Puertos de V2 expuestos a internet | Override prod ata todo a `127.0.0.1`; solo el túnel entra. |
| V1 pierde marcas de oficina durante la prueba | El equipo buffea y re-empuja al revertir. Ventana corta, o usar migración (no toca el equipo). |
| Datos de prueba se mezclan con reales | El seed crea empresa/sucursales base; la migración es idempotente. Se puede borrar el volumen y re-cargar si algo sale mal. |
| Token del túnel filtrado | Vive solo en el `.env` del VPS (gitignoreado); rotar en Cloudflare si se expone. |

---

## 8. Rollback

- **Equipo de oficina**: volver la Dirección del Servidor a `192.168.100.250`
  (IP del NAS) → vuelve a V1; las marcas de la ventana se re-empujan.
- **V2**: `docker compose down` (y `-v` para borrar datos si se quiere) — no deja
  rastro en el resto del VPS.
- **Cloudflare**: borrar el registro `dms-v2` y el túnel `asistencia-v2`.

---

## 9. Criterio de "funciona hoy"

- [ ] `https://dms-v2.gemmatex.store` sirve la web y `/healthz` responde.
- [ ] Login con el admin del seed.
- [ ] `/iclock/getrequest` responde `OK` por el subdominio.
- [ ] (si migramos) el cuadro de validación V1↔V2 cuadra en conteos.
- [ ] (si conectamos equipo) marcas reales aparecen en el dashboard en vivo.
- [ ] nginx y los 6 dominios del VPS siguen respondiendo igual que antes.

---

## 10. Próximo despliegue: frontend v2 (`master` 74177b2, 2026-09-29)

Producción corre en bare-metal con pm2. `deploy.sh` hace pull de `master`,
instala dependencias, corre las migraciones, arma API, receptor y web, publica
la web y reinicia.

**Qué trae** (18 commits desde `ab68c41`):
- **Páginas:** Agenda v2, Anuncios v2, Mi asistencia v2 y Permisos v2 (lista,
  detalle, nueva solicitud, hoja impresa y confirmar al aprobar). Guías 17,
  18, 20 y 21.
- **API,** solo agregados:
  - `GET /mi-asistencia/dia`;
  - en `/anuncios`, el filtro `area`, `porArea` en el resumen, fotos chicas
    (`?tam=vista`) y la miniatura al publicar;
  - `anuncioId` en los eventos de la agenda.
- **Base de datos:** una migración aditiva,
  `20260928184426_anuncio_foto_miniatura`
  (`ALTER TABLE anuncio_foto ADD COLUMN miniatura BYTEA`). No cambia ni borra
  datos, y las fotos viejas se sirven como antes.
- **Receptor y dependencias:** sin cambios. La ingesta de marcas no se toca.

**Pasos en el VPS** (`/root/Gemmatex/ASISTENCIA_BIOMETRICOS-V2`):
1. Anotar lo que corre hoy: `git rev-parse --short HEAD`, que sirve para el
   rollback.
2. Respaldo de la base: `bash tools/backup/backup-db.sh` (ver
   `11_BACKUPS.md`). Revisar que el `.dump` nuevo esté en `backups/`.
3. `bash deploy.sh` y esperar `== OK: prod actualizado a 74177b2 ==`.
4. Revisar `pm2 status` (con `. $HOME/.nvm/nvm.sh` antes): `asist-api` y
   `asist-receptor` en línea.

**Verificación después del despliegue:**
- [ ] Entrar y ver el Inicio.
- [ ] Agenda: vista Año, vista Lista (tareas de la semana) y "Ver agenda de…".
- [ ] Anuncios: el muro abre rápido, el filtro por área y publicar una foto.
      La foto se ve en el muro y el detalle abre la original.
- [ ] Mi asistencia: el calendario y el panel del día, con el origen de las
      marcas.
- [ ] Permisos:
  - lista y pestañas;
  - un detalle;
  - Imprimir (vista previa en A4 o carta, una hoja);
  - Aprobar pide confirmación;
  - nueva solicitud con el calendario y el resumen.
- [ ] Las marcas siguen llegando: hits `/iclock/*` en
      `/var/log/nginx/access.log` y `asist-receptor-out.log` sin errores.

**Rollback:**
- **Código:** la migración es aditiva, así que el código anterior funciona con
  la columna nueva y no hace falta tocar la base. Basta con volver al commit
  anotado en el paso 1 y rearmar: `git checkout <commit>` y los pasos 2 a 7 de
  `deploy.sh`, sin el `git pull`.
- **Base:** restaurar desde el respaldo solo si algo dañó datos (ver
  `11_BACKUPS.md`, "Restaurar").

> **Desplegado el 2026-10-01**, ya en `c358295`. Producción estaba más atrás
> de lo que decía esta sección: en `9e02c4d`, del 2026-09-16. Por eso fueron
> 82 commits y 16 migraciones.
>
> El repo de producción está hoy en
> `/srv/gemmatex/apps/ASISTENCIA_BIOMETRICOS-V2`, con el usuario `gemmatex`.
> Unos cambios hechos a mano en el VPS (en `package.json` y
> `pnpm-lock.yaml`) trabaron el `git pull --ff-only`. Quedaron guardados en
> la rama local `respaldo-vps`, y `master` se igualó al de GitHub.

## 11. Despliegue: la integración con ERPNext, apagada (2026-10-01)

**Qué trae:** la rama `feat/erpnext` (ADR-047 a 055), mezclada a `master`.
La integración llega **apagada**: la app no llama al ERP hasta que se
configure (`docs/25_GUIA_INTEGRACION_ERPNEXT.md`).
- **Base de datos:** 8 migraciones.
  - Crean `erp_vinculo`, `erp_envio`, `erp_marca`, `erp_asistencia`,
    `erp_permiso` y `empleado_requisito`, todas vacías.
  - Dos de ellas crean `documento_empleado` y `erp_vinculo.datos_erp`, y la
    última las borra. Las dos están vacías: no se pierde ningún dato.
  - Se probaron de corrido sobre una copia de una base al nivel de `master`:
    sin errores, con los empleados y los permisos intactos.
- **Dependencias y receptor:** sin cambios.
- **Cambia para todos, aunque no se conecte el ERP:**
  - el sueldo lo ven solo la persona y el admin. RRHH deja de verlo, ni
    aunque se le dé el permiso (`sueldos.ver`, ADR-055);
  - se quita la brecha salarial. La plantilla de vacaciones ya no lleva
    carnet, género ni salario;
  - llega el kardex del trabajador (`kardex.ver`, de fábrica para RRHH y
    admin), con los documentos como "tiene / no tiene" (docs/24);
  - aparece Configuración → Integraciones, solo para el admin, que dice
    "Sin configurar".

**Pasos en el VPS** (`/srv/gemmatex/apps/ASISTENCIA_BIOMETRICOS-V2`):
1. Anotar lo que corre hoy: `git rev-parse --short HEAD` (`c358295`).
2. Respaldo de la base: `bash tools/backup/backup-db.sh`.
3. `bash deploy.sh` y esperar `== OK: prod actualizado a <hash> ==`.
4. `pm2 status` (con `. $HOME/.nvm/nvm.sh` antes): `asist-api` y
   `asist-receptor` en línea.

**Verificación después del despliegue:**
- [ ] Configuración → Integraciones dice "Sin configurar".
- [ ] Empleados → "Kardex" de una persona: asistencia mes a mes,
      vacaciones, permisos y documentos.
- [ ] Mi perfil de un trabajador: ve su salario. RRHH, en la ficha de otra
      persona, no lo ve.
- [ ] El menú ya no tiene "Brecha salarial".
- [ ] Las marcas siguen llegando (`pm2 logs asist-receptor`).

**Rollback:**
- **Código:** `git checkout c358295` y los pasos 2 a 7 de `deploy.sh`, sin
  el `git pull`. Las tablas nuevas quedan vacías y el código anterior no las
  mira.
- **Base:** restaurar desde el respaldo solo si algo dañó datos.

> **Desplegado el 2026-10-01** (`c55f229`), y después el favicon con el
> logo Gx (`eec59a8`, solo web). La conexión con el ERP quedó configurada:
> `22_BITACORA_ERPNEXT.md`, "Producción".

## 12. Cambios hechos por consola en producción (2026-10-01)

Los pidió el usuario y se hicieron por SSH con `psql`. Cada uno se hizo con
copia de la base antes, en una sola transacción, y comprobando después que
no cambiaron los empleados, las fichas, los usuarios, los roles ni los
permisos (salvo lo pedido). Cada cambio quedó en la auditoría con
`usuario_id` vacío y un `origen` que dice "por consola".

| Hora | Qué | Copia de la base de antes | Marca en la auditoría |
|---|---|---|---|
| 12:17 | **Organigrama de desarrollo, sin personas.** COMERCIAL y OPERACIONES se renombraron a "Comercial" y "Operaciones" (con su gente). Se crearon "Gobierno y Alta Direccion", "Administracion y Finanzas", "Servicio Tecnico" y "Tecnologia y Sistemas". Se cargó el catálogo de 30 cargos (área, jefatura, a quién reporta, nivel y relación), sin suplentes | `backups/asistencia_2026-10-01_121659.dump` | `area.editar` ×2, `area.crear` ×4, `organigrama.cargar` |
| 12:19 | **Todos los empleados sin área** (42 tenían) | `backups/asistencia_2026-10-01_121952.dump` | `empleado.editar` ×42, con el área de antes en `antes` |
| 12:24 | **Se borraron las 10 áreas viejas** (Administracion, MARKETING, CONTABILIDAD, SOPORTE, TIENDA, ALMACEN PRINCIPAL, COMERCIAL-CEIBO, COMERCIAL-SATELITE, SANTA-CRUZ y COCHABAMBA). Una tarea completada que apuntaba a CONTABILIDAD quedó sin área | `backups/asistencia_2026-10-01_122448.dump` | `area.borrar` ×10, `tarea.editar` ×1 |

**Cómo quedó:** solo las 6 áreas del organigrama, con sus 30 cargos, y
ningún empleado con área ni con cargo. Las personas se ordenan desde la
app: Empleados, o Configuración → Cargos → Personas.

**Antes, en la app:** a las 12:14 el admin editó empleados, y la app
recalculó los roles. Joel Laurel pasó de "Jefe de área" a "Trabajador",
porque nadie dependía de él en el organigrama. Vuelve a ser jefe solo, al
ponerlo en su cargo con gente a cargo.

**Cómo volver atrás:**
- **Lo más simple:** la auditoría tiene el nombre y el color de cada área
  borrada, y el área de antes de cada empleado. Se recrean las áreas por
  nombre y se reasigna cada persona.
- **Restaurar una de las copias** (`11_BACKUPS.md`) solo si no hubo marcas ni
  cambios importantes después: la copia vuelve toda la base a esa hora.

## 13. Próximo despliegue: saldos de vacaciones al ERP, fase 4b (2026-10-02)

**Qué trae:**
- **Base de datos:** una migración aditiva, `20261002120000_erp_vacacion`.
  Crea una tabla nueva, vacía, y no toca datos.
- **Integraciones:** la sección "6 · Saldos de vacaciones al ERP", apagada.
  Los envíos del contacto pasan a la 7.
- **Nada cambia hasta prender la casilla.** Marcas, días y permisos siguen
  igual.

**Pasos en el VPS:**
1. `git pull --ff-only origin master`.
2. `bash tools/backup/backup-db.sh`.
3. `bash deploy.sh`.

**Después, para prenderla** (`25_GUIA_INTEGRACION_ERPNEXT.md`, paso 20):
1. Revisar que el ERP no tenga asignaciones de "Vacación" cargadas a mano.
2. Prender "Mandar los saldos de vacaciones al ERP".
3. "Comparar saldos".

**Rollback:** apagar la casilla. Las asignaciones que se mandaron se anulan en
el ERP como dice `22_BITACORA_ERPNEXT.md`, fase 4b.

## 14. Desplegado: el control de cada noche (fase 6), el finiquito (7a), los adelantos (7b), vacaciones como el kardex, los descuentos del mes, los préstamos y Solicitudes (2026-10-06)

> Desplegado: producción estaba en `1c4aff3` el 2026-10-09.

**Qué trae:**
- **Integraciones:** la sección "7 · Control" y una línea con el último
  control en la conexión.
- **La campana:** el aviso "Control del ERP" para los admin, cuando el
  control de la noche encuentra diferencias.
- **"Aplicar"** ya no borra de la app lo que el ERP no tiene, y las bajas no
  reciben días ni saldos nuevos.
- **El kardex:** la tarjeta "Finiquito estimado", solo para el admin. La
  casilla para que cada persona vea el suyo viene apagada (ADR-058).
- **Adelantos de sueldo (ADR-059):** la opción "Adelantos" para todos, y la
  parte "Anticipos y préstamos" de la sección "5 · Solicitudes al ERP". Desde el despliegue, cualquiera puede
  pedir. Se apaga por rol en Configuración → Permisos ("Pedir adelantos de
  sueldo").
- **Vacaciones como el kardex de RRHH (ADR-060):**
  - gestión por gestión con fechas exactas, el saldo con duodécimas y el
    detalle con reincorporación y documento;
  - las vacaciones colectivas y el kardex para firmar;
  - Vacaciones con el diseño de Permisos.
- **Descuentos del mes (ADR-061):** la opción "Descuentos" para RRHH, con las
  sanciones del artículo 45 y los adelantos por descontar. Solo manda al ERP
  con la integración prendida y cuando RRHH lo pide (doc 23, fase 5).
- **Préstamos en cuotas (ADR-062):** se piden en Adelantos ("Cómo se
  descuenta"), y cada cuota va desde Descuentos del mes.
- **Integraciones reordenada (ADR-065):** "5 · Solicitudes al ERP" junta lo que
  eran las secciones 5 (permisos), 6 (saldos de vacaciones) y 9 (adelantos),
  cada una con su casilla, más "Prender todo". "Envíos del contacto" pasa a
  ser la 6 y "Control" la 7. Las casillas guardadas no cambian.
- **Solicitudes (ADR-063):**
  - el menú pasa a tener una sola entrada, "Solicitudes", con permisos,
    vacaciones, anticipos y préstamos;
  - la persona pide "permiso" y RR.HH. lo califica al aprobar;
  - las vacaciones se piden con 3 días hábiles de anticipación.

  Avisar a la gente y a RR.HH. antes de desplegar (`28_GUIA_SOLICITUDES.md`).
- **Estado de cuenta y avisos de cobro (ADR-064):** el control de cobros corre
  solo cada día desde las 8 si la integración está prendida.
- **Seis migraciones nuevas,** que aplica `deploy.sh` en el paso 3. Sin
  dependencias nuevas:
  - `20261003120000_adelanto` (la tabla `adelanto`);
  - `20261005120000_vacaciones_kardex` (documento en permisos y ajustes, y la
    tabla `vacacion_colectiva`);
  - `20261005200000_descuento_mes` (la tabla `descuento_mes`);
  - `20261006120000_adelanto_cuotas` (las cuotas de un préstamo);
  - `20261006180000_permiso_sin_calificar` (el tipo "permiso", la pista y el
    tipo pedido);
  - `20261007120000_adelanto_movimiento` (el estado de cuenta).

**Pasos en el VPS:**
1. `git pull --ff-only origin master`.
2. `bash deploy.sh`.

**Después:**
- "Revisar ahora" en la sección 7. Desde esa noche corre solo.
- **No prender** la casilla del finiquito hasta que contabilidad valide el
  cálculo.
- **Los adelantos se pueden pedir apenas se despliega.** Con "Anticipos y préstamos"
  apagada, quedan solo en la app y RRHH marca a mano el pago y el
  descuento.
- **"Anticipos y préstamos" queda apagado** hasta que el usuario de integración tenga
  el rol "Expense Approver" (doc 23, fase 7b).
- **Avisarle a RRHH que el saldo grande de Vacaciones ahora suma las
  duodécimas** de la gestión en curso. Al lado dice cuánto puede pedir ya
  cada persona.

**Rollback:**
- `git checkout` al commit anterior y los pasos 2 a 7 de `deploy.sh`, sin el
  `git pull`;
- la tabla `adelanto` puede quedar: la versión anterior no la usa;
- en el ERP no hay nada que deshacer, mientras "Anticipos y préstamos" siga apagado.

## 15. Próximo despliegue: la app del celular y marcar fuera de la oficina (ADR-066, 2026-10-09)

**Qué trae:**
- **La API para la app** (`docs/30_API_APP_MOVIL.md`): `POST /auth/movil/login`
  con token `Authorization: Bearer` y sesión de 30 días que se renueva con
  el uso. La web sigue igual, con su cookie.
- **Marcar fuera de la oficina** con selfie y ubicación, desde la app
  (`docs/29_MARCAR_FUERA_DE_LA_OFICINA.md`). De fábrica no lo puede hacer
  nadie: RRHH da el permiso "Marcar fuera de la oficina" por persona.
- **En la web:** el menú "Marcas de afuera" para jefes y RRHH (aceptar o
  rechazar, y los celulares) y cuatro avisos nuevos en la campana.
- **Al ERP:** las marcas de afuera van como cualquier marca, con latitud y
  longitud y `device_id` "SUC · fuera de la oficina".
- **Una migración nueva:** `20261009120000_app_movil` (tablas `celular` y
  `marca_movil`, y la sesión con su cliente y su celular). Sin dependencias
  nuevas en la API.
- **Opcional en el `.env`:** `SESSION_TTL_MOVIL_DIAS` (por defecto 30).

**Pasos en el VPS:** `bash deploy.sh`, como siempre.

**Después:**
- La app se instala aparte (APK, `apps/movil/README.md`); por defecto apunta a
  `https://asistencia.gemmatex.store`.
- Antes de dar el permiso a la gente: la cláusula del reglamento y el
  consentimiento (doc 29, punto 7).

**Rollback:** `git checkout` al commit anterior y los pasos 2 a 7 de
`deploy.sh`. Las tablas nuevas pueden quedar: la versión anterior no las usa.
Las sesiones de la app dejan de valer (la versión anterior no lee el Bearer).

---

## 16. Próximo despliegue: push al celular con Firebase (ADR-077, 2026-10-19)

**Qué trae:** los avisos de la campanita llegan al celular con la app cerrada
(Firebase Cloud Messaging). La API no suma librerías; la app suma
`firebase_core` y `firebase_messaging` (APK 2.5.3 en adelante).

- **Una migración nueva:** `20261019120000_push_firebase` (`celular.push_token`,
  `notificacion_outbox.push_enviado`; lo viejo queda marcado para no reenviarse).
- **La credencial (una sola vez, fuera del repo):**
  1. En la consola de Firebase, Configuración del proyecto → Cuentas de
     servicio → Generar nueva clave privada (un `.json`).
  2. En el VPS: `mkdir -p /srv/gemmatex/secrets && chmod 700 /srv/gemmatex/secrets`,
     copiar el archivo como `/srv/gemmatex/secrets/firebase-asistencia.json`
     y `chmod 600`. Nunca dentro del repo ni en el chat.
  3. En el `.env` de la API: `FIREBASE_CREDENCIALES=/srv/gemmatex/secrets/firebase-asistencia.json`.
     Vacío = push apagado (todo sigue igual).
- **Pasos en el VPS:** `bash deploy.sh`, como siempre. En el log de `asist-api`
  tiene que aparecer `Push prendido (proyecto gemmatex-asistencia)`; si dice
  `Push apagado: …`, es la ruta o el archivo.
- **La app:** `google-services.json` va en `apps/movil-v2/android/app/` al
  compilar (copia en `~/Documents/APP-ASISTENCIA/firebase/`), no en el repo.
- **En dev (Docker):** la carpeta `~/Projects/Asistencia/secretos` se monta en
  `/secretos`; en el `.env`, `FIREBASE_CREDENCIALES=/secretos/firebase-asistencia.json`.

## 17. Parches de seguridad: Node, nginx y dependencias (revisión 2026-10-26)

El usuario pidió "revisa lo de las vulnerabilidades descubiertas, con nodejs y
nginx cuidado". Lo encontrado y lo que queda como rutina:

**Node.js.** La release de seguridad del 21 de octubre de 2026 (diez CVE; el
grave es CVE-2026-111497, escritura fuera de rango en el descompresor Brotli
con posible ejecución remota vía `fetch()`) se arregla en 22.23.4. El VPS ya
la tenía como `nvm default` y los demás servicios de pm2 la usaban, pero
`asist-api` y `asist-receptor` seguían en 22.20.0: **pm2 conserva el Node con
el que se creó el proceso** aunque deploy.sh haga `pm2 restart --update-env`.
Desde hoy los dos servicios se describen en `ecosystem.config.cjs`
(intérprete = el Node con el que corre pm2, `.env` cargado, `NODE_ENV`), y
deploy.sh los borra y los vuelve a crear desde ahí en cada deploy. Regla:
después de `nvm install` + `nvm alias default`, el siguiente deploy ya los
pasa al Node nuevo; para comprobarlo, `pm2 describe asist-api | grep "node.js
version"`. Cada Node de nvm tiene sus propios `pnpm` y `pm2`: el 2026-10-27,
con 22.23.4 recién puesto como default, el deploy cortó en el paso 2 con
`pnpm: command not found` (pnpm llega por corepack y solo estaba activado en
22.20.0). Desde entonces deploy.sh usa siempre el Node default (aunque la
terminal tenga otro activo), activa pnpm con `corepack enable pnpm` si falta
(la versión sale de `packageManager`) y corta antes de empezar si falta pm2.
Al cambiar de Node, pm2 se instala en el nuevo (`npm i -g pm2`) y se rehace
el arranque con `pm2 startup`, como se hizo el 26-oct.

**nginx.** Es el paquete de Ubuntu 26.04 (`1.28.3-2ubuntu1.11`), no el de
nginx.org: Ubuntu le backportea los arreglos aunque upstream ya no mantenga
1.28. Hasta el 6 de septiembre de 2026 trae, entre otros, CVE-2026-42945
(desbordamiento en `rewrite`, el crítico), 1642, 42533, 60005 y 9256. Los
cinco de octubre (1.30.6/1.31.7) todavía no están backporteados; de ellos
afectan a 1.28 el de AIO+SSI (CVE-2026-97205), el de HTTP/3 (CVE-2026-95101) y
el de tickets TLS (CVE-2026-97629). Mitigación mientras llegan: que la
configuración no use `aio`, `ssi` ni `quic`/`http3`, y dejar
`unattended-upgrades` activo (lo está) para que el parche entre solo.
Comprobado en producción el 2026-10-27 con `sudo nginx -T`: no hay `aio`, `ssi`
ni `listen ... quic`, y `ssl_session_tickets off` (lo pone certbot en
`options-ssl-nginx.conf`), así que ninguno de los tres aplica hoy. Para
repetirlo sin los falsos positivos del grep amplio (`ssl_session_*`,
`video/quicktime`, `wordprocessingml`):
`sudo nginx -T 2>/dev/null | grep -nE '^\s*(aio|ssi)\s|quic|http3|ssl_session_tickets'`.
Si algún día se agrega HTTP/3 o se prenden los tickets, esperar antes el
paquete parchado. Ese paquete ya salió: `1.28.3-2ubuntu1.12` (24-oct-2026)
trae los tres y dos más que no dependen de esas directivas (CVE-2026-15176,
`alias` después de un `rewrite`, y CVE-2026-93479, scripts de variables). El
27-oct el VPS lo veía como pendiente junto con `libbrotli1` (CVE-2026-111497):
`sudo apt update && sudo apt install --only-upgrade nginx nginx-common
libbrotli1`, y después `sudo nginx -t`. `cloudflared` viene del repositorio de
Cloudflare, que `unattended-upgrades` no cubre: actualizarlo a mano en cada
ronda de parches. Instalados el 27-oct a las 15:30 con `cloudflared` 2026.10.5:
el paquete cambia el binario de nginx en caliente y reinicia el túnel, y a los
pocos segundos la web, la API y los seis biométricos seguían respondiendo.

**Dependencias.** `pnpm audit --prod` pasó de 40 avisos a 3. Se actualizó
dentro de los rangos (fastify 5.12.7, @nestjs/* 11.2.8, @angular/* 20.3.34,
fast-uri 3.1.9/4.2.3) y quedaron `overrides` en `pnpm-workspace.yaml` (pnpm 11
ya no lee el campo `pnpm` de package.json) para brace-expansion, fast-uri y
fastify. Los tres que quedan, con su razón:
- `zod` 3.25: el arreglo (agotar memoria validando colecciones enormes) está
  solo en zod 4.6.6; pasar a zod 4 es una migración aparte. Mientras tanto,
  `bodyLimit` de 15 MB en Fastify acota el tamaño de lo que se valida.
- `deepmerge-ts` 7 vía `prisma > @prisma/config`: solo corre la CLI de
  Prisma al hacer `migrate deploy`, no la API.
- `uuid` 8 vía `exceljs`: el fallo es de v3/v5/v6 con buffer; exceljs usa v4.

**pnpm.** La versión es la de `packageManager` en package.json, y la toman
igual el VPS y los Docker (corepack) que dev (pnpm la cambia solo). El
2026-10-27 se subió de 11.21.0 a 11.28.8, la última de la línea 11: sin
cambios en el lockfile, builds, pruebas y los Docker de 8081/8083 bien. La
11.21.0 no tenía avisos de seguridad (los de pnpm 11 se arreglaron hasta la
11.11.0). pnpm 12 (reescrito en Rust, desde el 26-ago) queda para una prueba
aparte: reescribe parte del lockfile, rechaza claves desconocidas en
`pnpm-workspace.yaml` y hay que ver cómo se lleva con corepack. Avisos de
pnpm: <https://github.com/advisories?query=pnpm>.

**Rutina.** En cada ronda de deploy: `pnpm audit --prod`, leer el changelog
de nginx (`zcat /usr/share/doc/nginx/changelog.Debian.gz | grep CVE | head`),
`nvm ls` contra la última release de seguridad de Node y los avisos de pnpm
contra la versión de `packageManager`.

## Resumen en una línea

Docker aislado + túnel Cloudflare en `dms-v2.gemmatex.store`, V2 en paralelo a
V1 sin tocar nada del VPS; datos reales por migración del `asistencia.db`
(recomendado) + resync del equipo como validación. Corte final: doc 07.
