/// Los datos que la app lee de la API (docs/30_API_APP_MOVIL.md). Solo los
/// campos que se usan; lo demás se ignora.
library;

import '../utils/fechas.dart' show corta, dias, diaCortoMayus, rangoCorto;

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
    this.terminosPendientes = false,
    this.debeCambiarClave = false,
  });

  factory Usuario.desde(Json j) => Usuario(
    id: entero(j['id']),
    email: texto(j['email']) ?? '',
    rol: texto(j['rol']) ?? 'trabajador',
    nombreCompleto: texto(j['nombreCompleto']),
    empleadoId: j['empleadoId'] == null ? null : entero(j['empleadoId']),
    permisos: textos(j['permisos']),
    terminosPendientes: j['terminosPendientes'] == true,
    debeCambiarClave: j['debeCambiarClave'] == true,
  );

  final int id;
  final String email;
  final String rol;
  final String? nombreCompleto;
  final int? empleadoId;
  final List<String> permisos;

  /// Le falta aceptar los términos vigentes (ADR-084): la app los muestra antes de todo.
  final bool terminosPendientes;

  /// Entró con la clave inicial que le dio el admin: elige una suya antes de todo (ADR-093).
  final bool debeCambiarClave;

  Usuario copiar({bool? terminosPendientes, bool? debeCambiarClave}) => Usuario(
    id: id,
    email: email,
    rol: rol,
    nombreCompleto: nombreCompleto,
    empleadoId: empleadoId,
    permisos: permisos,
    terminosPendientes: terminosPendientes ?? this.terminosPendientes,
    debeCambiarClave: debeCambiarClave ?? this.debeCambiarClave,
  );

  bool tiene(String p) => permisos.contains(p);
  String get nombre => (nombreCompleto?.trim().isNotEmpty ?? false) ? nombreCompleto!.trim() : email;
  String get primerNombre => nombre.split(RegExp(r'\s+')).first;
  String get iniciales2 => iniciales(nombre);

  /// Ve la bandeja de aprobación (jefe, RRHH o quien aprueba anticipos).
  bool get esJefe => rol != 'trabajador' || tiene('permisos.aprobar') || tiene('adelantos.aprobar');

  /// Ve la asistencia de su equipo (jefe) o de toda la empresa (RR.HH.).
  bool get veEquipo => tiene('reportes.ver') || tiene('agenda.equipo') || tiene('agenda.todos');

  /// Ve a toda la empresa, no solo a su área: lo que el brief llama RR.HH.
  /// (botón central "Equipo", "Equipo hoy · toda la empresa").
  bool get veTodaLaEmpresa => tiene('reportes.ver');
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
    // Un permiso por horas en medio de un tramo (ADR-096): sale y vuelve.
    'salida_permiso' => 'Sale perm.',
    'entrada_permiso' => 'Vuelve perm.',
    _ => rol,
  };

  String get nombreLargo => switch (rol) {
    'entrada_jornada' => 'Entrada',
    'salida_descanso' => 'Salida almuerzo',
    'entrada_descanso' => 'Regreso',
    'salida_jornada' => 'Salida',
    'salida_permiso' => 'Sale con permiso',
    'entrada_permiso' => 'Vuelve del permiso',
    // Despues de las marcas del horario, o un dia sin horario (ADR-132).
    'entrada_extra' => 'Entrada',
    'entrada_tarde_extra' => 'Entrada después del almuerzo',
    'salida_extra' => 'Salida',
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
      permisoParcial = mapa(j['permisoParcial']),
      asueto = mapa(j['asueto']),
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
  /// Medio día o unas horas de permiso (ADR-096): {desde, hasta, mitad, horas}; el resto del día se trabaja.
  final Json? permisoParcial;
  /// Un asueto del Calendario del ERP (ADR-123): {id, nombre, detalle, diaCompleto, horaDesde, horaHasta}.
  final Json? asueto;
  final int nMarcas;
  final List<Asignacion> asignaciones;
  final List<String> huerfanas;
  final List<({String hora, String estado})> delCelular;
  final int retrasoMin;
  final int saleTempranoMin;
  final double horasTrabajadas;
  final double horasEsperadas;
  final bool revisar;

  bool get libre => !laborable || feriado != null || asuetoCompleto;

  bool get asuetoCompleto => asueto != null && asueto!['diaCompleto'] == true;

  /// "Tienes asueto: Aniversario." o "Tienes asueto de 13:00 a 18:30: …", como la web (ADR-123).
  String? get asuetoTexto {
    final a = asueto;
    if (a == null) return null;
    final hD = texto(a['horaDesde']);
    final hH = texto(a['horaHasta']);
    final horas = a['diaCompleto'] != true && hD != null && hH != null ? ' de $hD a $hH' : '';
    final motivo = texto(a['detalle']) ?? texto(a['nombre']);
    return 'Tienes asueto$horas${motivo != null ? ': ${motivo.endsWith('.') ? motivo.substring(0, motivo.length - 1) : motivo}' : ''}.';
  }

  /// "Permiso de 16:00 a 18:30" o "Medio día de permiso por la tarde", como la web (ADR-096).
  String? get permisoParcialTexto {
    final pp = permisoParcial;
    if (pp == null) return null;
    final mitad = texto(pp['mitad']);
    if (mitad != null) return 'Medio día de permiso por la ${mitad == 'manana' ? 'mañana' : 'tarde'}';
    return 'Permiso de ${texto(pp['desde']) ?? ''} a ${texto(pp['hasta']) ?? ''}';
  }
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
      permisosHoras = numero(j['permisosHoras']),
      horasTrabajadas = numero(j['horasTrabajadas']),
      retrasoCantidad = entero(j['retrasoCantidad']),
      retrasoMinutos = entero(j['retrasoMinutos']),
      diasRevisar = entero(j['diasRevisar']);

  final int diasLaborables;
  final int diasConMarca;
  final int faltas;
  final double permisosDias;
  /// Horas de permisos por horas (ADR-096).
  final double permisosHoras;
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
  'compensacion': 'Compensación',
  'cumpleanos': 'Medio día de cumpleaños',
  'otro': 'Otro',
};

