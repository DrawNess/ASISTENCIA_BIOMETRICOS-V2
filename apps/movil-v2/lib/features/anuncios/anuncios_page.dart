import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/preferencias.dart';
import '../../core/uso.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/range_calendar.dart';
import '../../core/widgets/widgets.dart';
import '../historias/story_viewer.dart';
import 'anuncios_repo.dart';
import 'encuesta_bloque.dart';
import 'texto_fondo.dart';
import 'tablon_card.dart';

/// Anuncios (brief 7.3, "Hilos + Actual", ADR-075): circulos de historias por
/// area, el cuadro "Cuentale algo al equipo…", los filtros Para ti ·
/// Comunicados · Eventos · Guardados, la pildora "N anuncios nuevos", el
/// anuncio de lectura obligatoria arriba y las publicaciones: cabecera con
/// "Nuevo", texto con "Ver mas", foto 4:3 o video 16:9, evento, encuesta,
/// reacciones (mantener para mas), comentarios, guardar y la ultima respuesta
/// colgando. Doble toque en la foto = me gusta.
class AnunciosPage extends ConsumerStatefulWidget {
  const AnunciosPage({super.key, this.abrirId});
  final String? abrirId;
  @override
  ConsumerState<AnunciosPage> createState() => _AnunciosPageState();
}

class _AnunciosPageState extends ConsumerState<AnunciosPage> {
  String _filtro = 'todos';
  final _claves = <int, GlobalKey>{};

  static const _filtros = [('todos', 'Para ti'), ('fijados', 'Comunicados'), ('eventos', 'Eventos'), ('guardados', 'Guardados')];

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
      // Lo busca en el feed cargado y hace scroll; si no esta, se queda arriba.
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
    final u = ref.watch(usuarioProvider);
    final ficha = ref.watch(miFichaProvider).value;
    final api = ref.watch(apiProvider);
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
          if (areas.isNotEmpty)
            FilaDeslizable(
              gap: 6,
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 10),
              children: [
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
          // `.mxc`: el cuadro para publicar
          if (puedePublicar)
            Semantics(
              button: true,
              label: 'Publicar un anuncio',
              child: InkWell(
                onTap: () => mostrarPublicar(context, ref),
                child: Container(
                  padding: const EdgeInsets.fromLTRB(16, 12, 14, 12),
                  decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.line))),
                  child: Row(
                    children: [
                      InitialsAvatar(u?.nombre ?? '', tam: 38, fotoUrl: ficha?.fotoUrl, api: api, fondo: AppColors.blueBg, tinta: AppColors.blue),
                      const SizedBox(width: 10),
                      const Expanded(child: Text('Cuéntale algo al equipo…', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: AppColors.mute))),
                      BotonIcono(Icons.image_outlined, etiqueta: 'Publicar con foto', tam: 20, color: AppColors.faint, alTocar: () => mostrarPublicar(context, ref, conFoto: true)),
                      BotonIcono(Icons.calendar_today_outlined, etiqueta: 'Publicar un evento', tam: 20, color: AppColors.faint, alTocar: () => mostrarPublicar(context, ref, evento: true)),
                      BotonIcono(Icons.bar_chart_rounded, etiqueta: 'Publicar una encuesta', tam: 20, color: AppColors.faint, alTocar: () => mostrarPublicar(context, ref, encuesta: true)),
                    ],
                  ),
                ),
              ),
            ),
          // Filtros (`.igtabs`)
          Container(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
            decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: AppColors.line))),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final f in _filtros) ...[
                    FiltroPildora(f.$2, elegido: _filtro == f.$1, alTocar: () => setState(() => _filtro = f.$1)),
                    const SizedBox(width: 6),
                  ],
                ],
              ),
            ),
          ),
          anuncios.when(
            loading: () => const Column(children: [SizedBox(height: 12), Esqueleto(alto: 420, margin: EdgeInsets.zero, radio: 0)]),
            error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(anunciosDeProvider(_filtro))),
            data: (lista) => _Feed(lista: lista, filtro: _filtro, claves: _claves),
          ),
        ],
      ),
    );
  }
}

/// El muro: la pildora de nuevos, el de lectura obligatoria arriba, las
/// publicaciones y el separador "Ya viste los nuevos".
class _Feed extends ConsumerWidget {
  const _Feed({required this.lista, required this.filtro, required this.claves});
  final List<Anuncio> lista;
  final String filtro;
  final Map<int, GlobalKey> claves;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (lista.isEmpty) {
      return Vacio(filtro == 'guardados' ? 'Todavía no guardaste anuncios.' : 'No hay anuncios con este filtro.');
    }
    final nuevos = lista.where((a) => !a.loVi).length;
    final ultimoNuevo = lista.lastIndexWhere((a) => !a.loVi);
    final conSeparador = filtro == 'todos' && ultimoNuevo >= 0 && ultimoNuevo < lista.length - 1;
    final obligatorio = filtro == 'todos' ? lista.where((a) => a.lecturaObligatoria && a.lectura?.yoLei == false).firstOrNull : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 12),
        if (filtro == 'todos' && nuevos > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Center(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                decoration: BoxDecoration(color: AppColors.blue, borderRadius: BorderRadius.circular(999)),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.arrow_upward_rounded, size: 13, color: Colors.white),
                    const SizedBox(width: 5),
                    Text('$nuevos ${nuevos == 1 ? 'anuncio nuevo' : 'anuncios nuevos'}', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: Colors.white)),
                  ],
                ),
              ),
            ),
          ),
        if (obligatorio != null) _LecturaObligatoriaArriba(anuncio: obligatorio),
        for (var i = 0; i < lista.length; i++) ...[
          PostHilo(key: claves.putIfAbsent(lista[i].id, GlobalKey.new), anuncio: lista[i]),
          if (conSeparador && i == ultimoNuevo)
            Container(
              padding: const EdgeInsets.fromLTRB(0, 2, 0, 14),
              alignment: Alignment.center,
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.check_rounded, size: 15, color: AppColors.grnInk),
                  SizedBox(width: 6),
                  Text('Ya viste los nuevos', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.grnInk)),
                ],
              ),
            ),
        ],
        const Vacio('Estás al día. Ya viste todos los anuncios de esta semana.', margin: EdgeInsets.all(16)),
      ],
    );
  }
}

