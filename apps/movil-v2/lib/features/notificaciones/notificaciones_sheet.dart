import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';

/// Notificaciones (seccion 7.12): hoja desde la campana con puntos de color,
/// titulo y hace cuanto; cada item lleva a su pantalla. Al abrirla se marcan leidas.
Future<void> mostrarNotificaciones(BuildContext context, WidgetRef ref) async {
  ref.invalidate(notificacionesProvider);
  await mostrarHoja<void>(context, titulo: 'Notificaciones', constructor: (_) => const _Lista());
  try {
    await ref.read(apiProvider).post('/notificaciones/leidas');
  } catch (_) {}
  ref.invalidate(resumenAvisosProvider);
}

/// "Hoy es el cumpleaños de Ana Pérez." o "Hoy cumplen años Ana, Luis y Rosa." (ADR-092).
String _cumple(List<String> nombres) {
  if (nombres.isEmpty) return 'Hoy hay un cumpleaños en tu equipo.';
  if (nombres.length == 1) return 'Hoy es el cumpleaños de ${nombres.first}. ¡Salúdale!';
  return 'Hoy cumplen años ${nombres.sublist(0, nombres.length - 1).join(', ')} y ${nombres.last}.';
}

/// Una nota sin su punto final: la frase sigue después de las comillas.
String sinPunto(String t) => t.replaceAll(RegExp(r'[.\s]+$'), '');

