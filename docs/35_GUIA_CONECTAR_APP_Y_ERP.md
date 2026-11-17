# Conectar la app de asistencia y el ERP: configuración y errores

Una sola guía para dejar conectados los dos sistemas, comprobar que quedó bien y
resolver lo que puede fallar. Para el detalle de cada parte:

- **Qué datos viajan y por qué:** [`25_GUIA_INTEGRACION_ERPNEXT.md`](25_GUIA_INTEGRACION_ERPNEXT.md).
- **La llave con la que el ERP lee la app:** [`34_GUIA_LLAVE_DE_INTEGRACION.md`](34_GUIA_LLAVE_DE_INTEGRACION.md).
- **El orden y el porqué de cada fase en producción:** [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).

> **Estado al 2026-11-16.** Producción lee y escribe con la cuenta de integración
> (conexión A) y el ERP todavía lee la app con un usuario y contraseña. La llave
> (conexión B) está probada en desarrollo y falta subirla: sección 6.

## 1. Son dos conexiones distintas

Cada una tiene su propia credencial. Que una funcione no dice nada de la otra.

| | A · La app escribe y lee en el ERP | B · El ERP lee la app |
|---|---|---|
| Para qué | Mandar marcas, días, permisos, saldos, anticipos y descuentos; traer personas y ajustes | Control diario, reportes de asistencia, solicitudes y permisos de la app vistos en el ERP |
| Credencial | Clave y secreto de API de la cuenta de integración del ERP (`asistencia@…`) | Llave de integración de la app (clave `asis_…` y secreto) |
| Dónde se crea | En el ERP: Usuario → Acceso API → Generar claves | En la app: Configuración → Integraciones → El ERP lee la app → Llaves → «Crear llave» |
| Dónde se escribe | En el servidor de la app: `.env` (`ERP_URL`, `ERP_API_KEY`, `ERP_API_SECRET`) | En el ERP: RRHH › Configuración › «Conexión con la app de asistencia» |
| Cómo se prueba | App: Configuración → Integraciones → ERPNext → «Probar conexión» | ERP: en esa ventana, «Guardar y probar» |
| Qué puede hacer | Lo que le dejen sus roles en el ERP | Solo leer, y solo los alcances marcados |

**Regla de las credenciales:** ninguna se pasa por chat, correo ni captura. La
de A va directo al archivo `.env`; la de B se copia de la pantalla de la app a la
pantalla del ERP. Si alguna se vio en otro lado, se genera de nuevo.

## 2. Antes de empezar

1. **Que los dos servidores se alcancen.**
   - Desde el servidor de la app: `curl -s https://<erp>/api/method/ping` responde `{"message":"pong"}`.
   - Desde el servidor del ERP: `curl -s https://<app>/healthz` responde.
   - En Docker de desarrollo se usan los nombres internos, no `localhost`: la
     app ve al ERP como `http://frontend-gemmatex-dev:8080` y el ERP ve a la app
     como `http://asistencia-erp-api-1:8080`.
2. **Copia de las dos bases** antes de prender cualquier envío.
3. **La app desplegada con la integración apagada.** Apagada no llama al ERP y
   funciona sola.

## 3. Conexión A · La app escribe y lee en el ERP

### En el ERP (un administrador del ERP)

1. **La cuenta de integración.** Usuario del sistema, por ejemplo
   `asistencia@gemmatex.com.bo`. No hace falta que reciba correos.
2. **Sus roles:**

   | Rol | ¿Va? | Para qué |
   |---|---|---|
   | HR Manager | Sí | Leer empleados y guardar el contacto; crear, confirmar y anular marcas, asistencias, licencias y asignaciones; tipos de licencia y feriados; leer los ajustes de asistencia; guardar «marcar afuera» (ADR-119) |
   | HR User | No hace falta | Lo cubre HR Manager (comprobado en desarrollo con la cuenta real) |
   | Expense Approver | Sí, si se mandan anticipos y préstamos | Crear el «Adelanto de empleado» confirmado |
   | System Manager | **Nunca** | Con él podría cambiar venta, cobranza y usuarios |

3. **Sin «Permiso de Usuario»** (User Permission) y **sin ser el «User ID» de
   ningún empleado.** Cualquiera de las dos cosas hace que vea solo una parte
   de los empleados.