/// `.pin2`: el anuncio de lectura obligatoria arriba del muro, hasta que se confirma.
class _LecturaObligatoriaArriba extends ConsumerWidget {
  const _LecturaObligatoriaArriba({required this.anuncio});
  final Anuncio anuncio;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final a = ref.watch(feedProvider).values.expand((l) => l).where((x) => x.id == anuncio.id).firstOrNull ?? anuncio;
    final l = a.lectura;
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 14, 16, 4),
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      decoration: BoxDecoration(
        color: AppColors.sky,
        borderRadius: BorderRadius.circular(16),
        border: const Border(left: BorderSide(color: AppColors.blue, width: 3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.push_pin_rounded, size: 13, color: AppColors.blue),
              SizedBox(width: 6),
              Text('LECTURA OBLIGATORIA', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, letterSpacing: .66, color: AppColors.blue)),
            ],
          ),
          const SizedBox(height: 6),
          Text(a.titulo, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
          const SizedBox(height: 4),
          Text(a.cuerpoSinVideo, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, height: 1.45, color: AppColors.ink2)),
          if (l != null) ...[const SizedBox(height: 10), _BarraLectura(l: l)],
          const SizedBox(height: 10),
          _BotonConfirmarLectura(anuncio: a),
        ],
      ),
    );
  }
}

class _BarraLectura extends StatelessWidget {
  const _BarraLectura({required this.l});
  final LecturaConfirmada l;
  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(
        child: ClipRRect(
          borderRadius: BorderRadius.circular(3),
          child: SizedBox(
            height: 6,
            child: ColoredBox(
              color: AppColors.blue.withValues(alpha: .12),
              child: Align(alignment: Alignment.centerLeft, child: FractionallySizedBox(widthFactor: l.total > 0 ? (l.leidos / l.total).clamp(0.0, 1.0) : 0, child: const ColoredBox(color: AppColors.blue))),
            ),
          ),
        ),
      ),
      const SizedBox(width: 10),
      Text('Leído por ${l.leidos} de ${l.total}', style: AppText.num(12, FontWeight.w800, color: AppColors.ink2)),
    ],
  );
}

class _BotonConfirmarLectura extends ConsumerStatefulWidget {
  const _BotonConfirmarLectura({required this.anuncio});
  final Anuncio anuncio;
  @override
  ConsumerState<_BotonConfirmarLectura> createState() => _BotonConfirmarLecturaState();
}

class _BotonConfirmarLecturaState extends ConsumerState<_BotonConfirmarLectura> {
  bool _enviando = false;

  Future<void> _confirmar() async {
    setState(() => _enviando = true);
    try {
      await ref.read(feedProvider.notifier).confirmarLectura(widget.anuncio);
      if (mounted) mostrarToast(context, 'Confirmaste la lectura');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.anuncio.lectura?.yoLei == true) {
      return const Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.check_rounded, size: 15, color: AppColors.grnInk),
          SizedBox(width: 6),
          Text('Confirmaste la lectura', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.grnInk)),
        ],
      );
    }
    return Align(alignment: Alignment.centerLeft, child: Boton('Confirmar lectura', primario: true, mini: true, cargando: _enviando, alTocar: _enviando ? null : _confirmar));
  }
}

// ---------------------------------------------------------------- la publicacion

/// "JHAMMIL NESTOR CALLE" → "Jhammil Nestor Calle"; "Alejandro.Larrea" → "Alejandro Larrea".
String _nombreBonito(String nombre) => nombre
    .replaceAll(RegExp(r'[._]+'), ' ')
    .trim()
    .split(RegExp(r'\s+'))
    .map((x) => x == x.toUpperCase() && x.isNotEmpty ? '${x[0]}${x.substring(1).toLowerCase()}' : x)
    .join(' ');

/// `mxPost`: una publicacion del muro "Hilos + Actual".
class PostHilo extends ConsumerStatefulWidget {
  const PostHilo({super.key, required this.anuncio});
  final Anuncio anuncio;
  @override
  ConsumerState<PostHilo> createState() => _PostHiloState();
}

