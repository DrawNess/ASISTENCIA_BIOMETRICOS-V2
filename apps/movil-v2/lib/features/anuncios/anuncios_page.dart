import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';
import '../../core/preferencias.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../historias/story_viewer.dart';
import 'anuncios_repo.dart';
import 'tablon_card.dart';

/// Anuncios (seccion 7.3), estilo red social: circulos de historias por area
/// (con "+" Publicar si puedo), filtros Para ti · Comunicados · Eventos, y las
/// publicaciones con foto o tarjeta de color, me gusta (tambien con doble
/// toque), comentar, compartir y "Asistire".
class AnunciosPage extends ConsumerStatefulWidget {
  const AnunciosPage({super.key, this.abrirId});
  final String? abrirId;
  @override
  ConsumerState<AnunciosPage> createState() => _AnunciosPageState();
}

class _AnunciosPageState extends ConsumerState<AnunciosPage> {
  String _filtro = 'todos';
  final _claves = <int, GlobalKey>{};

  static const _filtros = [('todos', 'Para ti'), ('fijados', 'Comunicados'), ('eventos', 'Eventos'), ('mios', 'Míos')];

  @override
  void initState() {
    super.initState();
    _atenderAbrir();
  }

  @override
  void didUpdateWidget(covariant AnunciosPage old) {
    super.didUpdateWidget(old);
    if (widget.abrirId != old.abrirId) _atenderAbrir();
  }

