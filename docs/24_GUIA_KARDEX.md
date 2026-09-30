# Guía del kardex y el legajo

El **kardex** junta en una página todo lo de una persona, para tomar
decisiones y para imprimir. El **legajo** es su carpeta de documentos. Los
dos funcionan con o sin la integración con el ERP. La decisión está en el
ADR-054.

## Dónde está

- **Kardex:** en **Empleados**, botón "Kardex" de cada fila, o en la ficha
  del trabajador, "Ver kardex".
  - Lo ve quien tiene el permiso **"Kardex del personal"** (`kardex.ver`). De
    fábrica lo tienen RRHH y admin. Se puede dar a otros en Configuración →
    Permisos, y alcanza a toda la empresa.
- **Legajo:**
  - en el kardex;
  - en la ficha: RRHH lo ve y lo ordena;
  - en Mi perfil: la persona ve el suyo, solo para mirar.

## Qué muestra el kardex

| Parte | Qué hay | De dónde sale |
|---|---|---|
| Cabecera | Nombre completo, cargo, área, sucursal, estado, ingreso y antigüedad, contrato, a quién reporta, quién aprueba sus permisos, usuario, ERP, carnet, nacimiento | La ficha y el organigrama |
| Indicadores | Asistencia %, puntualidad %, salidas tempranas, horas trabajadas y extras, saldo de vacaciones | El motor de Reportes, del período elegido |
| Mes a mes | Días con marca, faltas, retrasos y minutos, salidas temprano, horas, extras, días con permiso, asistencia y puntualidad de cada mes | El motor de Reportes, un mes por vez |
| Vacaciones | Saldo, ganados, tomados, las últimas gestiones y las alertas | El cálculo de vacaciones (ley boliviana) |
| Permisos | Los del período y los que esperan aprobación, con un enlace a cada uno | Permisos |
| Sueldo | Con la integración: "Sueldo y aportes" y "Otros datos del ERP". Sin ella: el salario de la ficha | El ERP (ADR-053) o la ficha |
| Legajo | Los documentos de la persona | El legajo |
| Historial | Cambios de cargo y de rol, ficha editada, datos traídos del ERP, marcas a mano, permisos y legajo, con quién y cuándo | La auditoría |

- **Cómo se calculan los porcentajes:**
  - **asistencia:** días con marca / (días con marca + faltas). Un día con
    permiso no es falta;
  - **puntualidad:** días que llegó sin retraso / días con marca.
- **El período:** por defecto, los últimos 12 meses (del 1 del mes de hace 11
  meses a hoy). También "Este año", "Año pasado" u otras fechas.
- **Imprimir:** los botones y el formulario del legajo no salen en el papel.

## El legajo

- **Tipos de documento:** contrato, carnet de identidad, hoja de vida, título
  o formación, certificado, memorándum, evaluación, baja o finiquito, y
  otro.
- **Cada documento tiene:** título, nota, fecha del documento y, si vence,
  fecha de vencimiento.
  - **Vencido:** en rojo.
  - **Por vencer:** en los próximos 30 días, en amarillo.
- **Archivo:** PDF, JPG, PNG o WebP, hasta 10 MB. Un PDF se revisa por dentro:
  si no lo es, se rechaza.
- **No se borra:** se **archiva**. "Ver archivados" los muestra y se pueden
  recuperar.
- **Quién hace qué:**
  - **RRHH** (`fichas.gestionar`) sube, edita y archiva;
  - **quien ve el kardex** mira todos;
  - **la persona** mira los suyos.
- **Auditoría:** subir, editar y archivar quedan registrados y aparecen en el
  historial del kardex.

## Límites

- **Los documentos del legajo viven en la app:** no se adjuntan a la ficha
  del ERP.
- **El kardex no guarda nada:** lo calcula al abrirlo. Si cambian las marcas o
  los permisos, cambia.
- **Un jefe no ve el kardex de su gente** si no tiene el permiso, y el
  permiso alcanza a toda la empresa, no solo a su equipo.