class _PostHiloState extends ConsumerState<PostHilo> with SingleTickerProviderStateMixin {
  late final AnimationController _corazon = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));
  int _foto = 0;
  bool _verMas = false;
  bool _barra = false;
  Timer? _cerrarBarra;

  Anuncio get a => ref.watch(feedProvider).values.expand((l) => l).where((x) => x.id == widget.anuncio.id).firstOrNull ?? widget.anuncio;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => ref.read(feedProvider.notifier).vistos([widget.anuncio.id]));
  }

  @override
  void dispose() {
    _corazon.dispose();
    _cerrarBarra?.cancel();
    super.dispose();
  }

  Future<void> _reaccionar(String emoji) async {
    _ocultarBarra();
    try {
      await ref.read(feedProvider.notifier).reaccionar(a, emoji);
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  /// Un toque corto: me gusta (o quitar lo que haya).
  void _gustar() => _reaccionar(a.miReaccion ?? '❤️');

  /// Mantener 420 ms: la barra con las cinco reacciones.
  void _mostrarBarra() {
    HapticFeedback.selectionClick();
    setState(() => _barra = true);
    _cerrarBarra?.cancel();
    _cerrarBarra = Timer(const Duration(seconds: 5), _ocultarBarra);
  }

  void _ocultarBarra() {
    _cerrarBarra?.cancel();
    if (_barra && mounted) setState(() => _barra = false);
  }

  void _dobleToque() {
    _corazon.forward(from: 0);
    if (a.miReaccion == null) _reaccionar('❤️');
  }

  Future<void> _agendar() async {
    try {
      await ref.read(feedProvider.notifier).agendar(a);
      if (mounted) mostrarToast(context, 'Agregado a tu Agenda · te avisamos antes');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  Future<void> _guardar() async {
    try {
      final g = await ref.read(feedProvider.notifier).guardar(a);
      if (mounted) mostrarToast(context, g ? 'Guardado · lo encuentras en Guardados' : 'Ya no está en Guardados');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  Future<void> _compartir() async {
    final enlace = '${ref.read(sesionProvider).servidor}/anuncios?id=${a.id}';
    await Clipboard.setData(ClipboardData(text: enlace));
    if (mounted) mostrarToast(context, 'Enlace copiado');
  }

  /// Las fotos a pantalla completa, en su tamaño original y con zoom.
  Future<void> _verFotos(int inicial) {
    final x = a;
    ref.read(usoProvider).accion('anuncio.fotos');
    return abrirFotos(context, api: ref.read(apiProvider), rutas: x.fotos.map(x.rutaFotoOriginal).toList(), inicial: inicial);
  }

  Future<void> _abrirVideo() async {
    final id = a.videoId;
    if (id == null) return;
    ref.read(usoProvider).accion('anuncio.video');
    final ok = await launchUrl(Uri.parse('https://www.youtube.com/watch?v=$id'), mode: LaunchMode.externalApplication);
    if (!ok && mounted) mostrarToast(context, 'No se pudo abrir el video');
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.watch(apiProvider);
    final x = a;
    final sub = x.eventoLugar ?? x.areaTexto;
    final texto = x.cuerpoSinVideo;
    final largo = texto.length > 180 && !_verMas;
    final respuesta = x.primerComentario;
    final reacciones = x.reacciones.fold<int>(0, (s, r) => s + r.total);
    final conFondo = x.fondo != null && texto.isNotEmpty;
    final conMedia = conFondo || x.fotos.isNotEmpty || x.videoId != null;
    // Cada publicacion es una tarjeta con aire alrededor (2026-10-20, "inspirado en Instagram, con
    // lo nuestro"): la cabecera arriba, el titulo y el texto sin sangria, las fotos y el texto con
    // fondo de borde a borde, las acciones con sus numeros y la fecha al pie.
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.line)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Cabecera: quien y para quien
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 6, 10),
            child: Row(
              children: [
                InitialsAvatar(x.autor, tam: 38, fotoUrl: x.autorFoto, api: api),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Flexible(child: Text(_nombreBonito(x.autor), style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900), maxLines: 1, overflow: TextOverflow.ellipsis)),
                          if (!x.loVi) ...[
                            const SizedBox(width: 6),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                              decoration: BoxDecoration(color: AppColors.blue, borderRadius: BorderRadius.circular(6)),
                              child: const Text('Nuevo', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, color: Colors.white)),
                            ),
                          ],
                        ],
                      ),
                      Text(sub, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ],
                  ),
                ),
                BotonIcono(Icons.more_horiz_rounded, etiqueta: 'Más opciones', tam: 22, alTocar: () => _opciones(context)),
              ],
            ),
          ),
          // Titulo y texto, con aire y sin sangria
          Padding(
            padding: EdgeInsets.fromLTRB(14, 0, 14, conMedia ? 10 : 2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (x.fijado && !x.lecturaObligatoria)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Row(children: const [Icon(Icons.push_pin_outlined, size: 12, color: AppColors.blue), SizedBox(width: 4), Text('Fijado', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: AppColors.blue))]),
                  ),
                Text(x.titulo, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900, height: 1.3)),
                if (!conFondo && texto.isNotEmpty) ...[
                  const SizedBox(height: 5),
                  Text(texto, maxLines: largo ? 4 : null, overflow: largo ? TextOverflow.ellipsis : null, style: const TextStyle(fontSize: 14.5, height: 1.5)),
                  if (largo) Align(alignment: Alignment.centerLeft, child: Enlace('Ver más', tam: 13.5, alTocar: () => setState(() => _verMas = true))),
                ],
              ],
            ),
          ),
          // Lo visual, de borde a borde
          if (conFondo)
            // "Texto con fondo" (ADR-078): el mensaje sobre el color, en 16:9 como en la web
            AspectRatio(aspectRatio: 16 / 9, child: TextoFondo(texto: texto, fondo: x.fondo!, colorTexto: x.colorTexto, compacto: true)),
          if (x.videoId != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 14), child: _Video(id: x.videoId!, titulo: x.titulo, alTocar: _abrirVideo)),
          if (x.fotos.length == 1)
            // Una foto: entera, con el alto que le toca (nada se recorta); tocar la abre con zoom
            GestureDetector(
              onTap: () => _verFotos(0),
              onDoubleTap: _dobleToque,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  FotoEntera(api: api, ruta: x.rutaFoto(x.fotos.first)),
                  Positioned.fill(child: Center(child: _CorazonGrande(animacion: _corazon))),
                ],
              ),
            )
          else if (x.fotos.length > 1)
            // Varias: carrusel 4:3 con cada foto entera; tocar abre la que se ve
            GestureDetector(
              onTap: () => _verFotos(_foto),
              onDoubleTap: _dobleToque,
              child: AspectRatio(
                aspectRatio: 4 / 3,
                child: Stack(
                  fit: StackFit.expand,
                  alignment: Alignment.center,
                  children: [
                    ColoredBox(
                      color: AppColors.soft,
                      child: PageView.builder(
                        itemCount: x.fotos.length,
                        onPageChanged: (i) => setState(() => _foto = i),
                        itemBuilder: (_, i) => FotoRed(api: api, ruta: x.rutaFoto(x.fotos[i]), fit: BoxFit.contain),
                      ),
                    ),
                    if (x.fotos.length > 1)
                      Positioned(
                        top: 10,
                        right: 10,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                          decoration: BoxDecoration(color: Colors.white.withValues(alpha: .92), borderRadius: BorderRadius.circular(999)),
                          child: Text('${_foto + 1}/${x.fotos.length}', style: AppText.num(11.5, FontWeight.w800)),
                        ),
                      ),
                    _CorazonGrande(animacion: _corazon),
                  ],
                ),
              ),
            ),
          // Los bloques: lectura obligatoria, encuesta, evento
          if (x.lecturaObligatoria) Padding(padding: const EdgeInsets.fromLTRB(14, 10, 14, 0), child: _BloqueLectura(anuncio: x)),
          if (x.encuesta != null) Padding(padding: const EdgeInsets.fromLTRB(14, 10, 14, 0), child: EncuestaBloque(anuncio: x)),
          if (x.esEvento && x.eventoFecha != null) Padding(padding: const EdgeInsets.fromLTRB(14, 10, 14, 0), child: _CajaEvento(anuncio: x, alAsistir: _agendar)),
          // Acciones ♥ 💬 ➤ 🔖, con sus numeros al lado
          Padding(
            padding: const EdgeInsets.fromLTRB(6, 4, 6, 0),
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Row(
                  children: [
                    Semantics(
                      button: true,
                      label: 'Me gusta (mantén para más reacciones)',
                      child: GestureDetector(
                        onLongPress: _mostrarBarra,
                        child: BotonIcono(
                          x.miReaccion == null ? Icons.favorite_border_rounded : Icons.favorite_rounded,
                          etiqueta: 'Me gusta',
                          tam: 24,
                          color: x.miReaccion == null ? AppColors.ink : AppColors.red,
                          alTocar: _gustar,
                        ),
                      ),
                    ),
                    if (x.miReaccion != null && x.miReaccion != '❤️') Transform.translate(offset: const Offset(-8, 0), child: Text(x.miReaccion!, style: const TextStyle(fontSize: 17))),
                    if (reacciones > 0) Transform.translate(offset: const Offset(-6, 0), child: Text('$reacciones', style: AppText.num(13.5, FontWeight.w800))),
                    const SizedBox(width: 4),
                    BotonIcono(Icons.chat_bubble_outline_rounded, etiqueta: 'Comentar', tam: 24, alTocar: () => mostrarComentarios(context, ref, x)),
                    if (x.comentarios > 0) Transform.translate(offset: const Offset(-6, 0), child: Text('${x.comentarios}', style: AppText.num(13.5, FontWeight.w800))),
                    const SizedBox(width: 4),
                    BotonIcono(Icons.send_outlined, etiqueta: 'Compartir', tam: 24, alTocar: _compartir),
                    const Spacer(),
                    BotonIcono(x.guardado ? Icons.bookmark_rounded : Icons.bookmark_border_rounded, etiqueta: x.guardado ? 'Guardado' : 'Guardar', tam: 24, color: x.guardado ? AppColors.blue : AppColors.ink, alTocar: _guardar),
                  ],
                ),
                if (_barra) Positioned(left: 4, bottom: 44, child: _BarraReacciones(mia: x.miReaccion, alElegir: _reaccionar)),
              ],
            ),
          ),
          // Reacciones y respuestas, en palabras
          if (reacciones > 0 || x.comentarios > 0)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 0),
              child: Text.rich(
                TextSpan(
                  children: [
                    if (reacciones > 0) TextSpan(text: '$reacciones ${reacciones == 1 ? 'reacción' : 'reacciones'}'),
                    if (reacciones > 0 && x.comentarios > 0) const TextSpan(text: ' · '),
                    if (x.comentarios > 0)
                      WidgetSpan(
                        alignment: PlaceholderAlignment.baseline,
                        baseline: TextBaseline.alphabetic,
                        child: InkWell(
                          onTap: () => mostrarComentarios(context, ref, x),
                          child: Text('${x.comentarios} ${x.comentarios == 1 ? 'respuesta' : 'respuestas'}', style: AppText.num(12.5, FontWeight.w800, color: AppColors.mute)),
                        ),
                      ),
                  ],
                ),
                style: AppText.num(12.5, FontWeight.w700, color: AppColors.mute),
              ),
            ),
          // La ultima respuesta, como el pie de Instagram
          if (respuesta != null)
            InkWell(
              onTap: () => mostrarComentarios(context, ref, x),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 6, 14, 0),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    InitialsAvatar(respuesta.de, tam: 22, fotoUrl: respuesta.foto, api: api),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(text: '${_nombreBonito(respuesta.de)} ', style: const TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
                              TextSpan(text: respuesta.cuerpo),
                            ],
                          ),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13.5, height: 1.45, color: AppColors.ink2),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          // Cuando, al pie
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 6, 14, 12),
            child: Text(hace(x.creado), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.faint)),
          ),
        ],
      ),
    );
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
                    _reaccionar(e);
                  },
                ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(child: Boton(x.guardado ? 'Quitar de Guardados' : 'Guardar', icono: Icon(x.guardado ? Icons.bookmark_rounded : Icons.bookmark_border_rounded), alTocar: () {
                Navigator.of(ctx).pop();
                _guardar();
              })),
              const SizedBox(width: 8),
              Expanded(child: Boton('Copiar enlace', icono: const Icon(Icons.link_rounded), alTocar: () {
                Navigator.of(ctx).pop();
                _compartir();
              })),
            ],
          ),
          if (x.mio) ...[
            const SizedBox(height: 8),
            Boton('Eliminar', icono: const Icon(Icons.delete_outline_rounded), colorTexto: AppColors.red, ancho: double.infinity, alTocar: () {
              Navigator.of(ctx).pop();
              _eliminar();
            }),
          ],
        ],
      ),
    );
  }

  /// Quien lo publico o gestiona el tablon: pregunta antes, porque se borra para todos.
  Future<void> _eliminar() async {
    final x = a;
    final si = await mostrarHoja<bool>(
      context,
      titulo: '¿Eliminar este anuncio?',
      constructor: (ctx) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Se borra para todos, con sus fotos, reacciones y comentarios, y no se puede deshacer.',
            style: TextStyle(fontSize: 14, height: 1.45, color: AppColors.ink2),
          ),
          const SizedBox(height: 18),
          Boton('Eliminar', color: AppColors.red, colorTexto: Colors.white, alto: 50, ancho: double.infinity, alTocar: () => Navigator.of(ctx).pop(true)),
          const SizedBox(height: 8),
          Boton('Cancelar', alto: 44, ancho: double.infinity, alTocar: () => Navigator.of(ctx).pop(false)),
        ],
      ),
    );
    if (si != true || !mounted) return;
    // Al salir de la lista esta tarjeta se desarma: el aviso va por la raiz.
    final raiz = Navigator.of(context, rootNavigator: true).context;
    try {
      await ref.read(feedProvider.notifier).borrar(x);
      if (raiz.mounted) mostrarToast(raiz, 'Anuncio eliminado');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }
}

