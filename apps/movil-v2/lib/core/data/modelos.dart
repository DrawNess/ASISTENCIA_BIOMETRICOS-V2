/// Los datos que la app lee de la API (docs/30_API_APP_MOVIL.md). Solo los
/// campos que se usan; lo demás se ignora.
library;

import '../utils/fechas.dart' show dias;

typedef Json = Map<String, dynamic>;

String? texto(dynamic v) => v?.toString();
int entero(dynamic v) => v is int ? v : (v is num ? v.toInt() : int.tryParse('$v') ?? 0);
double numero(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
bool siNo(dynamic v) => v == true;
List<Json> lista(dynamic v) =>
    v is List ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : const [];
List<String> textos(dynamic v) => v is List ? v.map((e) => '$e').toList() : const [];
Json? mapa(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : null;

/// Las columnas de solo fecha llegan como "2026-10-09T00:00:00.000Z": valen los 10 primeros caracteres.
String? fechaDe(dynamic v) {
  final t = texto(v);
  return t == null || t.length < 10 ? t : t.substring(0, 10);
}

/// "Jose Luis Gutierrez" -> "JL"
String iniciales(String nombre) {
  final p = nombre.trim().split(RegExp(r'\s+')).where((x) => x.isNotEmpty).toList();
  if (p.isEmpty) return '?';
  if (p.length == 1) return p.first.substring(0, 1).toUpperCase();
  return (p.first.substring(0, 1) + p[1].substring(0, 1)).toUpperCase();
}

/// "Jose Luis Gutierrez Valdez" -> "Jose Luis G."
String nombreCorto(String nombre) {
  final p = nombre.trim().split(RegExp(r'\s+')).where((x) => x.isNotEmpty).toList();
  if (p.length <= 2) return nombre.trim();
  return '${p[0]} ${p[1]} ${p[2].substring(0, 1)}.';
}

// ---------------------------------------------------------------- sesion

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
  String get iniciales2 => iniciales(nombre);

  /// Ve la bandeja de aprobación (jefe, RRHH o quien aprueba anticipos).
  bool get esJefe => rol != 'trabajador' || tiene('permisos.aprobar') || tiene('adelantos.aprobar');
  bool get veEquipo => tiene('reportes.ver');
}

/// El celular de la sesión: si puede marcar desde aquí.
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
    final c = mapa(j['celular']);
    return EstadoCelular(
      estado: texto(c?['estado']),
      nombre: texto(c?['nombre']),
      puedeMarcar: siNo(j['puedeMarcar']),
      marcaFuera: siNo(j['marcaFuera']),
      mensaje: texto(j['mensaje']) ?? '',
      otroActivo: texto(mapa(j['otroActivo'])?['nombre']),
    );
  }

  final String? estado;
  final String? nombre;
  final bool puedeMarcar;
  final bool marcaFuera;
  final String mensaje;
  final String? otroActivo;

  bool get puedePedirCambio => estado == 'inactivo' || estado == 'rechazado' || estado == 'revocado';
  String get estadoTexto => switch (estado) {
    'activo' => 'verificado',
    'inactivo' => 'solo entra a la app',
    'pendiente' => 'pedido en revisión',
    'rechazado' => 'rechazado',
    'revocado' => 'dado de baja',
    _ => 'sin registrar',
  };
}

// ---------------------------------------------------------------- asistencia

class Asignacion {
  Asignacion(this.rol, String esperado, String? marca) : esperado = _hhmm(esperado) ?? '', marca = _hhmm(marca);
  final String rol;
  final String esperado;
  final String? marca;

  /// "09:56:55" -> "09:56".
  static String? _hhmm(String? h) => h == null ? null : (h.length > 5 ? h.substring(0, 5) : h);

  String get nombre => switch (rol) {
    'entrada_jornada' => 'Entrada',
    'salida_descanso' => 'Salida alm.',
    'entrada_descanso' => 'Regreso',
    'salida_jornada' => 'Salida',
    _ => rol,
  };

