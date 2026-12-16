# Guía del tablón de Anuncios (qué puede hacer y hasta dónde)

Estado al 2026-09-29, `master` 74177b2 (ADR-030 a ADR-032, ADR-034, ADR-037 y
ADR-039). Es el muro interno de la empresa: una columna de publicaciones,
estilo red social.

## 1. Qué hay en la pantalla

- **Encabezado:** "Anuncios", un buscador y **Publicar** (para quien puede
  publicar, ver §2).
- **Izquierda:**
  - Los filtros con su conteo: Todos, Sin leer, Fijados, Eventos, Mis
    publicaciones y Archivados.
  - Las **áreas**: tocar una filtra junto con el filtro elegido, y tocarla de
    nuevo la quita.
- **Centro:**
  - **Composer:** Foto (las fotos elegidas entran directo al editor), Video
    (enlace de YouTube), Evento y a quién le llega.
  - **Cada publicación, como "Hilos" (plan de Anuncios fase 2, 2026-10-19;
    la misma anatomía que la app, ADR-075):**
    - cabecera: autor con foto, "Nuevo" en azul si no la leíste, y debajo
      "lugar o área · hace cuánto"; el cuerpo va con la sangría del avatar;
    - "Fijado" chico, título, texto con "Ver más" (4 renglones);
    - el video como miniatura con el botón rojo y "YouTube"; al tocar se
      reproduce ahí mismo; la foto 16:9 con su encuadre, contador "1/3" y
      flechas al pasar el mouse; **doble clic en la foto = ❤️**;
    - lectura obligatoria ("Fijado · Lectura obligatoria", barra y
      Confirmar), la encuesta (ver §6) y el evento como mini hoja de
      calendario: "Viernes 23 · 12:30", lugar, "faltan 4 días", "N van" y
      **Asistiré / ✓ Asistirás** (es lo mismo que agregarlo a tu agenda,
      ADR-038);
    - los íconos ♥ 💬 ➤ … 🔖: el corazón reacciona con ❤️ (o quita lo que
      haya) y, si dejas el mouse encima, salen las ocho reacciones; 💬 abre
      las respuestas; ➤ copia el enlace; 🔖 guarda;
    - la línea "12 reacciones · 3 respuestas · Visto por X de Y" (lo último
      solo para quien publicó);
    - **la última respuesta cuelga del hilo** (avatar chico unido al tuyo
      por una línea); tocarla abre todas las respuestas y la caja para
      escribir, que ya no está siempre abierta.
  - **Menú "…":** editar, fijar, archivar o borrar, para quien publicó.
    "Abrir en grande" y "Copiar enlace" están para todos.
- **Derecha:** próximos eventos, "¿Quién leyó lo mío?" y cumpleaños de los
  próximos 30 días.
- **Detalle en grande:** se abre con el título o la foto y tiene enlace propio
  (`/anuncios?id=ID`), el mismo que usan los avisos de la campanita. Tiene la
  anatomía del detalle de Instagram (2026-10-19): con foto o video ocupa casi
  toda la ventana, la media va sobre negro a la izquierda (la galería completa,
  con flechas y puntos) y a la derecha la conversación: cabecera con el menú
  "…", el anuncio como primera entrada, los comentarios, y abajo las acciones
  (♥ con las reacciones al pasar el mouse y quién reaccionó, comentar, copiar
  el enlace, guardar), "N reacciones · Visto por X de Y", la fecha y el cuadro
  "Agrega un comentario…". La X queda afuera, arriba a la derecha; tocar afuera
  o Escape cierra. Sin media, lo mismo en una columna. Además:
  - `/anuncios?nuevo=1` abre el composer.
  - `/anuncios?editar=ID` abre la edición.

## 2. Quién publica y a quién le llega

- **Anuncios para mi equipo** (`anuncios.equipo`, jefes de fábrica): publica
  en las áreas donde tiene gente a cargo.
- **Anuncios para toda la empresa** (`anuncios.empresa`, RR.HH. y admin de
  fábrica): publica para todos o para cualquier área, y puede editar o borrar
  anuncios ajenos.
- Cada anuncio va a **toda la empresa o a un área**.
- El filtro por área de la izquierda solo acota lo que ya ves; no cambia quién
  ve qué.