/// Texto, color y destino de cada aviso, por plantilla (docs/30, seccion 8).
({String titulo, String detalle, Color color, String? ruta}) avisoDe(Notificacion n) {
  final p = n.payload;
  String? s(String k) => texto(p[k]);
  final de = s('de') ?? 'Alguien';
  final tipo = tiposPermiso[s('tipo')] ?? s('tipo')?.replaceAll('_', ' ');
  final permisos = '/registro/permisos';
  final bandeja = '/registro/permisos?tab=equipo';
  final agenda = p['eventoId'] != null ? '/agenda' : '/agenda';
  final anuncio = p['anuncioId'] != null ? '/anuncios?id=${entero(p['anuncioId'])}' : '/anuncios';
  // Un anticipo o préstamo abre su detalle: el pago y las cuotas (ADR-101).
  final adelanto = p['adelantoId'] != null ? '/registro/adelanto/${entero(p['adelantoId'])}' : permisos;
  // Cuándo falta quien pide (ADR-114), para seguir la frase con ": …".
  final cuando = cuandoPermiso(p);
  final pide = '$de pide ${tipo ?? 'un permiso'}${cuando.isNotEmpty ? ': $cuando' : ''}.';
  return switch (n.plantilla) {
    'permiso_pendiente' => (titulo: 'Permiso por aprobar', detalle: pide, color: AppColors.ora, ruta: bandeja),
    'recordar_marcar' => (titulo: 'Recuerda marcar', detalle: '$de te recuerda marcar tu asistencia de hoy.', color: AppColors.ora, ruta: '/registro/asistencia'),
    'permiso_visto_bueno' => (titulo: 'Visto bueno pendiente', detalle: '$pide Falta tu visto bueno.', color: AppColors.ora, ruta: bandeja),
    'permiso_sin_visto_bueno' => (titulo: 'Solicitud sin visto bueno', detalle: '$pide En su sede no hay ${s('via') ?? 'quien dé el visto bueno'}: pasa directo a su jefe.', color: AppColors.ora, ruta: null),
    // RR.HH. confirma en la web; registra cuando llega la hoja firmada (ADR-100).
    'permiso_pendiente_rrhh' => (titulo: 'Permiso por confirmar', detalle: 'El permiso de $de (${tipo ?? 'permiso'}) espera tu confirmación en la web${cuando.isNotEmpty ? ': $cuando' : ''}.', color: AppColors.ora, ruta: null),
    'permiso_en_curso' => (titulo: 'Nuevo permiso en curso', detalle: '$pide Lo confirmas cuando lo apruebe su jefe.', color: AppColors.blue, ruta: null),
    'permiso_hoja_firmada' => (titulo: 'Hoja firmada recibida', detalle: '$de envió la hoja firmada de su ${tipo ?? 'permiso'}: ya la puedes registrar (en la web).', color: AppColors.grn, ruta: null),
    'permiso_confirmado' => (titulo: 'Firma tu hoja', detalle: 'RR.HH. confirmó tu solicitud${tipo != null ? ' de $tipo' : ''}. Imprime la hoja, hazla firmar y envíala desde aquí.', color: AppColors.grn, ruta: permisos),
    'permiso_registrado' => (titulo: 'Permiso registrado', detalle: 'RR.HH. registró tu solicitud${tipo != null ? ' de $tipo' : ''}.', color: AppColors.grn, ruta: permisos),
    'permiso_aviso' => (titulo: 'Permiso aprobado', detalle: '$de tiene ${tipo ?? 'permiso'}${cuando.isNotEmpty ? ': $cuando' : ''}.', color: AppColors.blue, ruta: null),
    'permiso_no_registrado' => (titulo: 'Permiso no registrado', detalle: 'RR.HH. rechazó el permiso de $de que aprobaste: ya no vale en la asistencia.', color: AppColors.ora, ruta: null),
    // Ya valía y dejó de valer (2026-11-02): a los que sabían que estaba aprobado.
    'permiso_anulado' => (
      titulo: 'Permiso anulado',
      detalle: s('por') == 'rrhh'
          ? 'RR.HH. no registró el ${tipo ?? 'permiso'} de $de${_rango(p).replaceFirst(' el ', ' del ')}: ya no vale en la asistencia.'
          : '$de canceló su ${tipo ?? 'permiso'}${_rango(p).replaceFirst(' el ', ' del ')}: ya no vale en la asistencia.',
      color: AppColors.ora,
      ruta: null,
    ),
    // RR.HH. corrigió lo confirmado: la hoja firmada ya no coincide (2026-11-02).
    'permiso_hoja_de_nuevo' => (titulo: 'Firma la hoja de nuevo', detalle: 'RR.HH. corrigió tu solicitud${tipo != null ? ' de $tipo' : ''}: imprime la hoja otra vez, hazla firmar y envíala desde aquí.', color: AppColors.ora, ruta: permisos),
    'permiso_avanza' => (titulo: 'Tu permiso avanza', detalle: 'Tu solicitud${tipo != null ? ' de $tipo' : ''} pasó a la siguiente etapa.', color: AppColors.blue, ruta: permisos),
    'permiso_aprobado' => (titulo: 'Permiso aprobado', detalle: 'Tu solicitud${tipo != null ? ' de $tipo' : ''} fue aprobada y ya vale. Cuando RR.HH. la confirme, firmas la hoja.', color: AppColors.grn, ruta: permisos),
    'permiso_rechazado' => (titulo: 'Permiso rechazado', detalle: 'Tu solicitud${tipo != null ? ' de $tipo' : ''} fue rechazada. Mira el motivo.', color: AppColors.ora, ruta: permisos),
    'adelanto_pendiente' => (titulo: 'Anticipo por aprobar', detalle: '$de pide un anticipo o un préstamo.', color: AppColors.ora, ruta: bandeja),
    // La carta firmada del anticipo (ADR-102): RR.HH. lo aprueba en la web.
    'adelanto_carta' => (titulo: 'Carta firmada recibida', detalle: '$de subió la carta firmada de su anticipo o préstamo: ya lo puedes aprobar (en la web).', color: AppColors.grn, ruta: null),
    'adelanto_aprobado' => (titulo: 'Anticipo aprobado', detalle: 'RR.HH. aprobó tu pedido. Ahora lo paga Tesorería.', color: AppColors.grn, ruta: adelanto),
    'adelanto_rechazado' => (titulo: 'Anticipo rechazado', detalle: 'RR.HH. rechazó tu pedido. Mira el motivo.', color: AppColors.ora, ruta: adelanto),
    // Lo aprobado por RR.HH. va directo a Tesorería (ADR-101); "Aprobado" queda para los avisos de antes.
    'adelanto_contabilidad' => (
      titulo: 'Tesorería y tu anticipo',
      detalle: switch (s('estado')) {
        'Aprobado' => 'Ya está aprobado para pagar: falta el pago en Tesorería.',
        'Observado' => 'Tesorería lo observó${s('nota') != null ? ': "${sinPunto(s('nota')!)}"' : ''}.',
        _ => 'Tesorería lo rechazó${s('nota') != null ? ': "${sinPunto(s('nota')!)}"' : ''}.',
      },
      color: AppColors.blue,
      ruta: adelanto,
    ),
    'adelanto_movimiento' => (
      titulo: 'Tu anticipo o préstamo',
      detalle: switch (s('tipo')) {
        'pago' => 'Tesorería te pagó ${s('monto') ?? ''}${s('desde') != null ? ' desde ${s('desde')}' : ''}${s('referencia') != null ? ' (Nº ${s('referencia')})' : ''}. Si no lo recibiste, avisa a RR.HH.',
        'devolucion' => 'Se registró tu devolución de ${s('monto') ?? ''}.',
        _ => 'Se descontaron ${s('monto') ?? ''} de tu boleta de ${s('mesTexto') ?? 'este mes'}.',
      },
      color: AppColors.grn,
      ruta: adelanto,
    ),
    'hora_extra_pendiente' => (titulo: 'Horas extra por aprobar', detalle: '$de pide el pago de ${_horas(p)} del ${s('fecha') != null ? diaMes(s('fecha')!) : 'un día'}. Se aprueban en la web.', color: AppColors.ora, ruta: null),
    'hora_extra_autorizada' => (titulo: 'Horas extra autorizadas por tu jefe', detalle: 'Tu jefe autorizó ${_horas(p)} del ${s('fecha') != null ? diaMes(s('fecha')!) : 'día que pediste'}. Ahora las aprueba RR.HH.', color: AppColors.blue, ruta: permisos),
    'hora_extra_aprobada' => (titulo: 'Horas extra aprobadas', detalle: 'RR.HH. aprobó ${_horas(p)} del ${s('fecha') != null ? diaMes(s('fecha')!) : 'día que pediste'}. Van a tu boleta del mes.', color: AppColors.grn, ruta: permisos),
    // Lo que decidió RR.HH. de tus marcas del celular fuera del horario, a fin de mes (ADR-107).
    'horas_fuera_horario' => (titulo: 'Tus marcas fuera del horario', detalle: _fueraHorario(p), color: AppColors.blue, ruta: permisos),
    'hora_extra_rechazada' => (titulo: 'Horas extra rechazadas', detalle: 'RR.HH. no aprobó las horas del ${s('fecha') != null ? diaMes(s('fecha')!) : 'día que pediste'}${s('motivo') != null ? ': "${s('motivo')}"' : '.'}', color: AppColors.ora, ruta: permisos),
    'tarea_asignada' => (titulo: 'Nueva tarea', detalle: '$de te asignó: "${s('titulo') ?? ''}".', color: AppColors.calTarea, ruta: agenda),
    'evento_invitacion' => (titulo: 'Invitación a evento', detalle: '$de te invitó a "${s('titulo') ?? ''}".', color: AppColors.blue, ruta: agenda),
    'evento_actualizado' => (titulo: 'Evento actualizado', detalle: '"${s('titulo') ?? ''}" cambió.', color: AppColors.blue, ruta: agenda),
    'evento_cancelado' => (titulo: 'Evento cancelado', detalle: '"${s('titulo') ?? ''}" se canceló.', color: AppColors.mute, ruta: agenda),
    'evento_recordatorio' => (titulo: 'Recordatorio', detalle: '"${s('titulo') ?? ''}" ${_cuanto(p)}.', color: AppColors.pur, ruta: agenda),
    'cita_reservada' => (titulo: 'Cita reservada', detalle: '$de reservó "${s('titulo') ?? ''}".', color: AppColors.pur, ruta: agenda),
    // Un asueto del Calendario del ERP (ADR-123), con su motivo; igual que el push.
    'asueto' => (titulo: 'Tienes asueto', detalle: _asueto(p), color: AppColors.grn, ruta: '/registro/asistencia'),
    'cumple_equipo' => (titulo: 'Cumpleaños hoy', detalle: _cumple(textos(p['nombres'])), color: AppColors.pnk, ruta: agenda),
    'anuncio_nuevo' => (titulo: 'Nuevo anuncio', detalle: '$de publicó "${s('titulo') ?? ''}".', color: AppColors.blue, ruta: anuncio),
    'anuncio_comentario' => (titulo: 'Comentario nuevo', detalle: '$de comentó "${s('titulo') ?? ''}".', color: AppColors.blue, ruta: anuncio),
    'anuncio_recordatorio' => (titulo: 'Anuncio sin leer', detalle: 'Todavía no viste "${s('titulo') ?? ''}".', color: AppColors.blue, ruta: anuncio),
    'aviso_general' => (titulo: s('titulo') ?? 'Aviso', detalle: s('cuerpo') ?? '', color: AppColors.blue, ruta: null),
    'marca_fuera_horario' => (titulo: 'Marca fuera del horario', detalle: '$de marcó ${s('donde') ?? ''}${s('fecha') != null ? ' el ${diaMes(s('fecha')!)}' : ''} a las ${s('hora') ?? ''}. ¿Cuenta como hora extra?', color: AppColors.ora, ruta: '/registro/fuera-horario'),
    'marca_fuera_alerta' => (titulo: 'Marca del celular para mirar', detalle: '$de marcó desde el celular${s('fecha') != null ? ' el ${diaMes(s('fecha')!)}' : ''} a las ${s('hora') ?? ''}.', color: AppColors.ora, ruta: null),
    'marca_fuera_rechazada' => (titulo: 'Rechazaron tu marca', detalle: '${s('por') ?? 'Tu jefe'} rechazó tu marca de las ${s('hora') ?? ''}${s('motivo') != null ? ': "${s('motivo')}"' : ''}.', color: AppColors.red, ruta: '/registro/asistencia'),
    'celular_pedido' => (titulo: 'Pide cambiar de celular', detalle: '$de pide marcar desde ${s('nombre') ?? 'otro celular'}.', color: AppColors.pur, ruta: null),
    'celular_resuelto' => (
      titulo: 'Tu celular',
      detalle: s('estado') == 'activo' ? 'Ya puedes marcar desde ${s('nombre') ?? 'tu celular nuevo'}.' : '${s('nombre') ?? 'El celular'} no quedó habilitado para marcar.',
      color: AppColors.blue,
      ruta: '/config',
    ),
    _ => (titulo: 'Aviso', detalle: 'Tienes un aviso nuevo.', color: AppColors.mute, ruta: null),
  };
}