  String get nombreLargo => switch (rol) {
    'entrada_jornada' => 'Entrada',
    'salida_descanso' => 'Salida almuerzo',
    'entrada_descanso' => 'Regreso',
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
      delCelular = lista(j['delCelular']).map((c) => (hora: texto(c['hora']) ?? '', estado: texto(c['estado']) ?? '')).toList(),
      retrasoMin = entero(j['retrasoMin']),
      saleTempranoMin = entero(j['saleTempranoMin']),
      horasTrabajadas = numero(j['horasTrabajadas']),
      horasEsperadas = numero(j['horasEsperadas']),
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
  final List<({String hora, String estado})> delCelular;
  final int retrasoMin;
  final int saleTempranoMin;
  final double horasTrabajadas;
  final double horasEsperadas;
  final bool revisar;

  bool get libre => !laborable || feriado != null;
  bool get falta => laborable && feriado == null && !permiso && nMarcas == 0;
  bool get conRetraso => retrasoMin > 0;

  Asignacion? rol(String r) => asignaciones.where((a) => a.rol == r).firstOrNull;

  /// La entrada del horario ("08:40").
  String? get entradaEsperada => rol('entrada_jornada')?.esperado;
  String? get salidaEsperada => rol('salida_jornada')?.esperado;

  /// Las horas marcadas del día ("HH:MM"), en orden.
  List<String> get marcas {
    final m = <String>[...asignaciones.map((a) => a.marca).whereType<String>(), ...huerfanas].map((h) => h.length > 5 ? h.substring(0, 5) : h).toList();
    m.sort();
    return m;
  }

  /// A qué hora llegué ("08:52"), o null si no marqué.
  String? get llegada => rol('entrada_jornada')?.marca ?? (marcas.isNotEmpty ? marcas.first : null);
  String? get salida => rol('salida_jornada')?.marca;

  /// Los tramos del horario en minutos: mañana y tarde, o la jornada entera.
  List<(int, int)> get tramos {
    final e = rol('entrada_jornada');
    final sd = rol('salida_descanso');
    final ed = rol('entrada_descanso');
    final s = rol('salida_jornada');
    if (e == null || s == null) return const [];
    if (sd != null && ed != null) {
      int m(String h) => _min(h);
      return [(m(e.esperado), m(sd.esperado)), (m(ed.esperado), m(s.esperado))];
    }
    return [(_min(e.esperado), _min(s.esperado))];
  }

  static int _min(String hhmm) {
    final p = hhmm.split(':');
    return (int.tryParse(p[0]) ?? 0) * 60 + (p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0);
  }

  /// "08:40 – 13:00 · 14:00 – 18:30"
  String? get turnoTexto {
    final t = tramos;
    if (t.isEmpty) return null;
    String h(int m) => '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';
    return t.map((x) => '${h(x.$1)} – ${h(x.$2)}').join(' · ');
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
    final e = mapa(j['empleado']);
    return MiAsistencia(
      vinculado: siNo(j['vinculado']) && e != null,
      dias: lista(e?['dias']).map(DiaAsistencia.desde).toList(),
      resumen: mapa(e?['resumen']) == null ? null : ResumenAsistencia.desde(mapa(e!['resumen'])!),
      sucursal: texto(e?['sucursal']),
    );
  }

  final bool vinculado;
  final List<DiaAsistencia> dias;
  final ResumenAsistencia? resumen;
  final String? sucursal;

  DiaAsistencia? dia(String fecha) => dias.where((d) => d.fecha == fecha).firstOrNull;

  /// Las horas esperadas del mes, sumadas.
  double get horasEsperadas => dias.fold(0, (s, d) => s + d.horasEsperadas);
}

class MarcaDelDia {
  MarcaDelDia.desde(Json j)
    : hora = texto(j['hora']) ?? '',
      origen = texto(j['origen']) ?? 'biometrico',
      equipo = texto(j['equipo']),
      sucursal = texto(j['sucursal']),
      movil = mapa(j['movil']);

  final String hora;
  final String origen;
  final String? equipo;
  final String? sucursal;
  final Json? movil;

