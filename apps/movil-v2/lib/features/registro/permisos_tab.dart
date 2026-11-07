import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/uso.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../solicitudes/carta_adelanto.dart';
import 'detalle_solicitud.dart';
import 'registro_page.dart';

/// Registro: Permisos (seccion 7.7). Tarjeta de saldo, selector Mis
/// solicitudes | Por aprobar, filtros y tarjetas con pasos.
class PermisosTab extends ConsumerStatefulWidget {
  const PermisosTab({super.key, this.subpestana});
  final String? subpestana;
  @override
  ConsumerState<PermisosTab> createState() => _PermisosTabState();
}

/// Una solicitud, sea permiso o anticipo, como se pinta en la lista.
class _Solicitud {
  _Solicitud({required this.id, required this.tipo, required this.icono, required this.tono, required this.fechas, required this.sub, required this.estado, required this.chip, required this.paso, required this.pasos, required this.motivo, required this.creado, this.alCancelar, this.rechazo, this.hoja, this.hojaEnviada = false, this.alImprimir, this.alEnviarHoja, this.alVerDetalle, this.textoDetalle, this.textoImprimir, this.textoEnviar});
  final int id;
  final String tipo;
  final IconData icono;
  final TonoChip tono;
  final String fechas;
  final String sub;
  final String estado;
  final TonoChip chip;
  final int paso;
  final List<String> pasos;
  final String motivo;
  final String creado;
  final Future<void> Function()? alCancelar;
  final String? rechazo;
  /// La hoja firmada (ADR-100): qué falta, si ya la envió y los botones para imprimirla y enviarla.
  final String? hoja;
  final bool hojaEnviada;
  final Future<void> Function()? alImprimir;
  final Future<void> Function()? alEnviarHoja;
  /// Un anticipo o préstamo abre su detalle: el pago y las cuotas (ADR-101).
  final VoidCallback? alVerDetalle;
  final String? textoDetalle;
  /// Los botones de la hoja: en un anticipo, los de su carta firmada (ADR-102).
  final String? textoImprimir;
  final String? textoEnviar;

  bool get pendiente => estado == 'Pendiente';
  bool get aprobada => estado == 'Aprobado' || estado == 'Confirmado' || estado == 'Registrado';
}

class _PermisosTabState extends ConsumerState<PermisosTab> {
  late int _pestana = widget.subpestana == 'equipo' ? 1 : 0;
  String _filtro = 'todas';

  _Solicitud _dePermiso(Permiso p) {
    final estado = switch (p.estado) {
      // Aprobado por el jefe ya vale (ADR-099); RR.HH. lo confirma, se firma la hoja y lo registra (ADR-100).
      'aprobado' => 'Registrado',
      'aprobado_jefe' => p.confirmado ? 'Confirmado' : 'Aprobado',
      'rechazado' => 'Rechazado',
      'cancelado' => 'Cancelado',
      _ => 'Pendiente',
    };
    final chip = switch (estado) {
      'Aprobado' || 'Confirmado' || 'Registrado' => TonoChip.grn,
      'Rechazado' => TonoChip.ora,
      'Cancelado' => TonoChip.gry,
      _ => TonoChip.yel,
    };
    final (icono, tono) = p.esVacacion
        ? (Icons.wb_sunny_outlined, TonoChip.grn)
        : p.tipo == 'licencia_medica' || p.pista == 'salud'
            ? (Icons.favorite_border_rounded, TonoChip.pnk)
            : (Icons.work_outline_rounded, TonoChip.blu);
    // Medio dia con su mitad o unas horas (ADR-096).
    final fechas = p.cuandoTexto;
    return _Solicitud(
      id: p.id,
      tipo: p.tipoTexto,
      icono: icono,
      tono: tono,
      fechas: fechas,
      sub: p.porHoras ? horasTexto((p.minutos ?? 0) / 60) : '${dias(p.dias)} ${p.dias == 1 ? 'día' : 'días'}',
      estado: estado,
      chip: chip,
      paso: p.paso,
      pasos: p.etapas,
      motivo: p.motivo,
      creado: p.creado,
      rechazo: p.rechazoMotivo,
      alCancelar: p.enTramite ? () => _cancelar('/permisos/${p.id}/cancelar', p.id) : null,
      hoja: !p.puedeEnviarHoja
          ? null
          : p.hojaEnviada == null
          ? 'RR.HH. confirmó tu solicitud. Imprime la hoja, fírmala, hazla firmar por los de tu flujo y envía una foto clara.'
          : 'Hoja firmada enviada. RR.HH. la registra; si la foto no se lee, puedes cambiarla.',
      hojaEnviada: p.hojaEnviada != null,
      alImprimir: p.puedeEnviarHoja ? () => _imprimirHoja(p) : null,
      alEnviarHoja: p.puedeEnviarHoja ? () => _enviarHoja(p) : null,
    );
  }