String _horas(Json p) => horasTexto(numero(p['horas']));

/// "Tienes asueto el martes 10/11: Aniversario." (ADR-123), igual que `textoDeAviso` de la API.
String _asueto(Json p) {
  final desde = texto(p['desde']);
  final hasta = texto(p['hasta']);
  final dias = desde != null && hasta != null && hasta != desde
      ? 'del ${_diaConNombre(desde)} al ${_diaConNombre(hasta)}'
      : desde != null
          ? 'el ${_diaConNombre(desde)}'
          : 'un día';
  final hD = texto(p['horaDesde']);
  final hH = texto(p['horaHasta']);
  final horas = p['diaCompleto'] == false && hD != null && hH != null ? ' de $hD a $hH' : '';
  final motivo = texto(p['detalle']) ?? texto(p['nombre']);
  return 'Tienes asueto $dias$horas${motivo != null ? ': $motivo' : ''}.';
}

String _fueraHorario(Json p) {
  final cuentan = p['cuentan'] is List ? (p['cuentan'] as List).length : 0;
  final noCuentan = p['noCuentan'] is List ? (p['noCuentan'] as List).length : 0;
  String dias(int n) => '$n ${n == 1 ? 'día' : 'días'}';
  final mes = texto(p['mesTexto']) ?? 'el mes pasado';
  return cuentan > 0
      ? 'De $mes: cuentan como horas extra ${_horas(p)} (${dias(cuentan)})${noCuentan > 0 ? '; ${dias(noCuentan)} no ${noCuentan == 1 ? 'cuenta' : 'cuentan'}' : ''}. Van a tu boleta.'
      : 'De $mes: RR.HH. revisó tus marcas fuera del horario y no cuentan como horas extra.';
}

