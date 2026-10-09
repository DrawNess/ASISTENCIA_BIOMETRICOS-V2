import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'comentarios_sheet.dart';
import 'feed.dart';

/// Las reacciones que acepta la API (anuncios.service.ts, EMOJIS). El corazón es la del doble toque.
const reaccionesPermitidas = ['❤️', '👍', '🎉', '👏', '😂', '😄', '🙌', '☕'];
const _corazon = '❤️';

/// Los colores de un anuncio sin foto (la tarjeta "Comunicado").
const _paletas = [
  (fondo: Gx.amarilloFondo, texto: Color(0xFF3D2E00), suave: Color(0xFF7A5600)),
  (fondo: Gx.azulSuave, texto: Color(0xFF0B2E6B), suave: Gx.primario),
  (fondo: Gx.exitoFondo, texto: Color(0xFF173F1A), suave: Gx.verde),
  (fondo: Gx.lilaFondo, texto: Color(0xFF2E1F66), suave: Gx.lila),
];

/// Un anuncio como una publicación de Instagram: autor, fotos en carrusel,
/// doble toque para el me gusta, acciones, texto, evento y comentarios.
class PostCard extends ConsumerStatefulWidget {
  const PostCard({super.key, required this.a, this.completo = false});
  final Anuncio a;

  /// En el detalle se ve todo el texto y no se abre el detalle al tocar.
  final bool completo;

  @override
  ConsumerState<PostCard> createState() => _PostCardState();
}