  /// La hoja para imprimir (ADR-100): la de la web, en el navegador, lista para imprimir o guardar en PDF.
  /// Si el navegador no tiene la sesión, pide entrar y vuelve a la hoja.
  Future<void> _imprimirHoja(Permiso p) async {
    final api = ref.read(apiProvider);
    final ok = await launchUrl(Uri.parse('${api.servidor}/permisos/${p.id}?imprimir=1'), mode: LaunchMode.externalApplication);
    if (!ok && mounted) mostrarToast(context, 'No se pudo abrir la hoja');
  }

  /// Envía la foto de la hoja firmada (ADR-100), de la cámara o de la galería, achicada para que pese poco.
  Future<void> _enviarHoja(Permiso p) async {
    final origen = await mostrarHoja<ImageSource>(
      context,
      titulo: 'Hoja firmada',
      desplazable: false,
      constructor: (ctx) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text('Saca una foto de la hoja entera, con buena luz y que se lean las firmas, o elígela de la galería.', style: TextStyle(fontSize: 13.5, color: AppColors.ink2)),
          const SizedBox(height: 14),
          Boton('Sacar una foto', primario: true, icono: const Icon(Icons.photo_camera_outlined), alTocar: () => Navigator.pop(ctx, ImageSource.camera)),
          const SizedBox(height: 8),
          Boton('Elegir de la galería', icono: const Icon(Icons.photo_library_outlined), alTocar: () => Navigator.pop(ctx, ImageSource.gallery)),
        ],
      ),
    );
    if (origen == null) return;
    try {
      final x = await ImagePicker().pickImage(source: origen, maxWidth: 1600, maxHeight: 1600, imageQuality: 80);
      if (x == null) return;
      final bytes = await x.readAsBytes();
      await ref.read(apiProvider).put('/permisos/${p.id}/hoja-firmada', {
        'mime': x.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg',
        'base64': base64Encode(bytes),
        'nombre': x.name,
      });
      ref.read(usoProvider).accion('solicitud.hoja_firmada', detalle: 'permiso');
      refrescarTodo(ref);
      if (mounted) mostrarToast(context, 'Hoja enviada: RR.HH. ya la puede registrar');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  _Solicitud _deAdelanto(Adelanto a) {
    final estado = a.rechazado
        ? 'Rechazado'
        : a.cancelado
            ? 'Cancelado'
            : a.aprobado
                ? 'Aprobado'
                : 'Pendiente';
    final chip = switch (estado) {
      'Aprobado' => TonoChip.grn,
      'Rechazado' => TonoChip.ora,
      'Cancelado' => TonoChip.gry,
      _ => TonoChip.yel,
    };
    // Un anticipo pasa por RR.HH. y lo paga Tesorería (ADR-101); "Listo" cuando se paga.
    final paso = a.paso;
    return _Solicitud(
      id: a.id,
      tipo: a.tipoTexto,
      icono: a.esPrestamo ? Icons.payments_outlined : Icons.account_balance_wallet_outlined,
      tono: a.esPrestamo ? TonoChip.ora : TonoChip.grn,
      fechas: a.esPrestamo ? '${bs(a.monto)} en ${a.cuotas} cuotas' : bs(a.monto),
      sub: a.esPrestamo ? '${bs(a.cuota)} por mes' : a.estadoTexto,
      estado: estado,
      chip: chip,
      paso: paso,
      pasos: const ['Enviada', 'RR.HH.', 'Pago', 'Listo'],
      motivo: a.motivo,
      creado: a.creado,
      rechazo: a.rechazoMotivo,
      alCancelar: a.puedeCancelar ? () => _cancelar('/adelantos/${a.id}/cancelar', a.id) : null,
      // La carta firmada (ADR-102): sin ella RR.HH. no lo aprueba.
      hoja: a.estado != 'solicitado'
          ? null
          : a.faltaCarta
          ? 'Falta tu carta firmada: descárgala, fírmala y súbela en PDF (o una foto). Sin ella RR.HH. no lo puede aprobar.'
          : 'Carta firmada enviada. RR.HH. lo revisa; si no se lee, puedes cambiarla.',
      hojaEnviada: !a.faltaCarta,
      alImprimir: a.estado == 'solicitado' ? () => descargarCarta(context, ref, a.id) : null,
      alEnviarHoja: a.estado == 'solicitado' ? () async => subirCarta(context, ref, a.id) : null,
      textoImprimir: 'Descargar la carta',
      textoEnviar: a.faltaCarta ? 'Subir la carta firmada' : 'Cambiar la carta',
      alVerDetalle: () => context.push('/registro/adelanto/${a.id}'),
      textoDetalle: a.estado == 'pagado' || a.estado == 'descontado' ? 'Ver el pago y las cuotas' : 'Ver el detalle',
    );
  }

  /// Un pedido de horas extra (ADR-070): lo aprueba RR.HH. y va a la boleta del mes.
  _Solicitud _deHoraExtra(HoraExtra h) {
    final estado = switch (h.estado) {
      'aprobada' => 'Aprobado',
      'rechazada' => 'Rechazado',
      'cancelada' => 'Cancelado',
      _ => 'Pendiente',
    };
    final chip = switch (estado) {
      'Aprobado' => TonoChip.grn,
      'Rechazado' => TonoChip.ora,
      'Cancelado' => TonoChip.gry,
      _ => TonoChip.yel,
    };
    final sub = h.recortada
        ? '${horasTexto(h.horasAprobadas!)} aprobadas de ${horasTexto(h.horasPedidas)}'
        : '${horasTexto(h.horas)} · ${h.tipoTexto.toLowerCase()}';
    return _Solicitud(
      id: h.id,
      tipo: 'Horas extra',
      icono: Icons.more_time_rounded,
      tono: TonoChip.pur,
      fechas: diaCortoMayus(h.fecha),
      sub: sub,
      estado: estado,
      chip: chip,
      paso: h.aprobada ? 4 : 1,
      pasos: const ['Enviada', 'RR.HH.', 'Listo'],
      motivo: h.nota != null && h.nota!.isNotEmpty ? '${h.motivo}\nRR.HH.: ${h.nota}' : h.motivo,
      creado: h.creado,
      rechazo: h.rechazoMotivo,
      alCancelar: h.puedeCancelar ? () => _cancelar('/horas-extra/${h.id}/cancelar', h.id) : null,
    );
  }

  Future<void> _cancelar(String ruta, int id) async {
    try {
      await ref.read(apiProvider).post(ruta);
      refrescarTodo(ref);
      if (mounted) mostrarToast(context, 'Solicitud Nº ${id.toString().padLeft(6, '0')} cancelada');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    final vac = ref.watch(vacacionesProvider).value;
    final bandeja = ref.watch(bandejaProvider).value;
    // Lo confirmado que espera la hoja firmada no es tarea de RR.HH. todavía (ADR-100): no suma, como en la web y el menú.
    final porAprobar = (bandeja?.permisos.where((p) => !(p.puedeEnviarHoja && p.hojaEnviada == null)).length ?? 0) + (bandeja?.adelantos.length ?? 0);
    // Quien coordina una sede ve "Por aprobar" cuando tiene visto buenos por dar, sin ser jefe (ADR-097).
    final esJefe = u != null && (u.esJefe || porAprobar > 0);
    // Quien solo daba visto buenos y ya no tiene ninguno vuelve a "Mis solicitudes":
    // sin el selector no habria como salir de un "Por aprobar" vacio.
    final pestana = esJefe ? _pestana : 0;
    return RefreshIndicator(
      color: AppColors.blue,
      onRefresh: () async {
        refrescarTodo(ref);
        await Future.wait([ref.read(misPermisosProvider.future), ref.read(mioDineroProvider.future), ref.read(misHorasExtraProvider.future)]).catchError((_) => <Object>[]);
      },
      child: ListView(
        padding: const EdgeInsets.only(bottom: 84 + 40),
        children: [
          // Saldo
          Container(
            margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: AppColors.grnBg, borderRadius: BorderRadius.circular(20)),
            child: Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 14,
              runSpacing: 12,
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(12)),
                  child: const Icon(Icons.wb_sunny_outlined, color: AppColors.grn, size: 22),
                ),
                ConstrainedBox(
                  constraints: const BoxConstraints(minWidth: 140),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      // Sin permiso para ver su saldo (ADR-106): lo gozado y quien informa el saldo.
                      Text(
                        vac != null && !vac.activosVisible ? 'Mis vacaciones' : 'Saldo de vacaciones',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.grnInk),
                      ),
                      Text(vac == null ? '— días' : '${dias(vac.activosVisible ? vac.saldo : vac.usados)} días', style: AppText.num(30, FontWeight.w900, height: 1.2)),
                      Text(
                        vac == null
                            ? 'cargando…'
                            : vac.activosVisible
                            ? '${dias(vac.diasActivos)} días activos · ${dias(vac.usados)} gozados'
                            : 'gozados · el saldo lo informa RR.HH.',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF3D6B40)),
                      ),
                      for (final n in vac?.notas ?? const <String>[])
                        Text(n, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF3D6B40))),
                    ],
                  ),
                ),
                Boton('Nueva solicitud', primario: true, icono: const Icon(Icons.add_box_outlined), alTocar: () => context.push('/registro/permisos/nueva')),
              ],
            ),
          ),
          if (esJefe)
            Segmentado(
              margin: const EdgeInsets.fromLTRB(16, 18, 16, 6),
              opciones: ['Mis solicitudes', 'Por aprobar${porAprobar > 0 ? ' · $porAprobar' : ''}'],
              indice: pestana,
              alElegir: (i) => setState(() => _pestana = i),
            )
          else
            const SizedBox(height: 14),
          if (pestana == 0) _misSolicitudes() else _porAprobar(bandeja),
        ],
      ),
    );
  }

  Widget _misSolicitudes() {
    final permisos = ref.watch(misPermisosProvider);
    final dinero = ref.watch(mioDineroProvider);
    final horas = ref.watch(misHorasExtraProvider);
    if (permisos.isLoading && dinero.isLoading) return const Column(children: [SizedBox(height: 14), Esqueleto(alto: 150), SizedBox(height: 14), Esqueleto(alto: 150)]);
    if (permisos.hasError && dinero.hasError) return ErrorConReintento(permisos.error!, alReintentar: () => refrescarTodo(ref));
    final todas = [
      ...(permisos.value ?? const <Permiso>[]).map(_dePermiso),
      ...(dinero.value?.adelantos ?? const <Adelanto>[]).map(_deAdelanto),
      ...(horas.value ?? const <HoraExtra>[]).map(_deHoraExtra),
    ]..sort((a, b) => b.creado.compareTo(a.creado));
    final lista = switch (_filtro) {
      'pend' => todas.where((s) => s.pendiente).toList(),
      'apr' => todas.where((s) => s.aprobada).toList(),
      _ => todas,
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final f in const [('todas', 'Todas'), ('pend', 'Pendientes'), ('apr', 'Aprobadas')])
                ChipElegible(f.$2, elegida: _filtro == f.$1, alTocar: () => setState(() => _filtro = f.$1)),
            ],
          ),
        ),
        if (lista.isEmpty)
          const Vacio('No hay solicitudes con este filtro.')
        else
          for (final s in lista) _TarjetaSolicitud(s: s),
      ],
    );
  }

  Widget _porAprobar(({List<Permiso> permisos, List<Adelanto> adelantos})? b) {
    if (b == null) return const Column(children: [SizedBox(height: 14), Esqueleto(alto: 120)]);
    final ap = Aprobaciones(ref);
    if (b.permisos.isEmpty && b.adelantos.isEmpty) return const Vacio('No tienes solicitudes por aprobar.');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final p in b.permisos)
          _TarjetaAprobar(
            nombre: p.empleadoNombre,
            foto: p.empleadoFoto,
            api: ref.watch(apiProvider),
            detalle: '${p.tipoTexto} · ${p.cuandoTexto}',
            chip: p.porHoras ? horasTexto((p.minutos ?? 0) / 60) : '${dias(p.dias)} d',
            motivo: p.motivo,
            alRechazar: () => ap.rechazarPermiso(context, p),
            alAprobar: () => ap.aprobarPermiso(context, p),
            textoAprobar: p.esperaVistoBueno ? 'Visto bueno' : 'Aprobar',
            alDetalle: () => verDetallePermiso(context, ref, p),
          ),
        for (final a in b.adelantos)
          _TarjetaAprobar(
            nombre: a.empleadoNombre,
            foto: a.empleadoFoto,
            api: ref.watch(apiProvider),
            detalle: '${a.tipoTexto} · ${a.esPrestamo ? '${bs(a.monto)} en ${a.cuotas} cuotas' : bs(a.monto)}',
            chip: a.faltaCarta ? 'Falta la carta' : (a.limite == 'pasa' ? 'Pasa el tope' : (a.limite == 'dentro' ? 'En el tope' : bs(a.monto))),
            chipTono: a.faltaCarta || a.limite == 'pasa' ? TonoChip.ora : TonoChip.yel,
            motivo: a.motivo,
            alRechazar: () => ap.rechazarAdelanto(context, a),
            // Sin la carta firmada no se aprueba (ADR-102): la sube quien lo pidió, o RR.HH. desde el detalle.
            alAprobar: a.faltaCarta ? null : () => ap.aprobarAdelanto(context, a),
            alDetalle: () async {
              await context.push('/registro/adelanto/${a.id}');
              return null;
            },
          ),
      ],
    );
  }
}