const pistas = {'salud': 'Salud', 'tramite': 'Trámite', 'familiar': 'Familiar', 'personal': 'Personal'};

class Permiso {
  /// Vacacion pedida con menos anticipacion que la regla, como excepcion (2026-11-18).
  final bool excepcionAnticipacion;

  /// Cuantos dias antes la pidio: de cuando la creo al primer dia.
  int get diasDeAnticipacion {
    final c = DateTime.tryParse(creado.length >= 10 ? creado.substring(0, 10) : creado);
    final d = DateTime.tryParse(desde);
    return c == null || d == null ? 0 : d.difference(c).inDays.clamp(0, 999);
  }

  Permiso.desde(Json j)
    : id = entero(j['id']),
      tipo = texto(j['tipo']) ?? 'permiso',
      pista = texto(j['pista']),
      desde = fechaDe(j['fechaDesde']) ?? '',
      hasta = fechaDe(j['fechaHasta']) ?? '',
      medioDia = siNo(j['medioDia']),
      mitad = texto(j['mitad']),
      horaDesde = texto(j['horaDesde']),
      horaHasta = texto(j['horaHasta']),
      minutos = j['minutos'] == null ? null : entero(j['minutos']),
      diasHabiles = j['diasHabiles'] == null ? null : numero(j['diasHabiles']),
      motivo = texto(j['motivo']) ?? '',
      excepcionAnticipacion = siNo(j['excepcionAnticipacion']),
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
      puedoDarVistoBueno = siNo(j['puedoDarVistoBueno']),
      vistoBueno = texto(j['vistoBueno']),
      vistoBuenoVia = texto(j['vistoBuenoVia']),
      vistoBuenoPor = _nombre(j['vistoBuenoPor']),
      vistoBuenoEn = texto(j['vistoBuenoEn']),
      etapaRechazo = texto(j['etapaRechazo']),
      aprobadoJefePor = _nombre(j['aprobadoJefePor']),
      aprobadoRrhhPor = _nombre(j['aprobadoRrhhPor']),
      aprobadoJefeEn = texto(j['aprobadoJefeEn']),
      aprobadoRrhhEn = texto(j['aprobadoRrhhEn']),
      confirmadoEn = texto(j['confirmadoEn']),
      hojaEnviada = texto(mapa(j['hojaFirmada'])?['subido']),
      siguiente = mapa(j['siguiente']) == null
          ? null
          : (clave: texto(j['siguiente']['clave']) ?? '', texto: texto(j['siguiente']['texto']) ?? '', tuyo: siNo(j['siguiente']['tuyo'])),
      recorrido = lista(j['recorrido']).map(HitoPermiso.desde).toList(),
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
  /// Medio dia: 'manana' o 'tarde' (ADR-096); null en los de antes.
  final String? mitad;
  /// Permiso por horas (ADR-096): 'HH:MM', en un solo dia.
  final String? horaDesde;
  final String? horaHasta;
  /// Los minutos de su horario que cubre un permiso por horas.
  final int? minutos;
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
  /// Le toca dar el visto bueno (o es RR.HH. y lo destraba).
  final bool puedoDarVistoBueno;
  /// Visto bueno de la sede antes del jefe (ADR-097): 'pendiente', 'dado' o null (no lleva).
  final String? vistoBueno;
  /// El cargo que lo da: "Encargado Operativo de Sucursal".
  final String? vistoBuenoVia;
  final String? vistoBuenoPor;
  final String? vistoBuenoEn;
  /// Donde se corto: 'visto_bueno', 'jefe' o 'rrhh'.
  final String? etapaRechazo;
  final String? aprobadoJefePor;
  final String? aprobadoRrhhPor;
  final String? aprobadoJefeEn;
  final String? aprobadoRrhhEn;
  /// RR.HH. confirmó lo que aprobó el jefe (ADR-100): desde ahí se imprime y firma la hoja.
  final String? confirmadoEn;
  /// Cuándo llegó la hoja firmada (foto o PDF); null si todavía no la envió.
  final String? hojaEnviada;
  /// Lo que sigue para quien la pidió, con nombres (ADR-109): "Espera la aprobación de María López (Jefe de Comercial)".
  /// `tuyo`: le toca a él (firmar y enviar la hoja). Null con una API anterior.
  final ({String clave, String texto, bool tuyo})? siguiente;
  /// El recorrido escalón por escalón, con quién y cuándo (solo en el detalle, ADR-109).
  final List<HitoPermiso> recorrido;
  final List<({String cuerpo, String creado, String de})> mensajes;