4. **Generar las claves:** abrir el usuario → Configuración → Acceso API →
   «Generar claves». La clave queda a la vista; **el secreto se muestra una sola
   vez**. Generar de nuevo invalida las anteriores en el acto.

### En el servidor de la app

5. **Escribir en `.env`** (nunca en el repositorio):

   ```
   ERP_URL=https://<erp>            # solo el dominio, sin /app ni barra final
   ERP_API_KEY=<clave>
   ERP_API_SECRET=<secreto>
   ERP_COMPANIA=<nombre exacto de la compañía>
   ```

6. **Reiniciar la API** para que tome el archivo. En producción, `pm2 restart`
   y `pm2 save`; en Docker de desarrollo, `docker compose … up -d api`.

### En la app: Configuración → Integraciones

7. **ERPNext → «Probar conexión».** Tiene que decir «Conectado como
   `asistencia@…`» y la cantidad de empleados de la compañía.
8. **Elegir la compañía** y prender **«Integración prendida»**.
9. **Personas:** confirmar el emparejado de cada ficha.
10. **Datos de la persona:** «Ver qué cambia» antes de «Aplicar a todas».
11. **Prender cada envío** con su interruptor, en este orden: Marcas → Días
    calculados → Permisos y vacaciones → Saldos de vacaciones → Anticipos y
    préstamos. El detalle de cada paso está en la guía 25, sección 3.
12. **Control de cada noche → «Revisar ahora»** al terminar.

## 4. Conexión B · El ERP lee la app

### En la app (un administrador)

1. Configuración → Integraciones → en la columna, **El ERP lee la app → Llaves →
   «Crear llave»**.
2. **Nombre** que diga quién la usa («ERP producción»).
3. **Qué puede leer:** Asistencia, Personal, Permisos, Anticipos y préstamos,
   Saldos de vacaciones y Marcas del celular. «Horarios y feriados» es opcional:
   solo sirve para traer los horarios una vez.
4. Al crearla, la app muestra **la clave y el secreto una sola vez**. Dejar esa
   ventana abierta hasta terminar el paso 7.
5. Para agregar un alcance a una llave que ya existe: en su fila, **«Cambiar lo
   que lee»**. No hace falta crear otra.

### En el ERP (jefatura de RR.HH. o un administrador)

6. **RRHH › Configuración › «Conexión con la app de asistencia»** → botón
   **«Configurar conexión de consulta»**. Quien no es jefatura de RR.HH. ve
   «Ver y probar la conexión» y no puede guardar.
7. En la ventana:
   - **«Dirección de la app»:** la dirección vista desde el servidor del ERP, no
     la del navegador. «Buscar la app» prueba las direcciones habituales y
     completa la primera que responde; la que se escribe a mano la prueba
     «Guardar y probar».
   - **«Llave de integración (recomendado)»:** pegar la **Clave** y el
     **Secreto** tal cual, sin espacios y sin la palabra «token».
   - **«Guardar y probar».**
8. **«Estado de la conexión»** tiene que mostrar todos los puntos en «✓ Listo» y
   «N de N por el código del ERP» en los trabajadores con ficha.
9. Abrir **Control diario** de un día para ver datos reales.

## 5. Cómo saber que quedó bien

| Dónde | Qué se tiene que ver |
|---|---|
| App → Integraciones → ERPNext | «Prendida · <compañía>», sin aviso arriba |
| App → Integraciones, columna | Los apartados con punto verde; ninguno «con error» ni «en pausa» |
| App → Ajustes de asistencia | «Última consulta» de hace menos de 5 minutos, sin «sin respuesta» |
| App → Llaves | La llave «Activa» y un «Último uso» reciente |
| App → Control de cada noche | «Todo coincide» después de «Revisar ahora» |
| ERP → Conexión con la app | «Configurada con llave de integración» y todos los puntos «✓ Listo» |
| ERP → Conexión con la app, tarjeta «Conexión» | «Conectada · `asistencia@…`» y fechas recientes en «Último envío recibido» (una vez subida la corrección del 16/11) |

## 6. Pasar de usuario de consulta a llave en producción

Las dos formas conviven: si hay llave guardada, el ERP lee con la llave; si no,
con el usuario. Por eso se puede cambiar sin quedarse sin lectura.

1. **Subir el ERP** con la lectura con llave. No cambia nada: sigue leyendo con
   el usuario y aparece el apartado de la llave.