- La lectura confirmada ("Visto por X de Y") cuenta sobre esa audiencia.

Los permisos se ajustan por rol o por usuario en Configuración → Permisos
(ADR-029).

## 3. Fotos y rendimiento

- Al publicar, el navegador arma una versión de 1080 px de cada foto, que la
  API guarda en `anuncio_foto.miniatura`. El muro y el Inicio la piden con
  `?tam=vista`, y el detalle y el visor usan la original.
- Con 2000 anuncios cargados, el muro pide unos 0,1 MB de fotos al abrir y la
  API responde en unos 15 ms (ADR-039).
- Las fotos viejas, sin versión chica, se sirven como antes.

## 4. Para probar en dev

- Para publicar para todos, usa `admin@gemmatex.com.bo`. Para publicar solo
  en su área, cualquier jefe (por ejemplo, `victor.manuel@gemmatex.com`).
- **Carga de 2000 anuncios:**
  - Cargar con `scripts/dev/carga-anuncios-2000.sql` y deshacer con
    `carga-anuncios-2000-limpiar.sql`.
  - Están en el checkout principal y no en el repo. **Solo dev.**

## 5. Hasta dónde llega (límites hoy)

- **Área como pastilla de color:** va como punto (preferencia del usuario).
- **"Fijado por …":** la API no guarda quién fijó; dice "Fijado".
- **No existen en el backend:**
  - "Asistiré" con lista de asistentes;
  - "Me gusta / Responder" en comentarios;
  - "Saludar" en cumpleaños.
- **Duración de los videos:** YouTube no la da sin su API.
- **Fotos en la base:** 2000 anuncios suman unos 370 MB, que pesan en los
  respaldos. Llevarlas a disco o a un almacenamiento de objetos es un cambio
  pendiente.
- **Avisos de la campanita:** se acumulan (uno por persona por anuncio).
  Conviene limpiar los leídos viejos.

## 6. Encuesta, lectura obligatoria y guardados (ADR-075, 2026-10-17)

- **Encuesta:** al publicar, "Es una encuesta" con 2 a 5 opciones y, si se
  quiere, hasta qué día se vota. Cada persona vota una opción (y la puede
  cambiar hasta el cierre); después ve las barras con el %. Las opciones se
  pueden editar mientras nadie haya votado. En la web, la encuesta del
  tablón del Inicio va en el mismo marco 16:9 que la foto o el texto y se
  vota ahí (2026-10-19); en la app el tablón solo señala "Encuesta · N
  votos" y se vota en el muro.
- **Lectura obligatoria:** una casilla junto a "Fijar arriba". El anuncio
  muestra "Leído por X de Y" y el botón "Confirmar lectura"; quien publica
  sigue viendo quién lo vio y quién falta. En la app, el de lectura
  obligatoria sin confirmar va arriba del muro hasta que se confirma.
- **Guardados:** el botón "Guardar" en cada publicación y el filtro
  "Guardados" (solo los de uno).
- **Video:** sigue siendo el enlace de YouTube en el texto. La app muestra la
  miniatura y abre YouTube.
- **"N van":** cuántos sumaron el evento a su agenda (lo muestra la app).

## 7. Qué se puede publicar y el texto con fondo (ADR-078, 2026-10-19)

Al tocar **Publicar**, lo primero es **"¿Qué quieres publicar?"**:

| Tipo | Qué lleva | Cómo se ve |
|---|---|---|
| **Texto** | título y texto (los enlaces se tocan) | título, texto con "Ver más" |
| **Texto con fondo** | un mensaje de hasta 280 letras sobre un fondo de la marca (Azul, Azul y verde, Verde, Noche, Morado, Cálido) o un color propio, con el color del texto a elección; el título es opcional | el mensaje centrado y grande en el marco 16:9, igual en el muro, el detalle, el tablón del Inicio y la app; vista previa antes de publicar |
| **Fotos** | hasta 4 fotos, con su texto | foto 16:9 con contador y flechas; doble clic = ❤️ |
| **Video** | el enlace de YouTube en el texto | miniatura con el botón rojo; se reproduce ahí mismo (en la app abre YouTube) |
| **Evento** | un día o el primero y el último (el mismo calendario de Solicitudes), hora y lugar | mini hoja de calendario, "Viernes 23" o "23 – 25 oct", "faltan N días" / "en curso", "N van", Asistiré |
| **Encuesta** | de 2 a 5 opciones y, si se quiere, el cierre | barras redondeadas con el círculo a la izquierda (sin píldoras); al votar, se llenan con el % |