class _PostCardState extends ConsumerState<PostCard> with SingleTickerProviderStateMixin {
  int _foto = 0;
  bool _abierto = false;
  late final AnimationController _latido = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 750),
  );

  Anuncio get a => widget.a;

  @override
  void dispose() {
    _latido.dispose();
    super.dispose();
  }

  Future<void> _reaccionar(String emoji) async {
    try {
      await ref.read(feedProvider.notifier).reaccionar(a, emoji);
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    }
  }

  /// Doble toque: solo da el me gusta, nunca lo quita (como Instagram).
  void _dobleToque() {
    _latido.forward(from: 0);
    if (a.miReaccion == null) _reaccionar(_corazon);
  }

  /// El corazón: quita mi reacción si tengo una; si no, pone el corazón.
  void _corazonTocado() => _reaccionar(a.miReaccion ?? _corazon);

  Future<void> _elegirReaccion() async {
    final e = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
          child: Wrap(
            alignment: WrapAlignment.center,
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final r in reaccionesPermitidas)
                InkResponse(
                  onTap: () => Navigator.pop(ctx, r),
                  radius: 30,
                  child: Container(
                    width: 54,
                    height: 54,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: a.miReaccion == r ? Gx.azulSuave : Colors.transparent,
                    ),
                    child: Text(r, style: const TextStyle(fontSize: 30)),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
    if (e != null) _reaccionar(e);
  }

  Future<void> _verReacciones() async {
    await showModalBottomSheet(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) => _Reacciones(id: a.id),
    );
  }

  void _comentarios() => abrirComentarios(context, a);

  Future<void> _compartir() async {
    final texto = '${a.titulo}\n\n${a.cuerpo}\n\n${a.autor} · Gemmatex';
    await SharePlus.instance.share(ShareParams(text: texto, subject: a.titulo));
  }

  Future<void> _asistire() async {
    try {
      await ref.read(feedProvider.notifier).agendar(a);
      if (mounted) avisar(context, 'Listo: está en tu agenda.');
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _encabezado(),
        GestureDetector(
          onDoubleTap: _dobleToque,
          child: Stack(alignment: Alignment.center, children: [_media(), _corazonGrande()]),
        ),
        _acciones(),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 0, 14, 18),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: _texto()),
        ),
      ],
    );
  }

  Widget _encabezado() {
    final sub = [
      if (a.esEvento && a.eventoLugar != null) a.eventoLugar! else a.area ?? 'Toda la empresa',
      if (a.esEvento && a.eventoFecha != null) _fechaEvento(DateTime.parse(a.eventoFecha!).toLocal(), corto: true),
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
      child: Row(
        children: [
          Avatar(nombre: a.autor, foto: a.autorFoto, tam: 34),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(a.autor, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                Text(
                  sub,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, color: Gx.apagado),
                ),
              ],
            ),
          ),
          if (a.fijado)
            const Padding(
              padding: EdgeInsets.only(right: 4),
              child: Icon(Icons.push_pin_rounded, size: 18, color: Gx.primario),
            ),
          IconButton(
            tooltip: 'Más opciones',
            icon: const Icon(Icons.more_horiz_rounded),
            onPressed: () => showModalBottomSheet(
              context: context,
              showDragHandle: true,
              builder: (ctx) => SafeArea(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ListTile(
                      leading: const Icon(Icons.send_outlined),
                      title: const Text('Compartir'),
                      onTap: () {
                        Navigator.pop(ctx);
                        _compartir();
                      },
                    ),
                    ListTile(
                      leading: const Icon(Icons.favorite_border_rounded),
                      title: const Text('Ver quiénes reaccionaron'),
                      onTap: () {
                        Navigator.pop(ctx);
                        _verReacciones();
                      },
                    ),
                    if (a.esEvento && a.eventoFecha != null && !a.enMiAgenda)
                      ListTile(
                        leading: const Icon(Icons.event_available_outlined),
                        title: const Text('Agregar a mi agenda'),
                        onTap: () {
                          Navigator.pop(ctx);
                          _asistire();
                        },
                      ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _media() {
    return LayoutBuilder(
      builder: (context, c) {
        final lado = c.maxWidth;
        if (a.fotos.isEmpty) return _comunicado(lado);
        return SizedBox(
          width: lado,
          height: lado,
          child: Stack(
            children: [
              PageView.builder(
                itemCount: a.fotos.length,
                onPageChanged: (i) => setState(() => _foto = i),
                itemBuilder: (_, i) {
                  final e = a.encuadre(i);
                  return Transform.scale(
                    scale: e.zoom,
                    alignment: Alignment((e.x - 50) / 50, (e.y - 50) / 50),
                    child: FotoApi(
                      '/anuncios/fotos/${a.fotos[i]}?tam=vista',
                      ancho: lado,
                      alto: lado,
                      radio: 0,
                      alineacion: Alignment((e.x - 50) / 50, (e.y - 50) / 50),
                    ),
                  );
                },
              ),
              if (a.fotos.length > 1)
                Positioned(
                  top: 12,
                  right: 12,
                  child: Container(
                    height: 24,
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.92),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      '${_foto + 1}/${a.fotos.length}',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }

  /// Un anuncio sin foto: la tarjeta de color con el título grande.
  Widget _comunicado(double lado) {
    final p = _paletas[a.id % _paletas.length];
    return Container(
      width: lado,
      height: lado,
      color: p.fondo,
      padding: const EdgeInsets.fromLTRB(32, 32, 32, 30),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Container(
            height: 26,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(999)),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(a.esEvento ? Icons.event_rounded : Icons.campaign_outlined, size: 16, color: p.suave),
                const SizedBox(width: 6),
                Text(
                  a.esEvento ? 'Evento' : 'Comunicado',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: p.suave),
                ),
              ],
            ),
          ),
          Text(
            a.titulo,
            maxLines: 6,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: lado < 360 ? 26 : 30, height: 1.15, fontWeight: FontWeight.w900, color: p.texto),
          ),
          Text(
            a.esEvento && a.eventoFecha != null
                ? _fechaEvento(DateTime.parse(a.eventoFecha!).toLocal())
                : '${a.area ?? 'Toda la empresa'} · ${corta(iso(DateTime.parse(a.creado).toLocal()))}',
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: p.suave),
          ),
        ],
      ),
    );
  }

  Widget _corazonGrande() => IgnorePointer(
    child: AnimatedBuilder(
      animation: _latido,
      builder: (_, _) {
        final t = _latido.value;
        if (t == 0 || t == 1) return const SizedBox.shrink();
        final escala = t < 0.3 ? Curves.easeOutBack.transform(t / 0.3) * 1.1 : 1.0;
        final opacidad = t < 0.75 ? 1.0 : 1 - (t - 0.75) / 0.25;
        return Opacity(
          opacity: opacidad.clamp(0, 1),
          child: Transform.scale(
            scale: escala,
            child: const Icon(
              Icons.favorite_rounded,
              color: Colors.white,
              size: 110,
              shadows: [Shadow(blurRadius: 16, color: Colors.black26)],
            ),
          ),
        );
      },
    ),
  );

  Widget _acciones() {
    final mia = a.miReaccion;
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Row(
            children: [
              GestureDetector(
                onLongPress: _elegirReaccion,
                child: IconButton(
                  tooltip: 'Me gusta (mantén apretado para otras reacciones)',
                  onPressed: _corazonTocado,
                  icon: mia == null
                      ? const Icon(Icons.favorite_border_rounded, size: 27)
                      : mia == _corazon
                      ? const Icon(Icons.favorite_rounded, size: 27, color: Gx.corazon)
                      : Text(mia, style: const TextStyle(fontSize: 23)),
                ),
              ),
              IconButton(
                tooltip: 'Comentar',
                onPressed: _comentarios,
                icon: const Icon(Icons.mode_comment_outlined, size: 25),
              ),
              IconButton(tooltip: 'Compartir', onPressed: _compartir, icon: const Icon(Icons.send_outlined, size: 25)),
              const Spacer(),
              if (a.esEvento && a.eventoFecha != null)
                IconButton(
                  tooltip: a.enMiAgenda ? 'Está en tu agenda' : 'Agregar a mi agenda',
                  onPressed: a.enMiAgenda ? null : _asistire,
                  icon: Icon(
                    a.enMiAgenda ? Icons.event_available_rounded : Icons.calendar_today_outlined,
                    size: 24,
                    color: a.enMiAgenda ? Gx.primario : null,
                  ),
                ),
            ],
          ),
          if (a.fotos.length > 1)
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (var i = 0; i < a.fotos.length; i++)
                  Container(
                    width: 6,
                    height: 6,
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: i == _foto ? Gx.primario : const Color(0xFFC9D3E6),
                    ),
                  ),
              ],
            ),
        ],
      ),
    );
  }

  List<Widget> _texto() {
    const negrita = TextStyle(fontWeight: FontWeight.w800);
    final largo = a.cuerpo.length > 160 && !_abierto && !widget.completo;
    final cuerpo = largo ? '${a.cuerpo.substring(0, 140).trimRight()}…' : a.cuerpo;
    final otras = a.reacciones.where((r) => r.emoji != _corazon && r.total > 0).map((r) => r.emoji).take(3).join();
    return [
      if (a.meGusta > 0)
        GestureDetector(
          onTap: _verReacciones,
          child: Text(
            '${a.meGusta} me gusta${otras.isNotEmpty ? '  $otras' : ''}',
            style: negrita.copyWith(fontSize: 14),
          ),
        ),
      const SizedBox(height: 4),
      GestureDetector(
        onTap: largo ? () => setState(() => _abierto = true) : null,
        child: Text.rich(
          TextSpan(
            style: const TextStyle(fontSize: 14, height: 1.45, color: Gx.tinta),
            children: [
              TextSpan(text: '${a.autor} ', style: negrita),
              // Sin foto, el título ya está grande en la tarjeta de color.
              if (a.fotos.isNotEmpty)
                TextSpan(
                  text: '${a.titulo}${a.titulo.endsWith('.') ? '' : '.'} ',
                  style: negrita.copyWith(color: Gx.primario),
                ),
              TextSpan(text: cuerpo),
              if (largo)
                const TextSpan(
                  text: ' más',
                  style: TextStyle(color: Gx.apagado),
                ),
            ],
          ),
        ),
      ),
      if (a.esEvento && a.eventoFecha != null) _evento(),
      if (a.comentarios > 1 || (a.comentarios == 1 && a.primerComentario == null))
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: GestureDetector(
            onTap: _comentarios,
            child: Text(
              'Ver los ${a.comentarios} comentarios',
              style: const TextStyle(color: Gx.apagado, fontSize: 14),
            ),
          ),
        ),
      if (a.primerComentario != null)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: GestureDetector(
            onTap: _comentarios,
            child: Text.rich(
              TextSpan(
                style: const TextStyle(fontSize: 14, height: 1.4, color: Gx.tinta),
                children: [
                  TextSpan(text: '${a.primerComentario!.de} ', style: negrita),
                  TextSpan(text: a.primerComentario!.cuerpo),
                ],
              ),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ),
      if (a.comentarios == 0)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: GestureDetector(
            onTap: _comentarios,
            child: const Text('Agrega un comentario…', style: TextStyle(color: Gx.apagado, fontSize: 14)),
          ),
        ),
      Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Text(
          a.creado.isEmpty ? '' : haceLargo(a.creado),
          style: const TextStyle(color: Gx.apagado, fontSize: 11.5),
        ),
      ),
    ];
  }

  Widget _evento() {
    final d = DateTime.parse(a.eventoFecha!).toLocal();
    return Container(
      margin: const EdgeInsets.only(top: 8, bottom: 2),
      padding: const EdgeInsets.fromLTRB(10, 8, 8, 8),
      decoration: BoxDecoration(color: const Color(0xFFF3F6FB), borderRadius: BorderRadius.circular(12)),
      child: Row(
        children: [
          Container(
            width: 40,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: Gx.borde),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                Container(
                  width: double.infinity,
                  color: Gx.primario,
                  alignment: Alignment.center,
                  child: Text(
                    mesCorto(d),
                    style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.w800),
                  ),
                ),
                Text('${d.day}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(_fechaEvento(d), style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
                if (a.eventoLugar != null)
                  Text(a.eventoLugar!, style: const TextStyle(fontSize: 12.5, color: Gx.apagado)),
              ],
            ),
          ),
          SizedBox(
            height: 32,
            child: a.enMiAgenda
                ? const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 8),
                    child: Center(
                      child: Text(
                        'En tu agenda',
                        style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: Gx.primario),
                      ),
                    ),
                  )
                : BotonGris('Asistiré', azul: true, alto: 32, alTocar: _asistire),
          ),
        ],
      ),
    );
  }

  String _fechaEvento(DateTime d, {bool corto = false}) {
    final dia = cuandoDia(d, DateTime.now());
    final conHora = d.hour != 0 || d.minute != 0;
    final hora = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    if (corto) {
      return conHora
          ? '${dia == 'Hoy' || dia == 'Mañana' ? dia : '${d.day} ${mesCorto(d).toLowerCase()}'}, $hora'
          : dia;
    }
    return conHora ? '$dia · $hora' : dia;
  }
}

