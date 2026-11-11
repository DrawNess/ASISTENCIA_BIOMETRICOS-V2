import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/documentos.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../shell/shell_page.dart';
import 'hoja_firmada.dart';

/// `GET /permisos/:id`: el permiso con su recorrido, lo que sigue y el hilo (ADR-109).
final miPermisoProvider = FutureProvider.autoDispose.family<Permiso, int>(
  (ref, id) async => Permiso.desde(await ref.watch(apiProvider).get<Json>('/permisos/$id')),
);

/// La página de una solicitud propia (ADR-109): lo que pediste, a quién le toca ahora
/// (con nombre y cargo), el recorrido con quién y cuándo, los documentos para descargar
/// y los mensajes con quienes la aprueban. Antes la tarjeta de la lista era todo: la gente
/// pedía y no sabía quién tenía que aprobar ni qué hacer después.
class MiPermisoPage extends ConsumerWidget {
  const MiPermisoPage({super.key, required this.id, this.enviada = false});
  final int id;

  /// Recién enviada desde Nueva solicitud: lo dice arriba.
  final bool enviada;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detalle = ref.watch(miPermisoProvider(id));
    return PaginaConBarra(
      titulo: 'Mi solicitud',
      indice: 4,
      child: detalle.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(miPermisoProvider(id))),
        data: (p) => RefreshIndicator(
          color: AppColors.blue,
          onRefresh: () async => ref.refresh(miPermisoProvider(id).future),
          child: _Detalle(p, enviada: enviada),
        ),
      ),
    );
  }
}

class _Detalle extends ConsumerStatefulWidget {
  const _Detalle(this.p, {required this.enviada});
  final Permiso p;
  final bool enviada;

  @override
  ConsumerState<_Detalle> createState() => _DetalleState();
}

class _DetalleState extends ConsumerState<_Detalle> {
  final _mensaje = TextEditingController();
  bool _enviando = false;

  @override
  void dispose() {
    _mensaje.dispose();
    super.dispose();
  }

  Permiso get p => widget.p;

  void _recargar() {
    ref.invalidate(miPermisoProvider(p.id));
    refrescarTodo(ref);
  }