/// `.rq`: icono del tipo, tipo en negrita, fechas o monto, "Nº 000033 · 0,5 días", chip, motivo y pasos.
class _TarjetaSolicitud extends StatelessWidget {
  const _TarjetaSolicitud({required this.s});
  final _Solicitud s;

  @override
  Widget build(BuildContext context) {
    final (bg, ink) = StatusChip.colores(s.tono);
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 14, 16, 0),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.line)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12)),
                child: Icon(s.icono, size: 21, color: ink),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(s.tipo, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
                    Text(s.fechas, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink2)),
                    Text('Nº ${s.id.toString().padLeft(6, '0')} · ${s.sub}', style: AppText.num(12, FontWeight.w700, color: AppColors.mute)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              StatusChip(s.estado, tono: s.chip),
            ],
          ),
          const SizedBox(height: 10),
          Text(s.motivo.isEmpty ? 'Sin motivo.' : s.motivo, style: const TextStyle(fontSize: 13, color: AppColors.ink2)),
          if (s.rechazo != null) ...[
            const SizedBox(height: 6),
            Text('Motivo del rechazo: ${s.rechazo}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.oraInk)),
          ],
          const SizedBox(height: 10),
          Pasos(etiquetas: s.pasos, hechos: s.estado == 'Cancelado' ? -1 : (s.estado == 'Rechazado' ? -2 : s.paso)),
          if (s.alVerDetalle != null) ...[
            const SizedBox(height: 10),
            Align(alignment: Alignment.centerLeft, child: Enlace(s.textoDetalle ?? 'Ver el detalle', tam: 12.5, alTocar: s.alVerDetalle)),
          ],
          if (s.hoja != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: AppColors.grnBg, borderRadius: BorderRadius.circular(14)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(s.hoja!, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.grnInk)),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      if (s.alImprimir != null) Boton(s.textoImprimir ?? 'Imprimir la hoja', mini: true, icono: const Icon(Icons.print_outlined), alTocar: s.alImprimir),
                      if (s.alEnviarHoja != null)
                        Boton(s.textoEnviar ?? (s.hojaEnviada ? 'Cambiar la foto' : 'Enviar la hoja firmada'), mini: true, primario: !s.hojaEnviada, icono: const Icon(Icons.upload_file_outlined), alTocar: s.alEnviarHoja),
                    ],
                  ),
                ],
              ),
            ),
          ],
          if (s.alCancelar != null) ...[
            const SizedBox(height: 10),
            Align(alignment: Alignment.centerLeft, child: Boton('Cancelar', mini: true, alTocar: s.alCancelar)),
          ],
        ],
      ),
    );
  }
}