final _quienesProvider = FutureProvider.autoDispose.family<List<({String emoji, List<String> nombres})>, int>((
  ref,
  id,
) async {
  final r = await ref.watch(apiProvider).get<Json>('/anuncios/$id');
  return lista(r['quienReacciono'])
      .map((x) => (emoji: texto(x['emoji']) ?? '', nombres: textos(x['nombres'])))
      .toList();
});

class _Reacciones extends ConsumerWidget {
  const _Reacciones({required this.id});
  final int id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(_quienesProvider(id));
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.6),
        child: r.when(
          loading: () => const Cargando(),
          error: (e, _) => Padding(padding: const EdgeInsets.all(24), child: Text(describirError(e))),
          data: (xs) => xs.isEmpty
              ? const Vacio('Todavía nadie reaccionó.', icono: Icons.favorite_border_rounded)
              : ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  children: [
                    const Text('Reacciones', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900)),
                    const SizedBox(height: 8),
                    for (final x in xs)
                      for (final n in x.nombres)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: Avatar(nombre: n, tam: 36),
                          title: Text(n, style: const TextStyle(fontWeight: FontWeight.w700)),
                          trailing: Text(x.emoji, style: const TextStyle(fontSize: 22)),
                        ),
                  ],
                ),
        ),
      ),
    );
  }
}