  Future<void> _escribir() async {
    final cuerpo = _mensaje.text.trim();
    if (cuerpo.isEmpty) return;
    setState(() => _enviando = true);
    try {
      await ref.read(apiProvider).post('/permisos/${p.id}/mensajes', {'cuerpo': cuerpo});
      _mensaje.clear();
      _recargar();
      if (mounted) mostrarToast(context, 'Mensaje enviado');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  Future<void> _cancelar() async {
    try {
      await ref.read(apiProvider).post('/permisos/${p.id}/cancelar');
      _recargar();
      if (mounted) mostrarToast(context, 'Solicitud Nº ${p.id.toString().padLeft(6, '0')} cancelada');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  Future<void> _enviarHoja() async {
    if (await enviarHojaFirmada(context, ref, p.id)) _recargar();
  }

  @override
  Widget build(BuildContext context) {
    final cuanto = p.porHoras ? horasTexto((p.minutos ?? 0) / 60) : (p.medioDia ? 'Medio día' : '${dias(p.dias)} ${p.dias == 1 ? 'día hábil' : 'días hábiles'}');
    final s = p.siguiente;
    final (chipTono, _) = _tonoEstado(p.estadoCorto);
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 84 + 24),
      children: [
        if (widget.enviada) ...[
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: AppColors.grnBg, borderRadius: BorderRadius.circular(16)),
            child: Row(
              children: [
                const Icon(Icons.check_circle_rounded, color: AppColors.grn, size: 22),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Tu solicitud Nº ${p.id.toString().padLeft(6, '0')} se envió. Aquí ves en qué va; te avisamos cuando alguien responda.',
                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, height: 1.35, color: AppColors.grnInk),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
        ],
        // Qué pidió
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(child: Text('Solicitud Nº ${p.id.toString().padLeft(6, '0')}', style: AppText.secundario)),
                  StatusChip(p.estadoCorto, tono: chipTono),
                ],
              ),
              const SizedBox(height: 4),
              Text(p.tipoTexto, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w900)),
              const SizedBox(height: 2),
              Text('${p.cuandoTexto} · $cuanto', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.ink2)),
            ],
          ),
        ),
        // A quién le toca ahora (ADR-109)
        if (s != null) ...[
          const SizedBox(height: 12),
          _Ahora(
            s,
            botones: [
              if (s.clave == 'hoja') ...[
                Boton('Descargar la hoja', mini: true, icono: const Icon(Icons.download_outlined), alTocar: () => descargarDocumento(context, ref, 'hoja_permiso', p.id)),
                Boton('Enviar la hoja firmada', mini: true, primario: true, icono: const Icon(Icons.upload_file_outlined), alTocar: _enviarHoja),
              ],
              if (s.clave == 'registro' && p.puedeEnviarHoja)
                Boton('Cambiar la hoja', mini: true, icono: const Icon(Icons.upload_file_outlined), alTocar: _enviarHoja),
            ],
          ),
        ],
        // El recorrido
        if (p.recorrido.isNotEmpty) ...[
          const SizedBox(height: 20),
          Text('El recorrido', style: AppText.seccion),
          const SizedBox(height: 10),
          AppCard(
            child: Column(
              children: [
                for (var i = 0; i < p.recorrido.length; i++) _Escalon(p.recorrido[i], numero: i + 1, ultimo: i == p.recorrido.length - 1),
              ],
            ),
          ),
        ],
        // Lo que pidió
        const SizedBox(height: 20),
        Text('Lo que pediste', style: AppText.seccion),
        const SizedBox(height: 10),
        AppCard(
          child: Column(
            children: [
              _Dato('Tipo', p.tipoTexto),
              _Dato('Cuándo', p.cuandoTexto),
              _Dato(p.porHoras ? 'Tiempo' : 'Días', cuanto),
              if (p.creado.length >= 10) _Dato('Enviada', '${diaCorto(iso(DateTime.parse(p.creado).toLocal()))} · ${hora(p.creado)}'),
              _Dato('Motivo', p.motivo.isEmpty ? 'Sin motivo.' : p.motivo, ultimo: true),
            ],
          ),
        ),
        // Los documentos (ADR-109)
        if (p.estado != 'cancelado') ...[
          const SizedBox(height: 20),
          Text('Documentos', style: AppText.seccion),
          const SizedBox(height: 10),
          AppCard(
            child: Column(
              children: [
                _Documento(
                  titulo: 'Hoja de la solicitud (PDF)',
                  sub: p.estado == 'aprobado'
                      ? 'Con todo el trámite, para tu archivo.'
                      : p.puedeEnviarHoja
                      ? 'Imprímela y fírmala: es la que envías firmada.'
                      : p.estado == 'rechazado'
                      ? 'Constancia de lo que pediste y quién la rechazó.'
                      : 'Para verla o guardarla. Se firma cuando RR.HH. la confirme.',
                  alTocar: () => descargarDocumento(context, ref, 'hoja_permiso', p.id),
                  ultimo: p.hojaEnviada == null,
                ),
                if (p.hojaEnviada != null)
                  _Documento(
                    titulo: 'La hoja firmada que enviaste',
                    sub: 'Enviada el ${corta(p.hojaEnviada!)}.',
                    alTocar: () => descargarDocumento(context, ref, 'hoja_firmada', p.id),
                    ultimo: true,
                  ),
              ],
            ),
          ),
        ],
        // Los mensajes con quienes la aprueban
        const SizedBox(height: 20),
        Text('Mensajes', style: AppText.seccion),
        const SizedBox(height: 4),
        const Text('Lo leen quienes aprueban tu solicitud y RR.HH.', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.mute)),
        const SizedBox(height: 10),
        for (final m in p.mensajes)
          Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(12)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${m.de}${m.creado.length >= 10 ? ' · ${diaCorto(iso(DateTime.parse(m.creado).toLocal()))} · ${hora(m.creado)}' : ''}',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.ink2),
                ),
                const SizedBox(height: 2),
                Text(m.cuerpo, style: const TextStyle(fontSize: 13.5, height: 1.35, color: AppColors.ink)),
              ],
            ),
          ),
        Entrada(controlador: _mensaje, hint: 'Escribe tu mensaje', lineas: 3, mayuscula: TextCapitalization.sentences),
        const SizedBox(height: 8),
        Align(
          alignment: Alignment.centerRight,
          child: Boton('Enviar mensaje', mini: true, primario: true, cargando: _enviando, icono: const Icon(Icons.send_rounded), alTocar: _enviando ? null : _escribir),
        ),
        if (p.enTramite) ...[
          const SizedBox(height: 24),
          Boton('Cancelar la solicitud', alTocar: _cancelar),
        ],
      ],
    );
  }
}

(TonoChip, Color) _tonoEstado(String estado) => switch (estado) {
  'Aprobado' || 'Confirmado' || 'Registrado' => (TonoChip.grn, AppColors.grn),
  'Rechazado' => (TonoChip.ora, AppColors.oraInk),
  'Cancelado' => (TonoChip.gry, AppColors.mute),
  _ => (TonoChip.yel, AppColors.yelInk),
};