/// `.steps`: Enviada — Jefe — RR.HH. — Listo, con circulos verdes ✓ para los cumplidos y grises numerados para los que faltan.
class Pasos extends StatelessWidget {
  const Pasos({super.key, required this.etiquetas, required this.hechos});
  final List<String> etiquetas;

  /// Cuantos pasos estan hechos; -1 cancelada, -2 rechazada.
  final int hechos;

  @override
  Widget build(BuildContext context) {
    if (hechos == -1 || hechos == -2) {
      return Row(
        children: [
          Container(
            width: 18,
            height: 18,
            alignment: Alignment.center,
            decoration: const BoxDecoration(color: Color(0xFFB9BBC3), shape: BoxShape.circle),
            child: const Text('✕', style: TextStyle(fontSize: 10, color: Colors.white, fontWeight: FontWeight.w900)),
          ),
          const SizedBox(width: 6),
          Text(hechos == -1 ? 'Cancelada por el solicitante' : 'Rechazada', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
        ],
      );
    }
    final n = etiquetas.length;
    // Un paso de mas (los anticipos y horas extra cuentan "Listo" como uno) es todo hecho.
    // Los permisos tienen hasta seis pasos (ADR-100): 4 ya no puede ser "todo".
    final hechosReal = hechos > n ? n : hechos;
    return Wrap(
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 6,
      runSpacing: 4,
      children: [
        for (var i = 0; i < n; i++) ...[
          if (i > 0) Container(width: 14, height: 2, decoration: BoxDecoration(color: AppColors.line, borderRadius: BorderRadius.circular(1))),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 18,
                height: 18,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: i < hechosReal ? AppColors.grn : const Color(0xFFC9CCD6), shape: BoxShape.circle),
                child: i < hechosReal
                    ? const Icon(Icons.check_rounded, size: 11, color: Colors.white)
                    : Text('${i + 1}', style: const TextStyle(fontSize: 10, color: Colors.white, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 6),
              Text(etiquetas[i], style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
            ],
          ),
        ],
      ],
    );
  }
}