  String get hhmm => hora.length >= 5 ? hora.substring(0, 5) : hora;
  String get deDonde => switch (origen) {
    'biometrico' => ['Biométrico', sucursal].whereType<String>().join(' · '),
    'movil' => 'Desde el celular',
    'manual' => 'Cargada a mano',
    _ => 'Cargada por el sistema',
  };
}

/// Una marca hecha desde el celular, con lo que dijo el jefe.
class MarcaFuera {
  MarcaFuera.desde(Json j)
    : id = entero(j['id']),
      fecha = texto(j['fecha']) ?? '',
      hora = texto(j['hora']) ?? '',
      precisionM = entero(j['precisionM']),
      mapa_ = texto(j['mapa']) ?? '',
      alertas = lista(j['alertas']).map((a) => texto(a['texto']) ?? '').toList(),
      estado = texto(j['estado']) ?? 'por_revisar',
      motivoRechazo = texto(j['motivoRechazo']);

  final int id;
  final String fecha;
  final String hora;
  final int precisionM;
  final String mapa_;
  final List<String> alertas;
  final String estado;
  final String? motivoRechazo;

  String get estadoTexto => switch (estado) {
    'aceptada' => 'Aceptada',
    'rechazada' => 'Rechazada',
    _ => 'Por revisar',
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
      empleadoId = entero(mapa(j['empleado'])?['id']),
      empleadoNombre = texto(mapa(j['empleado'])?['nombre']) ?? '',
      empleadoFoto = texto(mapa(mapa(j['empleado'])?['ficha'])?['fotoUrl']),
      puedoAprobarEtapa1 = siNo(j['puedoAprobarEtapa1']),
      aprobadoJefePor = _nombre(j['aprobadoJefePor']),
      aprobadoRrhhPor = _nombre(j['aprobadoRrhhPor']),
      aprobadoJefeEn = texto(j['aprobadoJefeEn']),
      aprobadoRrhhEn = texto(j['aprobadoRrhhEn']),
      mensajes = lista(j['mensajes'])
          .map(
            (m) => (
              cuerpo: texto(m['cuerpo']) ?? '',
              creado: texto(m['creado']) ?? '',
              de: texto(mapa(m['usuario'])?['nombreCompleto']) ?? texto(mapa(m['usuario'])?['email']) ?? '',
            ),
          )
          .toList();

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
  /// Foto de perfil (la de su ficha), para la tarjeta de Por aprobar.
  final String? empleadoFoto;
  final bool puedoAprobarEtapa1;
  final String? aprobadoJefePor;
  final String? aprobadoRrhhPor;
  final String? aprobadoJefeEn;
  final String? aprobadoRrhhEn;
  final List<({String cuerpo, String creado, String de})> mensajes;

  bool get esVacacion => tipo == 'vacacion' || tipo == 'a_cuenta_vacacion';
  String get tipoTexto => tiposPermiso[tipo] ?? tipo;
  bool get enTramite => estado == 'solicitado' || estado == 'aprobado_jefe';
  bool get aprobado => estado == 'aprobado';

  /// Cuántos días (hábiles si la API los dio; si no, calendario).
  double get dias {
    if (medioDia) return 0.5;
    if (diasHabiles != null) return diasHabiles!;
    final a = DateTime.parse(desde);
    final b = DateTime.parse(hasta);
    return b.difference(a).inDays + 1;
  }

  /// El paso en el que está (Enviada 1, Jefe 2, RR.HH. 3, Listo 4).
  int get paso => switch (estado) {
    'solicitado' => 1,
    'aprobado_jefe' => 2,
    'aprobado' => 4,
    _ => 1,
  };

  /// La aprobación final la hace RR.HH.: ahí se califica un permiso.
  bool get esAprobacionFinal => estado == 'aprobado_jefe' || (estado == 'solicitado' && !tieneJefe);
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
      empleadoNombre = texto(mapa(j['empleado'])?['nombre']) ?? '',
      empleadoFoto = texto(mapa(j['empleado'])?['fotoUrl']),
      empleadoId = entero(mapa(j['empleado'])?['id']),
      devuelto = numero(j['devuelto']),
      limite = texto(j['limite'] is String ? j['limite'] : null),
      contabilidad = texto(mapa(j['erp'])?['contabilidad']),
      puedeCancelar = siNo(mapa(j['puede'])?['cancelar']);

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
  /// Foto de perfil (la de su ficha), para la tarjeta de Por aprobar.
  final String? empleadoFoto;
  final int empleadoId;
  final double devuelto;
  final String? limite;
  final String? contabilidad;
  final bool puedeCancelar;

  bool get esPrestamo => cuotas > 1;
  String get tipoTexto => esPrestamo ? 'Préstamo' : 'Anticipo';
  bool get enTramite => estado == 'solicitado';
  bool get aprobado => estado == 'aprobado' || estado == 'pagado' || estado == 'descontado';
  bool get rechazado => estado == 'rechazado' || estado == 'anulado';
  bool get cancelado => estado == 'cancelado';

  /// Enviada 1 → RR.HH. 2 → Contabilidad 3 → Listo 4.
  int get paso => switch (estado) {
    'solicitado' => 1,
    'aprobado' => contabilidad == 'Aprobado' ? 3 : 2,
    'pagado' || 'descontado' => 4,
    _ => 1,
  };
}

class MioDinero {
  MioDinero.desde(Json j)
    : puedePedir = siNo(j['puedePedir']),
      cuotasMaximas = entero(j['cuotasMaximas']),
      soloPrestamos = siNo(j['soloPrestamos']),
      puede = siNo(mapa(j['limite'])?['puede']),
      motivo = texto(mapa(j['limite'])?['motivo']),
      disponible = numero(mapa(j['limite'])?['disponible']),
      debe = numero(mapa(j['limite'])?['debe']),
      adelantos = lista(j['adelantos']).map(Adelanto.desde).toList();