  bool get esVacacion => tipo == 'vacacion' || tipo == 'a_cuenta_vacacion';
  String get tipoTexto => tiposPermiso[tipo] ?? tipo;
  /// Sin registrar todavia: el saldo de vacaciones lo cuenta "en tramite" hasta que RR.HH. lo registre.
  bool get enTramite => estado == 'solicitado' || estado == 'aprobado_jefe';
  bool get aprobado => estado == 'aprobado';

  /// Vale en la asistencia y el calendario desde que lo aprueba el jefe (ADR-099).
  bool get vale => estado == 'aprobado' || estado == 'aprobado_jefe';

  /// RR.HH. lo confirmó (ADR-100).
  bool get confirmado => confirmadoEn != null;

  /// El estado en una palabra, como en Mis solicitudes: el jefe aprueba (ya vale, ADR-099),
  /// RR.HH. confirma y, con la hoja firmada, la registra (ADR-100).
  String get estadoCorto => switch (estado) {
    'aprobado' => 'Registrado',
    'aprobado_jefe' => confirmado ? 'Confirmado' : 'Aprobado',
    'rechazado' => 'Rechazado',
    'cancelado' => 'Cancelado',
    _ => 'Pendiente',
  };

  /// Confirmado y sin registrar: se imprime la hoja, se hace firmar y se envía (o se cambia la enviada).
  bool get puedeEnviarHoja => estado == 'aprobado_jefe' && confirmado;

  /// Lo que sigue de lo aprobado, para el que pidió: RR.HH. confirma, firma la hoja, RR.HH. registra.
  String get faseTexto {
    if (estado != 'aprobado_jefe') return '';
    if (!confirmado) return 'Aprobado · RR.HH. lo confirma';
    return hojaEnviada == null ? 'Confirmado · firma la hoja y envíala' : 'Hoja enviada · RR.HH. lo registra';
  }

  bool get porHoras => horaDesde != null && horaHasta != null;

  /// "medio día por la tarde", "de 16:00 a 18:30" o vacío (días enteros), como la web (ADR-096).
  String get duracionTexto {
    if (porHoras) return 'de $horaDesde a $horaHasta';
    if (!medioDia) return '';
    return mitad == 'manana' ? 'medio día por la mañana' : mitad == 'tarde' ? 'medio día por la tarde' : 'medio día';
  }

  /// "Mié 28 oct · de 16:00 a 18:30", "Mié 28 oct · medio día" o el rango de días.
  String get cuandoTexto => desde == hasta && duracionTexto.isNotEmpty ? '${diaCortoMayus(desde)} · $duracionTexto' : (desde == hasta ? diaCortoMayus(desde) : rangoCorto(desde, hasta));

  /// Cuántos días (hábiles si la API los dio; si no, calendario). Un permiso por horas no suma días.
  double get dias {
    if (porHoras) return 0;
    if (medioDia) return 0.5;
    if (diasHabiles != null) return diasHabiles!;
    final a = DateTime.parse(desde);
    final b = DateTime.parse(hasta);
    return b.difference(a).inDays + 1;
  }

  /// Espera el visto bueno de quien coordina la sede: todavía no llega al jefe (ADR-097).
  bool get esperaVistoBueno => estado == 'solicitado' && vistoBueno == 'pendiente';

  /// Los pasos de su camino: el visto bueno y el jefe solo si los lleva. El
  /// jefe aprueba (y desde ahi vale, ADR-099); RR.HH. confirma, se firma la
  /// hoja y RR.HH. la registra (ADR-100).
  List<String> get etapas => [
    'Enviada',
    if (vistoBueno != null || etapaRechazo == 'visto_bueno') 'Visto bueno',
    if (tieneJefe) 'Jefe',
    'RR.HH.',
    'Firmas',
    'Registro',
  ];

  /// Cuántos pasos de [etapas] ya pasó (Enviada cuenta desde el principio).
  int get paso {
    if (estado == 'aprobado') return etapas.length;
    return 1 +
        (vistoBueno == 'dado' ? 1 : 0) +
        (tieneJefe && estado == 'aprobado_jefe' ? 1 : 0) +
        (confirmado ? 1 : 0) +
        (hojaEnviada != null ? 1 : 0);
  }

  /// La aprobación final la hace RR.HH.: ahí se califica un permiso.
  bool get esAprobacionFinal =>
      !esperaVistoBueno && (estado == 'aprobado_jefe' || (estado == 'solicitado' && !tieneJefe));
}

/// Un escalón del recorrido de un permiso (ADR-109): lo arma la API igual que la web.
class HitoPermiso {
  HitoPermiso.desde(Json j)
    : clave = texto(j['clave']) ?? '',
      titulo = texto(j['titulo']) ?? '',
      quien = texto(j['quien']),
      cuando = texto(j['cuando']),
      estado = texto(j['estado']) ?? 'pendiente',
      detalle = texto(j['detalle']);