2. **Subir la app** con las rutas `/api/v1/integracion`.
3. **Crear la llave** en la app de producción (sección 4, pasos 1 a 4).
4. **Escribirla en el ERP** de producción y «Guardar y probar» (pasos 6 a 8).
5. **Comprobar** todos los puntos en «✓ Listo» y abrir Control diario.
6. **Recién entonces retirar el usuario de consulta:** en la misma ventana, en
   «Usuario de consulta», dejar vacío «Usuario (correo)» y guardar. En la app,
   quitarle a esa cuenta personal los permisos que se le dieron para el ERP.

**Volver atrás:** dejar la Clave vacía y guardar; el ERP vuelve al usuario de
consulta. Eso vale solo mientras no se haya retirado en el paso 6: si ya se
retiró, hay que escribir otra vez el usuario y la contraseña.

**Sin llave ni usuario guardados,** Control diario no queda vacío: usa las marcas
que la app ya mandó al ERP, con menos detalle.

## 7. Errores y qué hacer

### Conexión A (se ven en la app)

| Lo que se ve | Por qué | Qué hacer |
|---|---|---|
| Arriba: «El ERP no responde · El ERP rechazo la clave de integracion» | La clave o el secreto del `.env` no son los vigentes. Casi siempre alguien generó claves nuevas en el ERP | Generar o copiar las vigentes (sección 3, paso 4), escribirlas en `.env` y reiniciar la API. En desarrollo pasó el 2026-11-16 |
| «Al usuario de integración le falta permiso en el ERP: …» | Le falta un rol. Con anticipos y préstamos suele ser Expense Approver | Darle el rol (sección 3, paso 2). Se reintenta solo |
| «El ERP no responde», sin más | El servidor de la app no llega al ERP | El `ping` de la sección 2; revisar `ERP_URL`, el túnel o la red |
| ERPNext dice «Sin configurar» | La API no tomó el `.env`, o se reinició con una copia vieja | Sección 3, pasos 5 y 6, con `pm2 save` |
| «La compañía no existe en el ERP» | El nombre no es exacto o la renombraron | Elegirla de nuevo en «Compañía del ERP» |
| «Probar conexión» da **0 empleados** | Hay un «Permiso de Usuario» o la cuenta es el «User ID» de un empleado | Sección 3, paso 3 |
| Un apartado «En pausa: se vuelve a probar a las …» | El ERP falló en ese envío; la app espera 1, 5, 15 y 60 minutos | Mirar el aviso de arriba; al volver la conexión sale solo |
| Un apartado con «N con error» y una tabla «El ERP no aceptó» | El ERP rechazó ese documento (validación). No se reintenta solo | Leer el motivo, corregir la causa y «Reintentar» |
| «… es de otra persona en el ERP …: lo guardado en la app ya no corresponde a este ERP. No se cambió nada» | El ERP se restauró o se cambió por otro y la app conserva referencias del anterior | Sección 8. No tocar «Reintentar» hasta realinear |
| «Ese día tiene en el ERP una licencia que la app no conoce (…): no se manda la asistencia» | El ERP tiene una licencia en ese día y la app no tiene ese permiso | Registrar el permiso en la app, o dejarlo: el ERP queda como está |
| Saldos: «Leave allocation … is linked with the Leave Application …» | El ERP no deja anular una asignación de vacación que ya tiene licencias | Si la fecha de ingreso cambió, ver sección 9. Si el documento es de otra persona, sección 8 |
| Saldos: «Ya hay una asignación de Vacación en el ERP (…) cargada a mano» | Alguien cargó una asignación en el ERP por fuera de la app | Anularla allá, o dejar a esa persona fuera |
| Aviso «Control del ERP» en la campana | Anoche algo no coincidía | Integraciones → Control de cada noche dice qué área y qué día |

### Conexión B (se ven en el ERP)

