# Tesis técnica: biométricos ZKTeco por dentro

> Referencia completa de lo investigado y verificado (2026-08-26/27) sobre
> cómo funcionan los biométricos ZKTeco: arquitectura, las tres generaciones
> del protocolo push, formatos de datos con ejemplos **reales capturados de
> nuestros equipos en producción**, versiones de algoritmo del mercado y
> reglas de compatibilidad. Complementa: doc 12 (matriz de compatibilidad),
> doc 13 (plan), ADR-014..019 (decisiones).
>
> Convención de fiabilidad: **[V]** verificado por nosotros contra equipos
> reales · **[D]** documentación oficial/fichas · **[I]** inferido de fuentes
> técnicas no oficiales.

---

## 1. Cómo funciona un biométrico ZKTeco (arquitectura)

Un equipo de esta clase es una pequeña computadora Linux con:

- **Sensor**: cámara (binocular en luz visible, con anti-spoofing), lector
  óptico de huella, lector RFID.
- **Algoritmo**: el software que convierte la captura en una **plantilla** —
  un blob matemático de rasgos (10–50 puntos característicos), cifrado,
  **no reversible** a la foto/huella original [D]. La plantilla solo la
  entiende la **misma versión** del mismo algoritmo.
- **Base de datos local**: usuarios (PIN, nombre, tarjeta, clave), plantillas
  y el log de eventos. La **verificación es 100 % local**: cara-contra-
  plantillas en <0,4 s, sin red [D]. Si no hay conectividad, las marcas se
  buferean y se empujan al reconectar [V].
- **Cliente HTTP (ADMS/push)**: el equipo NUNCA recibe conexiones — él sale
  hacia el servidor cada pocos segundos. La única forma de "pedirle" algo es
  encolar un comando que él recoge en su próximo poll (regla de oro de V1,
  reconfirmada) [V].

Identidad del equipo: número de **serie (SN)** en cada request. Un SN se
resuelve a modelo en zkteco.com → *Anti-Counterfeiting Enquiry*, o mejor:
preguntándole al equipo (ver § 3.6, comando `INFO`) [V].

## 2. Las tres generaciones del protocolo push [V]

Descubrimiento central de esta investigación: hay TRES dialectos conviviendo,
y **anunciar `pushver` no dice cuál habla** — hay que mirar la versión mayor.

| Generación | Se anuncia | Handshake | Registro | Marcas | Consultas |
| --- | --- | --- | --- | --- | --- |
| **Clásico** (≤2.2) | sin `pushver` | `GET /iclock/cdata?SN=` | no | `table=ATTLOG` | `DATA QUERY ATTLOG/USERINFO` |
| **2.4.1** | `pushver=2.4.1` | igual + params | no | `table=ATTLOG` (tablas clásicas) | sintaxis clásica; la 3.x da **`Return=-1004`** [V] |
| **PUSH 3.x** | `pushver=3.1.2` + `PushOptionsFlag=1` | igual + `options=all` | **`POST /iclock/registry`** → espera `RegistryCode=` | **`table=rtlog`** (evento a evento) | `DATA QUERY tablename=…` → responde por **`POST /iclock/querydata`**; la clásica da **`Return=-629`** [V] |

### 2.1 Handshake (todas las generaciones)

```
GET /iclock/cdata?SN=NYU7252200456&options=all&pushver=3.1.2&DeviceType=acc&PushOptionsFlag=1
```

