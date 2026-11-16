# Guía de la llave de integración (el ERP lee la app)

Cómo funciona la llave con la que otro sistema lee la app de asistencia, y cómo
levantarla y probarla en un entorno de desarrollo desde cero. La decisión y sus
porqués están en [`01_VISION_Y_DECISIONES.md`](01_VISION_Y_DECISIONES.md), ADR-118.
El otro sentido (lo que la app escribe y lee en el ERP) está en
[`25_GUIA_INTEGRACION_ERPNEXT.md`](25_GUIA_INTEGRACION_ERPNEXT.md).

## 1. Qué es

- **Una llave no es una cuenta.** No tiene correo ni contraseña, no entra a la web ni a
  la app del celular y no tiene sesión.
- **Va en cada pedido,** como la de ERPNext:

  ```
  Authorization: token <clave>:<secreto>
  ```

- **Solo abre `/api/v1/integracion/…`,** que tiene solo `GET`. El resto de la API no
  acepta llaves, y `/integracion` no acepta sesiones.
- **Lee solo lo de su lista de alcances.** Lo demás responde 403.
- **Sin ninguna llave creada, nadie de afuera lee nada.** La app funciona igual.

## 2. Rutas y alcances

Base: `/api/v1/integracion`. Los nombres son los de las rutas de la web.

| Alcance | Ruta | Parámetros | Devuelve |
|---|---|---|---|
| cualquiera | `estado` | — | `ok`, `llave` (nombre), `alcances`, `hora` |
| cualquiera | `permisos/catalogo` | — | los permisos de la app que el ERP puede definir (ADR-119): `roles[]` y `permisos[]` con `clave`, `grupo`, `etiqueta`, `descripcion`, `planilla`, `deFabrica` |
| `asistencia` | `reportes` | `desde`, `hasta` (93 días como mucho), `empleadoId` opcional | `desde`, `hasta`, `empleados[]` con `dias[]` |
| `personal` | `empleados` | `inactivos=1` opcional | `id`, `pin`, `nombre`, `activo`, `emailCorporativo`, `erpEmpleado`, `dispositivoHabitual.alias` |
| `permisos` | `permisos/historial` | `eje`, `desde`, `hasta`, `estado`, `tipo`, `empleadoId` | las solicitudes de permiso y vacación; en `empleado`: `id`, `pin`, `emailCorporativo`, `nombre`, `sucursal` |
| `adelantos` | `adelantos` | — | las solicitudes de anticipo y préstamo; en `empleado`: `id`, `pin`, `emailCorporativo`, `nombre`, `sucursal` |
| `vacaciones` | `vacaciones` | — | `hoy`, `totales`, `filas[]` con el saldo de cada persona |
| `vacaciones` | `vacaciones/previa` | `desde`, `hasta`, `empleadoId`, `medioDia`, `excluirId` | `aplica`, `dias`, `saldoDespues`, `periodo`, `maxPeriodos` |
| `marcas_celular` | `marcas-fuera/:id` | — | la marca con hora, ubicación, comentario y estado |
| `marcas_celular` | `marcas-fuera/:id/foto` | — | la foto (binario `image/*`) |
| `horarios` | `horarios/semanales` | — | `nombre`, `esDefault`, `dias[]` con los bloques del turno |
| `horarios` | `config/feriados` | — | `fecha`, `nombre`, `recargo` |

- **Cada fila de una persona trae `erpEmpleado`** (`HR-EMP-…`, o `null` si no está
  vinculada): el ERP empareja por su propio código. Para quien todavía no tiene vínculo,
  personal, permisos y adelantos traen además el `pin` y el `emailCorporativo` (el
  orden del ERP es código, pin, correo, nombre).
- **Solo viajan los campos acordados.** La lista exacta de cada respuesta está en las
  constantes `FORMA_…` de `apps/api/src/integraciones/lectura.controller.ts`.

**Respuestas de error**

| Código | Cuándo |
|---|---|
| 401 | Sin cabecera, con otro esquema (`Bearer`, `Basic`), clave que no existe, secreto incorrecto, llave revocada o vencida. No dice cuál. |
| 403 | La llave vale pero no tiene el alcance de esa ruta. |
| 400 | Parámetros mal: fechas, rango de más de 93 días, un id que no es número. |
| 404 | La marca no existe; o un método que no es `GET` (no hay ninguna ruta que escriba, así que ni siquiera llega a revisarse la llave). |
| 429 | Más de 300 pedidos en un minuto con la misma llave. Trae `Retry-After` en segundos. |