  final bool puedePedir;
  final int cuotasMaximas;
  final bool soloPrestamos;
  final bool puede;
  final String? motivo;
  final double disponible;
  final double debe;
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

/// Un pedido de pago de horas extra (ADR-070): un dia, las horas y lo que dijo RR.HH.
class HoraExtra {
  HoraExtra.desde(Json j)
    : id = entero(j['id']),
      fecha = fechaDe(j['fecha']) ?? '',
      tipo = texto(j['tipo']) ?? 'laborable',
      tipoTexto = texto(j['tipoTexto']) ?? '',
      factor = numero(j['factor']),
      horasMarcadas = numero(j['horasMarcadas']),
      horasPedidas = numero(j['horasPedidas']),
      horasAprobadas = j['horasAprobadas'] == null ? null : numero(j['horasAprobadas']),
      motivo = texto(j['motivo']) ?? '',
      nota = texto(j['nota']),
      estado = texto(j['estado']) ?? 'solicitada',
      estadoTexto = texto(j['estadoTexto']) ?? '',
      rechazoMotivo = texto(j['rechazoMotivo']),
      montoEstimado = j['montoEstimado'] == null ? null : numero(j['montoEstimado']),
      resueltoPor = texto(j['resueltoPor']),
      creado = texto(j['creado']) ?? '',
      empleadoId = entero(j['empleadoId']),
      empleadoNombre = texto(mapa(j['empleado'])?['nombre']) ?? '',
      puedeCancelar = siNo(mapa(j['puede'])?['cancelar']);

  final int id;
  final String fecha;
  final String tipo;
  final String tipoTexto;
  final double factor;
  final double horasMarcadas;
  final double horasPedidas;
  final double? horasAprobadas;
  final String motivo;
  final String? nota;
  final String estado;
  final String estadoTexto;
  final String? rechazoMotivo;
  final double? montoEstimado;
  final String? resueltoPor;
  final String creado;
  final int empleadoId;
  final String empleadoNombre;
  final bool puedeCancelar;

  /// Las horas que valen: las aprobadas si ya se resolvio, las pedidas mientras espera.
  double get horas => horasAprobadas ?? horasPedidas;
  bool get enTramite => estado == 'solicitada';
  bool get aprobada => estado == 'aprobada';
  bool get rechazada => estado == 'rechazada';
  bool get cancelada => estado == 'cancelada';