| Lo que se ve | Por qué | Qué hacer |
|---|---|---|
| «La app responde en …» ✗ «No responde» | Dirección mal escrita, o la app apagada o fuera de la red del ERP | «Buscar la app». En Docker, la dirección interna |
| «URL no válida» | Falta `http://` o `https://` | Escribirla completa |
| «La clave de la llave no es válida» o «El secreto … no es válido» | Se pegó con espacios o con la palabra «token» | Copiar tal cual |
| «Escribe el secreto de la llave: la app lo muestra una sola vez» | Se cambió la clave sin el secreto | Si se perdió, crear otra llave y revocar la vieja |
| «… no tiene todavía la lectura con llave … o dejar la Clave vacía aquí y guardar para seguir con el usuario de consulta» | La app de esa dirección es una versión anterior | Subir la app (sección 6, paso 2), o vaciar la Clave mientras tanto |
| «La app rechazó la llave…» (en la prueba, o al abrir Control diario, Solicitudes o Reportes) | Clave o secreto mal copiados, o la llave está revocada o vencida | App → Llaves: mirar el estado; si hace falta, crear otra y escribirla en el ERP |
| Un punto en «Falta», o «A la llave le falta "Marcas del celular"» (u otro) | Ese alcance no está marcado en la llave | App → Integraciones → El ERP lee la app → Llaves → «Cambiar lo que lee». «Traer los horarios» en «Falta» no bloquea |
| «A la llave de integración le falta el permiso para leer /ruta en la app…» | Lo mismo, pero aparece al usar Control diario, Solicitudes o Reportes y no en la prueba | Igual que la fila anterior |
| «La app respondió N en /ruta» | Otro error de la app (500, mantenimiento) | Probar de nuevo; si sigue, mirar los registros de la app |
| «La app pidió esperar N segundos» | Más de 300 pedidos por minuto con esa llave | Esperar; el ERP reintenta solo si son 10 s o menos |
| «la app la vincula a HR-EMP-…, que no es una ficha de esta empresa» | El código guardado en la app no existe en ese ERP | App → Integraciones → Personas: corregir el vínculo |
| «…por pin, correo o nombre sería …» | El código y los datos apuntan a fichas distintas. Gana el código | Revisar ese vínculo en la app |
| «Solo la jefatura de RRHH configura la conexión» | Quien entra no es HR Manager ni System Manager | Que lo haga la jefatura |
| «La app rechazó el usuario o la contraseña» | Modo viejo: cambió la contraseña de la cuenta de consulta | Pasar a la llave (sección 6) |
| «Usuario y contraseña de consulta: Falta · Todavía no se guardaron» | Modo viejo sin datos, y tampoco hay llave | Escribir la llave (sección 4) |
| «A este usuario le falta el permiso "…" en la app (Configuración › Permisos)» | Modo viejo: a la cuenta de consulta le falta ese permiso en la app | Pasar a la llave, o darle el permiso en la app |
| «Consulta como máximo 62 días por vez» | El rango pedido en Control diario es más largo | Pedir un rango menor |

### Lo que la pantalla del ERP muestra mal hoy (2026-11-16)

No son fallas de la conexión.

- **«No hay usuario de integración activo»**, los ocho tipos en «Nunca» y el
  registro vacío: la pantalla buscaba una cuenta cuyo nombre empezara con
  «integracion.» y la cuenta real es `asistencia@…`. La conexión funciona.
  **Corregido en desarrollo, falta subirlo:** ahora reconoce como cuenta de la
  app la que tiene claves de API y creó marcas o asistencias. Producción lo
  sigue mostrando mal hasta ese despliegue.
- **«Horario y feriados»** todavía dice que los feriados se cargan en la web de
  asistencia. Con los ajustes de asistencia tomados del ERP (ADR-116) se definen
  en el ERP y la app los toma. Pendiente del lado del ERP.
- **El registro lista lo creado, no lo modificado:** un cambio de días en una
  asignación que ya existía no aparece ahí.

## 8. Después de copiar o restaurar el ERP

La app guarda el **nombre** de cada documento que mandó. Si el ERP se reemplaza
por una copia de otro (por ejemplo, desarrollo copiado desde producción), los
mismos nombres pasan a ser de otras personas.

- **Qué pasó en desarrollo el 2026-11-16:** el ERP de pruebas se había
  reemplazado el 12/11 por una copia del de producción. Al volver la conexión,
  la app de 8083 cambió los días de vacación de otra persona e intentó anular
  dos asignaciones ajenas. Producción no tuvo el problema.
- **La protección:** desde entonces, antes de cambiar o anular un documento la
  app lo lee y, si es de otra persona, no escribe y deja el motivo.
