import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import 'anuncios_repo.dart';
import 'encuesta_bloque.dart';
import 'texto_fondo.dart';

/// Las reacciones que acepta la API (anuncios.service.ts, EMOJIS).
const emojisReaccion = ['👍', '❤️', '🎉', '👏', '😂', '😄', '🙌', '☕'];

/// Las cinco de la barra que sale al mantener el corazon (brief 7.3).
const emojisRapidos = ['👍', '❤️', '🎉', '👏', '😂'];

/// La tarjeta del tablon de Inicio (`.an`, formato de la web): titulo azul con
/// chinche, autor y hace cuanto, chips de fecha y lugar, texto, foto con "+N",
/// reacciones, comentarios y vistas, "Ver detalle", ultimo comentario y campo
/// para comentar.
class TablonCard extends ConsumerStatefulWidget {
  const TablonCard({super.key, required this.anuncio});
  final Anuncio anuncio;

  @override
  ConsumerState<TablonCard> createState() => _TablonCardState();
}

class _TablonCardState extends ConsumerState<TablonCard> {
  final _comentario = TextEditingController();
  bool _enviando = false;

  Anuncio get a => widget.anuncio;

  Future<void> _reaccionar(String emoji) async {
    try {
      await ref.read(feedProvider.notifier).reaccionar(a, emoji);
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  Future<void> _elegirReaccion() async {
    final e = await mostrarHoja<String>(
      context,
      titulo: 'Elige una reacción',
      constructor: (ctx) => Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final e in emojisReaccion)
            InkWell(
              onTap: () => Navigator.of(ctx).pop(e),
              borderRadius: BorderRadius.circular(12),
              child: Container(
                width: 52,
                height: 52,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: a.miReaccion == e ? AppColors.blueBg : AppColors.soft, borderRadius: BorderRadius.circular(12)),
                child: Text(e, style: const TextStyle(fontSize: 26)),
              ),
            ),
        ],
      ),
    );
    if (e != null) await _reaccionar(e);
  }

  Future<void> _comentar() async {
    final t = _comentario.text.trim();
    if (t.isEmpty) return;
    setState(() => _enviando = true);
    try {
      await ref.read(feedProvider.notifier).comentar(a, t);
      _comentario.clear();
      if (mounted) mostrarToast(context, 'Comentario publicado');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  /// "23 oct · 11:30"; entre dos fechas, "23 – 25 oct · 11:30"; sin hora si es de todo el dia.
  String _fechaEvento() {
    final d = DateTime.parse(a.eventoFecha!).toLocal();
    final h = a.eventoHasta == null ? d : DateTime.parse(a.eventoHasta!).toLocal();
    final dias = iso(h) != iso(d) ? rangoCorto(iso(d), iso(h)) : diaMes(iso(d));
    return d.hour != 0 || d.minute != 0 ? '$dias · ${hora(a.eventoFecha!)}' : dias;
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.watch(apiProvider);
    final chips = <(IconData, String)>[
      if (a.eventoFecha != null) (Icons.calendar_today_outlined, _fechaEvento()),
      if (a.eventoLugar != null) (Icons.place_outlined, a.eventoLugar!),
      if (a.area != null) (Icons.groups_outlined, a.area!),
    ];
    final primero = a.primerComentario;
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Titulo con chinche
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 3),
                      child: Icon(Icons.push_pin_outlined, size: 15, color: AppColors.blue),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        a.titulo,
                        style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: AppColors.blue, height: 1.3),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                // Autor y hace cuanto
                Row(
                  children: [
                    InitialsAvatar(a.autor, tam: 26, fotoUrl: a.autorFoto, api: api),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        a.autor,
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    Text(' · ${hace(a.creado)}', style: const TextStyle(fontSize: 12.5, color: AppColors.mute)),
                  ],
                ),
                if (chips.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final c in chips)
                        Container(
                          height: 26,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(color: AppColors.line),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(c.$1, size: 12, color: AppColors.ink),
                              const SizedBox(width: 5),
                              Text(c.$2, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                            ],
                          ),
                        ),
                    ],
                  ),
                ],
                const SizedBox(height: 10),
                if (a.fondo != null)
                  // "Texto con fondo" (ADR-078): el mensaje sobre el color llena el marco de las fotos
                  ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: AspectRatio(
                      aspectRatio: 508 / 290,
                      child: TextoFondo(texto: a.cuerpoSinVideo.isEmpty ? a.cuerpo : a.cuerpoSinVideo, fondo: a.fondo!, colorTexto: a.colorTexto, compacto: true),
                    ),
                  )
                else if (a.fotos.isEmpty && a.videoId == null && !a.esEncuesta && (a.cuerpoSinVideo.isEmpty ? a.cuerpo : a.cuerpoSinVideo).trim().isNotEmpty)
                  // Solo texto: el mismo marco con el fondo suave de la marca, como en la web (2026-10-20)
                  MarcoTexto(texto: a.cuerpoSinVideo.isEmpty ? a.cuerpo : a.cuerpoSinVideo)
                else if ((a.cuerpoSinVideo.isEmpty ? a.cuerpo : a.cuerpoSinVideo).trim().isNotEmpty)
                  Text(a.cuerpoSinVideo.isEmpty ? a.cuerpo : a.cuerpoSinVideo, style: const TextStyle(fontSize: 14, height: 1.55), maxLines: 6, overflow: TextOverflow.ellipsis),
                // Encuesta (ADR-075): se vota desde el tablon, con la misma pieza del muro.
                if (a.esEncuesta) ...[const SizedBox(height: 10), EncuestaBloque(anuncio: a, compacto: true)],
                // Lectura obligatoria: el tablon solo lo señala; se confirma en Anuncios.
                if (a.lecturaObligatoria) ...[
                  const SizedBox(height: 8),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: StatusChip(
                      a.lectura?.yoLei == true ? 'Lectura confirmada' : 'Lectura obligatoria',
                      tono: a.lectura?.yoLei == true ? TonoChip.grn : TonoChip.blu,
                      icono: const Icon(Icons.push_pin_outlined),
                    ),
                  ),
                ],
                if (a.fotos.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  // Tocar la foto la abre entera, con zoom (2026-10-20)
                  GestureDetector(
                    onTap: () => abrirFotos(context, api: api, rutas: a.fotos.map(a.rutaFotoOriginal).toList()),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(14),
                      child: AspectRatio(
                        aspectRatio: 508 / 290,
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            FotoRed(api: api, ruta: a.rutaFoto(a.fotos.first)),
                            if (a.fotos.length > 1) Positioned(right: 8, bottom: 8, child: StatusChip('+${a.fotos.length - 1}', alto: 22, tam: 11)),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 10),
                // Reacciones
                Wrap(
                  spacing: 5,
                  runSpacing: 5,
                  children: [
                    _Rx(
                      alTocar: _elegirReaccion,
                      compacto: true,
                      child: const Icon(Icons.add_reaction_outlined, size: 15, color: AppColors.mute),
                    ),
                    for (final r in a.reacciones)
                      _Rx(
                        activa: a.miReaccion == r.emoji,
                        alTocar: () => _reaccionar(r.emoji),
                        child: Text('${r.emoji} ${r.total}', style: AppText.num(12.5, FontWeight.w800, color: a.miReaccion == r.emoji ? AppColors.blue : AppColors.ink)),
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.only(top: 10),
                  decoration: const BoxDecoration(
                    border: Border(top: BorderSide(color: Color(0xFFF0EEE9))),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.chat_bubble_outline_rounded, size: 14, color: AppColors.mute),
                      const SizedBox(width: 4),
                      Text('${a.comentarios}', style: AppText.num(12, FontWeight.w400, color: AppColors.mute)),
                      const SizedBox(width: 12),
                      const Icon(Icons.remove_red_eye_outlined, size: 14, color: AppColors.mute),
                      const SizedBox(width: 4),
                      Text('${a.vistos}', style: AppText.num(12, FontWeight.w400, color: AppColors.mute)),
                      const Spacer(),
                      Enlace('Ver detalle', alTocar: () => context.go('/anuncios?id=${a.id}')),
                    ],
                  ),
                ),
              ],
            ),
          ),
          // Comentarios
          Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
            decoration: const BoxDecoration(
              color: Color(0xFFF7F8FB),
              border: Border(top: BorderSide(color: Color(0xFFEEF0F4))),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (primero != null) ...[
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      InitialsAvatar(primero.de, tam: 30, fotoUrl: primero.foto, api: api),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                              decoration: BoxDecoration(
                                color: AppColors.surface,
                                border: Border.all(color: AppColors.line),
                                borderRadius: const BorderRadius.only(topLeft: Radius.circular(4), topRight: Radius.circular(14), bottomLeft: Radius.circular(14), bottomRight: Radius.circular(14)),
                              ),
                              child: Text.rich(
                                TextSpan(
                                  children: [
                                    TextSpan(
                                      text: '${primero.de}\n',
                                      style: const TextStyle(fontWeight: FontWeight.w800),
                                    ),
                                    TextSpan(text: primero.cuerpo),
                                  ],
                                ),
                                style: const TextStyle(fontSize: 13, height: 1.45),
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.only(left: 4, top: 4),
                              child: Text(hace(primero.creado), style: AppText.pie),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                ],
                Container(
                  height: 38,
                  padding: const EdgeInsets.only(left: 14, right: 4),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    border: Border.all(color: AppColors.line),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _comentario,
                          style: const TextStyle(fontSize: 13, fontFamily: AppText.familia),
                          decoration: InputDecoration(
                            isDense: true,
                            filled: false,
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            contentPadding: EdgeInsets.zero,
                            hintText: a.comentarios > 0 ? 'Escribe un comentario…' : 'Sé el primero en comentar…',
                          ),
                          textInputAction: TextInputAction.send,
                          onSubmitted: (_) => _comentar(),
                        ),
                      ),
                      Semantics(
                        button: true,
                        label: 'Enviar comentario',
                        child: InkWell(
                          onTap: _enviando ? null : _comentar,
                          customBorder: const CircleBorder(),
                          child: Container(
                            width: 30,
                            height: 30,
                            decoration: const BoxDecoration(color: AppColors.blue, shape: BoxShape.circle),
                            child: const Icon(Icons.arrow_forward_ios_rounded, size: 13, color: Colors.white),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Rx extends StatelessWidget {
  const _Rx({required this.child, this.alTocar, this.activa = false, this.compacto = false});
  final Widget child;
  final VoidCallback? alTocar;
  final bool activa;
  final bool compacto;
  @override
  Widget build(BuildContext context) => Material(
    color: activa ? AppColors.blueBg : AppColors.surface,
    borderRadius: BorderRadius.circular(9),
    child: InkWell(
      onTap: alTocar,
      borderRadius: BorderRadius.circular(9),
      child: Container(
        height: 30,
        padding: EdgeInsets.symmetric(horizontal: compacto ? 8 : 10),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(9),
          border: Border.all(color: activa ? const Color(0xFFBFD4FB) : AppColors.line),
        ),
        alignment: Alignment.center,
        child: child,
      ),
    ),
  );
}
