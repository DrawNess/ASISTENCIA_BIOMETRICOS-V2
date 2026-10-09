/// Los datos que la app lee de la API (docs/30_API_APP_MOVIL.md). Solo los
/// campos que se usan; lo demás se ignora.
library;

typedef Json = Map<String, dynamic>;

String? texto(dynamic v) => v?.toString();
int entero(dynamic v) => v is int ? v : (v is num ? v.toInt() : int.tryParse('$v') ?? 0);
double numero(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
bool siNo(dynamic v) => v == true;
List<Json> lista(dynamic v) =>
    v is List ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : const [];
List<String> textos(dynamic v) => v is List ? v.map((e) => '$e').toList() : const [];

/// Las columnas de solo fecha llegan como "2026-10-09T00:00:00.000Z": valen los 10 primeros caracteres.
String? fechaDe(dynamic v) {
  final t = texto(v);
  return t == null || t.length < 10 ? t : t.substring(0, 10);
}

class Usuario {
  Usuario({
    required this.id,
    required this.email,
    required this.rol,
    required this.nombreCompleto,
    required this.empleadoId,
    required this.permisos,
  });

  factory Usuario.desde(Json j) => Usuario(
    id: entero(j['id']),
    email: texto(j['email']) ?? '',
    rol: texto(j['rol']) ?? 'trabajador',
    nombreCompleto: texto(j['nombreCompleto']),
    empleadoId: j['empleadoId'] == null ? null : entero(j['empleadoId']),
    permisos: textos(j['permisos']),
  );

  final int id;
  final String email;
  final String rol;
  final String? nombreCompleto;
  final int? empleadoId;
  final List<String> permisos;

  bool tiene(String p) => permisos.contains(p);
  String get nombre => (nombreCompleto?.trim().isNotEmpty ?? false) ? nombreCompleto!.trim() : email;
  String get primerNombre => nombre.split(RegExp(r'\s+')).first;

  /// Revisa marcas de afuera: su gente (jefe) o todos (RRHH).
  bool get revisaMarcasFuera => tiene('marcas.fuera.revisar') || tiene('permisos.aprobar');

  /// Ve la bandeja de aprobación.
  bool get apruebaAlgo => rol != 'trabajador' || tiene('adelantos.aprobar') || tiene('permisos.aprobar');
}

/// El celular de la sesión: si puede marcar fuera de la oficina desde aquí.
class EstadoCelular {
  EstadoCelular({
    required this.estado,
    required this.nombre,
    required this.puedeMarcar,
    required this.marcaFuera,
    required this.mensaje,
    this.otroActivo,
  });

  factory EstadoCelular.desde(Json j) {
    final c = j['celular'] is Map ? Map<String, dynamic>.from(j['celular']) : null;
    final otro = j['otroActivo'] is Map ? Map<String, dynamic>.from(j['otroActivo']) : null;
    return EstadoCelular(
      estado: texto(c?['estado']),
      nombre: texto(c?['nombre']),
      puedeMarcar: siNo(j['puedeMarcar']),
      marcaFuera: siNo(j['marcaFuera']),
      mensaje: texto(j['mensaje']) ?? '',
      otroActivo: texto(otro?['nombre']),
    );
  }

  final String? estado;
  final String? nombre;
  final bool puedeMarcar;
  final bool marcaFuera;
  final String mensaje;
  final String? otroActivo;

  bool get puedePedirCambio => estado == 'inactivo' || estado == 'rechazado' || estado == 'revocado';
}

// ---------------------------------------------------------------- asistencia

class Asignacion {
  Asignacion(this.rol, this.esperado, this.marca);
  final String rol;
  final String esperado;
  final String? marca;

  String get nombre => switch (rol) {
    'entrada_jornada' => 'Entrada',
    'salida_descanso' => 'Salida al almuerzo',
    'entrada_descanso' => 'Vuelta del almuerzo',
    'salida_jornada' => 'Salida',
    _ => rol,
  };
}

class DiaAsistencia {
  DiaAsistencia.desde(Json j)
    : fecha = fechaDe(j['fecha']) ?? '',
      turno = texto(j['turnoNombre']),
      laborable = siNo(j['laborable']),
      feriado = texto(j['feriadoNombre']),
      permiso = siNo(j['permiso']),
      permisoTipo = texto(j['permisoTipo']),
      permisoId = j['permisoId'] == null ? null : entero(j['permisoId']),
      nMarcas = entero(j['nMarcas']),
      asignaciones = lista(j['asignaciones'])
          .map((a) => Asignacion(texto(a['rol']) ?? '', texto(a['esperado']) ?? '', texto(a['marca'])))
          .toList(),
      huerfanas = textos(j['huerfanas']),
      retrasoMin = entero(j['retrasoMin']),
      saleTempranoMin = entero(j['saleTempranoMin']),
      horasTrabajadas = numero(j['horasTrabajadas']),
      horasEsperadas = numero(j['horasEsperadas']),
      extrasHoras = numero(j['extrasHoras']),
      revisar = siNo(j['revisar']);

  final String fecha;
  final String? turno;
  final bool laborable;
  final String? feriado;
  final bool permiso;
  final String? permisoTipo;
  final int? permisoId;
  final int nMarcas;
  final List<Asignacion> asignaciones;
  final List<String> huerfanas;
  final int retrasoMin;
  final int saleTempranoMin;
  final double horasTrabajadas;
  final double horasEsperadas;
  final double extrasHoras;
  final bool revisar;

  bool get falta => laborable && feriado == null && !permiso && nMarcas == 0;

  /// Las horas marcadas del día, en orden.
  List<String> get marcas {
    final m = <String>[...asignaciones.map((a) => a.marca).whereType<String>(), ...huerfanas];
    m.sort();
    return m;
  }
}

class ResumenAsistencia {
  ResumenAsistencia.desde(Json j)
    : diasLaborables = entero(j['diasLaborables']),
      diasConMarca = entero(j['diasConMarca']),
      faltas = entero(j['faltas']),
      permisosDias = numero(j['permisosDias']),
      horasTrabajadas = numero(j['horasTrabajadas']),
      retrasoCantidad = entero(j['retrasoCantidad']),
      retrasoMinutos = entero(j['retrasoMinutos']),
      diasRevisar = entero(j['diasRevisar']);

  final int diasLaborables;
  final int diasConMarca;
  final int faltas;
  final double permisosDias;
  final double horasTrabajadas;
  final int retrasoCantidad;
  final int retrasoMinutos;
  final int diasRevisar;
}

class MiAsistencia {
  MiAsistencia({required this.vinculado, required this.dias, required this.resumen, required this.sucursal});

  factory MiAsistencia.desde(Json j) {
    final e = j['empleado'] is Map ? Map<String, dynamic>.from(j['empleado']) : null;
    return MiAsistencia(
      vinculado: siNo(j['vinculado']) && e != null,
      dias: lista(e?['dias']).map(DiaAsistencia.desde).toList(),
      resumen: e?['resumen'] is Map ? ResumenAsistencia.desde(Map<String, dynamic>.from(e!['resumen'])) : null,
      sucursal: texto(e?['sucursal']),
    );
  }

  final bool vinculado;
  final List<DiaAsistencia> dias;
  final ResumenAsistencia? resumen;
  final String? sucursal;
}

class MarcaDelDia {
  MarcaDelDia.desde(Json j)
    : hora = texto(j['hora']) ?? '',
      origen = texto(j['origen']) ?? 'biometrico',
      equipo = texto(j['equipo']),
      sucursal = texto(j['sucursal']),
      motivo = texto(j['motivo']),
      agregadaPor = texto(j['agregadaPor']);

  final String hora;
  final String origen;
  final String? equipo;
  final String? sucursal;
  final String? motivo;
  final String? agregadaPor;

  String get deDonde => switch (origen) {
    'biometrico' => ['Biométrico', sucursal, equipo].whereType<String>().join(' · '),
    'movil' => 'Desde el celular, fuera de la oficina',
    'manual' => 'A mano${agregadaPor != null ? ', la agregó $agregadaPor' : ''}',
    _ => 'Cargada por el sistema',
  };
}

/// Una marca hecha desde el celular, con lo que dijo el jefe (ADR-066).
class MarcaFuera {
  MarcaFuera.desde(Json j)
    : id = entero(j['id']),
      fecha = texto(j['fecha']) ?? '',
      hora = texto(j['hora']) ?? '',
      precisionM = entero(j['precisionM']),
      mapa = texto(j['mapa']) ?? '',
      alertas = lista(j['alertas']).map((a) => texto(a['texto']) ?? '').toList(),
      estado = texto(j['estado']) ?? 'por_revisar',
      foto = texto(j['foto']),
      fotoBorrada = siNo(j['fotoBorrada']),
      revisadoPor = texto(j['revisadoPor']),
      motivoRechazo = texto(j['motivoRechazo']),
      celular = texto(j['celular']),
      empleadoNombre = texto((j['empleado'] as Map?)?['nombre']),
      empleadoDetalle = [
        texto((j['empleado'] as Map?)?['cargo']),
        texto((j['empleado'] as Map?)?['area']),
        texto((j['empleado'] as Map?)?['sucursal']),
      ].whereType<String>().join(' · '),
      fotoPerfil = texto((j['empleado'] as Map?)?['fotoPerfil']);

  final int id;
  final String fecha;
  final String hora;
  final int precisionM;
  final String mapa;
  final List<String> alertas;
  final String estado;
  final String? foto;
  final bool fotoBorrada;
  final String? revisadoPor;
  final String? motivoRechazo;
  final String? celular;
  final String? empleadoNombre;
  final String empleadoDetalle;
  final String? fotoPerfil;

  String get estadoTexto => switch (estado) {
    'aceptada' => 'Aceptada',
    'rechazada' => 'Rechazada',
    _ => 'Por revisar',
  };
}

class CelularRegistrado {
  CelularRegistrado.desde(Json j)
    : id = entero(j['id']),
      estado = texto(j['estado']) ?? '',
      nombre = texto(j['nombre']),
      plataforma = texto(j['plataforma']),
      motivo = texto(j['motivo']),
      ultimoUso = texto(j['ultimoUso']),
      persona = texto((j['usuario'] as Map?)?['nombre']) ?? '';

  final int id;
  final String estado;
  final String? nombre;
  final String? plataforma;
  final String? motivo;
  final String? ultimoUso;
  final String persona;

  String get estadoTexto => switch (estado) {
    'activo' => 'Marca desde este',
    'inactivo' => 'Solo entra a la app',
    'pendiente' => 'Pide marcar desde este',
    'rechazado' => 'Rechazado',
    'revocado' => 'Dado de baja',
    _ => estado,
  };
}

// ---------------------------------------------------------------- solicitudes

const tiposPermiso = {
  'permiso': 'Permiso',
  'vacacion': 'Vacaciones',
  'permiso_goce': 'Permiso con goce',
  'permiso_sin_goce': 'Permiso sin goce',
  'licencia_medica': 'Licencia médica',
  'a_cuenta_vacacion': 'A cuenta de vacación',
  'otro': 'Otro',
};

const pistas = {'salud': 'Salud', 'tramite': 'Trámite', 'familiar': 'Familiar', 'personal': 'Personal'};

class Permiso {
  Permiso.desde(Json j)
    : id = entero(j['id']),
      tipo = texto(j['tipo']) ?? 'permiso',
      pista = texto(j['pista']),
      desde = fechaDe(j['fechaDesde']) ?? '',
      hasta = fechaDe(j['fechaHasta']) ?? '',
      medioDia = siNo(j['medioDia']),
      diasHabiles = j['diasHabiles'] == null ? null : numero(j['diasHabiles']),
      motivo = texto(j['motivo']) ?? '',
      estado = texto(j['estado']) ?? 'solicitado',
      rechazoMotivo = texto(j['rechazoMotivo']),
      creado = texto(j['creado']) ?? '',
      tieneJefe = j['tieneJefe'] != null
          ? siNo(j['tieneJefe'])
          : (j['aprobadorUsuarioIds'] is List && (j['aprobadorUsuarioIds'] as List).isNotEmpty),
      empleadoId = entero((j['empleado'] as Map?)?['id']),
      empleadoNombre = texto((j['empleado'] as Map?)?['nombre']) ?? '',
      puedoAprobarEtapa1 = siNo(j['puedoAprobarEtapa1']),
      mensajes = lista(j['mensajes'])
          .map(
            (m) => MensajePermiso(
              texto(m['cuerpo']) ?? '',
              texto(m['creado']) ?? '',
              texto((m['usuario'] as Map?)?['nombreCompleto']) ?? texto((m['usuario'] as Map?)?['email']) ?? '',
            ),
          )
          .toList(),
      aprobadoJefePor = _nombre(j['aprobadoJefePor']),
      aprobadoRrhhPor = _nombre(j['aprobadoRrhhPor']),
      aprobadoJefeEn = texto(j['aprobadoJefeEn']),
      aprobadoRrhhEn = texto(j['aprobadoRrhhEn']);

  static String? _nombre(dynamic v) => v is Map ? (texto(v['nombreCompleto']) ?? texto(v['email'])) : null;

  final int id;
  final String tipo;
  final String? pista;
  final String desde;
  final String hasta;
  final bool medioDia;
  final double? diasHabiles;
  final String motivo;
  final String estado;
  final String? rechazoMotivo;
  final String creado;
  final bool tieneJefe;
  final int empleadoId;
  final String empleadoNombre;
  final bool puedoAprobarEtapa1;
  final List<MensajePermiso> mensajes;
  final String? aprobadoJefePor;
  final String? aprobadoRrhhPor;
  final String? aprobadoJefeEn;
  final String? aprobadoRrhhEn;

  String get tipoTexto => tiposPermiso[tipo] ?? tipo;
  bool get enTramite => estado == 'solicitado' || estado == 'aprobado_jefe';
  String get estadoTexto => switch (estado) {
    'solicitado' => tieneJefe ? 'Espera a tu jefe' : 'Espera a RR.HH.',
    'aprobado_jefe' => 'Espera a RR.HH.',
    'aprobado' => 'Aprobado',
    'rechazado' => 'Rechazado',
    'cancelado' => 'Cancelado',
    _ => estado,
  };

  /// La aprobación final la hace RR.HH.: ahí se califica un permiso.
  bool get esAprobacionFinal => estado == 'aprobado_jefe' || (estado == 'solicitado' && !tieneJefe);
}

class MensajePermiso {
  MensajePermiso(this.cuerpo, this.creado, this.de);
  final String cuerpo;
  final String creado;
  final String de;
}

class Adelanto {
  Adelanto.desde(Json j)
    : id = entero(j['id']),
      monto = numero(j['monto']),
      cuotas = entero(j['cuotas']) == 0 ? 1 : entero(j['cuotas']),
      cuota = numero(j['cuota']),
      motivo = texto(j['motivo']) ?? '',
      estado = texto(j['estado']) ?? 'solicitado',
      estadoTexto = texto(j['estadoTexto']) ?? (texto(j['estado']) ?? ''),
      creado = texto(j['creado']) ?? '',
      rechazoMotivo = texto(j['rechazoMotivo']),
      empleadoNombre = texto((j['empleado'] as Map?)?['nombre']) ?? '',
      empleadoId = entero((j['empleado'] as Map?)?['id']),
      limite = texto(j['limite'] is String ? j['limite'] : null),
      debe = j['debe'] == null ? null : numero(j['debe']),
      movimientos = lista((j['cuenta'] as Map?)?['filas'])
          .map(
            (f) => MovimientoCuenta(
              texto(f['tipo']) ?? '',
              texto(f['fecha']) ?? '',
              numero(f['monto']),
              texto(f['mes']),
              texto(f['detalle']),
              numero(f['saldo']),
            ),
          )
          .toList(),
      saldo = (j['cuenta'] as Map?)?['debe'] == null ? null : numero((j['cuenta'] as Map)['debe']),
      puedeCancelar = siNo((j['puede'] as Map?)?['cancelar']),
      puedeAprobar = siNo((j['puede'] as Map?)?['aprobar']),
      puedeRechazar = siNo((j['puede'] as Map?)?['rechazar']);

  final int id;
  final double monto;
  final int cuotas;
  final double cuota;
  final String motivo;
  final String estado;
  final String estadoTexto;
  final String creado;
  final String? rechazoMotivo;
  final String empleadoNombre;
  final int empleadoId;
  final String? limite;
  final double? debe;
  final List<MovimientoCuenta> movimientos;
  final double? saldo;
  final bool puedeCancelar;
  final bool puedeAprobar;
  final bool puedeRechazar;

  bool get esPrestamo => cuotas > 1;
  String get tipoTexto => esPrestamo ? 'Préstamo en $cuotas cuotas' : 'Anticipo';
  bool get enTramite => estado == 'solicitado';
}

class MovimientoCuenta {
  MovimientoCuenta(this.tipo, this.fecha, this.monto, this.mes, this.detalle, this.saldo);
  final String tipo;
  final String fecha;
  final double monto;
  final String? mes;
  final String? detalle;
  final double saldo;

  String get tipoTexto => switch (tipo) {
    'pago' => 'Pago',
    'cuota_mandada' => 'Cuota mandada a la planilla',
    'cuota_descontada' => 'Descontado en la boleta',
    'devolucion' => 'Devolución en caja',
    'cuota_fuera' => 'Quedó fuera de la boleta',
    _ => tipo,
  };
}

class MioDinero {
  MioDinero.desde(Json j)
    : puedePedir = siNo(j['puedePedir']),
      cuotasMaximas = entero(j['cuotasMaximas']),
      soloPrestamos = siNo(j['soloPrestamos']),
      puede = siNo((j['limite'] as Map?)?['puede']),
      motivo = texto((j['limite'] as Map?)?['motivo']),
      disponible = numero((j['limite'] as Map?)?['disponible']),
      adelantos = lista(j['adelantos']).map(Adelanto.desde).toList();

  final bool puedePedir;
  final int cuotasMaximas;
  final bool soloPrestamos;
  final bool puede;
  final String? motivo;
  final double disponible;
  final List<Adelanto> adelantos;
}

class PreviaVacacion {
  PreviaVacacion.desde(Json j)
    : aplica = siNo(j['aplica']),
      diasHabiles = numero(j['diasHabiles']),
      saldoActual = numero(j['saldoActual']),
      enTramite = numero(j['enTramite']),
      saldoDespues = numero(j['saldoDespues']),
      bloqueos = textos(j['bloqueos']),
      avisos = [...textos(j['avisos']), ...textos(j['solapamientos']).map((s) => 'Coincide con $s')];

  final bool aplica;
  final double diasHabiles;
  final double saldoActual;
  final double enTramite;
  final double saldoDespues;
  final List<String> bloqueos;
  final List<String> avisos;
}

// ---------------------------------------------------------------- agenda y anuncios

class ItemAgenda {
  ItemAgenda.desde(Json j)
    : id = texto(j['id']) ?? '',
      tipo = texto(j['tipo']) ?? '',
      titulo = texto(j['titulo']) ?? '',
      fecha = fechaDe(j['fecha']),
      inicia = texto(j['inicia']),
      termina = texto(j['termina']),
      todoElDia = siNo(j['todoElDia']),
      color = texto(j['color']),
      meta = j['meta'] is Map ? Map<String, dynamic>.from(j['meta']) : const {};

  final String id;
  final String tipo;
  final String titulo;
  final String? fecha;
  final String? inicia;
  final String? termina;
  final bool todoElDia;
  final String? color;
  final Json meta;

  /// El día en que cae, en hora local.
  DateTime get dia {
    if (inicia != null) return DateTime.parse(inicia!).toLocal();
    return DateTime.parse('${fecha ?? '1970-01-01'}T00:00:00');
  }

  int? get eventoId => meta['eventoId'] == null ? null : entero(meta['eventoId']);
  int? get tareaId => meta['tareaId'] == null ? null : entero(meta['tareaId']);
}

class Tarea {
  Tarea.desde(Json j)
    : id = entero(j['id']),
      titulo = texto(j['titulo']) ?? '',
      descripcion = texto(j['descripcion']),
      prioridad = texto(j['prioridad']) ?? 'media',
      estado = texto(j['estado']) ?? 'pendiente',
      fechaLimite = fechaDe(j['fechaLimite']),
      creadaPor = texto((j['creadaPor'] as Map?)?['nombreCompleto']);

  final int id;
  final String titulo;
  final String? descripcion;
  final String prioridad;
  final String estado;
  final String? fechaLimite;
  final String? creadaPor;
}

typedef Reaccion = ({String emoji, int total});

/// Un anuncio del muro (GET /anuncios). Se puede copiar con lo que cambia al
/// reaccionar, comentar o agregarlo a la agenda, sin volver a pedir el feed.
class Anuncio {
  Anuncio._({
    required this.id,
    required this.titulo,
    required this.cuerpo,
    required this.fijado,
    required this.creado,
    required this.eventoFecha,
    required this.eventoLugar,
    required this.autor,
    required this.autorFoto,
    required this.area,
    required this.fotos,
    required this.encuadres,
    required this.comentarios,
    required this.primerComentario,
    required this.reacciones,
    required this.miReaccion,
    required this.meGusta,
    required this.loVi,
    required this.enMiAgenda,
    required this.mio,
  });

  factory Anuncio.desde(Json j) => Anuncio._(
    id: entero(j['id']),
    titulo: texto(j['titulo']) ?? '',
    cuerpo: texto(j['cuerpo']) ?? '',
    fijado: siNo(j['fijado']),
    creado: texto(j['creado']) ?? '',
    eventoFecha: texto(j['eventoFecha']),
    eventoLugar: texto(j['eventoLugar']),
    autor: texto((j['autor'] as Map?)?['nombreCompleto']) ?? texto((j['autor'] as Map?)?['email']) ?? '',
    autorFoto: texto((j['autor'] as Map?)?['fotoUrl']),
    area: texto((j['area'] as Map?)?['nombre']),
    fotos: (j['fotos'] is List ? (j['fotos'] as List).map(entero).toList() : const <int>[]),
    encuadres: lista(j['encuadres'])
        .map((e) => (x: numero(e['x']), y: numero(e['y']), zoom: numero(e['zoom'])))
        .toList(),
    comentarios: entero(j['comentarios']),
    primerComentario: j['primerComentario'] is Map
        ? Comentario.desde(Map<String, dynamic>.from(j['primerComentario']))
        : null,
    reacciones: lista(j['reacciones']).map((r) => (emoji: texto(r['emoji']) ?? '', total: entero(r['total']))).toList(),
    miReaccion: texto(j['miReaccion']),
    meGusta: entero(j['meGusta']),
    loVi: siNo(j['loVi']),
    enMiAgenda: siNo(j['enMiAgenda']),
    mio: siNo(j['mio']),
  );

  final int id;
  final String titulo;
  final String cuerpo;
  final bool fijado;
  final String creado;
  final String? eventoFecha;
  final String? eventoLugar;
  final String autor;
  final String? autorFoto;
  final String? area;
  final List<int> fotos;
  final List<({double x, double y, double zoom})> encuadres;
  final int comentarios;
  final Comentario? primerComentario;
  final List<Reaccion> reacciones;
  final String? miReaccion;

  /// Cuántas reacciones tiene (cada persona, una).
  final int meGusta;
  final bool loVi;
  final bool enMiAgenda;
  final bool mio;

  bool get esEvento => eventoFecha != null || eventoLugar != null;

  /// Dónde enfocar la foto i (el encuadre que eligió el autor en la web: x, y en %).
  ({double x, double y, double zoom}) encuadre(int i) => i < encuadres.length ? encuadres[i] : (x: 50, y: 50, zoom: 1);

  Anuncio copiar({
    List<Reaccion>? reacciones,
    String? miReaccion,
    bool quitarReaccion = false,
    int? meGusta,
    int? comentarios,
    bool? loVi,
    bool? enMiAgenda,
  }) => Anuncio._(
    id: id,
    titulo: titulo,
    cuerpo: cuerpo,
    fijado: fijado,
    creado: creado,
    eventoFecha: eventoFecha,
    eventoLugar: eventoLugar,
    autor: autor,
    autorFoto: autorFoto,
    area: area,
    fotos: fotos,
    encuadres: encuadres,
    comentarios: comentarios ?? this.comentarios,
    primerComentario: primerComentario,
    reacciones: reacciones ?? this.reacciones,
    miReaccion: quitarReaccion ? null : (miReaccion ?? this.miReaccion),
    meGusta: meGusta ?? this.meGusta,
    loVi: loVi ?? this.loVi,
    enMiAgenda: enMiAgenda ?? this.enMiAgenda,
    mio: mio,
  );
}

class Comentario {
  Comentario.desde(Json j)
    : id = entero(j['id']),
      cuerpo = texto(j['cuerpo']) ?? '',
      creado = texto(j['creado']) ?? '',
      de = texto((j['usuario'] as Map?)?['nombreCompleto']) ?? texto((j['usuario'] as Map?)?['email']) ?? '',
      foto = texto((j['usuario'] as Map?)?['fotoUrl']);

  final int id;
  final String cuerpo;
  final String creado;
  final String de;
  final String? foto;
}

/// Un documento de la empresa (reglamento, manual, política, formulario).
class Documento {
  Documento.desde(Json j)
    : id = entero(j['id']),
      titulo = texto(j['titulo']) ?? '',
      descripcion = texto(j['descripcion']),
      categoria = texto(j['categoria']) ?? 'otro',
      nombreArchivo = texto(j['nombreArchivo']) ?? 'documento.pdf',
      tamano = entero(j['tamano']);

  final int id;
  final String titulo;
  final String? descripcion;
  final String categoria;
  final String nombreArchivo;
  final int tamano;

  String get categoriaTexto => switch (categoria) {
    'manual' => 'Manual',
    'politica' => 'Política',
    'formulario' => 'Formulario',
    _ => 'Documento',
  };
}

class Notificacion {
  Notificacion.desde(Json j)
    : id = entero(j['id']),
      plantilla = texto(j['plantilla']) ?? '',
      payload = j['payload'] is Map ? Map<String, dynamic>.from(j['payload']) : const {},
      leida = j['leida'] != null,
      cuando = texto(j['enviadoEn']) ?? texto(j['creado']) ?? '';

  final int id;
  final String plantilla;
  final Json payload;
  final bool leida;
  final String cuando;
}

// ---------------------------------------------------------------- perfil y vacaciones

class MiFicha {
  MiFicha.desde(Json j)
    : vinculado = siNo(j['vinculado']),
      empleadoId = entero(j['id']),
      nombre = texto(j['nombre']) ?? '',
      sucursal = texto((j['sucursal'] as Map?)?['nombre']),
      area = texto((j['area'] as Map?)?['nombre']),
      jefeDirecto = texto((j['jefeDirecto'] as Map?)?['nombres']),
      aprueba = texto((j['aprueba'] as Map?)?['nombres']),
      ficha = j['ficha'] is Map ? Map<String, dynamic>.from(j['ficha']) : const {},
      bloqueados = {
        ...textos((j['erp'] as Map?)?['camposBloqueados']),
        ...textos((j['erp'] as Map?)?['camposSoloErp']),
      },
      conErp = j['erp'] != null;

  final bool vinculado;
  final int empleadoId;
  final String nombre;
  final String? sucursal;
  final String? area;
  final String? jefeDirecto;
  final String? aprueba;
  final Json ficha;
  final Set<String> bloqueados;
  final bool conErp;

  String? get cargo => texto(ficha['cargo']);
  String? get fotoUrl => texto(ficha['fotoUrl']);
  String? campo(String c) => texto(ficha[c]);
}

class Vacaciones {
  Vacaciones.desde(Json j)
    : vinculado = siNo(j['vinculado']),
      saldo = numero((j['resumen'] as Map?)?['saldoConDuodecimas']),
      puedePedir = numero((j['resumen'] as Map?)?['saldo']),
      ganados =
          numero((j['resumen'] as Map?)?['ganados']) +
          numero((j['resumen'] as Map?)?['ajustesAFavor']) +
          numero((j['resumen'] as Map?)?['proporcionalEnCurso']),
      usados = numero((j['resumen'] as Map?)?['tomados']) + numero((j['resumen'] as Map?)?['tomadosPrevios']),
      fechaIngreso = fechaDe((j['resumen'] as Map?)?['fechaIngreso']),
      libro = lista((j['libro'] as Map?)?['filas'])
          .map(
            (f) => (
              numero: entero(f['numero']),
              desde: fechaDe(f['desde']) ?? '',
              hasta: fechaDe(f['hasta']) ?? '',
              enCurso: siNo(f['enCurso']),
              generados: numero(f['generados']),
              gozados: numero(f['gozados']),
              saldo: numero(f['saldo']),
            ),
          )
          .toList(),
      consumos = lista(j['consumos'])
          .map(
            (c) => (
              desde: fechaDe(c['desde']) ?? '',
              hasta: fechaDe(c['hasta']) ?? '',
              dias: numero(c['diasHabiles'] ?? c['dias']),
              motivo: texto(c['motivo']) ?? '',
            ),
          )
          .toList();

  final bool vinculado;
  final double saldo;
  final double puedePedir;
  final double ganados;
  final double usados;
  final String? fechaIngreso;
  final List<({int numero, String desde, String hasta, bool enCurso, double generados, double gozados, double saldo})>
  libro;
  final List<({String desde, String hasta, double dias, String motivo})> consumos;
}