  final String clave;
  final String titulo;
  /// Quien lo hizo o a quienes les toca, separados por " · ".
  final String? quien;
  final String? cuando;
  /// 'hecho', 'actual', 'pendiente' o 'cortado'.
  final String estado;
  final String? detalle;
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
      cartaSubidaEn = texto(mapa(j['carta'])?['subidaEn']),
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
  /// Cuando se subió la carta firmada (ADR-102); null si todavía falta.
  final String? cartaSubidaEn;
  final bool puedeCancelar;

  bool get esPrestamo => cuotas > 1;
  /// Pedido sin la carta firmada: RR.HH. no lo aprueba hasta que llegue (ADR-102).
  bool get faltaCarta => estado == 'solicitado' && cartaSubidaEn == null;
  String get tipoTexto => esPrestamo ? 'Préstamo' : 'Anticipo';
  bool get enTramite => estado == 'solicitado';
  bool get aprobado => estado == 'aprobado' || estado == 'pagado' || estado == 'descontado';
  bool get rechazado => estado == 'rechazado' || estado == 'anulado';
  bool get cancelado => estado == 'cancelado';

  /// Lo que sigue, para quien lo pidió (ADR-109): la carta, RR.HH., el pago y el descuento.
  String? get siguienteTexto => switch (estado) {
    'solicitado' => faltaCarta
        ? 'Te toca a ti: descarga la carta, fírmala y súbela en PDF o con una foto. Sin ella RR.HH. no lo puede aprobar.'
        : 'Espera que RR.HH. lo revise.',
    'aprobado' => 'RR.HH. lo aprobó: falta que Tesorería te lo pague.',
    'pagado' => esPrestamo ? 'Pagado: las cuotas se descuentan de tu sueldo cada mes.' : 'Pagado: se descuenta de tu sueldo.',
    'descontado' => 'Listo: ya se descontó todo.',
    _ => null,
  };

  /// Le toca a quien lo pidió: falta su carta firmada.
  bool get siguienteEsTuyo => faltaCarta;

  /// Enviada 1 → RR.HH. 2 → Pago 3 → Listo 4. Lo aprobado va directo a Tesorería (ADR-101).
  int get paso => switch (estado) {
    'solicitado' => 1,
    'aprobado' => 2,
    'pagado' || 'descontado' => 4,
    _ => 1,
  };
}

/// Lo que RR.HH. deja pedir de un tipo segun sus reglas (ADR-074, brief 7.8).
class ElegibleTipo {
  ElegibleTipo.desde(Json j)
    : permitido = siNo(j['permitido']),
      motivo = texto(j['motivo']),
      maxBs = numero(j['maxBs']),
      diaDesde = entero(j['diaDesde']),
      diaHasta = entero(j['diaHasta']),
      cuotasMaximas = entero(j['cuotasMaximas']),
      cuotaMaxBs = j['cuotaMaxBs'] == null ? null : numero(j['cuotaMaxBs']);

  final bool permitido;
  final String? motivo;
  final double maxBs;
  final int diaDesde;
  final int diaHasta;
  final int cuotasMaximas;
  final double? cuotaMaxBs;
}

class Elegibilidad {
  Elegibilidad.desde(Json j)
    : conReglas = siNo(j['conReglas']),
      anticipo = ElegibleTipo.desde(mapa(j['anticipo']) ?? const {}),
      prestamo = ElegibleTipo.desde(mapa(j['prestamo']) ?? const {});

  /// Si las reglas de RR.HH. estan mandando (si no, solo el tope del finiquito).
  final bool conReglas;
  final ElegibleTipo anticipo;
  final ElegibleTipo prestamo;
}

class MioDinero {
  MioDinero.desde(Json j)
    : puedePedir = siNo(j['puedePedir']),
      sinEmpleado = siNo(j['sinEmpleado']),
      cuotasMaximas = entero(j['cuotasMaximas']),
      soloPrestamos = siNo(j['soloPrestamos']),
      puede = siNo(mapa(j['limite'])?['puede']),
      motivo = texto(mapa(j['limite'])?['motivo']),
      desde = fechaDe(mapa(j['limite'])?['desde']),
      disponible = numero(mapa(j['limite'])?['disponible']),
      debe = numero(mapa(j['limite'])?['debe']),
      elegibilidad = mapa(j['elegibilidad']) == null ? null : Elegibilidad.desde(mapa(j['elegibilidad'])!),
      adelantos = lista(j['adelantos']).map(Adelanto.desde).toList();

  final bool puedePedir;
  final bool sinEmpleado;
  final int cuotasMaximas;
  final bool soloPrestamos;
  final bool puede;

  /// Las reglas de RR.HH. aplicadas a mi (null si la API no las manda).
  final Elegibilidad? elegibilidad;

  /// Hasta cuanto puedo pedir de cada tipo: con las reglas de RR.HH., lo suyo; si no, el tope del finiquito.
  double maximo({required bool prestamo}) {
    final e = elegibilidad;
    if (e != null && e.conReglas) return prestamo ? e.prestamo.maxBs : e.anticipo.maxBs;
    return disponible;
  }

