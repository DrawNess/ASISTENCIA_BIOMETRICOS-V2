import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../shell/shell_page.dart';

/// Buscar: anuncios por texto (GET /anuncios?q=) y mis solicitudes por numero o tipo.
class BuscarPage extends ConsumerStatefulWidget {
  const BuscarPage({super.key});
  @override
  ConsumerState<BuscarPage> createState() => _BuscarPageState();
}

class _BuscarPageState extends ConsumerState<BuscarPage> {
  final _q = TextEditingController();
  Timer? _debounce;
  List<Anuncio>? _anuncios;
  bool _buscando = false;

  void _cambio(String v) {
    _debounce?.cancel();
    if (v.trim().length < 2) {
      setState(() => _anuncios = null);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 350), () async {
      setState(() => _buscando = true);
      try {
        final r = await ref.read(apiProvider).get<List<dynamic>>('/anuncios', query: {'q': v.trim(), 'limite': '20'});
        if (mounted) setState(() => _anuncios = lista(r).map(Anuncio.desde).toList());
      } catch (_) {
        if (mounted) setState(() => _anuncios = const []);
      } finally {
        if (mounted) setState(() => _buscando = false);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final q = _q.text.trim().toLowerCase();
    final permisos = (ref.watch(misPermisosProvider).value ?? const <Permiso>[])
        .where((p) => q.length >= 2 && (p.id.toString().padLeft(6, '0').contains(q) || p.tipoTexto.toLowerCase().contains(q) || p.motivo.toLowerCase().contains(q)))
        .toList();
    return PaginaConBarra(
      titulo: 'Buscar',
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 84 + 24),
        children: [
          Entrada(controlador: _q, hint: 'Anuncios, solicitudes…', autofocus: true, alCambiar: _cambio),
          const SizedBox(height: 16),
          if (q.length < 2)
            const Vacio('Escribe un nombre o número de solicitud.', margin: EdgeInsets.zero)
          else ...[
            if (permisos.isNotEmpty) ...[
              const Text('Mis solicitudes', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: AppColors.blue)),
              const SizedBox(height: 8),
              for (final p in permisos)
                AppCard(
                  margin: const EdgeInsets.only(bottom: 8),
                  alTocar: () => context.go('/registro/permisos'),
                  child: Row(
                    children: [
                      Expanded(child: Text('${p.tipoTexto} · ${rangoCorto(p.desde, p.hasta)}', style: const TextStyle(fontWeight: FontWeight.w800))),
                      Text('Nº ${p.id.toString().padLeft(6, '0')}', style: AppText.secundarioChico),
                    ],
                  ),
                ),
              const SizedBox(height: 12),
            ],
            const Text('Anuncios', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: AppColors.blue)),
            const SizedBox(height: 8),
            if (_buscando)
              const Cargando(alto: 60)
            else if (_anuncios == null || _anuncios!.isEmpty)
              const Vacio('Ningún anuncio con ese texto.', margin: EdgeInsets.zero)
            else
              for (final a in _anuncios!)
                AppCard(
                  margin: const EdgeInsets.only(bottom: 8),
                  alTocar: () => context.go('/anuncios?id=${a.id}'),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(a.titulo, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.blue)),
                      Text('${a.autor} · ${hace(a.creado)}', style: AppText.secundarioChico),
                      const SizedBox(height: 4),
                      Text(a.cuerpo, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, height: 1.4)),
                    ],
                  ),
                ),
          ],
        ],
      ),
    );
  }
}