  /// RR.HH. aprobo menos horas que las pedidas.
  bool get recortada => aprobada && horasAprobadas != null && horasAprobadas! < horasPedidas;
}

/// Un dia del mes con horas de mas (GET /horas-extra/dias): cuanto se puede pedir y por que no.
class DiaHoraExtra {
  DiaHoraExtra.desde(Json j)
    : fecha = fechaDe(j['fecha']) ?? '',
      tipo = texto(j['tipo']) ?? 'laborable',
      tipoTexto = texto(j['tipoTexto']) ?? '',
      factor = numero(j['factor']),
      horasTrabajadas = numero(j['horasTrabajadas']),
      horasMarcadas = numero(j['horasMarcadas']),
      horasPedibles = numero(j['horasPedibles']),
      montoEstimado = j['montoEstimado'] == null ? null : numero(j['montoEstimado']),
      motivoNo = texto(j['motivoNo']),
      puedePedir = siNo(j['puedePedir']),
      solicitud = mapa(j['solicitud']) == null ? null : HoraExtra.desde(mapa(j['solicitud'])!);

  final String fecha;
  final String tipo;
  final String tipoTexto;
  final double factor;
  final double horasTrabajadas;
  final double horasMarcadas;
  final double horasPedibles;
  final double? montoEstimado;
  final String? motivoNo;
  final bool puedePedir;
  final HoraExtra? solicitud;

  /// "al doble", "x 1,5".
  String get factorTexto => factor == 2 ? 'al doble' : (factor == 1 ? 'sin recargo' : '× ${dias(factor)}');
}

/// Los dias de un mes con horas de mas y las reglas de la empresa.
class MesHorasExtra {
  MesHorasExtra.desde(Json j)
    : dias = lista(j['dias']).map(DiaHoraExtra.desde).toList(),
      reglas = mapa(j['reglas']) ?? const {},
      sueldo = j['sueldo'] == null ? null : numero(j['sueldo']);

  final List<DiaHoraExtra> dias;
  final Json reglas;
  final double? sueldo;

  int get minimoMin => entero(reglas['minimoMin']);
  int get redondeoMin => entero(reglas['redondeoMin']);
  int get plazoDias => entero(reglas['plazoDias']);
  double get topeDiaHoras => numero(reglas['topeDiaHoras']);
  bool get topeAplicaFestivos => siNo(reglas['topeAplicaFestivos']);

  /// Lo mas chico que se puede pedir, en horas (el redondeo de la empresa).
  double get paso => redondeoMin > 0 ? redondeoMin / 60 : .25;
}

class Cadena {
  Cadena.desde(Json j)
    : jefes = lista(j['jefes']).map((x) => texto(x['nombreCompleto']) ?? texto(x['email']) ?? '').toList(),
      etapa = texto(j['etapa']),
      rrhh = lista(j['rrhh']).map((x) => texto(x['nombreCompleto']) ?? texto(x['email']) ?? '').toList();

  final List<String> jefes;
  final String? etapa;
  final List<String> rrhh;
}

// ---------------------------------------------------------------- agenda y anuncios

class ItemAgenda {
  ItemAgenda.desde(Json j)
    : id = texto(j['id']) ?? '',
      tipo = texto(j['tipo']) ?? '',
      titulo = texto(j['titulo']) ?? '',
      fecha = fechaDe(j['fecha']),
      fechaFin = fechaDe(j['fechaFin']),
      inicia = texto(j['inicia']),
      termina = texto(j['termina']),
      todoElDia = siNo(j['todoElDia']),
      meta = mapa(j['meta']) ?? const {};

  final String id;
  final String tipo;
  final String titulo;
  final String? fecha;
  final String? fechaFin;
  final String? inicia;
  final String? termina;
  final bool todoElDia;
  final Json meta;

  /// El primer día en que cae, en hora local.
  DateTime get dia {
    if (inicia != null) return DateTime.parse(inicia!).toLocal();
    return DateTime.parse('${fecha ?? '1970-01-01'}T00:00:00');
  }

  /// El último día (los rangos tienen fin exclusivo).
  DateTime get diaFin {
    if (termina != null) return DateTime.parse(termina!).toLocal();
    if (fechaFin != null) return DateTime.parse('${fechaFin!}T00:00:00').subtract(const Duration(days: 1));
    return dia;
  }