## 3. Levantarla en desarrollo

Hacen falta el repositorio, Docker y el `.env` de la raiz con `SEED_ADMIN_EMAIL` y
`SEED_ADMIN_PASSWORD` (la cuenta admin de dev). Nada de esto toca producción.

1. **Traer el código y levantar el entorno.** La API aplica sola las migraciones al
   arrancar (`prisma migrate deploy`), entre ellas `20261116160000_llave_integracion`.

   ```bash
   docker compose -f docker/compose.yml --env-file .env up -d --build api web
   ```

   El entorno conectado a ERPNext es aparte (`docs/19` §8):

   ```bash
   docker compose -p asistencia-erp -f docker/compose.yml -f docker/compose.erp.yml \
     --env-file .env.erp up -d --build api web
   ```

   | Entorno | Web | API directa |
   |---|---|---|
   | El de siempre | `http://localhost:8081` | `http://127.0.0.1:8082` |
   | Con ERPNext | `http://localhost:8083` | `http://127.0.0.1:8085` |

2. **Comprobar que la tabla existe** (opcional):

   ```bash
   docker compose -f docker/compose.yml --env-file .env exec db \
     sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\d llave_integracion"'
   ```

3. **Crear una llave.** Dos formas:
   - **En la pantalla:** entrar a la web como admin → Configuración → Integraciones →
     abajo, "Llaves para que el ERP lea la app" → **Crear llave**. Se elige el nombre,
     qué puede leer y la vigencia. Al crearla se ven la clave y el secreto: **el secreto
     se muestra esa única vez.**
   - **Con el guion** (hace lo mismo y deja la clave y el secreto en un archivo con
     permisos 600, fuera del repositorio; no los imprime):

     ```bash
     node tools/llave-integracion/crear-llave-dev.cjs http://127.0.0.1:8082 "ERP de pruebas" ~/llave-erp-dev.txt
     ```

4. **Probarla a mano.** Con las dos líneas `clave=` y `secreto=` del archivo cargadas en
   el shell, sin escribir el secreto en el comando:

   ```bash
   . <(grep -E '^(clave|secreto)=' ~/llave-erp-dev.txt)
   curl -s -H "Authorization: token $clave:$secreto" http://127.0.0.1:8082/api/v1/integracion/estado
   curl -s -H "Authorization: token $clave:$secreto" \
     "http://127.0.0.1:8082/api/v1/integracion/reportes?desde=2026-11-09&hasta=2026-11-14" | head -c 600
   ```

   `estado` responde `{"ok":true,"llave":"ERP de pruebas","alcances":[…],"hora":"…"}`.

5. **Correr la prueba completa** (sección 4).

6. **Conectar el ERP de pruebas.** En el ERP, RRHH › Configuración › Conexión con la app
   de asistencia: la dirección de la app, la clave y el secreto (campo Password). Desde
   el contenedor del ERP local la API del entorno con ERPNext se llama
   `http://asistencia-erp-api-1:8080`. El secreto lo escribe una persona en esa pantalla:
   no se manda por chat ni se guarda en ningún repositorio.

## 4. La prueba de punta a punta

```bash
node tools/llave-integracion/prueba-llave.cjs http://127.0.0.1:8082   # el entorno de siempre
node tools/llave-integracion/prueba-llave.cjs http://127.0.0.1:8085   # el entorno con ERPNext
```

Entra como el admin de dev, crea dos llaves «PRUEBA-LLAVE …», comprueba y las revoca.
Solo corre contra `127.0.0.1` o `localhost`. Termina con
`las N comprobaciones pasaron` o con `FALLARON n de N` y código de salida 1.

Qué comprueba:

- **Crear:** la clave y el secreto tienen la forma esperada; la lista no trae ni el
  secreto ni su hash; sin alcances o con uno inventado, 400.
- **Sin llave válida, 401:** sin cabecera, secreto incorrecto, clave que no existe,
  `Bearer` o `Basic` con la llave, secreto cortado, y la sesión del admin (por `Bearer`
  y por cookie).
- **La llave no abre el resto de la API:** `/auth/me`, `/reportes`, `/empleados`,
  `/permisos/historial`, `/adelantos`, `/usuarios`, las propias llaves, la integración y
  los feriados responden 401; tampoco crea otra llave.
