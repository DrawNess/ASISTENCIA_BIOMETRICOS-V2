import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';
import '../../core/widgets/widgets.dart';
import '../shell/shell_page.dart';

/// Términos de uso y aviso de privacidad (ADR-084). Al primer ingreso, si la
/// persona no los aceptó ya en la web, es obligatoria: el texto completo, hay
/// que llegar al final y marcar la casilla para que "Acepto y continuar" se
/// encienda. Con [soloLectura] es la misma pantalla, desde Configuración.
class TerminosPage extends ConsumerStatefulWidget {
  const TerminosPage({super.key, this.soloLectura = false});
  final bool soloLectura;

  @override
  ConsumerState<TerminosPage> createState() => _TerminosPageState();
}

class _TerminosPageState extends ConsumerState<TerminosPage> {
  Json? _texto;
  String? _error;
  bool _llegoAlFinal = false;
  bool _acepta = false;
  bool _enviando = false;
  final _scroll = ScrollController();

  static const _p = TextStyle(fontSize: 13.5, height: 1.5, color: AppColors.ink2);

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_revisarFinal);
    _cargar();
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _cargar() async {
    setState(() {
      _error = null;
      _texto = null;
      _llegoAlFinal = false;
      _acepta = false;
    });
    try {
      final r = await ref.read(apiProvider).get<Json>('/terminos');
      if (!mounted) return;
      setState(() => _texto = Map<String, dynamic>.from(r['texto'] as Map));
      // Si el texto entra entero en la pantalla, no hay nada que desplazar.
      WidgetsBinding.instance.addPostFrameCallback((_) => _revisarFinal());
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    }
  }

  void _revisarFinal() {
    if (_llegoAlFinal || !_scroll.hasClients || !mounted) return;
    final p = _scroll.position;
    if (p.pixels >= p.maxScrollExtent - 8) setState(() => _llegoAlFinal = true);
  }

  Future<void> _aceptar() async {
    final version = texto(_texto?['version']);
    if (version == null || _enviando) return;
    setState(() => _enviando = true);
    try {
      await ref.read(apiProvider).post('/terminos/aceptar', {'version': version});
      await ref.read(sesionProvider.notifier).terminosAceptados();
      if (mounted) context.go('/inicio');
    } catch (e) {
      if (!mounted) return;
      mostrarToast(context, describirError(e));
      // Cambió el texto mientras leía: se vuelve a leer el vigente.
      if (codigoDe(e) == 403) _cargar();
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final lectura = widget.soloLectura;
    final cuerpo = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!lectura) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 6, 22, 0),
            child: Row(
              children: [
                const Image(image: AssetImage('assets/img/logo_gx.png'), height: 16),
                const SizedBox(width: 10),
                Text('ANTES DE EMPEZAR', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, letterSpacing: 1.4, color: AppColors.mute)),
              ],
            ),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(22, 10, 22, 4),
            child: Text('Términos y condiciones', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, height: 1.1, color: AppColors.ink)),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 0, 22, 12),
            child: Text('Léelos y acéptalos una sola vez. Después los encuentras en Configuración.', style: AppText.secundario.copyWith(fontSize: 13.5)),
          ),
        ],
        Expanded(
          child: Padding(
            padding: EdgeInsets.fromLTRB(22, lectura ? 8 : 0, 22, lectura ? 24 : 0),
            child: Container(
              decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.line)),
              clipBehavior: Clip.antiAlias,
              child: _texto == null
                  ? Center(
                      child: _error == null
                          ? const CircularProgressIndicator()
                          : Padding(
                              padding: const EdgeInsets.all(20),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(_error!, textAlign: TextAlign.center, style: _p),
                                  const SizedBox(height: 10),
                                  Boton('Reintentar', primario: true, mini: true, alTocar: _cargar),
                                ],
                              ),
                            ),
                    )
                  : ListView(controller: _scroll, padding: const EdgeInsets.fromLTRB(14, 4, 14, 14), children: _secciones(_texto!)),
            ),
          ),
        ),
        if (!lectura) _pie(),
      ],
    );
    if (lectura) return PaginaConBarra(titulo: 'Términos y privacidad', child: cuerpo);
    // Obligatoria: sin barra, sin volver atrás.
    return PopScope(
      canPop: false,
      child: Scaffold(backgroundColor: AppColors.surface, body: SafeArea(child: cuerpo)),
    );
  }

  Widget _pie() => Container(
    padding: const EdgeInsets.fromLTRB(22, 10, 22, 16),
    decoration: const BoxDecoration(color: AppColors.surface, border: Border(top: BorderSide(color: AppColors.line))),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Icon(_llegoAlFinal ? Icons.check_rounded : Icons.arrow_downward_rounded, size: 16, color: _llegoAlFinal ? AppColors.grn : AppColors.mute),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                _llegoAlFinal ? 'Llegaste al final. Marca la casilla para aceptar.' : 'Lee hasta el final para poder aceptar.',
                style: TextStyle(fontSize: 12.5, color: _llegoAlFinal ? AppColors.grnInk : AppColors.mute),
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        InkWell(
          onTap: _llegoAlFinal ? () => setState(() => _acepta = !_acepta) : null,
          borderRadius: BorderRadius.circular(8),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 22,
                  height: 22,
                  decoration: BoxDecoration(
                    color: _acepta ? AppColors.blue : AppColors.surface,
                    borderRadius: BorderRadius.circular(7),
                    border: Border.all(color: _llegoAlFinal ? AppColors.blue : AppColors.line, width: 2),
                  ),
                  child: _acepta ? const Icon(Icons.check_rounded, size: 16, color: Colors.white) : null,
                ),
                const SizedBox(width: 10),
                const Expanded(child: Text('Leí y acepto los términos de uso y el aviso de privacidad.', style: TextStyle(fontSize: 13, height: 1.35))),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Boton(
          'Acepto y continuar',
          primario: true,
          alto: 50,
          ancho: double.infinity,
          cargando: _enviando,
          icono: const Icon(Icons.arrow_forward_rounded),
          alTocar: _llegoAlFinal && _acepta && !_enviando ? _aceptar : null,
        ),
        const SizedBox(height: 6),
        Text('Sin aceptar no se puede usar la app.', textAlign: TextAlign.center, style: TextStyle(fontSize: 11.5, color: AppColors.mute)),
      ],
    ),
  );

  /// El texto por secciones: párrafos, puntos y la tabla de datos fila por fila (en el celular no entra en columnas).
  List<Widget> _secciones(Json t) {
    final out = <Widget>[];
    final intro = texto(t['intro']);
    if (intro != null) out.add(Padding(padding: const EdgeInsets.only(top: 10), child: Text(intro, style: _p)));
    for (final s in (t['secciones'] as List? ?? const [])) {
      final sec = Map<String, dynamic>.from(s as Map);
      out.add(
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 4),
          child: Text(texto(sec['titulo']) ?? '', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: AppColors.ink)),
        ),
      );
      for (final p in textos(sec['parrafos'])) {
        out.add(Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(p, style: _p)));
      }
      for (final i in textos(sec['items'])) {
        out.add(
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [const Text('•  ', style: _p), Expanded(child: Text(i, style: _p))],
            ),
          ),
        );
      }
      final tabla = sec['tabla'];
      if (tabla is Map) {
        final cab = textos(tabla['cabecera']);
        for (final f in (tabla['filas'] as List? ?? const [])) {
          final celdas = textos(f);
          out.add(
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.line)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (var k = 0; k < celdas.length; k++)
                    Padding(
                      padding: EdgeInsets.only(top: k == 0 ? 0 : 6),
                      child: Text.rich(
                        TextSpan(
                          style: _p,
                          children: [
                            TextSpan(text: '${k < cab.length ? cab[k] : ''}: ', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)),
                            TextSpan(text: celdas[k]),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          );
        }
      }
    }
    out.add(
      Padding(
        padding: const EdgeInsets.only(top: 16),
        child: Text(
          '${texto(t['responsable']) ?? ''} · ${texto(t['contacto']) ?? ''} · Versión del ${_fechaLarga(texto(t['version']) ?? '')}',
          style: AppText.secundarioChico,
        ),
      ),
    );
    return out;
  }
}

const _meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/// "2026-10-22" → "22 de octubre de 2026".
String _fechaLarga(String iso) {
  final p = iso.split('-');
  if (p.length < 3) return iso;
  final m = int.tryParse(p[1]) ?? 0;
  if (m < 1 || m > 12) return iso;
  return '${int.tryParse(p[2]) ?? p[2]} de ${_meses[m - 1]} de ${p[0]}';
}