/// Por aprobar: avatar, nombre, tipo y fechas, chip con los dias, Rechazar y Aprobar.
/// Tocarla (o "Ver el detalle") abre la hoja con todo lo que pidio (ADR-085).
class _TarjetaAprobar extends StatefulWidget {
  const _TarjetaAprobar({required this.nombre, required this.detalle, required this.chip, required this.motivo, required this.alRechazar, required this.alAprobar, required this.api, this.foto, this.chipTono = TonoChip.yel, this.alDetalle, this.textoAprobar = 'Aprobar'});
  final String nombre;
  final String? foto;
  final Api api;
  final String detalle;
  final String chip;
  final TonoChip chipTono;
  final String motivo;
  final Future<bool> Function() alRechazar;
  /// null: todavía no se puede aprobar (un anticipo sin su carta firmada, ADR-102).
  final Future<bool> Function()? alAprobar;
  /// "Visto bueno" cuando a quien mira le toca darlo (ADR-097).
  final String textoAprobar;

  /// Abre el detalle; devuelve true si desde ahi se aprobo o rechazo (la tarjeta se va).
  final Future<bool?> Function()? alDetalle;
  @override
  State<_TarjetaAprobar> createState() => _TarjetaAprobarState();
}

class _TarjetaAprobarState extends State<_TarjetaAprobar> {
  bool _ocupado = false;
  bool _fuera = false;