/// "Ahora": a quién le toca, o que le toca a quien la pidió, con sus botones.
class _Ahora extends StatelessWidget {
  const _Ahora(this.s, {this.botones = const []});
  final ({String clave, String texto, bool tuyo}) s;
  final List<Widget> botones;

  @override
  Widget build(BuildContext context) {
    final (fondo, tinta, icono) = s.tuyo
        ? (AppColors.oraSoft, AppColors.oraInk, Icons.edit_note_rounded)
        : s.clave == 'listo'
        ? (AppColors.grnBg, AppColors.grnInk, Icons.verified_outlined)
        : s.clave == 'rechazado' || s.clave == 'cancelado'
        ? (AppColors.gryBg, AppColors.gryInk, Icons.info_outline_rounded)
        : (AppColors.sky, AppColors.blueD, Icons.hourglass_top_rounded);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(16)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(icono, size: 20, color: tinta),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Ahora', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900, color: tinta)),
                    const SizedBox(height: 2),
                    Text(s.texto, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, height: 1.35, color: tinta)),
                  ],
                ),
              ),
            ],
          ),
          if (botones.isNotEmpty) ...[
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 8, children: botones),
          ],
        ],
      ),
    );
  }
}

/// Un escalón del recorrido: el círculo (hecho, ahora, falta o cortado), quién y cuándo.
class _Escalon extends StatelessWidget {
  const _Escalon(this.h, {required this.numero, required this.ultimo});
  final HitoPermiso h;
  final int numero;
  final bool ultimo;

  @override
  Widget build(BuildContext context) {
    final (color, centro) = switch (h.estado) {
      'hecho' => (AppColors.grn, const Icon(Icons.check_rounded, size: 13, color: Colors.white) as Widget),
      'actual' => (AppColors.blue, const Icon(Icons.more_horiz_rounded, size: 14, color: Colors.white) as Widget),
      'cortado' => (AppColors.red, const Icon(Icons.close_rounded, size: 13, color: Colors.white) as Widget),
      _ => (const Color(0xFFC9CCD6), Text('$numero', style: const TextStyle(fontSize: 11, color: Colors.white, fontWeight: FontWeight.w800)) as Widget),
    };
    final cuando = h.cuando != null && h.cuando!.length >= 10 ? '${diaCorto(iso(DateTime.parse(h.cuando!).toLocal()))} · ${hora(h.cuando!)}' : null;
    final quien = h.quien?.replaceAll(' · ', ' o ');
    final linea = h.estado == 'actual'
        ? (quien != null ? 'Le toca a $quien' : 'Ahora')
        : h.estado == 'pendiente'
        ? (quien != null ? 'Falta · $quien' : 'Falta')
        : quien;
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 24,
            child: Column(
              children: [
                Container(width: 22, height: 22, alignment: Alignment.center, decoration: BoxDecoration(color: color, shape: BoxShape.circle), child: centro),
                if (!ultimo) Expanded(child: Container(width: 2, margin: const EdgeInsets.symmetric(vertical: 3), color: AppColors.line)),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: ultimo ? 0 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(h.titulo, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: h.estado == 'pendiente' ? AppColors.mute : AppColors.ink)),
                  if (linea != null && linea.isNotEmpty)
                    Text(linea, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: h.estado == 'actual' ? AppColors.blue : AppColors.ink2)),
                  if (cuando != null) Text(cuando, style: AppText.secundarioChico),
                  if (h.detalle != null) Text(h.detalle!, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.mute)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Una fila de documento para descargar.
class _Documento extends StatelessWidget {
  const _Documento({required this.titulo, required this.sub, required this.alTocar, this.ultimo = false});
  final String titulo;
  final String sub;
  final VoidCallback alTocar;
  final bool ultimo;

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: alTocar,
    child: Container(
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(border: ultimo ? null : const Border(bottom: BorderSide(color: AppColors.line))),
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(color: AppColors.blueBg, borderRadius: BorderRadius.circular(11)),
            child: const Icon(Icons.picture_as_pdf_outlined, size: 20, color: AppColors.blue),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titulo, style: AppText.cuerpoNegro),
                Text(sub, style: AppText.secundarioChico),
              ],
            ),
          ),
          const Icon(Icons.download_outlined, color: AppColors.blue),
        ],
      ),
    ),
  );
}

/// Etiqueta a la izquierda y el valor a la derecha, con una línea abajo.
class _Dato extends StatelessWidget {
  const _Dato(this.etiqueta, this.valor, {this.ultimo = false});
  final String etiqueta;
  final String valor;
  final bool ultimo;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: 9),
    decoration: BoxDecoration(border: ultimo ? null : const Border(bottom: BorderSide(color: AppColors.line))),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(width: 92, child: Text(etiqueta, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.mute))),
        Expanded(child: Text(valor, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.ink))),
      ],
    ),
  );
}