- **Solo lectura:** `POST`, `PUT`, `PATCH` y `DELETE` en `/integracion` no existen.
- **Alcances:** con dos alcances, las rutas de los otros cinco responden 403.
- **Cada ruta:** las mismas filas y los mismos valores que ve el admin en la web, y
  ningún campo fuera de los acordados (sin fotos de perfil, observaciones, correos de
  quien aprueba, tope de anticipos ni fecha de ingreso). La foto de una marca, byte por
  byte.
- **Catálogo de permisos (ADR-119):** los cuatro roles y los permisos que el ERP puede
  definir, con lo de fábrica por rol; sin el grupo Sistema ni lo que tiene candado.
- **Parámetros malos:** 400.
- **Uso:** la pantalla muestra el último uso y la cantidad de pedidos.
- **Límite:** de 315 pedidos seguidos pasan 300 y 15 reciben 429 con `Retry-After`; el
  límite de una llave no frena a otra.
- **Revocar:** 401 en el acto; a una revocada no se le cambian los alcances.

Resultado del 2026-11-16: las 72 comprobaciones pasaron en 8081 y en 8083.

**Después, limpiar** las filas de prueba de esa base (las llaves quedan revocadas, no se
borran solas):

```bash
# el entorno de siempre
docker compose -f docker/compose.yml --env-file .env exec -T db \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X' < tools/llave-integracion/limpiar.sql
# el entorno con ERPNext
docker exec -i asistencia-erp-db-1 \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X' < tools/llave-integracion/limpiar.sql
```

Las pruebas de la lógica pura (leer la cabecera, vencimiento, límite, recorte de campos)
están en `libs/domain/src/integraciones/llave-app.test.ts`:

```bash
pnpm --filter @asistencia/domain test
```

## 5. Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Cabecera, alcances, `recortar`, límite | `libs/domain/src/integraciones/llave-app.ts` |
| Tabla `llave_integracion` | `libs/db/prisma/schema.prisma`, migración `20261116160000_llave_integracion` |
| Crear, verificar, contar el uso, revocar | `apps/api/src/integraciones/llaves.service.ts` |
| El control de cada pedido | `apps/api/src/integraciones/llave.guard.ts` |
| Las rutas que lee el ERP | `apps/api/src/integraciones/lectura.controller.ts` |
| Las rutas del admin (`/integraciones/llaves`) | `apps/api/src/integraciones/llaves.controller.ts` |
| La pantalla | `apps/web/src/app/features/configuracion/llaves-integracion.ts` |
| Guiones de prueba | `tools/llave-integracion/` |

## 6. Agregar algo que el ERP necesite leer

1. **Un campo más de una ruta que ya existe:** agregarlo a su `FORMA_…` en
   `lectura.controller.ts`. Sin eso no viaja, aunque el servicio lo devuelva.
2. **Una ruta nueva:** un método `@Get` en `LecturaController` con su `@Alcance('…')`.
   Sin `@Alcance` la ruta responde 403 a todas las llaves. Solo `GET`.
3. **Un alcance nuevo:** agregarlo a `ALCANCES_LLAVE` en `llave-app.ts` (clave, nombre y
   descripción; aparece solo en la pantalla). Las llaves que ya existen no lo tienen
   hasta que el admin se lo dé.
4. Sumar la comprobación a `tools/llave-integracion/prueba-llave.cjs` y avisar a la
   sesión del ERP qué cambió.

## 7. Si algo falla

- **401 con una llave recién creada:** la cabecera tiene que ser exactamente
  `token clave:secreto`, con un solo espacio y sin comillas. El log de la API dice si la
  clave no existe, si el secreto es incorrecto o si está revocada o vencida (nunca
  escribe el secreto).
- **403:** a la llave le falta el alcance. `GET /integracion/estado` dice cuáles tiene;
  se cambian en la pantalla con "Cambiar lo que lee".
- **429:** esperar los segundos de `Retry-After`. El contador es por llave y está en la
  memoria de la API: se reinicia al reiniciarla.
- **404 en todo `/integracion`:** la API que corre es anterior a este cambio; hay que
  reconstruirla.
- **Se perdió el secreto:** no se recupera. Revocar la llave y crear otra.

## 8. Volver atrás

- **Cortar el acceso:** revocar la llave en la pantalla. Deja de valer en el acto.
- **Mientras tanto** el login con correo y contraseña sigue funcionando: el ERP puede
  seguir con su cuenta de consulta hasta pasar a la llave.
- **Quitar la función:** revertir el commit. La tabla `llave_integracion` puede quedar;
  nada más la usa.