Respuesta del servidor (bloque `GET OPTION FROM:`): `Stamp=9999` (= "ya tengo
todo"; el histórico NUNCA llega por Stamp — se pide por comando), `Delay`,
`TransTimes`, `TransInterval`, `TransFlag`, `Realtime=1`, `Encrypt=0` [V].
`TransFlag` controla qué empuja el equipo espontáneamente (marcas, operlog,
enrolamientos/plantillas, fotos); en firmwares viejos es una lista nombrada
(`EnrollFP ChgFP FACE BioPhoto…`), en nuevos una máscara de bits [D].

### 2.2 Registro PUSH 3.x — la trampa del bucle infinito [V]

Tras el handshake, el equipo 3.x hace `POST /iclock/registry?SN=…` con su
ficha (`~DeviceName=SenseFace 2A,FirmVer=…,PushVersion=…`, pares coma-
separados con `~` opcional). **Si el servidor responde 404, el equipo
reintenta cada 15 s PARA SIEMPRE y jamás llega a `/getrequest` ni empuja una
marca** (síntoma: equipo "online" con 0 marcas y `ultimo_getrequest` NULL).
Respuesta esperada: `RegistryCode=<hasta 32 bytes>` (arbitrario; nosotros
usamos uno estable derivado del SN). Luego intercambia configuración en
`GET/POST /iclock/push` (ServerVersion, PushVersion, delays, TransTables,
Realtime, TimeoutSec) [V].

### 2.3 Ciclo de comandos (todas) [V]

```
GET /iclock/getrequest?SN=…      → "OK"  o  "C:<id>:<comando>" (campos con TAB)
POST /iclock/devicecmd            → "ID=<id>&Return=<n>&CMD=DATA"
```

`Return`: `0` OK · **positivo = conteo de registros** en consultas 3.x [V] ·
negativo = error: `-1` no soportado/sin datos, `-2` fallo, `-1002` sintaxis
inválida, `-629` comando clásico en firmware 3.x [V], `-1004` sintaxis 3.x en
firmware 2.4.1 [V]. **Ojo**: la respuesta del comando `INFO` viaja EN EL
MISMO body del devicecmd, después de la línea de ACK (§ 3.6).

## 3. Formatos de datos (con ejemplos reales capturados)

### 3.1 ATTLOG — marcas, protocolo clásico/2.4.1 [V]

`POST /iclock/cdata?SN=…&table=ATTLOG&Stamp=9999`, una marca por línea:

```
42<TAB>2026-05-30 08:42:11<TAB>0<TAB>1
pin      hora local            status verify
```

Dumps grandes llegan en lotes (~130 marcas / ~5,3 KB por POST, 1/s) con
`Count/PackCnt/PackIdx/CmdId` en el query [V].

### 3.2 rtlog / rtstate — tiempo real PUSH 3.x (DeviceType=acc) [V]

Un evento por POST, pares `clave=valor` con TAB. Línea real del SenseFace 2A:

```
time=2026-08-26 09:32:14	pin=4	cardno=0	eventaddr=1	event=3	inoutstatus=0	verifytype=1	index=58	sitecode=0	linkid=0	maskflag=0	temperature=0	convtemperature=0
```

`pin=0` = evento de puerta/alarma, no una marca. `rtstate` (cada pocos
segundos) es estado de puerta/sensor: ruido, se ignora.

### 3.3 querydata — respuesta a consultas 3.x [V]

`POST /iclock/querydata?SN=…&type=tabledata&cmdid=95&tablename=transaction&count=34&packcnt=1&packidx=1`

Tabla `user` (¡con nombres!):

```
user uid=1	cardno=3217281	pin=1	password=765885	group=1	starttime=0	endtime=0	name=Alejandro.Larrea	privilege=14	disable=0	verify=0
```

Tabla `transaction` (histórico):

```
transaction index=58	cardno=0	pin=4	verified=1	doorid=1	eventtype=0	inoutstate=0	time_second=856603934
```

### 3.4 time_second — la codificación de tiempo ZK acceso [V]

NO es epoch Unix. Meses fijos de 31 días, base 2000:

```
t = ((((año-2000)*12 + (mes-1))*31 + (día-1))*24 + hora)*3600 + min*60 + seg
decodificación: seg=t%60; t/=60; min=t%60; t/=60; hora=t%24; t/=24;
                día=t%31+1; t/=31; mes=t%12+1; año=t/12+2000
```

Verificado ida y vuelta contra marcas reales (856603934 = 2026-08-26
09:32:14).

### 3.5 BIODATA — plantillas biométricas [V]

El equipo las empuja espontáneamente al enrolar (si el TransFlag lo
habilita). Formato real capturado:

```
BIODATA Pin=1	No=0	Index=0	Valid=1	Duress=0	Type=9	MajorVer=40	MinorVer=1	Format=0	Tmp=<base64>
```

- `Type`: tipo biométrico (ver § 4.3). `No`: dedo/pose. `Format=0`: ZK.
- Tamaños reales: huella v13 ≈ 0,8–1,5 KB; cara VL 40.1 ≈ 14–27 KB [V].
- Escritura en el equipo: `DATA UPDATE BIODATA …` mismo formato [D].
- El equipo **rechaza** plantillas de `Type`/`MajorVer` que no soporta [D].

### 3.6 OPTIONS / INFO — la ficha del equipo [V]

El equipo empuja su ficha al reiniciar (`table=OPTIONS`, pares coma-
separados) o al recibir el comando `INFO` (respuesta **dentro del body del
devicecmd**). Campos clave: `DeviceName`, `FirmVer/FWVersion`, `Platform`,
`PushVersion`, `FPVersion`, `FaceVersion`, `MultiBioVersion`,
`MultiBioDataSupport`, `MultiBioPhotoSupport`, `Max*Count` (capacidades),
`MaxPackageSize` (SenseFace: 2 MB — una plantilla facial cabe sobrada en un
comando) [V].

### 3.7 BIOPHOTO — la foto de enrolamiento [D]

```
DATA UPDATE BIOPHOTO PIN=1	Type=9	Size=<bytes>	Format=0	PostBackTmpFlag=1	Content=<JPG base64>
```

Requisitos: JPG < 365 KB, ideal 600×800, lados < 1366 px. `PostBackTmpFlag=1`
= el equipo devuelve la plantilla que generó. `Url=` permite que el equipo
descargue la foto por HTTP en vez de recibirla inline.

## 4. Algoritmos y versiones: el mapa del mercado

### 4.1 Huella — ZKFinger

| Versión | Era / sensor | Equipos típicos |
| --- | --- | --- |
| VX9.0 | pre-2012 B/N | F18 (dual 9/10) [D] |
| **VX10.0** | el estándar de una década; sensores ópticos y SilkID | K40, K50, U160/U300, iClock260-990, F21, F22 (sensor BioID), WL30, G2, MB160/360/460, uFace800, **MB10-VL y MB20-VL [V]**, SpeedFace-V3L, enroladores USB (Live20R/SLK20R/ZK9500) [D] |
| V12.0 | línea Green Label / SilkID | G4/G4L [D] |
| **V13.0** | equipos de luz visible recientes ("V13 estándar / V10 opcional" de fábrica) | **SenseFace 2A, M2F PRO-UD [V]**, SenseFace 3/4/7, M2F PRO-LR, SpeedFace-V5L (según variante regional) [D] |

Notas: "BioID" es el nombre del **sensor**, no del algoritmo [D]. **No hay
conversión entre versiones** — solo existe ZK10→ISO/ANSI (unidireccional)
[D]. La vía oficial para convivir con flota v10 es pedir el equipo nuevo con
algoritmo V10 de fábrica, no convertir plantillas [D].

### 4.2 Cara — dos mundos

**Infrarrojo (NIR), ZKFace VX7.0** — enrolamiento posando, plantilla tipo 2:
uFace800, MultiBio800, iFace302/402/702/800, MB160/360/460, SFace900,
VF380/680, FA1000 [D]. Incompatible con TODO lo demás; ni BioPhoto sirve
(requiere enrolamiento presencial) [D].

**Luz visible (VL)** — deep learning, plantilla tipo 9. La versión de la
ficha se mapea al wire **multiplicando por 10** (V4.0 → `MajorVer=40
MinorVer=1` = "40.1") [V]:

| Versión ficha | Wire | Equipos |
| --- | --- | --- |
| V3.5/3.8 | 35.x | EFace10, **MB10-VL y MB20-VL [V]** (35.4) |
| V3.9 (o 3.6 según ficha) | 39.x | SpeedFace-V5L |
| **V4.0** | **40.1 [V]** | **SenseFace 2A, M2F PRO-UD [V]**, SenseFace 3/4/7A, M2-LR/M2F PRO-LR |
| V5.8 / 5.95 | 58.x | SpeedFace M4, ProFace X |
| V3.7 | 37.x | SenseFace 7 "big capacity 50k" (⚠ rompe compatibilidad con el resto de la familia 4.0) |
| V12 | — | uFace800 Plus (cara+palma) |

⚠ Las fichas técnicas **varían por región y revisión** (V5L: 3.6 vs 3.9; G4:
5.6 vs 10.0). La única verdad operativa es el `MultiBioVersion` que reporta
el equipo real [V].

### 4.3 Índices MultiBio (posiciones separadas por `:`)

`0` general · `1` **huella** [V] · `2` **cara NIR** [D] · `3` voz · `4` iris ·
`5` retina · `6` palma impresa · `7` vena de dedo · `8` palma NIR [I] ·
`9` **cara luz visible** [V] · `10` palma luz visible [D].

Ejemplo real (SenseFace 2A): `MultiBioVersion=0:13.0:0:0:0:0:0:0:0:40.1` =
huella ZKFinger 13 + cara VL 40.1. `MultiBioDataSupport` (0/1 por posición) =
qué plantillas puede subir/recibir; `MultiBioPhotoSupport` posición 9 = 1 →
soporta BioPhoto [V].

### 4.4 Reglas de compatibilidad (síntesis)

1. Plantilla viaja solo entre **mismo tipo + misma versión** [D][V].
2. Cara VL entre versiones distintas: **puente BioPhoto** — la foto es
   neutral al algoritmo; cada equipo genera su plantilla local [D]. Es lo que
   BioTime hace ("distribute face images directly from the software") y
   nuestra estrategia (ADR-017).
3. Huella entre versiones: sin puente (no existe "foto de huella") [D].
4. NIR es una isla total [D].

## 5. Sincronización entre equipos (cómo lo hace el ecosistema oficial)

- **BioTime** organiza por **áreas**: enrolás en un equipo del área → sube al
  servidor → se redistribuye a los demás equipos del área (usuarios +
  plantillas + BioPhoto) [D].
- Comandos por generación: clásico `DATA UPDATE FINGERTMP PIN=…\tFID=…\tTMP=…`
  y `DATA UPDATE FACE …`; 3.x `DATA UPDATE biodata …` y `DATA UPDATE
  biophoto …` [D]. Usuarios: `DATA UPDATE USERINFO` (clásico) / `user` (3.x);
  los legados `USER ADD/DEL` devuelven `-1002` en equipos reales [D].
- BioTime **borra la plantilla en el destino antes de escribir** la nueva —
  un corte a mitad deja a la persona sin acceso. Nuestro ADR-019 lo invierte:
  escribir → verificar (ACK + `DATA COUNT`) → recién tocar lo viejo.
- Auditoría de consistencia: `DATA COUNT tablename=…` devuelve conteos por
  tabla/tipo [D].

## 6. Nuestra flota, medida (2026-08-27) [V]

| Equipo | Modelo | Push | Huella | Cara | BioPhoto | Capacidades |
| --- | --- | --- | --- | --- | --- | --- |
| Santa Cruz | SenseFace 2A | 3.1.2 | 13.0 | 40.1 | ✔ | 3000 huellas / 1500 caras / `MaxPackageSize` 2 MB |
| El Alto Ceibo ×2 | M2F PRO-UD | 2.4.1 | 13.0 | 40.1 | ✔ | 10 usuarios visibles en OPTIONS (revisar unidades) |
| La Paz Illampu | MB20-VL | clásico (fw `3.0.6S`) | 10.0 | 35.4 | ✔ | 30 usuarios, 121 huellas, 28 caras |
| Almacén Central | MB10-VL | clásico (fw `3.0.6S`) | 10.0 | 35.4 | ✔ | 11 usuarios, 39 huellas, 9 caras |

Consecuencia: **cara cubre a los 5** (dos grupos de versión + BioPhoto);
huella forma dos islas (v10: MB-VL entre sí · v13: SenseFace/M2F entre sí).
⚠ Los `Max*Count` de OPTIONS parecen venir en unidades no obvias (miles o
centenas según campo) — verificar contra ficha antes de usarlos como límite
duro.

## 7. Catálogo de trampas (todas vistas en carne propia) [V]

1. `Stamp=9999` en el handshake = el equipo NO empuja histórico solo; se pide
   por comando (lección V1, sigue vigente).
2. Equipo 3.x + registry 404 = bucle infinito, 0 marcas, online engañoso.
3. `pushver` presente ≠ habla 3.x: los 2.4.1 rechazan `tablename=` con
   `-1004`. Detectar por versión **mayor**.
4. Firmware 3.x rechaza sintaxis clásica con `-629`.
5. En consultas 3.x, `Return` positivo es el CONTEO, no un error.
6. Las marcas de un `DeviceType=acc` llegan como `rtlog`, no ATTLOG; y
   `pin=0` es puerta, no persona.
7. `time_second` usa meses de 31 días, no epoch.
8. La respuesta de `INFO` viaja dentro del body del `devicecmd`, no como
   push aparte.
9. Responder `OK` a una tabla que no parseás = el equipo la da por entregada
   (datos perdidos hasta re-consultar). Loguear TODO lo desconocido con
   preview (ADR-015).
10. Las fichas técnicas mienten por región/lote; el equipo real no.

## 8. Privacidad (marco para la fase de bóveda)

Lineamientos ZKTeco + práctica: consentimiento informado; uso limitado a
asistencia/acceso; plantillas = 10–50 puntos característicos cifrados, no
reversibles a la imagen; retención mínima y purga al desvincular; el operador
(nosotros/el cliente) es responsable del cumplimiento local. En nuestro plan:
cifrado en reposo con clave fuera del repo y cláusula contractual (ADR-018).

## 10. Control remoto del equipo (investigación 2026-08-28)

Sí: el mismo canal de comandos (`C:<id>:…` por `/getrequest`, ACK por
`/devicecmd`) administra el equipo. Lo que se puede hacer, por generación:

### 10.1 Hora y zona horaria — la trampa del +1h [V]

- **2.x / clásico (M2F PRO-UD, MB10/MB20-VL): NO hay comando de hora.** El
  equipo sincroniza su reloj solo con el header HTTP `Date:` (GMT) de cada
  respuesta del servidor y lo convierte a local con el **`TimeZone=`** del
  handshake. Si el servidor no manda `TimeZone`, usa la zona configurada en
  el equipo — los M2F vienen de fábrica en GMT-3 → marcaban todo **+1h**, y
  corregir el reloj a mano no sirve: se vuelve a sincronizar. Fix: el
  receptor manda `TimeZone=-4` (derivado de la zona de la sucursal). Formato
  [D]: entero; entre -12 y 12 = horas, fuera de ±60 = minutos (330 = +5:30).
- **3.x (SenseFace 2A)**: además existe `SET OPTIONS DateTime=<t>` con `t` en
  la **misma codificación de 31 días** de `time_second` (§ 3.4) — el
  ejemplo oficial `583080894` decodifica a 2018-02-22, no es epoch Unix [D].
  Opcional `,ServerTZ=-0400`. Verificar con `SHELL date`.
- Auditoría universal del reloj: `SHELL date` responde
  `Return=<exit code>` + `Content=<salida>` en las tres generaciones [D];
  y el receptor ya mide el desfase en cada marca (`clockOffsetS`).

### 10.2 Comandos de administración [D] (sintaxis exacta)

| Acción | 2.x / clásico | 3.x |
| --- | --- | --- |
| Reiniciar | `REBOOT` (debe ser el último de la tanda) | `CONTROL DEVICE 03000000` (`REBOOT` suele aceptarse) |
| Ficha del equipo | `INFO` (respuesta en el body del devicecmd) | `GET OPTIONS ~DeviceName,FirmVer,…` → llega por `querydata?type=options` |
| Fijar opción | `SET OPTION Clave=Valor` (una sola) + `RELOAD OPTIONS` | `SET OPTIONS a=1,b=2` (varias, plural) |
| Forzar re-subida | `CHECK` (solo con Stamp=0), `LOG` (manda lo nuevo ya) | ídem |
| Auditar marcas | `VERIFY SUM ATTLOG StartTime=…\tEndTime=…` → `AttlogSum=N` | `DATA COUNT` |
| Borrar | `CLEAR LOG` / `CLEAR PHOTO` / `CLEAR BIODATA` / `CLEAR DATA` (todo, irreversible) | `DATA DELETE user Pin=*`, `DATA DELETE transaction *` |
| Abrir puerta / alarma | `AC_UNLOCK` / `AC_UNALARM` | `CONTROL DEVICE 01010105` / `02010000` |
| Enrolar a distancia | `ENROLL_FP PIN=4\tFID=0\tRETRY=3\tOVERWRITE=1`, `ENROLL_BIO TYPE=9\tPIN=4\tRETRY=3\tOVERWRITE=1` (9 = cara VL) | `ENROLL_BIO TYPE=9 NO=0 PIN=4 RETRY=3 OVERWRITE=1 MODE=1` |
| Archivos | `GetFile <ruta>`, `PutFile <url>\t<destino>` | ídem |
| Shell Linux | `SHELL <cmd>` — RCE total (CVE-2023-3938…), solo para diagnóstico (`date`, `df`, `uptime`) | ídem |

Trampas: `SET OPTION` (singular, 2.x) vs `SET OPTIONS` (plural, 3.x) —
mezclarlos da `-1002`; el eco del ACK cambia (`CLEAR_LOG`, `Shell`);
`INFO`/`SHELL`/`GetFile` responden multilínea; `ENROLL_*` bloquea la
pantalla del equipo hasta RETRY/timeout y sus códigos positivos (2 ya
existe, 4 falló, 5 ya está en otro usuario, 6 cancelado, 7 ocupado) NO son
éxito. Códigos generales: `-1` parámetro, `-10` PIN inexistente, `-1001`
capacidad, `-1002` no soportado, `-1003` timeout, `-1004` inconsistente con
la config, `-1005` ocupado, `-1006` muy largo.

### 10.3 Actualización de firmware [D]

- Comando: `UPGRADE checksum=<md5>,size=<bytes>,url=http://…/emfw.cfg`; con
  `type=1` el equipo descarga la URL directo, y `supportsubcontracting=1`
  (equipos con `SubcontractingUpgradeFunOn=1` — los 5 nuestros) la baja por
  trozos de 1 MB con `Range`. El archivo nunca va inline. `Return=0` solo
  confirma recepción: verificar `FirmVer` con `INFO` tras el reinicio. Es lo
  que hace BioTime en *Device → Upgrade Firmware*.
- Alternativa oficial: pendrive FAT32 con `emfw.cfg` en la raíz → menú
  *Sistema → Actualizar por USB*.
- **El firmware sale solo del distribuidor/soporte**, para la variante exacta
  de hardware (`ZMM510-NF28VA`, `ZAM70-NF24HA`…); variante equivocada =
  riesgo de brick sin recovery documentado. No hay portal público.
- **Un firmware NO cambia la versión del algoritmo biométrico**: huella v13
  y cara 4.0 existen solo en la plataforma ZAM70/ZAM180 (512 MB RAM, 8 GB);
  los ZMM510 (MB-VL, 256 MB) se quedan en v10 / 3.5. ZKTeco lo vende como
  SKU distinto. Para subir de generación hay que cambiar el hardware — lo
  que confirma BioPhoto como puente para caras (ADR-017).

### 10.4 Lo que BioTime expone en su menú Device (referencia de producto)

Reboot · Read Information · Enroll Remotely · Upgrade Firmware · Daylight
Saving · Clear Attendance/Photo/All · Upload User Data / Transactions ·
Cancel Alarm · zona horaria en la ficha del equipo (no tiene botón "sync
time": confía en `Date` + `TimeZone`).

## 11. Fuentes

- FAQ oficial ZKTeco: <https://www.zkteco.com/en/faq>
- Manual ZKBio Time: <https://zkteco.co.za/wp-content/uploads/2025/06/ZKBio-Time_User-Manual_20240924.pdf>
- Protocolo PUSH (Attendance 2020, PUSH SDK v2/v3): <https://www.scribd.com/document/604032067/Attendance-PUSH-Communication-Protocol-20200325>, <https://www.scribd.com/document/928673666/ZKTeco-PUSH-Protocol-Commands>
- Comandos con ejemplos (TA Push SDK): <https://smartid.com.vn/goi-y-cau-lenh-lap-trinh-dieu-khien-trong-ta-push-sdk-danh-cho-cac-may-cham-cong-kiem-soat-ra-vao-zkteco.html>
- Implementaciones de referencia: <https://github.com/ecosoft-frappe/thai_zkt>, <https://github.com/s0x90/zkteco-adms>, <https://pypi.org/project/iclockhelper/>
- ZKFinger 10 User Guide / FingerTec (incompatibilidad de versiones): <https://www.fingertectips.com/2012/08/fingerprint-templates-storage-for.html>
- Fichas: SenseFace 2A/3/4/7, M2-LR/M2F PRO, SpeedFace V3L/V5L/M4, ProFace X, uFace800(+), G4, EFace10 — en zkteco.com, zkteco-ea.com, zkteco.systems, zkteco.eg, zkteco.co.id
- Lineamientos de datos biométricos: <https://www.zkteco.com/en/notices/Guidelines-on-the-Use-of-Biometric-Data>
- Spec oficial Attendance PUSH V4.0 (2.2.14→2.4.1, TimeZone/Date, comandos): <https://gitcode.com/Open-source-documentation-tutorial/715e1> · HTTP PUSH SDK 2.0.1 · Security PUSH 3.1.2 (UPGRADE, CONTROL DEVICE)
- Codificación de DateTime (código de producción): <https://github.com/RodrigoAWeber/example-zkteco-push-protocol-communication>
- SHELL como RCE (Kaspersky Securelist): <https://securelist.com/biometric-terminal-vulnerabilities/112800/>
- ZKBio Time 8 manual (menú Device, Upgrade Firmware): <https://www.zkteco-ea.com/wp-content/uploads/2023/04/ZKBioTime-User-Manual-20230315.pdf>
- Y la fuente primaria de todo lo **[V]**: los logs del receptor V2 en
  producción (2026-08-20 → 2026-08-27), con los payloads crudos citados en
  este documento.