  int? get eventoId => meta['eventoId'] == null ? null : entero(meta['eventoId']);
  int? get tareaId => meta['tareaId'] == null ? null : entero(meta['tareaId']);
  String? get lugar => texto(meta['lugar']);
  String? get descripcion => texto(meta['descripcion']);
  int? get empleadoId => meta['empleadoId'] == null ? null : entero(meta['empleadoId']);
  String? get nombre => texto(meta['nombre']);
  String? get fotoUrl => texto(meta['fotoUrl']);

  /// Celebraciones: que se festeja ("Cumpleaños", "2 años en la empresa", "Bienvenida" o "Feriado").
  String get queCelebra {
    if (tipo == 'aniversario') {
      final n = entero(meta['anios']);
      return n == 1 ? '1 año en la empresa' : '$n años en la empresa';
    }
    if (tipo == 'bienvenida') return 'Bienvenida';
    if (tipo == 'feriado') return 'Feriado';
    return 'Cumpleaños';
  }
}

class Tarea {
  Tarea.desde(Json j)
    : id = entero(j['id']),
      titulo = texto(j['titulo']) ?? '',
      prioridad = texto(j['prioridad']) ?? 'media',
      estado = texto(j['estado']) ?? 'pendiente',
      fechaLimite = fechaDe(j['fechaLimite']);

  final int id;
  final String titulo;
  final String prioridad;
  final String estado;
  final String? fechaLimite;

  bool get hecha => estado == 'completada';
}

class Comentario {
  Comentario.desde(Json j)
    : id = entero(j['id']),
      cuerpo = texto(j['cuerpo']) ?? '',
      creado = texto(j['creado']) ?? '',
      usuarioId = entero(j['usuarioId'] ?? mapa(j['usuario'])?['id']),
      de = texto(mapa(j['usuario'])?['nombreCompleto']) ?? texto(mapa(j['usuario'])?['email']) ?? '',
      foto = texto(mapa(j['usuario'])?['fotoUrl']);

  final int id;
  final String cuerpo;
  final String creado;
  final int usuarioId;
  final String de;
  final String? foto;
}

typedef Reaccion = ({String emoji, int total});

/// Un anuncio del muro (GET /anuncios).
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
    required this.areaColor,
    required this.fotos,
    required this.comentarios,
    required this.primerComentario,
    required this.reacciones,
    required this.miReaccion,
    required this.meGusta,
    required this.vistos,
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
    autor: texto(mapa(j['autor'])?['nombreCompleto']) ?? texto(mapa(j['autor'])?['email']) ?? '',
    autorFoto: texto(mapa(j['autor'])?['fotoUrl']),
    area: texto(mapa(j['area'])?['nombre']),
    areaColor: texto(mapa(j['area'])?['color']),
    fotos: (j['fotos'] is List ? (j['fotos'] as List).map(entero).toList() : const <int>[]),
    comentarios: entero(j['comentarios']),
    primerComentario: mapa(j['primerComentario']) == null ? null : Comentario.desde(mapa(j['primerComentario'])!),
    reacciones: lista(j['reacciones']).map((r) => (emoji: texto(r['emoji']) ?? '', total: entero(r['total']))).toList(),
    miReaccion: texto(j['miReaccion']),
    meGusta: entero(j['meGusta']),
    vistos: entero(j['vistosTotal']),
    loVi: siNo(j['loVi']),
    enMiAgenda: siNo(j['enMiAgenda']),
    mio: siNo(j['mio']),
  );

  /// Ruta de la version liviana de una foto. Las fotos quedan en el cache del celular por su
  /// URL y el id se repite si la base se reemplaza por una copia: la fecha del anuncio en la
  /// URL evita mostrar una foto vieja con el mismo id (igual que la web, 2026-10-16).
  String rutaFoto(int fotoId) {
    final v = DateTime.tryParse(creado)?.millisecondsSinceEpoch.toRadixString(36) ?? '0';
    return '/anuncios/fotos/$fotoId?tam=vista&v=$v';
  }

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
  final String? areaColor;
  final List<int> fotos;
  final int comentarios;
  final Comentario? primerComentario;
  final List<Reaccion> reacciones;
  final String? miReaccion;
  final int meGusta;
  final int vistos;
  final bool loVi;
  final bool enMiAgenda;
  final bool mio;