  /// Por que no entra en el tope: sin_ingreso, antiguedad, sin_sueldo, sin_saldo.
  final String? motivo;

  /// Con motivo `antiguedad`: desde cuando va a poder pedir.
  final String? desde;
  final double disponible;
  final double debe;
  final List<Adelanto> adelantos;

  /// El motivo del bloqueo en palabras, o null si puede pedir.
  String? get porQueNo {
    if (sinEmpleado) return 'Tu cuenta no tiene ficha de empleado.';
    if (puede) return null;
    return switch (motivo) {
      'antiguedad' => desde != null ? 'Puedes pedir a partir del ${_fechaCorta(desde!)}.' : 'Todavía no cumples los días de trabajo que piden.',
      'sin_saldo' => 'Con lo que ya debes y lo que pediste, pasas el tope.',
      'sin_sueldo' => 'No hay un sueldo cargado para calcular tu tope.',
      'sin_ingreso' => 'Tu ficha no tiene fecha de ingreso.',
      _ => puedePedir ? null : 'Por ahora no puedes pedir.',
    };
  }

  static String _fechaCorta(String f) => f.length >= 10 ? '${f.substring(8, 10)}/${f.substring(5, 7)}/${f.substring(0, 4)}' : f;
}

class PreviaVacacion {
  PreviaVacacion.desde(Json j)
    : aplica = siNo(j['aplica']),
      diasHabiles = numero(j['diasHabiles']),
      // El antes y el despues solo llegan a quien puede ver su saldo (ADR-076).
      saldoActual = j['saldoActual'] is num ? numero(j['saldoActual']) : null,
      enTramite = numero(j['enTramite']),
      saldoDespues = j['saldoDespues'] is num ? numero(j['saldoDespues']) : null,
      bloqueos = textos(j['bloqueos']),
      avisos = [...textos(j['avisos']), ...textos(j['solapamientos']).map((s) => 'Coincide con $s')];

  final bool aplica;
  final double diasHabiles;
  final double? saldoActual;
  final double enTramite;
  final double? saldoDespues;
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
  bool get enTramite => estado == 'solicitada' || estado == 'aprobada_jefe';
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
      rrhh = lista(j['rrhh']).map((x) => texto(x['nombreCompleto']) ?? texto(x['email']) ?? '').toList(),
      vistoBueno = lista(mapa(j['vistoBueno'])?['personas']).map((x) => texto(x['nombreCompleto']) ?? texto(x['email']) ?? '').where((n) => n.isNotEmpty).toList(),
      vistoBuenoEtapa = texto(mapa(j['vistoBueno'])?['etapa']);

  final List<String> jefes;
  final String? etapa;
  final List<String> rrhh;

  /// Quien da el visto bueno de su sede antes del jefe (ADR-097); vacio si su cargo no lo lleva.
  final List<String> vistoBueno;
  final String? vistoBuenoEtapa;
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

/// Una opcion de la encuesta de un anuncio (ADR-075), con sus votos.
class OpcionEncuesta {
  OpcionEncuesta.desde(Json j)
    : id = entero(j['id']),
      texto = textoDe(j['texto']) ?? '',
      votos = entero(j['votos']),
      porcentaje = entero(j['porcentaje']);
  final int id;
  final String texto;
  final int votos;
  final int porcentaje;
}

class Encuesta {
  Encuesta.desde(Json j)
    : opciones = lista(j['opciones']).map(OpcionEncuesta.desde).toList(),
      miVoto = j['miVoto'] == null ? null : entero(j['miVoto']),
      total = entero(j['total']),
      cierra = textoDe(j['cierra']),
      cerrada = siNo(j['cerrada']);
  final List<OpcionEncuesta> opciones;
  final int? miVoto;
  final int total;
  final String? cierra;
  final bool cerrada;