  Future<void> _hacer(Future<bool> Function() f) async {
    setState(() => _ocupado = true);
    final ok = await f();
    if (!mounted) return;
    setState(() {
      _ocupado = false;
      _fuera = ok;
    });
  }

  Future<void> _verDetalle() async {
    final f = widget.alDetalle;
    if (f == null) return;
    final resuelto = await f();
    if (resuelto == true && mounted) setState(() => _fuera = true);
  }

  @override
  Widget build(BuildContext context) {
    if (_fuera) return const SizedBox.shrink();
    return GestureDetector(
      onTap: widget.alDetalle == null ? null : _verDetalle,
      behavior: HitTestBehavior.opaque,
      child: Container(
      margin: const EdgeInsets.fromLTRB(16, 14, 16, 0),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.line)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              InitialsAvatar(widget.nombre, tam: 40, fotoUrl: widget.foto, api: widget.api),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(widget.nombre, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900), maxLines: 1, overflow: TextOverflow.ellipsis),
                    Text(widget.detalle, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              StatusChip(widget.chip, tono: widget.chipTono),
            ],
          ),
          if (widget.motivo.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(widget.motivo, style: const TextStyle(fontSize: 13, color: AppColors.ink2), maxLines: 3, overflow: TextOverflow.ellipsis),
          ],
          if (widget.alDetalle != null) ...[
            const SizedBox(height: 6),
            Align(alignment: Alignment.centerLeft, child: Enlace('Ver el detalle', tam: 12.5, alTocar: _verDetalle)),
          ],
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: Boton('Rechazar', mini: true, alTocar: _ocupado ? null : () => _hacer(widget.alRechazar))),
              const SizedBox(width: 8),
              Expanded(child: Boton(widget.textoAprobar, mini: true, primario: true, cargando: _ocupado, alTocar: _ocupado || widget.alAprobar == null ? null : () => _hacer(widget.alAprobar!))),
            ],
          ),
        ],
      ),
      ),
    );
  }
}