  bool get esEvento => eventoFecha != null || eventoLugar != null;
  String get areaTexto => area ?? 'Toda la empresa';

  Anuncio copiar({
    List<Reaccion>? reacciones,
    String? miReaccion,
    bool quitarReaccion = false,
    int? meGusta,
    int? comentarios,
    Comentario? primerComentario,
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
    areaColor: areaColor,
    fotos: fotos,
    comentarios: comentarios ?? this.comentarios,
    primerComentario: primerComentario ?? this.primerComentario,
    reacciones: reacciones ?? this.reacciones,
    miReaccion: quitarReaccion ? null : (miReaccion ?? this.miReaccion),
    meGusta: meGusta ?? this.meGusta,
    vistos: vistos,
    loVi: loVi ?? this.loVi,
    enMiAgenda: enMiAgenda ?? this.enMiAgenda,
    mio: mio,
  );
}

/// Un documento de la empresa (reglamento, manual, política, formulario).
class Documento {
  Documento.desde(Json j)
    : id = entero(j['id']),
      titulo = texto(j['titulo']) ?? '',
      descripcion = texto(j['descripcion']),
      categoria = texto(j['categoria']) ?? 'otro',
      nombreArchivo = texto(j['nombreArchivo']) ?? 'documento.pdf';

  final int id;
  final String titulo;
  final String? descripcion;
  final String categoria;
  final String nombreArchivo;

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
      payload = mapa(j['payload']) ?? const {},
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
      pin = texto(j['pin']) ?? '',
      nombre = texto(j['nombre']) ?? '',
      sucursal = texto(mapa(j['sucursal'])?['nombre']),
      area = texto(mapa(j['area'])?['nombre']),
      jefeDirecto = texto(mapa(j['jefeDirecto'])?['nombres']),
      aprueba = texto(mapa(j['aprueba'])?['nombres']),
      ficha = mapa(j['ficha']) ?? const {},
      bloqueados = {...textos(mapa(j['erp'])?['camposBloqueados']), ...textos(mapa(j['erp'])?['camposSoloErp'])},
      conErp = j['erp'] != null;

  final bool vinculado;
  final int empleadoId;
  final String pin;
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
  String? get fechaIngreso => fechaDe(ficha['fechaIngreso']);
  String? campo(String c) => texto(ficha[c]);
  List<Json> get contactos => lista(ficha['contactos']);
  bool bloqueado(String c) => bloqueados.contains(c);

  /// "Jose Luis G." para la cabecera.
  String get nombreCorto2 => nombreCorto(nombre);
}

class Vacaciones {
  Vacaciones.desde(Json j)
    : vinculado = siNo(j['vinculado']),
      saldo = numero(mapa(j['resumen'])?['saldoConDuodecimas']),
      puedePedir = numero(mapa(j['resumen'])?['saldo']),
      ganados =
          numero(mapa(j['resumen'])?['ganados']) +
          numero(mapa(j['resumen'])?['ajustesAFavor']) +
          numero(mapa(j['resumen'])?['proporcionalEnCurso']),
      usados = numero(mapa(j['resumen'])?['tomados']) + numero(mapa(j['resumen'])?['tomadosPrevios']),
      fechaIngreso = fechaDe(mapa(j['resumen'])?['fechaIngreso']),
      gestionEnCurso = entero(mapa(mapa(j['resumen'])?['enCurso'])?['numero']);

  final bool vinculado;
  final double saldo;
  final double puedePedir;
  final double ganados;
  final double usados;
  final String? fechaIngreso;
  final int gestionEnCurso;
}

/// "Mi equipo hoy" (GET /dashboard/metricas).
class EquipoHoy {
  EquipoHoy.desde(Json j)
    : presentes = entero(mapa(j['hoy'])?['presentes']),
      sinMarcar = entero(mapa(j['hoy'])?['sinMarcar']),
      conPermiso = entero(mapa(j['hoy'])?['conPermiso']),
      retrasos = entero(mapa(j['hoy'])?['retrasos']),
      permisosPendientes = entero(j['permisosPendientes']);

  final int presentes;
  final int sinMarcar;
  final int conPermiso;
  final int retrasos;
  final int permisosPendientes;
}