/// "Para quién" de Publicar, como el selector de tipo de Solicitudes (2026-10-20): una barra
/// con el ícono (el mundo para toda la empresa, la gente con el color del área) y la flecha;
/// tocarla abre la lista con cada destino y lo que significa.
class _SelectorDestino extends StatelessWidget {
  const _SelectorDestino({required this.empresa, required this.areaId, required this.puedeEmpresa, required this.areas, required this.colores, required this.alElegir});
  final bool empresa;
  final int? areaId;
  final bool puedeEmpresa;
  final List<({int id, String nombre})> areas;
  /// El color de cada área (de `areasAnunciosProvider`), si ya se cargó.
  final Map<int, String?> colores;
  final void Function(bool empresa, int? areaId) alElegir;

  Color _colorArea(int id) => colorDeHex(colores[id]) ?? AppColors.blue;

  Widget _icono({int? areaId, bool elegido = false}) {
    final esEmpresa = areaId == null;
    final tinta = esEmpresa ? AppColors.blue : _colorArea(areaId);
    return Container(
      width: 36,
      height: 36,
      decoration: BoxDecoration(color: elegido ? AppColors.surface : (esEmpresa ? AppColors.blueBg : tinta.withValues(alpha: .14)), borderRadius: BorderRadius.circular(10)),
      child: Icon(esEmpresa ? Icons.public_rounded : Icons.groups_rounded, size: 19, color: tinta),
    );
  }