  /// Ya vote o cerro: se ven las barras.
  bool get conResultados => miVoto != null || cerrada;
}

/// "Confirmo que lo lei" de un anuncio de lectura obligatoria (ADR-075).
class LecturaConfirmada {
  LecturaConfirmada.desde(Json j)
    : yoLei = siNo(j['yoLei']),
      leidos = entero(j['leidos']),
      total = entero(j['total']);
  final bool yoLei;
  final int leidos;
  final int total;
}

final _youtube = RegExp(r'(?:youtube\.com/watch\?v=|youtu\.be/|youtube\.com/embed/|youtube\.com/shorts/)([\w-]{11})');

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
    required this.eventoHasta,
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
    required this.lecturaObligatoria,
    required this.lectura,
    required this.encuesta,
    required this.guardado,
    required this.van,
    required this.fondo,
    required this.colorTexto,
  });

  factory Anuncio.desde(Json j) => Anuncio._(
    id: entero(j['id']),
    titulo: texto(j['titulo']) ?? '',
    cuerpo: texto(j['cuerpo']) ?? '',
    fijado: siNo(j['fijado']),
    creado: texto(j['creado']) ?? '',
    eventoFecha: texto(j['eventoFecha']),
    eventoLugar: texto(j['eventoLugar']),
    eventoHasta: texto(j['eventoHasta']),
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
    lecturaObligatoria: siNo(j['lecturaObligatoria']),
    lectura: mapa(j['lecturaConfirmada']) == null ? null : LecturaConfirmada.desde(mapa(j['lecturaConfirmada'])!),
    encuesta: mapa(j['encuesta']) == null ? null : Encuesta.desde(mapa(j['encuesta'])!),
    guardado: siNo(j['guardado']),
    van: entero(j['van']),
    fondo: textoDe(j['fondo']),
    colorTexto: textoDe(j['colorTexto']),
  );

  /// El video de YouTube del texto, si hay (como la web).
  String? get videoId => _youtube.firstMatch(cuerpo)?.group(1);

  /// El texto sin la linea del enlace del video (ya se ve la miniatura).
  String get cuerpoSinVideo => videoId == null ? cuerpo : cuerpo.split('\n').where((l) => !_youtube.hasMatch(l)).join('\n').trim();

  bool get esEncuesta => encuesta != null;

  /// Ruta de la version liviana de una foto. Las fotos quedan en el cache del celular por su
  /// URL y el id se repite si la base se reemplaza por una copia: la fecha del anuncio en la
  /// URL evita mostrar una foto vieja con el mismo id (igual que la web, 2026-10-16).
  String rutaFoto(int fotoId) {
    final v = DateTime.tryParse(creado)?.millisecondsSinceEpoch.toRadixString(36) ?? '0';
    return '/anuncios/fotos/$fotoId?tam=vista&v=$v';
  }

  /// La foto como se subio (sin achicar): para verla a pantalla completa con zoom (2026-10-20).
  String rutaFotoOriginal(int fotoId) {
    final v = DateTime.tryParse(creado)?.millisecondsSinceEpoch.toRadixString(36) ?? '0';
    return '/anuncios/fotos/$fotoId?v=$v';
  }

  final int id;
  final String titulo;
  final String cuerpo;
  final bool fijado;
  final String creado;
  final String? eventoFecha;
  final String? eventoLugar;
  /// El evento termina ese dia (null = el mismo dia).
  final String? eventoHasta;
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
  final bool lecturaObligatoria;
  final LecturaConfirmada? lectura;
  final Encuesta? encuesta;
  final bool guardado;

  /// Cuantos sumaron el evento a su agenda.
  final int van;
  /// "Texto con fondo" (ADR-078): un fondo de la marca o #rrggbb, y el color del texto.
  final String? fondo;
  final String? colorTexto;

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
    LecturaConfirmada? lectura,
    Encuesta? encuesta,
    bool? guardado,
    int? van,
  }) => Anuncio._(
    id: id,
    titulo: titulo,
    cuerpo: cuerpo,
    fijado: fijado,
    creado: creado,
    eventoFecha: eventoFecha,
    eventoLugar: eventoLugar,
    eventoHasta: eventoHasta,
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
    lecturaObligatoria: lecturaObligatoria,
    lectura: lectura ?? this.lectura,
    encuesta: encuesta ?? this.encuesta,
    guardado: guardado ?? this.guardado,
    van: van ?? this.van,
    fondo: fondo,
    colorTexto: colorTexto,
  );
}

/// `texto()` con otro nombre, para usarlo dentro de clases que tienen un campo `texto`.
String? textoDe(dynamic v) => texto(v);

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
    'reglamento' => 'Reglamento',
    'procedimiento' => 'Procedimiento',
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
      activo = j['activo'] != false,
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
  /// Falso cuando RR.HH. dio de baja al empleado: la credencial sale "Suspendida" (ADR-091).
  final bool activo;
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
  String? campo(String c) {
    final v = texto(ficha[c])?.trim();
    return v == null || v.isEmpty ? null : v;
  }

  /// Los nombres y los apellidos por separado, como van en la credencial. Si la
  /// ficha no los tiene, se reparte el nombre formal: los dos ultimos son apellidos.
  (String, String) get nombresYApellidos {
    final n = campo('nombres');
    final a = [campo('apellidoPaterno'), campo('apellidoMaterno')].whereType<String>().join(' ');
    if (n != null && a.isNotEmpty) return (n, a);
    final partes = nombre.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (partes.length >= 3) return (partes.sublist(0, partes.length - 2).join(' '), partes.sublist(partes.length - 2).join(' '));
    if (partes.length == 2) return (partes[0], partes[1]);
    return (nombre.trim(), '');
  }

  String? get ci => campo('ci');
  String? get celular => campo('telefono');
  List<Json> get contactos => lista(ficha['contactos']);
  bool bloqueado(String c) => bloqueados.contains(c);

  /// "Jose Luis G." para la cabecera.
  String get nombreCorto2 => nombreCorto(nombre);
}

/// Si se muestran mis vacaciones (`vacaciones.ver`, ADR-110): lo dice /vacaciones/mias;
/// mientras carga, el permiso de la sesión.
bool verMisVacaciones(Usuario? u, Vacaciones? vac) => vac?.visible ?? (u == null || u.tiene('vacaciones.ver'));