String _cuanto(Json p) {
  final m = entero(p['minutos']);
  if (siNo(p['todoElDia'])) return 'es mañana';
  if (m <= 0) return 'empieza ahora';
  if (m < 60) return 'empieza en $m minutos';
  if (m < 1440) return 'empieza en ${(m / 60).round()} horas';
  return 'es en ${(m / 1440).round()} días';
}

class _Lista extends ConsumerWidget {
  const _Lista();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lista = ref.watch(notificacionesProvider);
    return lista.when(
      loading: () => const Cargando(),
      error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(notificacionesProvider)),
      data: (items) => items.isEmpty
          ? const Vacio('No tienes avisos nuevos.', margin: EdgeInsets.zero)
          : Column(
              children: [
                for (var i = 0; i < items.length; i++)
                  () {
                    final n = items[i];
                    final a = avisoDe(n);
                    return InkWell(
                      onTap: a.ruta == null
                          ? null
                          : () {
                              Navigator.of(context).pop();
                              context.go(a.ruta!);
                            },
                      child: Container(
                        padding: const EdgeInsets.symmetric(vertical: 9),
                        decoration: BoxDecoration(border: i < items.length - 1 ? const Border(bottom: BorderSide(color: AppColors.line)) : null),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Container(width: 12, height: 12, decoration: BoxDecoration(color: a.color, shape: BoxShape.circle)),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(a.titulo, style: TextStyle(fontSize: 14, fontWeight: n.leida ? FontWeight.w700 : FontWeight.w900)),
                                  Text(a.detalle, style: const TextStyle(fontSize: 13, color: AppColors.ink2, height: 1.35)),
                                  Text(n.cuando.isEmpty ? '' : haceLargo(n.cuando), style: AppText.pie),
                                ],
                              ),
                            ),
                            if (a.ruta != null) const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.faint),
                          ],
                        ),
                      ),
                    );
                  }(),
              ],
            ),
    );
  }
}