  @override
  Widget build(BuildContext context) {
    final area = areas.where((a) => a.id == areaId).firstOrNull;
    final esEmpresa = empresa || area == null;
    final etiqueta = esEmpresa ? 'Toda la empresa' : area.nombre;
    final detalle = esEmpresa ? 'Lo ven todos' : 'Solo quienes están en el área';
    return Semantics(
      button: true,
      label: 'Para quién: $etiqueta',
      child: Material(
        color: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: AppColors.line)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => _abrir(context),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            child: Row(
              children: [
                _icono(areaId: esEmpresa ? null : area.id),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(etiqueta, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900), maxLines: 1, overflow: TextOverflow.ellipsis),
                      Text(detalle, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.mute)),
                    ],
                  ),
                ),
                const Icon(Icons.expand_more_rounded, size: 22, color: AppColors.mute),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _fila(BuildContext ctx, {int? areaId, required String titulo, required String detalle, required bool elegido, required bool primera}) => Container(
    decoration: BoxDecoration(color: elegido ? AppColors.blueBg : null, border: primera ? null : const Border(top: BorderSide(color: AppColors.line))),
    child: InkWell(
      onTap: () => Navigator.of(ctx).pop((areaId == null, areaId)),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: Row(
          children: [
            _icono(areaId: areaId, elegido: elegido),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(titulo, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: elegido ? AppColors.blue : AppColors.ink)),
                  Text(detalle, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.mute, height: 1.3)),
                ],
              ),
            ),
            Icon(elegido ? Icons.check_rounded : Icons.chevron_right_rounded, size: 18, color: elegido ? AppColors.blue : AppColors.faint),
          ],
        ),
      ),
    ),
  );

  Future<void> _abrir(BuildContext context) async {
    final r = await mostrarHoja<(bool, int?)>(
      context,
      titulo: 'Para quién',
      constructor: (ctx) => Container(
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
        clipBehavior: Clip.antiAlias,
        child: Column(
          children: [
            if (puedeEmpresa) _fila(ctx, titulo: 'Toda la empresa', detalle: 'Lo ven todos', elegido: empresa, primera: true),
            for (final (i, a) in areas.indexed)
              _fila(ctx, areaId: a.id, titulo: a.nombre, detalle: 'Solo quienes están en el área', elegido: !empresa && areaId == a.id, primera: !puedeEmpresa && i == 0),
          ],
        ),
      ),
    );
    if (r != null) alElegir(r.$1, r.$2);
  }
}

/// `.rxbar`: la barra flotante con las cinco reacciones; cada una entra con resorte.
class _BarraReacciones extends StatelessWidget {
  const _BarraReacciones({required this.mia, required this.alElegir});
  final String? mia;
  final ValueChanged<String> alElegir;
  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white,
    borderRadius: BorderRadius.circular(999),
    elevation: 10,
    shadowColor: const Color(0x3814285A),
    child: Container(
      padding: const EdgeInsets.all(6),
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(999), border: Border.all(color: AppColors.line)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final (i, e) in emojisRapidos.indexed)
            TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: 1),
              duration: Duration(milliseconds: 350 + i * 40),
              curve: AppCurves.spring,
              builder: (_, t, child) => Opacity(opacity: t.clamp(0.0, 1.0), child: Transform.translate(offset: Offset(0, 12 * (1 - t)), child: Transform.scale(scale: .4 + .6 * t, child: child))),
              child: Semantics(
                button: true,
                label: 'Reaccionar con $e',
                child: InkWell(
                  onTap: () => alElegir(e),
                  customBorder: const CircleBorder(),
                  child: Container(
                    width: 42,
                    height: 42,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: mia == e ? AppColors.blueBg : null),
                    child: Text(e, style: const TextStyle(fontSize: 26)),
                  ),
                ),
              ),
            ),
        ],
      ),
    ),
  );
}

/// `bh`: el corazon de 110 del doble toque, 0,9 s.
class _CorazonGrande extends StatelessWidget {
  const _CorazonGrande({required this.animacion});
  final Animation<double> animacion;
  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: AnimatedBuilder(
      animation: animacion,
      builder: (_, _) {
        final t = animacion.value;
        if (t == 0 || t == 1) return const SizedBox.shrink();
        double escala;
        double opacidad = 1;
        double dy = 0;
        if (t < .15) {
          escala = 1.15 * (t / .15);
          opacidad = t / .15;
        } else if (t < .35) {
          escala = 1.15 - .2 * ((t - .15) / .2);
        } else if (t < .6) {
          escala = .95 + .05 * ((t - .35) / .25);
        } else {
          escala = 1;
          final k = (t - .6) / .4;
          dy = -30 * k;
          opacidad = 1 - k;
        }
        return Opacity(
          opacity: opacidad.clamp(0.0, 1.0),
          child: Transform.translate(offset: Offset(0, dy), child: Transform.scale(scale: escala, child: const Icon(Icons.favorite_rounded, size: 110, color: Colors.white))),
        );
      },
    ),
  );
}

