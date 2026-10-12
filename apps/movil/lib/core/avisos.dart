import 'fechas.dart';
import 'modelos.dart';

/// El texto y la pantalla de cada aviso de la campana, por plantilla (como `AVISOS` de la web, shell.ts).
({String titulo, String detalle, String? ruta}) avisoDe(Notificacion n) {
  final p = n.payload;
  String? s(String k) => texto(p[k]);
  final de = s('de') ?? 'Alguien';
  final tipo = tiposPermiso[s('tipo')] ?? s('tipo')?.replaceAll('_', ' ');
  final permiso = p['permisoId'] != null ? '/solicitudes/permiso/${entero(p['permisoId'])}' : '/solicitudes';
  final adelanto = p['adelantoId'] != null ? '/solicitudes/adelanto/${entero(p['adelantoId'])}' : '/solicitudes';
  final evento = p['eventoId'] != null ? '/agenda/evento/${entero(p['eventoId'])}' : '/agenda';
  final anuncio = p['anuncioId'] != null ? '/inicio/anuncio/${entero(p['anuncioId'])}' : '/inicio';
  String dia() => s('fecha') == null ? '' : ' el ${diaMes(s('fecha')!)}';

  return switch (n.plantilla) {
    'permiso_pendiente' => (titulo: 'Permiso por aprobar', detalle: '$de pide ${tipo ?? 'un permiso'}.', ruta: permiso),
    'permiso_pendiente_rrhh' => (
      titulo: 'Permiso espera a RR.HH.',
      detalle: 'La solicitud de $de (${tipo ?? 'permiso'}) espera la revisión final.',
      ruta: permiso,
    ),
    'permiso_avanza' => (
      titulo: 'Tu permiso avanza',
      detalle: 'Tu solicitud${tipo != null ? ' de $tipo' : ''} pasó a la siguiente etapa.',
      ruta: permiso,
    ),
    'permiso_aprobado' => (
      titulo: 'Permiso aprobado',
      detalle: 'Tu solicitud${tipo != null ? ' de $tipo' : ''} fue aprobada.',
      ruta: permiso,
    ),
    'permiso_rechazado' => (
      titulo: 'Permiso rechazado',
      detalle: 'Tu solicitud${tipo != null ? ' de $tipo' : ''} fue rechazada. Toca para ver el motivo.',
      ruta: permiso,
    ),
    'adelanto_pendiente' => (
      titulo: 'Adelanto por aprobar',
      detalle: '$de pide un anticipo o un préstamo.',
      ruta: adelanto,
    ),
    'adelanto_aprobado' => (
      titulo: 'Adelanto aprobado',
      detalle: 'RR.HH. aprobó tu pedido. Ahora lo revisa contabilidad y lo paga Tesorería.',
      ruta: adelanto,
    ),
    'adelanto_contabilidad' => (
      titulo: 'Contabilidad y tu anticipo',
      detalle: switch (s('estado')) {
        'Aprobado' => 'Contabilidad aceptó el anticipo o préstamo: falta el pago.',
        'Observado' => 'Contabilidad lo observó${s('nota') != null ? ': "${s('nota')}"' : ''}.',
        _ => 'Contabilidad lo rechazó${s('nota') != null ? ': "${s('nota')}"' : ''}. Quedó anulado.',
      },
      ruta: adelanto,
    ),
    'adelanto_rechazado' => (
      titulo: 'Adelanto rechazado',
      detalle: 'RR.HH. rechazó tu pedido. Toca para ver el motivo.',
      ruta: adelanto,
    ),
    'tarea_asignada' => (
      titulo: 'Nueva tarea',
      detalle: s('titulo') != null ? '$de te asignó: "${s('titulo')}".' : 'Te asignaron una tarea.',
      ruta: '/agenda',
    ),
    'evento_invitacion' => (
      titulo: 'Invitación a un evento',
      detalle: '$de te invitó a "${s('titulo') ?? 'un evento'}".',
      ruta: evento,
    ),
    'evento_actualizado' => (
      titulo: 'Evento actualizado',
      detalle: 'Cambió "${s('titulo') ?? 'un evento'}".',
      ruta: evento,
    ),
    'evento_cancelado' => (
      titulo: 'Evento cancelado',
      detalle: 'Se canceló "${s('titulo') ?? 'un evento'}".',
      ruta: '/agenda',
    ),
    'evento_recordatorio' => (
      titulo: 'Recordatorio',
      detalle: '"${s('titulo') ?? 'Un evento'}" ${_cuanto(p)}.',
      ruta: evento,
    ),
    'cita_reservada' => (
      titulo: 'Cita reservada',
      detalle: '$de reservó "${s('titulo') ?? 'una cita'}".',
      ruta: evento,
    ),
    'anuncio_nuevo' => (
      titulo: 'Nuevo anuncio',
      detalle: s('titulo') != null ? '$de publicó "${s('titulo')}".' : 'Hay un anuncio nuevo.',
      ruta: anuncio,
    ),
    'anuncio_comentario' => (
      titulo: 'Comentario nuevo',
      detalle: '$de comentó "${s('titulo') ?? 'tu anuncio'}".',
      ruta: anuncio,
    ),
    'anuncio_recordatorio' => (
      titulo: 'Anuncio sin leer',
      detalle: 'Todavía no viste "${s('titulo') ?? 'un anuncio'}".',
      ruta: anuncio,
    ),
    'marca_fuera_alerta' => (
      titulo: 'Marca de afuera para mirar',
      detalle:
          '$de marcó desde el celular${dia()} a las ${s('hora') ?? ''}${textos(p['alertas']).isNotEmpty ? ': ${textos(p['alertas']).join('; ').toLowerCase()}' : ''}.',
      ruta: '/perfil/equipo',
    ),
    'marca_fuera_rechazada' => (
      titulo: 'Marca rechazada',
      detalle:
          '${s('por') ?? 'Tu jefe'} rechazó tu marca${dia()} a las ${s('hora') ?? ''}${s('motivo') != null ? ': "${s('motivo')}"' : ''}.',
      ruta: '/perfil/fichajes',
    ),
    'celular_pedido' => (
      titulo: 'Cambio de celular',
      detalle: '$de pide marcar desde ${s('nombre') ?? 'otro celular'}.',
      ruta: '/perfil/celulares',
    ),
    'celular_resuelto' => (
      titulo: 'Tu celular',
      detalle: s('estado') == 'activo'
          ? 'Ya puedes marcar desde ${s('nombre') ?? 'tu celular nuevo'}.'
          : '${s('nombre') ?? 'El celular'} no está habilitado para marcar.${s('motivo') != null ? ' "${s('motivo')}"' : ''}',
      ruta: '/inicio',
    ),
    'cobros_sin_mandar' => (
      titulo: 'Descuentos por mandar',
      detalle: 'Hay anticipos o préstamos pagados sin mandar a la planilla. Se revisa en la web.',
      ruta: null,
    ),
    'cobro_fuera' => (
      titulo: 'Una boleta salió sin descontar',
      detalle: 'Se revisa en Descuentos del mes, en la web.',
      ruta: null,
    ),
    // Cada movimiento de plata que se ve en el ERP (ADR-068)
    'adelanto_movimiento' => (
      titulo: 'Tu anticipo o préstamo',
      detalle: switch (s('tipo')) {
        'pago' => 'Contabilidad te pagó ${siNo(p['prestamo']) ? 'el préstamo' : 'el anticipo'} de ${s('monto') ?? ''}. Si no lo recibiste, avisa a RR.HH.',
        'devolucion' => 'Se registró tu devolución de ${s('monto') ?? ''} en caja o banco.${_queda(p)}',
        _ => 'Se descontaron ${s('monto') ?? ''} de tu boleta de ${s('mesTexto') ?? 'este mes'}.${_queda(p)}',
      },
      ruta: adelanto,
    ),
    'adelanto_movimiento_rrhh' => (
      titulo: 'Anticipos y préstamos',
      detalle: switch (s('tipo')) {
        'pago' => 'Contabilidad pagó el anticipo o préstamo de $de: ${s('monto') ?? ''}.',
        'devolucion' => '$de devolvió ${s('monto') ?? ''} en caja o banco.',
        _ => 'Se descontaron cuotas en las boletas de ${s('mesTexto') ?? 'este mes'} (${s('total') ?? ''}).',
      },
      ruta: p['adelantoId'] != null ? adelanto : null,
    ),
    'adelanto_no_cuadra' => (
      titulo: 'Un estado de cuenta no cuadra',
      detalle: 'El anticipo o préstamo de $de no cuadra con el ERP. Se revisa en la web.',
      ruta: adelanto,
    ),
    'adelanto_erp_distinto' => (
      titulo: 'Un anticipo no coincide con el ERP',
      detalle: 'La app no tocó el anticipo o préstamo de $de. Se revisa en la web.',
      ruta: adelanto,
    ),
    'descuentos_con_error' => (
      titulo: 'Descuentos que no llegaron al ERP',
      detalle: 'Se revisa en Descuentos del mes, en la web.',
      ruta: null,
    ),
    'sanciones_fuera' => (
      titulo: 'Una boleta salió sin la sanción',
      detalle: 'Se revisa en Descuentos del mes, en la web.',
      ruta: null,
    ),
    'boleta_dias_distintos' => (
      titulo: 'Días sin goce distintos',
      detalle: 'Se revisa en Descuentos del mes, en la web.',
      ruta: null,
    ),
    'erp_control' => (
      titulo: 'Control del ERP',
      detalle: 'El control de anoche encontró algo para revisar. Se ve en la web.',
      ruta: null,
    ),
    _ => (titulo: 'Aviso', detalle: 'Tienes un aviso nuevo.', ruta: null),
  };
}

/// Lo que le queda por devolver, despues de un movimiento de su anticipo.
String _queda(Map<String, dynamic> p) {
  if (siNo(p['saldado'])) return ' Ya no debes nada.';
  final debe = texto(p['debe']);
  return debe == null ? '' : ' Te quedan $debe por devolver.';
}

String _cuanto(Map<String, dynamic> p) {
  final m = entero(p['minutos']);
  if (siNo(p['todoElDia'])) return 'es mañana';
  if (m <= 0) return 'empieza ahora';
  if (m < 60) return 'empieza en $m minutos';
  if (m < 1440) return 'empieza en ${(m / 60).round()} horas';
  return 'es en ${(m / 1440).round()} días';
}