Lectura obligatoria y "Fijar arriba" son marcas que se le ponen a cualquiera
(menos las fotos, el evento y la encuesta al texto con fondo, que no los
lleva). Los atajos del composer (Foto, Video, Evento, Encuesta) saltan ese
paso. Al editar, el tipo ya viene elegido.

## 8. Amigo invisible (ADR-142, 2026-12-16)

Para la dinámica de regalos de fin de año. El sorteo lo hace RR.HH. por su cuenta; la app
solo le dice a cada persona a quién le regala.

- **Dónde:** Anuncios → botón **Amigo invisible**. Lo ven quienes tienen el permiso
  **Amigo invisible** (`anuncios.amigo_invisible`): de fábrica RR.HH. y el admin. No basta
  con publicar para toda la empresa, porque en producción los trabajadores también publican
  y quien entra a esta pantalla ve todas las parejas.
- **Cargar:**
  1. Pegar la lista, una pareja por línea: quién regala y a quién. Pueden ser las columnas
     copiadas de Excel, con o sin el número y los títulos, o los nombres con `->`, `;` o
     ` - ` en medio. **Llenar con la lista**:
     - busca en todas las sucursales y marca las que entran;
     - deja afuera a quien no está en la lista;
     - lee los nombres sin importar mayúsculas ni tildes, con una letra de diferencia
       («PATRICA» por «Patricia») o con el nombre corto de la app («Mauricio.Ramos»);
     - si hay dos registros con el mismo nombre (la misma persona en dos biométricos),
       elige el que tiene cuenta;
     - si alguien no está en la app, entra con su nombre: a quien le toca regalarle
       recibe su anuncio con ese nombre, y a esa persona se le dice en persona.
     En **Revisa** quedan las lecturas distintas y quien no está en la app; en **No se
     cargaron**, las líneas sin dos nombres o con un nombre que tienen varias personas.
     Sin lista, se marcan las sucursales y se elige a mano. Con **Agregar** entra alguien
     que no está en la app.
  2. Revisar la tabla. Cada persona tiene su «Le regala a», y quien no entra se desmarca.
  3. Revisar el título (de fábrica «Intercambio navideño»; sale en el aviso, así que sin
     nombres) y escribir el mensaje con la fecha del intercambio y el monto.
  4. **Enviar**.
- **Qué controla antes de enviar:**
  - nadie se regala a sí mismo;
  - todos regalan y todos reciben una sola vez;
  - nadie está en otro amigo invisible sin terminar.
- **Qué recibe cada persona:**
  - Un anuncio **fijado arriba** que solo ve ella, con el texto: «Te tocó regalarle a
    Nombre (Cargo)», el mensaje y «Solo tú ves este anuncio». En la web dice «Fijado ·
    Solo para ti». No lleva comentarios.
  - Un aviso que no dice el nombre (se ve con el celular bloqueado) y dice dónde mirar:
    el título del anuncio y «Mira a quién le regalas: está fijado arriba en Anuncios. Nadie
    más lo ve.». Al tocarlo abre el anuncio. Le llega a todos, aunque hayan apagado
    «Anuncios nuevos». La pantalla lo muestra en la vista previa.
- **Quién ve las parejas:**
  - Nadie más ve ese anuncio, ni RR.HH. en el muro.
  - Las parejas se ven en la pantalla de Amigo invisible (**Ver parejas**), con «Lo vio» o
    «Todavía no».
  - Quien no tiene cuenta queda como «Sin cuenta: díselo en persona».
- **Terminar:** después del intercambio, **Terminar** archiva los anuncios y salen del muro
  de cada persona.
- **En la app del celular:** el anuncio se ve arriba, como cualquier fijado, sin APK
  nuevo. Debajo del autor dice «Solo para ti»: la API se lo manda como nombre del área. La
  casilla de comentar aparece, pero la API no deja comentar.