  void _atenderAbrir() {
    final id = widget.abrirId;
    if (id == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted) return;
      if (id == 'nuevo') {
        mostrarPublicar(context, ref);
        return;
      }
      // Lo busca en el feed cargado y hace scroll; si no esta, lo pide.
      await Future<void>.delayed(const Duration(milliseconds: 300));
      final k = _claves[int.tryParse(id)];
      if (k?.currentContext != null) {
        Scrollable.ensureVisible(k!.currentContext!, duration: const Duration(milliseconds: 350), curve: AppCurves.ease);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final anuncios = ref.watch(anunciosDeProvider(_filtro));
    final areas = ref.watch(areasAnunciosProvider).value ?? const [];
    final destinos = ref.watch(destinosProvider).value;
    final puedePublicar = destinos != null && (destinos.empresa || destinos.areas.isNotEmpty);
    final vistas = ref.watch(historiasVistasProvider);
    final todos = ref.watch(feedProvider)['todos'] ?? const <Anuncio>[];
    return RefreshIndicator(
      color: AppColors.blue,
      onRefresh: () async {
        ref.invalidate(feedProvider);
        ref.invalidate(areasAnunciosProvider);
        await ref.read(feedProvider.notifier).cargar(_filtro).catchError((_) => <Anuncio>[]);
      },
      child: ListView(
        padding: const EdgeInsets.only(bottom: 84 + 24),
        children: [
          // Historias por area
          FilaDeslizable(
            gap: 6,
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 14),
            children: [
              if (puedePublicar)
                CirculoHistoria(
                  etiqueta: 'Publicar',
                  visto: true,
                  punteado: true,
                  alTocar: () => mostrarPublicar(context, ref),
                  child: Container(color: AppColors.soft, child: const Icon(Icons.add_rounded, size: 26, color: AppColors.blue)),
                ),
              for (final a in areas)
                () {
                  final (bg, ink) = AppColors.pastelDe(a.nombre);
                  final deArea = todos.where((x) => x.area == a.nombre).toList();
                  final firma = deArea.map((x) => x.id).join(',');
                  final visto = deArea.isNotEmpty && vistas['area:${a.nombre}'] == firma;
                  return CirculoHistoria(
                    etiqueta: a.nombre,
                    visto: visto,
                    alTocar: () async {
                      var lista = deArea;
                      if (lista.isEmpty) {
                        lista = await ref.read(feedProvider.notifier).cargar('todos', area: a.id, limite: 10).catchError((_) => <Anuncio>[]);
                      }
                      if (!context.mounted) return;
                      if (lista.isEmpty) {
                        mostrarToast(context, 'Sin anuncios de ${a.nombre}');
                        return;
                      }
                      mostrarHistoriaArea(context, ref, a.nombre, lista.take(5).toList(), alVerMuro: () {
                        final k = _claves[lista.first.id];
                        if (k?.currentContext != null) Scrollable.ensureVisible(k!.currentContext!, duration: const Duration(milliseconds: 350));
                      });
                    },
                    child: Container(
                      color: bg,
                      alignment: Alignment.center,
                      child: Text(iniciales(a.nombre), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: ink)),
                    ),
                  );
                }(),
            ],
          ),
          // Filtros
          Container(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: AppColors.line))),
            child: Row(
              children: [
                for (final f in _filtros) ...[
                  FiltroPildora(f.$2, elegido: _filtro == f.$1, alTocar: () => setState(() => _filtro = f.$1)),
                  const SizedBox(width: 6),
                ],
              ],
            ),
          ),
          anuncios.when(
            loading: () => const Column(children: [SizedBox(height: 12), Esqueleto(alto: 420, margin: EdgeInsets.zero, radio: 0)]),
            error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(anunciosDeProvider(_filtro))),
            data: (lista) => Column(
              children: [
                if (lista.isEmpty) const Vacio('No hay anuncios con este filtro.'),
                for (final a in lista) PostCard(key: _claves.putIfAbsent(a.id, GlobalKey.new), anuncio: a),
                const Vacio('Estás al día. Ya viste todos los anuncios de esta semana.', margin: EdgeInsets.all(16)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Una publicacion estilo red social (`.post`).
class PostCard extends ConsumerStatefulWidget {
  const PostCard({super.key, required this.anuncio});
  final Anuncio anuncio;
  @override
  ConsumerState<PostCard> createState() => _PostCardState();
}

class _PostCardState extends ConsumerState<PostCard> with SingleTickerProviderStateMixin {
  late final AnimationController _corazon = AnimationController(vsync: this, duration: const Duration(milliseconds: 700));
  int _foto = 0;

  Anuncio get a => ref.watch(feedProvider).values.expand((l) => l).where((x) => x.id == widget.anuncio.id).firstOrNull ?? widget.anuncio;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => ref.read(feedProvider.notifier).vistos([widget.anuncio.id]));
  }

  @override
  void dispose() {
    _corazon.dispose();
    super.dispose();
  }

  bool get _meGusta => a.miReaccion != null;

  Future<void> _gustar({bool soloPoner = false}) async {
    if (soloPoner && _meGusta) return;
    try {
      await ref.read(feedProvider.notifier).reaccionar(a, a.miReaccion ?? '❤️');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  void _dobleToque() {
    _corazon.forward(from: 0);
    _gustar(soloPoner: true);
  }

  Future<void> _agendar() async {
    try {
      await ref.read(feedProvider.notifier).agendar(a);
      if (mounted) mostrarToast(context, 'Te anotamos para ${a.titulo}');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.watch(apiProvider);
    final x = a;
    final (bg, ink) = AppColors.pastelDe(x.area ?? 'Gemmatex');
    final sub = [
      if (x.eventoLugar != null) x.eventoLugar!,
      if (x.eventoFecha != null) '${diaMes(iso(DateTime.parse(x.eventoFecha!).toLocal()))}, ${hora(x.eventoFecha!)}',
      if (x.eventoLugar == null && x.eventoFecha == null) x.areaTexto,
    ].join(' · ');
    return Container(
      decoration: const BoxDecoration(color: AppColors.surface, border: Border(bottom: BorderSide(color: AppColors.line))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Cabecera
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
            child: Row(
              children: [
                InitialsAvatar(x.autor, tam: 34, fotoUrl: x.autorFoto, api: api),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(x.autor, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800), maxLines: 1, overflow: TextOverflow.ellipsis),
                      Text(sub, style: const TextStyle(fontSize: 12, color: AppColors.mute), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ],
                  ),
                ),
                BotonIcono(Icons.more_horiz_rounded, etiqueta: 'Más opciones', tam: 22, alTocar: () => _opciones(context)),
              ],
            ),
          ),
          // Medio
          GestureDetector(
            onDoubleTap: _dobleToque,
            child: Stack(
              alignment: Alignment.center,
              children: [
                AspectRatio(
                  aspectRatio: 1,
                  child: x.fotos.isNotEmpty
                      ? Stack(
                          fit: StackFit.expand,
                          children: [
                            PageView.builder(
                              itemCount: x.fotos.length,
                              onPageChanged: (i) => setState(() => _foto = i),
                              itemBuilder: (_, i) => FotoRed(api: api, ruta: '/anuncios/fotos/${x.fotos[i]}?tam=vista'),
                            ),
                            if (x.fotos.length > 1)
                              Positioned(
                                top: 12,
                                right: 12,
                                child: Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .92), borderRadius: BorderRadius.circular(999)),
                                  child: Text('${_foto + 1}/${x.fotos.length}', style: AppText.num(12, FontWeight.w800)),
                                ),
                              ),
                          ],
                        )
                      : Container(
                          padding: const EdgeInsets.fromLTRB(30, 32, 30, 32),
                          color: bg,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Container(
                                height: 24,
                                padding: const EdgeInsets.symmetric(horizontal: 10),
                                alignment: Alignment.center,
                                decoration: BoxDecoration(color: Colors.white.withValues(alpha: .85), borderRadius: BorderRadius.circular(999)),
                                child: Text(x.fijado ? 'Comunicado' : (x.esEvento ? 'Evento' : x.areaTexto), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: ink)),
                              ),
                              LayoutBuilder(
                                builder: (_, c) => Text(
                                  x.titulo,
                                  maxLines: 5,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(fontSize: (c.maxWidth * .074).clamp(24, 34), fontWeight: FontWeight.w900, height: 1.15, color: ink),
                                ),
                              ),
                              Text(
                                x.eventoFecha != null ? '${largaMayus(iso(DateTime.parse(x.eventoFecha!).toLocal()))}${x.eventoLugar != null ? ' · ${x.eventoLugar}' : ''}' : x.areaTexto,
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: ink.withValues(alpha: .8)),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                ),
                // El corazon del doble toque
                IgnorePointer(
                  child: AnimatedBuilder(
                    animation: _corazon,
                    builder: (_, _) {
                      final t = _corazon.value;
                      if (t == 0 || t == 1) return const SizedBox.shrink();
                      final s = t < .3 ? AppCurves.spring.transform(t / .3) : 1 - (t - .3) / .7 * .2;
                      return Opacity(
                        opacity: t < .6 ? 1 : 1 - (t - .6) / .4,
                        child: Transform.scale(scale: s, child: const Icon(Icons.favorite_rounded, size: 96, color: Colors.white)),
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
          // Acciones
          Padding(
            padding: const EdgeInsets.fromLTRB(6, 4, 6, 0),
            child: Row(
              children: [
                BotonIcono(
                  _meGusta ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                  etiqueta: 'Me gusta',
                  tam: 26,
                  color: _meGusta ? AppColors.red : AppColors.ink,
                  alTocar: _gustar,
                ),
                BotonIcono(Icons.chat_bubble_outline_rounded, etiqueta: 'Comentar', tam: 26, alTocar: () => mostrarComentarios(context, ref, x)),
                BotonIcono(Icons.send_outlined, etiqueta: 'Compartir', tam: 26, alTocar: () => mostrarToast(context, 'Enlace copiado')),
                const Spacer(),
                if (x.esEvento)
                  BotonIcono(
                    x.enMiAgenda ? Icons.bookmark_rounded : Icons.bookmark_border_rounded,
                    etiqueta: x.enMiAgenda ? 'En tu agenda' : 'Guardar en la agenda',
                    tam: 26,
                    alTocar: x.enMiAgenda ? () => mostrarToast(context, 'Ya está en tu agenda') : _agendar,
                  ),
              ],
            ),
          ),
          // Cuerpo
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 2, 14, 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${x.meGusta} me gusta', style: AppText.num(14, FontWeight.w800)),
                const SizedBox(height: 6),
                Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: '${x.autor} ', style: const TextStyle(fontWeight: FontWeight.w800)),
                      if (x.fotos.isNotEmpty) TextSpan(text: '${x.titulo}. ', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.blue)),
                      TextSpan(text: x.cuerpo),
                    ],
                  ),
                  style: const TextStyle(fontSize: 14, height: 1.45),
                ),
                if (x.esEvento && x.eventoFecha != null) ...[
                  const SizedBox(height: 6),
                  _CajaEvento(anuncio: x, alAsistir: _agendar),
                ],
                if (x.comentarios > 0) ...[
                  const SizedBox(height: 6),
                  InkWell(
                    onTap: () => mostrarComentarios(context, ref, x),
                    child: Text('Ver ${x.comentarios == 1 ? 'el comentario' : 'los ${x.comentarios} comentarios'}', style: const TextStyle(fontSize: 14, color: AppColors.mute)),
                  ),
                ],
                if (x.primerComentario != null) ...[
                  const SizedBox(height: 6),
                  Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: '${x.primerComentario!.de} ', style: const TextStyle(fontWeight: FontWeight.w800)),
                        TextSpan(text: x.primerComentario!.cuerpo),
                      ],
                    ),
                    style: const TextStyle(fontSize: 14, height: 1.45),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
                const SizedBox(height: 6),
                Text(haceLargo(x.creado), style: const TextStyle(fontSize: 11.5, color: AppColors.mute)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _reaccionarCon(String e) async {
    try {
      await ref.read(feedProvider.notifier).reaccionar(a, e);
    } catch (err) {
      if (mounted) mostrarToast(context, describirError(err));
    }
  }

  Future<void> _opciones(BuildContext context) async {
    final x = a;
    await mostrarHoja<void>(
      context,
      titulo: x.titulo,
      constructor: (ctx) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('${x.autor} · ${x.areaTexto} · ${largaMayus(iso(DateTime.parse(x.creado).toLocal()))}', style: AppText.secundario),
          const SizedBox(height: 10),
          Text(x.cuerpo, style: const TextStyle(fontSize: 14, height: 1.5)),
          const SizedBox(height: 12),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final e in emojisReaccion)
                ChipElegible(
                  e,
                  elegida: x.miReaccion == e,
                  alTocar: () {
                    Navigator.of(ctx).pop();
                    _reaccionarCon(e);
                  },
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// `.evbox`: la mini hoja de calendario, "Mañana · 11:30", el lugar y "Asistiré / ✓ Asistirás".
class _CajaEvento extends StatelessWidget {
  const _CajaEvento({required this.anuncio, required this.alAsistir});
  final Anuncio anuncio;
  final VoidCallback alAsistir;
  @override
  Widget build(BuildContext context) {
    final d = DateTime.parse(anuncio.eventoFecha!).toLocal();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(12)),
      child: Row(
        children: [
          Container(
            width: 44,
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(10)),
            child: Column(
              children: [
                Container(width: double.infinity, color: AppColors.blue, alignment: Alignment.center, child: Text(mesCorto(d), style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w900))),
                Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Text('${d.day}', style: AppText.num(18, FontWeight.w900))),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${cuandoDia(d, DateTime.now())} · ${hora(anuncio.eventoFecha!)}', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
                if (anuncio.eventoLugar != null) Text(anuncio.eventoLugar!, style: const TextStyle(fontSize: 12.5, color: AppColors.mute), maxLines: 1, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Boton(anuncio.enMiAgenda ? '✓ Asistirás' : 'Asistiré', mini: true, primario: !anuncio.enMiAgenda, alTocar: anuncio.enMiAgenda ? null : alAsistir),
        ],
      ),
    );
  }
}

/// Comentarios de un anuncio (hoja): la lista y el campo para escribir.
Future<void> mostrarComentarios(BuildContext context, WidgetRef ref, Anuncio a) {
  return mostrarHoja<void>(context, titulo: 'Comentarios', constructor: (_) => _Comentarios(anuncio: a, ref: ref));
}

class _Comentarios extends StatefulWidget {
  const _Comentarios({required this.anuncio, required this.ref});
  final Anuncio anuncio;
  final WidgetRef ref;
  @override
  State<_Comentarios> createState() => _ComentariosState();
}

class _ComentariosState extends State<_Comentarios> {
  List<Comentario>? _lista;
  Object? _error;
  final _texto = TextEditingController();
  bool _enviando = false;

  @override
  void initState() {
    super.initState();
    _cargar();
  }

  Future<void> _cargar() async {
    try {
      final l = await widget.ref.read(feedProvider.notifier).comentarios(widget.anuncio.id);
      if (mounted) setState(() => _lista = l);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _enviar() async {
    final t = _texto.text.trim();
    if (t.isEmpty) return;
    setState(() => _enviando = true);
    try {
      final c = await widget.ref.read(feedProvider.notifier).comentar(widget.anuncio, t);
      _texto.clear();
      if (mounted) {
        setState(() => _lista = [...?_lista, c]);
        mostrarToast(context, 'Comentario publicado');
      }
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.ref.read(apiProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_error != null)
          ErrorConReintento(_error!, alReintentar: _cargar)
        else if (_lista == null)
          const Cargando()
        else if (_lista!.isEmpty)
          const Vacio('Sé el primero en comentar.', margin: EdgeInsets.zero)
        else
          for (final c in _lista!)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  InitialsAvatar(c.de, tam: 30, fotoUrl: c.foto, api: api),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text.rich(
                          TextSpan(children: [TextSpan(text: '${c.de} ', style: const TextStyle(fontWeight: FontWeight.w800)), TextSpan(text: c.cuerpo)]),
                          style: const TextStyle(fontSize: 13.5, height: 1.45),
                        ),
                        Text(hace(c.creado), style: AppText.pie),
                      ],
                    ),
                  ),
                ],
              ),
            ),
        const SizedBox(height: 6),
        Row(
          children: [
            Expanded(child: Entrada(controlador: _texto, hint: 'Escribe un comentario…', accion: TextInputAction.send, alEnviar: (_) => _enviar())),
            const SizedBox(width: 8),
            Boton('Enviar', primario: true, cargando: _enviando, alTocar: _enviando ? null : _enviar),
          ],
        ),
      ],
    );
  }
}