/// `.ytv`: la miniatura 16:9 del video de YouTube con el boton de reproducir; abre YouTube.
class _Video extends StatelessWidget {
  const _Video({required this.id, required this.titulo, required this.alTocar});
  final String id;
  final String titulo;
  final VoidCallback alTocar;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: 'Reproducir video: $titulo',
    child: GestureDetector(
      onTap: alTocar,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: AspectRatio(
          aspectRatio: 16 / 9,
          child: Stack(
            fit: StackFit.expand,
            alignment: Alignment.center,
            children: [
              const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF123C86), AppColors.blue, Color(0xFF2F6FDB)], stops: [0, .55, 1]))),
              Image.network('https://img.youtube.com/vi/$id/hqdefault.jpg', fit: BoxFit.cover, errorBuilder: (_, _, _) => const SizedBox.shrink()),
              const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0x00000000), Color(0x73000000)], stops: [.5, 1]))),
              Center(
                child: Container(
                  width: 64,
                  height: 64,
                  padding: const EdgeInsets.only(left: 4),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .95), shape: BoxShape.circle, boxShadow: const [BoxShadow(color: Color(0x40000000), blurRadius: 24, offset: Offset(0, 8))]),
                  child: const Icon(Icons.play_arrow_rounded, size: 34, color: Color(0xFFE5252A)),
                ),
              ),
              Positioned(
                left: 12,
                right: 64,
                bottom: 10,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('YOUTUBE', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .6, color: Colors.white70)),
                    Text(titulo, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: Colors.white)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// `.pin`-dentro de la publicacion: lectura obligatoria con "Leido por X de Y" y el boton.
class _BloqueLectura extends StatelessWidget {
  const _BloqueLectura({required this.anuncio});
  final Anuncio anuncio;
  @override
  Widget build(BuildContext context) {
    final l = anuncio.lectura;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      decoration: BoxDecoration(color: AppColors.sky, borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFFCFDDF8))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.push_pin_rounded, size: 12, color: AppColors.blue),
              SizedBox(width: 5),
              Text('FIJADO · LECTURA OBLIGATORIA', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, letterSpacing: .66, color: AppColors.blue)),
            ],
          ),
          if (l != null) ...[const SizedBox(height: 8), _BarraLectura(l: l)],
          const SizedBox(height: 8),
          _BotonConfirmarLectura(anuncio: anuncio),
        ],
      ),
    );
  }
}

/// `.evm`: la mini hoja de calendario, "Mañana · 11:30", el lugar, cuanto falta, "N van" y "Asistiré / ✓ Asistirás".
class _CajaEvento extends StatelessWidget {
  const _CajaEvento({required this.anuncio, required this.alAsistir});
  final Anuncio anuncio;
  final VoidCallback alAsistir;

  /// El ultimo dia del evento (o el unico), en hora local.
  DateTime _ultimoDia(DateTime d) => anuncio.eventoHasta == null ? d : DateTime.parse(anuncio.eventoHasta!).toLocal();

  /// "faltan 4 días", "en curso" (ya empezo y no termino) o nada si ya paso.
  String? _estado(DateTime d) {
    final ahora = DateTime.now();
    if (ahora.isBefore(d)) {
      final dif = d.difference(ahora);
      if (dif.inMinutes < 60) return 'faltan ${dif.inMinutes} min';
      if (dif.inHours < 48) return 'faltan ${dif.inHours} h';
      return 'faltan ${dif.inDays} días';
    }
    final h = _ultimoDia(d);
    return ahora.isAfter(DateTime(h.year, h.month, h.day, 23, 59, 59)) ? null : 'en curso';
  }

  /// "Hoy · 11:30"; entre dos fechas, "23 – 25 oct · 11:30"; sin hora si es de todo el dia.
  String _cuando(DateTime d) {
    final h = _ultimoDia(d);
    final dias = iso(h) != iso(d) ? rangoCorto(iso(d), iso(h)) : cuandoDia(d, DateTime.now());
    return d.hour != 0 || d.minute != 0 ? '$dias · ${hora(anuncio.eventoFecha!)}' : dias;
  }

  @override
  Widget build(BuildContext context) {
    final d = DateTime.parse(anuncio.eventoFecha!).toLocal();
    final detalles = [
      ?anuncio.eventoLugar,
      ?_estado(d),
      if (anuncio.van > 0) '${anuncio.van} ${anuncio.van == 1 ? 'va' : 'van'}',
    ].join(' · ');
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
                Text(_cuando(d), style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
                if (detalles.isNotEmpty) Text(detalles, style: const TextStyle(fontSize: 12.5, color: AppColors.mute), maxLines: 2, overflow: TextOverflow.ellipsis),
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
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(14)),
                          child: Text.rich(
                            TextSpan(children: [TextSpan(text: '${c.de}\n', style: const TextStyle(fontWeight: FontWeight.w800)), TextSpan(text: c.cuerpo)]),
                            style: const TextStyle(fontSize: 13.5, height: 1.45),
                          ),
                        ),
                        Padding(padding: const EdgeInsets.only(left: 4, top: 3), child: Text(hace(c.creado), style: AppText.pie)),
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

// ---------------------------------------------------------------- publicar

/// Publicar un anuncio (hoja): titulo, texto, para quien, evento, encuesta, lectura obligatoria y fotos.
Future<void> mostrarPublicar(BuildContext context, WidgetRef ref, {bool evento = false, bool encuesta = false, bool conFoto = false}) {
  return mostrarHoja<void>(context, titulo: 'Publicar', constructor: (_) => _Publicar(ref: ref, evento: evento, encuesta: encuesta, conFoto: conFoto));
}

class _Publicar extends StatefulWidget {
  const _Publicar({required this.ref, required this.evento, required this.encuesta, required this.conFoto});
  final WidgetRef ref;
  final bool evento;
  final bool encuesta;
  final bool conFoto;
  @override
  State<_Publicar> createState() => _PublicarState();
}

class _PublicarState extends State<_Publicar> {
  final _titulo = TextEditingController();
  final _cuerpo = TextEditingController();
  final _lugar = TextEditingController();
  int? _areaId;
  bool _empresa = true;
  late bool _evento = widget.evento;
  /// Las fechas del evento (YYYY-MM-DD): el primer dia y, si dura mas, el ultimo.
  String? _desde;
  String? _hasta;
  TimeOfDay _hora = const TimeOfDay(hour: 10, minute: 0);
  late bool _encuesta = widget.encuesta;
  final _opciones = [TextEditingController(), TextEditingController()];
  DateTime? _cierra;
  bool _lecturaObligatoria = false;
  final _fotos = <Uint8List>[];
  bool _enviando = false;
  /// "¿Qué quieres publicar?" (plan de Anuncios, fase 3): texto, fondo, fotos, video, evento o encuesta.
  late String _tipo = widget.encuesta ? 'encuesta' : widget.evento ? 'evento' : widget.conFoto ? 'fotos' : 'texto';
  /// "Texto con fondo" (ADR-078): un fondo de la marca (nombre) o un color propio (#rrggbb), y el color del texto.
  String _fondo = 'azul';
  String _colorTexto = '#ffffff';