class Vacaciones {
  Vacaciones.desde(Json j)
    : vinculado = siNo(j['vinculado']),
      visible = j['visible'] != false,
      saldoVisible = j['saldoVisible'] != false,
      activosVisible = mapa(j['resumen'])?['totalDias'] != null,
      totalDias = numero(mapa(j['resumen'])?['totalDias']),
      prestados = numero(mapa(j['resumen'])?['adelanto']),
      saldo = numero(mapa(j['resumen'])?['saldo']),
      duodecimas = numero(mapa(j['resumen'])?['proporcionalEnCurso']),
      usados = numero(mapa(j['resumen'])?['tomados']) + numero(mapa(j['resumen'])?['tomadosPrevios']),
      fechaIngreso = fechaDe(mapa(j['resumen'])?['fechaIngreso']),
      gestionEnCurso = entero(mapa(mapa(j['resumen'])?['enCurso'])?['numero']),
      activacion = fechaDe(mapa(mapa(j['resumen'])?['enCurso'])?['hasta']),
      diasPorActivar = numero(mapa(mapa(j['resumen'])?['enCurso'])?['ganados']);

  final bool vinculado;

  /// Sin `vacaciones.ver` (ADR-110) la API no manda nada y no se muestra ninguna tarjeta.
  final bool visible;

  /// Si la API mando el saldo completo, con las duodecimas (`vacaciones.saldo`, ADR-076).
  final bool saldoVisible;

  /// Si la API mando la cuenta sin duodecimas (`vacaciones.activos`, ADR-106). Sin
  /// eso, totalDias, prestados, saldo y diasActivos no sirven; usados si.
  final bool activosVisible;

  /// Total dias (la cuenta del ERP): lo que queda de los dias activos, nunca negativo.
  final double totalDias;

  /// Prestados o anticipo: lo tomado de mas; se descuenta al activarse la gestion siguiente.
  final double prestados;

  /// Total dias menos prestados: negativo si tiene dias prestados.
  final double saldo;

  /// Las duodecimas del anio en curso: no estan activas. Solo con `saldoVisible`.
  final double duodecimas;
  final double usados;
  final String? fechaIngreso;
  final int gestionEnCurso;

  /// Cuando se activa la gestion en curso y cuantos dias da.
  final String? activacion;
  final double diasPorActivar;

  /// Dias activos: lo ganado en los anios cumplidos, con los ajustes a favor.
  double get diasActivos => saldo + usados;

  /// Lo que va aparte del saldo, como frases: la cuenta del ERP primero.
  List<String> get notas => [
    if (activosVisible) 'Total días ${dias(totalDias)} · Prestados o anticipo ${dias(prestados)}',
    if (prestados > 0) 'Los prestados o anticipo se descuentan al activarse tu siguiente gestión.',
    if (saldoVisible && activosVisible) 'Duodécimas del año en curso (no activas): ${dias(duodecimas)}.',
    if (activacion != null && diasPorActivar > 0) 'Activación de vacaciones: el ${corta(activacion!)} se activan ${dias(diasPorActivar)} días.',
  ];
}

/// La tarjeta de equipo del Inicio (GET /equipo/hoy): quienes tenian turno
/// hoy y como estan. Un jefe ve a su equipo; RR.HH., a toda la empresa.
class EquipoHoy {
  EquipoHoy.desde(Json j)
    : total = entero(j['total']),
      enOficina = entero(j['enOficina']),
      aTiempo = entero(j['aTiempo']),
      tarde = entero(j['tarde']),
      sinMarcar = entero(j['sinMarcar']),
      ausentes = entero(j['ausentes']),
      todaLaEmpresa = texto(j['alcance']) == 'empresa';

  final int total;
  final int enOficina;
  final int aTiempo;
  final int tarde;
  final int sinMarcar;
  final int ausentes;
  final bool todaLaEmpresa;
}

// ---------------------------------------------------------------- equipo (brief 7.13)

/// Una persona del equipo en un dia (GET /equipo/asistencia).
class PersonaEquipo {
  PersonaEquipo.desde(Json j)
    : empleadoId = entero(j['empleadoId']),
      nombre = texto(j['nombre']) ?? '',
      cargo = texto(j['cargo']),
      area = texto(j['area']),
      fotoUrl = texto(j['fotoUrl']),
      turno = [
        for (final t in (j['turno'] is List ? j['turno'] as List : const []))
          if (t is List && t.length >= 2) (texto(t[0]) ?? '', texto(t[1]) ?? ''),
      ],
      entrada = texto(mapa(j['marcas'])?['entrada']),
      salidaAlmuerzo = texto(mapa(j['marcas'])?['salidaAlmuerzo']),
      regreso = texto(mapa(j['marcas'])?['regreso']),
      salida = texto(mapa(j['marcas'])?['salida']),
      estado = texto(j['estado']) ?? 'libre',
      minutosRetraso = entero(j['minutosRetraso']),
      minutosTrabajados = entero(j['minutosTrabajados']),
      motivo = texto(j['motivo']);

  final int empleadoId;
  final String nombre;
  final String? cargo;
  final String? area;
  final String? fotoUrl;
  final List<(String, String)> turno;
  final String? entrada;
  final String? salidaAlmuerzo;
  final String? regreso;
  final String? salida;

  /// aTiempo | tarde | salio | sinMarcar | permiso | vacacion | programado | libre
  final String estado;
  final int minutosRetraso;
  final int minutosTrabajados;
  final String? motivo;