/// " el 10/11" o " del 10/11 al 12/11" para el aviso de un permiso aprobado (ADR-099).
const _diasSemana = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/// "2026-11-14" -> "viernes 14/11" (el día entero, nunca abreviado).
String _diaConNombre(String iso) {
  final d = DateTime.utc(int.parse(iso.substring(0, 4)), int.parse(iso.substring(5, 7)), int.parse(iso.substring(8, 10)));
  return '${_diasSemana[d.weekday - 1]} ${iso.substring(8, 10)}/${iso.substring(5, 7)}';
}

/// "08:30" -> 510.
int _aMinutos(String h) {
  final partes = h.split(':');
  return (int.tryParse(partes.first) ?? 0) * 60 + (partes.length > 1 ? int.tryParse(partes[1]) ?? 0 : 0);
}

/// 120 -> "2 horas", 45 -> "45 minutos", 90 -> "1 h 30 min".
String _minutosTexto(int min) {
  if (min < 60) return '$min minutos';
  final h = min ~/ 60;
  final m = min % 60;
  return m > 0 ? '$h h $m min' : '$h ${h == 1 ? 'hora' : 'horas'}';
}

/// Cuándo falta quien pide un permiso (ADR-114), igual que el push de la API
/// (`cuandoPermiso` en textos-aviso.ts): "el jueves 13/11 de 08:30 a 10:30, 2
/// horas", "el jueves 13/11 en la mañana, medio día", "el jueves 13/11, todo el
/// día" o "3 días hábiles, del lunes 17/11 al miércoles 19/11".
String cuandoPermiso(Json p) {
  final desde = texto(p['desde']);
  final hasta = texto(p['hasta']) ?? desde;
  if (desde == null || hasta == null || desde.length < 10 || hasta.length < 10) return '';
  final horaDesde = texto(p['horaDesde']);
  final horaHasta = texto(p['horaHasta']);
  if (horaDesde != null && horaHasta != null) {
    final min = entero(p['minutos']);
    // Si el horario no cubre todo ese rango (entra a las 08:40), se dice que es de su horario.
    final deSuHorario = min != _aMinutos(horaHasta) - _aMinutos(horaDesde) ? ' de su horario' : '';
    return 'el ${_diaConNombre(desde)} de $horaDesde a $horaHasta${min > 0 ? ', ${_minutosTexto(min)}$deSuHorario' : ''}';
  }
  if (p['medioDia'] == true) {
    final mitad = switch (texto(p['mitad'])) {
      'manana' => ' en la mañana',
      'tarde' => ' en la tarde',
      _ => '',
    };
    return 'el ${_diaConNombre(desde)}$mitad, medio día';
  }
  final dias = p['dias'] is num ? (p['dias'] as num).toDouble() : null;
  if (desde == hasta) return 'el ${_diaConNombre(desde)}${dias != null ? ', todo el día' : ''}';
  final rango = 'del ${_diaConNombre(desde)} al ${_diaConNombre(hasta)}';
  if (dias == null || dias == 0) return rango;
  final n = (dias * 10).round() / 10;
  final nTexto = n == n.roundToDouble() ? n.toInt().toString() : n.toString().replaceAll('.', ',');
  return '$nTexto ${n == 1 ? 'día hábil' : 'días hábiles'}, $rango';
}

String _rango(Json p) {
  String corta(String iso) => iso.length >= 10 ? '${iso.substring(8, 10)}/${iso.substring(5, 7)}' : iso;
  final desde = p['desde'] is String ? p['desde'] as String : null;
  final hasta = p['hasta'] is String ? p['hasta'] as String : null;
  if (desde == null || hasta == null) return '';
  return desde == hasta ? ' el ${corta(desde)}' : ' del ${corta(desde)} al ${corta(hasta)}';
}