  static const _tipos = [
    ('texto', 'Texto', Icons.notes_rounded),
    ('fondo', 'Con fondo', Icons.palette_outlined),
    ('fotos', 'Fotos', Icons.image_outlined),
    ('video', 'Video', Icons.play_circle_outline_rounded),
    ('evento', 'Evento', Icons.event_outlined),
    ('encuesta', 'Encuesta', Icons.bar_chart_rounded),
  ];

  @override
  void initState() {
    super.initState();
    if (widget.conFoto) WidgetsBinding.instance.addPostFrameCallback((_) => _foto());
  }

  void _elegirTipo(String t) {
    setState(() {
      _tipo = t;
      if (t == 'evento') _evento = true;
      if (t == 'encuesta') _encuesta = true;
      if (t == 'fondo') {
        _evento = false;
        _encuesta = false;
        _fotos.clear();
      }
    });
    if (t == 'fotos' && _fotos.isEmpty) _foto();
  }

  Future<void> _foto() async {
    final x = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1600, imageQuality: 80);
    if (x == null) return;
    final b = await x.readAsBytes();
    if (mounted) setState(() => _fotos.add(b));
  }

  Future<void> _publicar() async {
    final conFondo = _tipo == 'fondo';
    final mensaje = _cuerpo.text.trim();
    // El texto con fondo no necesita título: se arma con el principio del mensaje.
    final titulo = _titulo.text.trim().isNotEmpty ? _titulo.text.trim() : (conFondo ? mensaje.replaceAll(RegExp(r'\s+'), ' ').substring(0, mensaje.length.clamp(0, 60)) : '');
    if (titulo.isEmpty || mensaje.isEmpty) {
      mostrarToast(context, conFondo ? 'Escribe el mensaje' : 'Escribe el título y el texto');
      return;
    }
    if (conFondo && mensaje.length > 280) {
      mostrarToast(context, 'El texto con fondo va hasta 280 letras');
      return;
    }
    final opciones = _opciones.map((c) => c.text.trim()).where((t) => t.isNotEmpty).toList();
    if (_encuesta && opciones.length < 2) {
      mostrarToast(context, 'La encuesta necesita al menos 2 opciones');
      return;
    }
    setState(() => _enviando = true);
    try {
      DateTime? cuando;
      DateTime? hastaCuando;
      if (_evento && _desde != null) {
        final d = deIso(_desde!);
        cuando = DateTime(d.year, d.month, d.day, _hora.hour, _hora.minute);
        if (_hasta != null) {
          // El ultimo dia, a la misma hora (la API lo guarda como null si es el mismo dia)
          final h = deIso(_hasta!);
          hastaCuando = DateTime(h.year, h.month, h.day, _hora.hour, _hora.minute);
        }
      }
      await widget.ref.read(apiProvider).post('/anuncios', {
        'titulo': titulo,
        'cuerpo': mensaje,
        'areaId': _empresa ? null : _areaId,
        'lecturaObligatoria': _lecturaObligatoria,
        if (conFondo) 'fondo': _fondo,
        if (conFondo) 'colorTexto': _colorTexto,
        if (_fotos.isNotEmpty) 'fotos': [for (final f in _fotos) {'mime': 'image/jpeg', 'base64': base64Encode(f)}],
        if (cuando != null) 'eventoFecha': cuando.toUtc().toIso8601String(),
        if (hastaCuando != null) 'eventoHasta': hastaCuando.toUtc().toIso8601String(),
        if (_evento && _lugar.text.trim().isNotEmpty) 'eventoLugar': _lugar.text.trim(),
        if (_encuesta)
          'encuesta': {
            'opciones': opciones,
            'cierra': _cierra == null ? null : DateTime(_cierra!.year, _cierra!.month, _cierra!.day, 23, 59).toUtc().toIso8601String(),
          },
      });
      widget.ref.read(usoProvider).accion('anuncio.publicar', detalle: conFondo ? 'fondo' : _encuesta ? 'encuesta' : (_evento ? 'evento' : (_fotos.isNotEmpty ? 'foto' : 'texto')));
      widget.ref.invalidate(feedProvider);
      widget.ref.invalidate(areasAnunciosProvider);
      if (mounted) {
        Navigator.of(context).pop();
        mostrarToast(context, '“$titulo” publicado');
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
        // Paso 1: que quieres publicar
        Campo(
          etiqueta: '¿Qué quieres publicar?',
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [for (final (k, n, _) in _tipos) ChipElegible(n, elegida: _tipo == k, alTocar: () => _elegirTipo(k))],
          ),
        ),
        const SizedBox(height: 14),
        Campo(etiqueta: _tipo == 'fondo' ? 'Título (opcional)' : 'Título', child: Entrada(controlador: _titulo, hint: _tipo == 'fondo' ? 'Si no, va el principio del mensaje' : 'De qué se trata', autofocus: _tipo != 'fondo')),
        const SizedBox(height: 14),
        Campo(
          etiqueta: _tipo == 'fondo' ? 'Mensaje (hasta 280 letras)' : 'Texto',
          child: Entrada(
            controlador: _cuerpo,
            lineas: _tipo == 'fondo' ? 3 : 4,
            hint: _tipo == 'fondo' ? 'Corto y claro: se lee de un vistazo' : _tipo == 'video' ? 'Pega el enlace de YouTube y, si quieres, un texto' : 'Cuéntale al equipo… (pega un enlace de YouTube para un video)',
            alCambiar: (_) => setState(() {}),
          ),
        ),
        const SizedBox(height: 14),
        if (_tipo == 'fondo') ...[
          // "Texto con fondo" (ADR-078): los fondos de la marca, colores propios, el color del texto y como se va a ver
          Campo(
            etiqueta: 'Fondo',
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final f in fondosAnuncio.entries) _Muestra(fondo: f.key, elegida: _fondo == f.key, etiqueta: f.value.nombre, alTocar: () => setState(() => _fondo = f.key)),
                for (final c in coloresPropios) _Muestra(fondo: c, elegida: _fondo == c, etiqueta: 'Color $c', alTocar: () => setState(() => _fondo = c)),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Campo(
            etiqueta: 'Color del texto',
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [for (final c in coloresTexto) _Muestra(fondo: c, elegida: _colorTexto == c, etiqueta: 'Texto $c', chica: true, alTocar: () => setState(() => _colorTexto = c))],
            ),
          ),
          const SizedBox(height: 10),
          Campo(etiqueta: 'Así se va a ver', child: TextoFondo(texto: _cuerpo.text.trim().isEmpty ? 'Tu mensaje, corto y claro' : _cuerpo.text.trim(), fondo: _fondo, colorTexto: _colorTexto)),
          const SizedBox(height: 14),
        ],
        // "Para quién" como el selector de Solicitudes (2026-10-20): una barra con ícono y flecha
        // que abre la lista; sin pastillas
        Campo(
          etiqueta: 'Para quién',
          child: _SelectorDestino(
            empresa: _empresa,
            areaId: _areaId,
            puedeEmpresa: destinos?.empresa ?? false,
            areas: areas,
            colores: {for (final a in widget.ref.read(areasAnunciosProvider).value ?? const []) a.id: a.color},
            alElegir: (empresa, areaId) => setState(() {
              _empresa = empresa;
              if (areaId != null) _areaId = areaId;
            }),
          ),
        ),
        const SizedBox(height: 14),
        if (_tipo != 'fondo') ...[
        Row(
          children: [
            const Expanded(child: Text('Es un evento', style: TextStyle(fontWeight: FontWeight.w800))),
            Interruptor(valor: _evento, etiqueta: 'Es un evento', alCambiar: (v) => setState(() => _evento = v)),
          ],
        ),
        if (_evento) ...[
          const SizedBox(height: 10),
          // El calendario de Solicitudes: un dia, o el primero y el ultimo si dura mas (2026-10-19)
          RangeCalendar(
            hoy: iso(DateTime.now()),
            desde: _desde,
            hasta: _hasta,
            permitirFinde: true,
            cuentaHabiles: false,
            mesesAdelante: 12,
            alCambiar: (a, b) => setState(() {
              _desde = a;
              _hasta = b;
            }),
          ),
          const SizedBox(height: 10),
          Campo(
            etiqueta: 'Hora',
            child: Boton(
              '${_hora.hour.toString().padLeft(2, '0')}:${_hora.minute.toString().padLeft(2, '0')}',
              alTocar: () async {
                final h = await showTimePicker(context: context, initialTime: _hora);
                if (h != null) setState(() => _hora = h);
              },
            ),
          ),
          const SizedBox(height: 10),
          Campo(etiqueta: 'Lugar', child: Entrada(controlador: _lugar, hint: 'Sala de reuniones')),
        ],
        const SizedBox(height: 12),
        Row(
          children: [
            const Expanded(child: Text('Es una encuesta', style: TextStyle(fontWeight: FontWeight.w800))),
            Interruptor(valor: _encuesta, etiqueta: 'Es una encuesta', alCambiar: (v) => setState(() => _encuesta = v)),
          ],
        ),
        if (_encuesta) ...[
          const SizedBox(height: 8),
          for (final (i, c) in _opciones.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: [
                  Expanded(child: Entrada(controlador: c, hint: 'Opción ${i + 1}')),
                  if (_opciones.length > 2) BotonIcono(Icons.close_rounded, etiqueta: 'Quitar opción', tam: 18, alTocar: () => setState(() => _opciones.removeAt(i))),
                ],
              ),
            ),
          Row(
            children: [
              if (_opciones.length < 5) Enlace('+ Otra opción', alTocar: () => setState(() => _opciones.add(TextEditingController()))),
              const Spacer(),
              Enlace(
                _cierra == null ? 'Sin cierre' : 'Cierra el ${diaCorto(iso(_cierra!))}',
                alTocar: () async {
                  final d = await showDatePicker(context: context, initialDate: DateTime.now().add(const Duration(days: 3)), firstDate: DateTime.now(), lastDate: DateTime(2035));
                  if (d != null) setState(() => _cierra = d);
                },
              ),
            ],
          ),
        ],
        ],
        const SizedBox(height: 12),
        Row(
          children: [
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Lectura obligatoria', style: TextStyle(fontWeight: FontWeight.w800)),
                  Text('Cada persona confirma que lo leyó', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute)),
                ],
              ),
            ),
            Interruptor(valor: _lecturaObligatoria, etiqueta: 'Lectura obligatoria', alCambiar: (v) => setState(() => _lecturaObligatoria = v)),
          ],
        ),
        const SizedBox(height: 14),
        if (_tipo != 'fondo' && _tipo != 'encuesta') ...[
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
        ],
        const SizedBox(height: 18),
        Boton('Publicar', primario: true, alto: 50, ancho: double.infinity, cargando: _enviando, alTocar: _enviando ? null : _publicar),
      ],
    );
  }
}

/// Una muestra de fondo o de color para elegir, con el tilde en la elegida.
class _Muestra extends StatelessWidget {
  const _Muestra({required this.fondo, required this.elegida, required this.etiqueta, required this.alTocar, this.chica = false});
  final String fondo;
  final bool elegida;
  final String etiqueta;
  final VoidCallback alTocar;
  final bool chica;
  @override
  Widget build(BuildContext context) {
    final tam = chica ? 30.0 : 38.0;
    return Semantics(
      button: true,
      selected: elegida,
      label: etiqueta,
      child: InkWell(
        onTap: alTocar,
        customBorder: const CircleBorder(),
        child: Container(
          width: tam,
          height: tam,
          decoration: decoracionFondo(fondo).copyWith(
            shape: BoxShape.circle,
            borderRadius: null,
            border: Border.all(color: elegida ? AppColors.blue : AppColors.line, width: elegida ? 3 : 1),
          ),
          child: elegida ? Icon(Icons.check_rounded, size: chica ? 14 : 18, color: colorDeHex(fondo) == const Color(0xFFF6F9FF) || fondo == '#ffffff' ? AppColors.ink : Colors.white) : null,
        ),
      ),
    );
  }
}