/// Publicar un anuncio (hoja): titulo, texto, para quien, evento opcional y fotos.
Future<void> mostrarPublicar(BuildContext context, WidgetRef ref) {
  return mostrarHoja<void>(context, titulo: 'Publicar', constructor: (_) => _Publicar(ref: ref));
}

class _Publicar extends StatefulWidget {
  const _Publicar({required this.ref});
  final WidgetRef ref;
  @override
  State<_Publicar> createState() => _PublicarState();
}

class _PublicarState extends State<_Publicar> {
  final _titulo = TextEditingController();
  final _cuerpo = TextEditingController();
  final _lugar = TextEditingController();
  int? _areaId;
  bool _empresa = true;
  bool _evento = false;
  DateTime? _fecha;
  TimeOfDay _hora = const TimeOfDay(hour: 10, minute: 0);
  final _fotos = <Uint8List>[];
  bool _enviando = false;

  Future<void> _foto() async {
    final x = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1600, imageQuality: 80);
    if (x == null) return;
    final b = await x.readAsBytes();
    if (mounted) setState(() => _fotos.add(b));
  }

  Future<void> _publicar() async {
    if (_titulo.text.trim().isEmpty || _cuerpo.text.trim().isEmpty) {
      mostrarToast(context, 'Escribe el título y el texto');
      return;
    }
    setState(() => _enviando = true);
    try {
      DateTime? cuando;
      if (_evento && _fecha != null) cuando = DateTime(_fecha!.year, _fecha!.month, _fecha!.day, _hora.hour, _hora.minute);
      await widget.ref.read(apiProvider).post('/anuncios', {
        'titulo': _titulo.text.trim(),
        'cuerpo': _cuerpo.text.trim(),
        'areaId': _empresa ? null : _areaId,
        if (_fotos.isNotEmpty) 'fotos': [for (final f in _fotos) {'mime': 'image/jpeg', 'base64': base64Encode(f)}],
        if (cuando != null) 'eventoFecha': cuando.toUtc().toIso8601String(),
        if (_evento && _lugar.text.trim().isNotEmpty) 'eventoLugar': _lugar.text.trim(),
      });
      widget.ref.invalidate(feedProvider);
      widget.ref.invalidate(areasAnunciosProvider);
      if (mounted) {
        Navigator.of(context).pop();
        mostrarToast(context, '“${_titulo.text.trim()}” publicado');
      }
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final destinos = widget.ref.watch(destinosProvider).value;
    final areas = destinos?.areas ?? const [];
    if (destinos != null && !destinos.empresa && _empresa && areas.isNotEmpty) {
      _empresa = false;
      _areaId ??= areas.first.id;
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Campo(etiqueta: 'Título', child: Entrada(controlador: _titulo, hint: 'De qué se trata', autofocus: true)),
        const SizedBox(height: 14),
        Campo(etiqueta: 'Texto', child: Entrada(controlador: _cuerpo, lineas: 4, hint: 'Cuéntale al equipo…')),
        const SizedBox(height: 14),
        Campo(
          etiqueta: 'Para quién',
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              if (destinos?.empresa ?? false) ChipElegible('Toda la empresa', elegida: _empresa, alTocar: () => setState(() => _empresa = true)),
              for (final a in areas)
                ChipElegible(a.nombre, elegida: !_empresa && _areaId == a.id, alTocar: () => setState(() {
                  _empresa = false;
                  _areaId = a.id;
                })),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            const Expanded(child: Text('Es un evento', style: TextStyle(fontWeight: FontWeight.w800))),
            Interruptor(valor: _evento, etiqueta: 'Es un evento', alCambiar: (v) => setState(() => _evento = v)),
          ],
        ),
        if (_evento) ...[
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: Boton(
                  _fecha == null ? 'Fecha' : diaCortoMayus(iso(_fecha!)),
                  alTocar: () async {
                    final d = await showDatePicker(context: context, initialDate: DateTime.now(), firstDate: DateTime.now().subtract(const Duration(days: 1)), lastDate: DateTime(2035));
                    if (d != null) setState(() => _fecha = d);
                  },
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Boton(
                  '${_hora.hour.toString().padLeft(2, '0')}:${_hora.minute.toString().padLeft(2, '0')}',
                  alTocar: () async {
                    final h = await showTimePicker(context: context, initialTime: _hora);
                    if (h != null) setState(() => _hora = h);
                  },
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Campo(etiqueta: 'Lugar', child: Entrada(controlador: _lugar, hint: 'Sala de reuniones')),
        ],
        const SizedBox(height: 14),
        Row(
          children: [
            for (final f in _fotos)
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.memory(f, width: 52, height: 52, fit: BoxFit.cover)),
              ),
            if (_fotos.length < 4) Boton('Foto', mini: true, icono: const Icon(Icons.image_outlined), alTocar: _foto),
          ],
        ),
        const SizedBox(height: 18),
        Boton('Publicar', primario: true, alto: 50, ancho: double.infinity, cargando: _enviando, alTocar: _enviando ? null : _publicar),
      ],
    );
  }
}