  List<String?> get marcas => [entrada, salidaAlmuerzo, regreso, salida];
  bool get marco => entrada != null;
  bool get ausente => estado == 'permiso' || estado == 'vacacion';
  bool get conTurno => estado != 'libre';
  String? get turnoTexto => turno.isEmpty ? null : turno.map((t) => '${t.$1} – ${t.$2}').join(' · ');

  /// El chip: texto y tono ('grn', 'ora', 'red', 'pur', 'gry').
  (String, String) get chip => switch (estado) {
    'permiso' => (motivo ?? 'Permiso', 'pur'),
    'vacacion' => ('Vacación', 'grn'),
    'sinMarcar' => ('Sin marcar', 'red'),
    'salio' => ('Salió ${salida ?? ''}', 'gry'),
    'tarde' => ('+$minutosRetraso min', 'ora'),
    'programado' => ('Programado', 'gry'),
    'libre' => ('Libre', 'gry'),
    _ => ('A tiempo', 'grn'),
  };
}

/// Un dia del equipo: resumen y las personas por area.
class AsistenciaEquipo {
  AsistenciaEquipo.desde(Json j)
    : fecha = texto(j['fecha']) ?? '',
      hoy = texto(j['hoy']) ?? '',
      ahora = texto(j['ahora']) ?? '',
      todaLaEmpresa = texto(j['alcance']) == 'empresa',
      etiqueta = texto(j['etiqueta']) ?? '',
      conTurno = entero(mapa(j['resumen'])?['conTurno']),
      marcaron = entero(mapa(j['resumen'])?['marcaron']),
      tarde = entero(mapa(j['resumen'])?['tarde']),
      sinMarcar = entero(mapa(j['resumen'])?['sinMarcar']),
      ausentes = entero(mapa(j['resumen'])?['ausentes']),
      minutosTrabajados = entero(mapa(j['resumen'])?['minutosTrabajados']),
      areas = lista(j['areas']).map((a) => (nombre: texto(a['nombre']) ?? '', personas: lista(a['personas']).map(PersonaEquipo.desde).toList())).toList();

  final String fecha;
  final String hoy;
  final String ahora;
  final bool todaLaEmpresa;
  final String etiqueta;
  final int conTurno;
  final int marcaron;
  final int tarde;
  final int sinMarcar;
  final int ausentes;
  final int minutosTrabajados;
  final List<({String nombre, List<PersonaEquipo> personas})> areas;

  Iterable<PersonaEquipo> get personas => areas.expand((a) => a.personas);
}

/// Un dia de la semana de una persona (GET /equipo/semana).
class DiaSemanaEquipo {
  DiaSemanaEquipo.desde(Json j)
    : fecha = texto(j['fecha']) ?? '',
      llegada = texto(j['llegada']),
      estado = texto(j['estado']) ?? 'libre',
      minutosRetraso = entero(j['minutosRetraso']),
      entradaEsperada = texto(j['entradaEsperada']);

  final String fecha;
  final String? llegada;
  final String estado;
  final int minutosRetraso;
  final String? entradaEsperada;
}

class PersonaSemana {
  PersonaSemana.desde(Json j)
    : empleadoId = entero(j['empleadoId']),
      nombre = texto(j['nombre']) ?? '',
      cargo = texto(j['cargo']),
      dias = lista(j['dias']).map(DiaSemanaEquipo.desde).toList();

  final int empleadoId;
  final String nombre;
  final String? cargo;
  final List<DiaSemanaEquipo> dias;
}

class SemanaEquipo {
  SemanaEquipo.desde(Json j)
    : desde = texto(j['desde']) ?? '',
      hasta = texto(j['hasta']) ?? '',
      hoy = texto(j['hoy']) ?? '',
      dias = textos(j['dias']),
      etiqueta = texto(j['etiqueta']) ?? '',
      areas = lista(j['areas']).map((a) => (nombre: texto(a['nombre']) ?? '', personas: lista(a['personas']).map(PersonaSemana.desde).toList())).toList();

  final String desde;
  final String hasta;
  final String hoy;
  final List<String> dias;
  final String etiqueta;
  final List<({String nombre, List<PersonaSemana> personas})> areas;
}

/// Los avisos por push que se apagan en Configuración → Notificaciones (ADR-092).
class AvisosPush {
  const AvisosPush({this.solicitudes = true, this.anuncios = true, this.cumpleanos = true});
  AvisosPush.desde(Json j) : solicitudes = j['solicitudes'] != false, anuncios = j['anuncios'] != false, cumpleanos = j['cumpleanos'] != false;
  final bool solicitudes;
  final bool anuncios;
  final bool cumpleanos;
  bool valor(String clave) => switch (clave) { 'solicitudes' => solicitudes, 'anuncios' => anuncios, _ => cumpleanos };
  AvisosPush con(String clave, bool v) => AvisosPush(
    solicitudes: clave == 'solicitudes' ? v : solicitudes,
    anuncios: clave == 'anuncios' ? v : anuncios,
    cumpleanos: clave == 'cumpleanos' ? v : cumpleanos,
  );
}