- **Qué hacer después de una copia:**
  1. **Generar claves nuevas** para la cuenta de integración en el ERP copiado,
     escribirlas en el `.env` de la app y reiniciar la API. No sirve pegar las
     de antes: la copia trae el secreto cifrado con la clave del servidor de
     origen y en el copiado no se puede leer.
  2. **Rehacer la conexión B en el ERP copiado.** La copia también trae la de
     origen: la «Dirección de la app» queda apuntando a la app de producción y
     la llave guardada no se puede leer, por el mismo motivo. En RRHH ›
     Configuración › «Conexión con la app de asistencia»: cambiar la Dirección a
     la app de pruebas (`http://asistencia-erp-api-1:8080`) y escribir de nuevo
     la llave de pruebas. Si no, al escribir credenciales el ERP de pruebas
     leería la app de producción.
  3. **No tocar «Reintentar»** en ningún apartado de la app.
  4. **Sacar la lista en seco** de la realineación (ADR-121). No escribe nada. Desde la
     pantalla: Configuración → Integraciones → Revisión → **Diferencias con el ERP** →
     «Buscar diferencias». O desde la terminal:

     ```bash
     node tools/realinear-erp/realinear.cjs http://127.0.0.1:8085 ~/Documents/APP-ASISTENCIA/integracion/realinear
     ```

     Muestra, para saldos, licencias, días y marcas, cuántos se emparejan con ese
     ERP por persona y fecha, y qué mandaría, reemplazaría o anularía la app.
  5. **Mirar la lista** con quien mantiene el ERP. Atención a los días que
     «chocan con una licencia del ERP»: son permisos que ese ERP tiene y la app
     no; no se pisan.
  6. **Decidir y aplicar.** En la pantalla, para lo que el ERP tiene y la app no, elegir
     por cada cosa «Dejar en el ERP», «Borrar del ERP» o, si es una marca, «Traer a la
     app»; para los días distintos, «Lo del ERP» o «Lo de la app». Después «Aplicar».
     Desde la terminal se aplica todo o por partes, sin esas decisiones:

     ```bash
     node tools/realinear-erp/realinear.cjs http://127.0.0.1:8085 ~/Documents/APP-ASISTENCIA/integracion/realinear --aplicar --solo saldos,marcas
     ```

     Después los envíos de siempre hacen el resto solos. Las marcas que ese ERP
     no tiene se mandan todas, de la más vieja a la más nueva.

     Los días que están en los dos lados con distinto contenido (otras horas, otra
     entrada) **se dejan como los tiene el ERP**. Para reescribirlos con lo de la
     app hay que pedirlo con `--reemplazar-dias`, después de mirar por qué difieren.

- **También vale para producción:** es la misma ruta de la API (`POST
  /integraciones/erpnext/realinear`, sin `aplicar` solo lee). Producción conserva
  referencias de antes del 13/10/2026, cuando su ERP empezó de cero la numeración. El
  paso a paso, ensayado el 2026-11-17 con copias de ese día, y los tropiezos que
  aparecieron están en [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md), Fase 13.
- **Para cargar en pruebas una copia de producción de la app** hay un procedimiento
  fuera del repositorio (`cargar-8083.sh`): respalda antes, carga, corre las migraciones,
  deja las cuentas con la clave de desarrollo, borra los avisos al celular y conserva las
  llaves de integración. Cargar siempre primero el ERP y después la app, del mismo momento.

## 9. Lo que hay que saber

- **Si el ERP no responde,** la asistencia, los permisos y la app siguen igual;
  lo que va al ERP espera y sale solo.
- **Los saldos de vacaciones se registran en la app** y de ahí pasan al ERP como
  asignaciones. El ERP no usa los días de esas asignaciones para calcular nada
  (ni planilla ni finiquito): solo las muestra. Su pantalla «Vacaciones ›
  Saldos» calcula con su propia escala y con las licencias.
- **Fecha de ingreso que cambia con licencias ya cargadas:** el ERP no deja
  mover el inicio de la asignación. Lo acordado con el ERP es dejar el inicio
  fijo, cambiar solo los días y marcarla para revisar (pendiente de construir).
- **Los feriados 2026 cargados** no tienen el 22 de enero, el lunes y martes de
  Carnaval, el Viernes Santo ni Corpus Christi, y el 7 de agosto figura además
  del 6. RR.HH. tiene que confirmar si es intencional: esos días se calcularon
  como laborables.
- **Seguridad:** la cuenta de integración no tiene System Manager; la llave solo
  lee; cada credencial vive en un solo lugar y se regenera si se vio en otro.
