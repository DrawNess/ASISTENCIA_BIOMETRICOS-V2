import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../app/tema.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/mi_dia.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import '../asistencia/asistencia_page.dart' show abrirDia;
import 'datos_page.dart';

final _versionProvider = FutureProvider<String>((ref) async {
  final i = await PackageInfo.fromPlatform();
  return '${i.version} (${i.buildNumber})';
});

/// Mi perfil como Instagram (maqueta, pantalla 3): mis cifras, mis datos,
/// destacados y, abajo, mi asistencia del mes, mis permisos y mis vacaciones.
class PerfilPage extends ConsumerStatefulWidget {
  const PerfilPage({super.key});
  @override
  ConsumerState<PerfilPage> createState() => _PerfilPageState();
}

class _PerfilPageState extends ConsumerState<PerfilPage> {
  int _pestana = 0;
  String? _mes;

  void _menu() {
    final u = ref.read(usuarioProvider)!;
    final servidor = ref.read(sesionProvider).servidor;
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (ctx) {
        Widget item(IconData i, String t, VoidCallback f, {Color? color}) => ListTile(
          leading: Icon(i, color: color ?? Gx.tinta),
          title: Text(
            t,
            style: TextStyle(fontWeight: FontWeight.w700, color: color),
          ),
          onTap: () {
            Navigator.pop(ctx);
            f();
          },
        );
        return SafeArea(
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                item(Icons.badge_outlined, 'Mis datos', () => context.push('/perfil/datos')),
                item(Icons.notifications_none_rounded, 'Avisos', () => context.push('/avisos')),
                if (u.revisaMarcasFuera)
                  item(
                    Icons.location_on_outlined,
                    'Marcas de afuera de mi gente',
                    () => context.push('/perfil/equipo'),
                  ),
                if (u.tiene('marcas.fuera.revisar'))
                  item(Icons.phone_android_rounded, 'Celulares', () => context.push('/perfil/celulares')),
                item(Icons.password_rounded, 'Cambiar la contraseña', () => context.push('/perfil/clave')),
                item(Icons.logout_rounded, 'Cerrar sesión', () async {
                  if (await confirmar(
                    context,
                    titulo: 'Cerrar sesión',
                    texto: 'Vas a tener que entrar de nuevo con tu contraseña.',
                    boton: 'Salir',
                  )) {
                    await ref.read(sesionProvider.notifier).salir();
                  }
                }, color: Gx.peligro),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                  child: Text(
                    'Versión ${ref.read(_versionProvider).value ?? ''} · ${servidor.replaceFirst(RegExp(r'^https?://'), '')}',
                    style: const TextStyle(color: Gx.apagado, fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  void _masAcciones() {
    final u = ref.read(usuarioProvider)!;
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.beach_access_outlined),
              title: const Text('Pedir vacaciones'),
              onTap: () {
                Navigator.pop(ctx);
                context.push('/solicitudes/nueva?que=vacacion');
              },
            ),
            if (u.tiene('adelantos.pedir'))
              ListTile(
                leading: const Icon(Icons.payments_outlined),
                title: const Text('Pedir un anticipo'),
                onTap: () {
                  Navigator.pop(ctx);
                  context.push('/solicitudes/nueva?que=anticipo');
                },
              ),
            if (u.tiene('prestamos.pedir'))
              ListTile(
                leading: const Icon(Icons.account_balance_wallet_outlined),
                title: const Text('Pedir un préstamo'),
                onTap: () {
                  Navigator.pop(ctx);
                  context.push('/solicitudes/nueva?que=prestamo');
                },
              ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    if (u == null) return const Scaffold(body: Cargando());
    final ficha = ref.watch(miFichaProvider).value;
    final miDia = ref.watch(miDiaProvider).value;
    final vac = ref.watch(vacacionesProvider).value;
    final hoy = ref.watch(hoyProvider).value;
    final r = miDia?.resumen;
    final noLeidas = ref.watch(resumenAvisosProvider).value?.noLeidas ?? 0;
    final usuario = u.email.split('@').first;

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: GestureDetector(
          onTap: _menu,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: Text(
                  usuario,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900),
                ),
              ),
              const Icon(Icons.keyboard_arrow_down_rounded),
            ],
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'Avisos',
            onPressed: () => context.push('/avisos'),
            icon: Badge(
              isLabelVisible: noLeidas > 0,
              smallSize: 9,
              backgroundColor: Gx.corazon,
              child: const Icon(Icons.notifications_none_rounded, size: 27),
            ),
          ),
          IconButton(tooltip: 'Menú', onPressed: _menu, icon: const Icon(Icons.menu_rounded, size: 27)),
          const SizedBox(width: 4),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          refrescarTodo(ref);
          ref.invalidate(miFichaProvider);
          ref.invalidate(miDiaProvider);
        },
        child: ListView(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 12),
              child: Row(
                children: [
                  GestureDetector(
                    onTap: () => context.push('/historia/mi-dia'),
                    child: Anillo(
                      tam: 90,
                      fondo: Gx.azulSuave,
                      child: Avatar(nombre: ficha?.nombre ?? u.nombre, foto: ficha?.fotoUrl, tam: 78),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Row(
                      children: [
                        _Cifra(vac != null && vac.vinculado ? dias(vac.saldo) : '-', 'días vacación'),
                        _Cifra(
                          '${r?.retrasoMinutos ?? 0} min',
                          'retraso mes',
                          color: (r?.retrasoMinutos ?? 0) > 0 ? Gx.aviso : Gx.tinta,
                        ),
                        _Cifra(dias(r?.permisosDias ?? 0), 'permisos mes'),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(ficha?.nombre ?? u.nombre, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                  if (ficha != null)
                    Text(
                      [ficha.cargo, ficha.area, ficha.sucursal].whereType<String>().join(' · '),
                      style: const TextStyle(fontSize: 14, color: Gx.apagado, height: 1.4),
                    ),
                  if (ficha?.jefeDirecto != null)
                    Text.rich(
                      TextSpan(
                        text: 'Reporta a ',
                        children: [
                          TextSpan(
                            text: ficha!.jefeDirecto,
                            style: const TextStyle(fontWeight: FontWeight.w800),
                          ),
                        ],
                      ),
                      style: const TextStyle(fontSize: 14, height: 1.4),
                    ),
                  if (miDia?.turnoTexto != null)
                    Text('Turno ${miDia!.turnoTexto}', style: const TextStyle(fontSize: 14, height: 1.4)),
                ],
              ),
            ),
            if (u.empleadoId != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
                child: Row(
                  children: [
                    Expanded(child: BotonGris('Mis fichajes', alTocar: () => context.push('/perfil/fichajes'))),
                    const SizedBox(width: 6),
                    Expanded(child: BotonGris('Solicitar ausencia', alTocar: () => context.push('/solicitudes/nueva'))),
                    const SizedBox(width: 6),
                    SizedBox(
                      width: 36,
                      child: BotonGris('', icono: Icons.keyboard_arrow_down_rounded, alTocar: _masAcciones),
                    ),
                  ],
                ),
              ),
            _Destacados(conErp: ficha?.conErp ?? false),
            const SizedBox(height: 6),
            _Pestanas(actual: _pestana, alCambiar: (i) => setState(() => _pestana = i)),
            if (u.empleadoId == null)
              const Vacio('Tu cuenta no está vinculada a una ficha de empleado.')
            else if (_pestana == 0 && hoy != null)
              _Cuadricula(mes: _mes ?? hoy.substring(0, 7), hoy: hoy, alCambiarMes: (m) => setState(() => _mes = m))
            else if (_pestana == 1)
              const _MisPermisos()
            else if (_pestana == 2)
              const _MisVacaciones(),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }
}

class _Cifra extends StatelessWidget {
  const _Cifra(this.valor, this.etiqueta, {this.color = Gx.tinta});
  final String valor;
  final String etiqueta;
  final Color color;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Column(
      children: [
        FittedBox(
          child: Text(
            valor,
            style: TextStyle(fontSize: 19, fontWeight: FontWeight.w900, color: color),
          ),
        ),
        Text(
          etiqueta,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Gx.texto2),
        ),
      ],
    ),
  );
}

/// Los destacados: boletas, vacaciones, reglamento, documentos y lo del jefe.
class _Destacados extends ConsumerWidget {
  const _Destacados({required this.conErp});
  final bool conErp;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider)!;
    final xs = <({String t, IconData i, Color c, Color f, VoidCallback a})>[
      if (conErp)
        (t: 'Boletas', i: Icons.receipt_long_outlined, c: Gx.primario, f: Gx.azulSuave, a: () => abrirSueldo(context)),
      if (u.empleadoId != null)
        (
          t: 'Vacaciones',
          i: Icons.calendar_month_outlined,
          c: Gx.verde,
          f: Gx.exitoFondo,
          a: () => context.push('/perfil/vacaciones'),
        ),
      (
        t: 'Reglamento',
        i: Icons.article_outlined,
        c: Gx.cafe,
        f: Gx.amarilloFondo,
        a: () => context.push('/reglamento'),
      ),
      if (u.empleadoId != null)
        (
          t: 'Documentos',
          i: Icons.folder_shared_outlined,
          c: Gx.lila,
          f: Gx.lilaFondo,
          a: () => context.push('/perfil/documentos'),
        ),
      if (u.revisaMarcasFuera)
        (
          t: 'Mi gente',
          i: Icons.groups_2_outlined,
          c: Gx.naranja,
          f: Gx.avisoFondo,
          a: () => context.push('/perfil/equipo'),
        ),
    ];
    return SizedBox(
      height: 90,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        itemCount: xs.length,
        separatorBuilder: (_, _) => const SizedBox(width: 6),
        itemBuilder: (_, i) => GestureDetector(
          onTap: xs[i].a,
          child: SizedBox(
            width: 68,
            child: Column(
              children: [
                Anillo(
                  tam: 62,
                  grosor: 1.5,
                  visto: true,
                  fondo: xs[i].f,
                  child: Icon(xs[i].i, color: xs[i].c, size: 24),
                ),
                const SizedBox(height: 6),
                Text(
                  xs[i].t,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Pestanas extends StatelessWidget {
  const _Pestanas({required this.actual, required this.alCambiar});
  final int actual;
  final void Function(int) alCambiar;

  @override
  Widget build(BuildContext context) {
    const xs = [
      (Icons.grid_on_rounded, 'Asistencia'),
      (Icons.assignment_turned_in_outlined, 'Permisos'),
      (Icons.calendar_month_outlined, 'Vacaciones'),
    ];
    return Container(
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: Gx.linea)),
      ),
      child: Row(
        children: [
          for (var i = 0; i < xs.length; i++)
            Expanded(
              child: InkWell(
                onTap: () => alCambiar(i),
                child: Container(
                  height: 44,
                  decoration: BoxDecoration(
                    border: Border(bottom: BorderSide(color: i == actual ? Gx.tinta : Colors.transparent, width: 2)),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(xs[i].$1, size: 18, color: i == actual ? Gx.tinta : Gx.tenue),
                      const SizedBox(width: 6),
                      Text(
                        xs[i].$2,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                          color: i == actual ? Gx.tinta : Gx.tenue,
                        ),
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
}

/// El mes en cuadros, del más nuevo al más viejo: a tiempo, tarde, libre, falta, permiso.
class _Cuadricula extends ConsumerWidget {
  const _Cuadricula({required this.mes, required this.hoy, required this.alCambiarMes});
  final String mes;
  final String hoy;
  final void Function(String) alCambiarMes;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final datos = ref.watch(asistenciaMesProvider(mes));
    final esActual = mes == hoy.substring(0, 7);
    void mover(int d) {
      final x = deIso('$mes-01');
      alCambiarMes(isoMes(DateTime(x.year, x.month + d, 1)));
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 4, 12, 4),
          child: Row(
            children: [
              IconButton(
                visualDensity: VisualDensity.compact,
                onPressed: () => mover(-1),
                icon: const Icon(Icons.chevron_left_rounded),
              ),
              Text(mesTexto(deIso('$mes-01')), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              IconButton(
                visualDensity: VisualDensity.compact,
                onPressed: esActual ? null : () => mover(1),
                icon: const Icon(Icons.chevron_right_rounded),
              ),
              const Spacer(),
              const _Leyenda(Color(0xFF9ED79E), 'A tiempo'),
              const SizedBox(width: 10),
              const _Leyenda(Color(0xFFF6B27A), 'Tarde'),
            ],
          ),
        ),
        datos.when(
          loading: () => const Cargando(),
          error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(asistenciaMesProvider(mes))),
          data: (m) {
            final dias = m.dias.where((d) => d.fecha.compareTo(hoy) <= 0).toList().reversed.toList();
            if (dias.isEmpty) return const Vacio('Todavía no hay días en este mes.');
            return GridView.count(
              crossAxisCount: 3,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 2,
              crossAxisSpacing: 2,
              children: [for (final d in dias) _Cuadro(d: d, esHoy: d.fecha == hoy)],
            );
          },
        ),
      ],
    );
  }
}

class _Leyenda extends StatelessWidget {
  const _Leyenda(this.color, this.texto);
  final Color color;
  final String texto;
  @override
  Widget build(BuildContext context) => Row(
    children: [
      Container(
        width: 9,
        height: 9,
        decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3)),
      ),
      const SizedBox(width: 4),
      Text(
        texto,
        style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: Gx.texto2),
      ),
    ],
  );
}

class _Cuadro extends StatelessWidget {
  const _Cuadro({required this.d, required this.esHoy});
  final DiaAsistencia d;
  final bool esHoy;

  @override
  Widget build(BuildContext context) {
    final entrada =
        d.asignaciones.where((a) => a.rol == 'entrada_jornada').firstOrNull?.marca ??
        (d.marcas.isNotEmpty ? d.marcas.first : null);
    final (fondo, color, estado, libre) = switch (d) {
      _ when d.permiso => (Gx.lilaFondo, Gx.lila, tiposPermiso[d.permisoTipo] ?? 'Permiso', false),
      _ when d.feriado != null => (Gx.libre, Gx.tenue, 'Feriado', true),
      _ when !d.laborable => (Gx.libre, Gx.tenue, 'Libre', true),
      _ when d.falta => (Gx.peligroFondo, Gx.peligro, 'Falta', false),
      _ when d.revisar => (Gx.avisoFondo, Gx.aviso, 'Revisar', false),
      _ when d.retrasoMin > 0 => (Gx.avisoFondo, Gx.aviso, 'Tarde', false),
      _ => (Gx.exitoFondo, Gx.exito, 'A tiempo', false),
    };
    final dia = deIso(d.fecha);
    return InkWell(
      onTap: () => abrirDia(context, d),
      child: Container(
        decoration: BoxDecoration(
          color: esHoy ? Gx.activo : (libre ? null : fondo),
          border: esHoy ? Border.all(color: Gx.primario, width: 2) : null,
        ),
        child: CustomPaint(
          painter: libre && !esHoy ? _Rayas() : null,
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${diaSemanaCorto(d.fecha).toUpperCase()} ${dia.day}',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: esHoy ? Gx.primario : color),
                ),
                if (libre && entrada == null)
                  const Text(
                    'Libre',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Gx.tenue),
                  )
                else
                  Text(
                    entrada ?? '--:--',
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: Gx.tinta),
                  ),
                Text(
                  esHoy ? 'Hoy · ${estado.toLowerCase()}' : (libre ? '' : estado),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: esHoy ? Gx.primario : color),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Las rayas de los días libres (como la maqueta).
class _Rayas extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = Gx.libre
      ..strokeWidth = 6;
    canvas.clipRect(Offset.zero & size);
    for (double x = -size.height; x < size.width + size.height; x += 12) {
      canvas.drawLine(Offset(x, size.height), Offset(x + size.height, 0), p);
    }
  }

  @override
  bool shouldRepaint(_Rayas oldDelegate) => false;
}

class _MisPermisos extends ConsumerWidget {
  const _MisPermisos();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ps = ref.watch(misPermisosProvider);
    return ps.when(
      loading: () => const Cargando(),
      error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(misPermisosProvider)),
      data: (xs) => xs.isEmpty
          ? const Vacio('No pediste permisos ni vacaciones.')
          : Column(
              children: [
                for (final p in xs.take(30))
                  ListTile(
                    onTap: () => context.push('/solicitudes/permiso/${p.id}'),
                    leading: CircleAvatar(
                      backgroundColor: p.tipo == 'vacacion' ? Gx.exitoFondo : Gx.lilaFondo,
                      child: Icon(
                        p.tipo == 'vacacion' ? Icons.beach_access_outlined : Icons.event_busy_outlined,
                        color: p.tipo == 'vacacion' ? Gx.verde : Gx.lila,
                        size: 20,
                      ),
                    ),
                    title: Text(p.tipoTexto, style: const TextStyle(fontWeight: FontWeight.w800)),
                    subtitle: Text('${rango(p.desde, p.hasta)}${p.medioDia ? ' (medio día)' : ''}'),
                    trailing: Pildora.estado(p.estadoTexto, switch (p.estado) {
                      'aprobado' => 'bien',
                      'rechazado' => 'mal',
                      'cancelado' => 'neutro',
                      _ => 'espera',
                    }),
                  ),
              ],
            ),
    );
  }
}

class _MisVacaciones extends ConsumerWidget {
  const _MisVacaciones();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(vacacionesProvider);
    return v.when(
      loading: () => const Cargando(),
      error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(vacacionesProvider)),
      data: (v) => !v.vinculado
          ? const Vacio('Sin datos de vacaciones.')
          : Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    '${dias(v.saldo)} días disponibles',
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900),
                  ),
                  Text(
                    'Ganaste ${dias(v.ganados)} y usaste ${dias(v.usados)}. Puedes pedir ${dias(v.puedePedir)}.',
                    style: const TextStyle(color: Gx.apagado),
                  ),
                  const SizedBox(height: 12),
                  for (final g in v.libro.reversed)
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        'Gestión ${g.numero}${g.enCurso ? ' (en curso)' : ''}',
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                      subtitle: Text(
                        '${corta(g.desde)} al ${corta(g.hasta)} · ganó ${dias(g.generados)}, usó ${dias(g.gozados)}',
                      ),
                      trailing: Text(dias(g.saldo), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
                    ),
                  const SizedBox(height: 8),
                  BotonGris(
                    'Pedir vacaciones',
                    azul: true,
                    alto: 44,
                    alTocar: () => context.push('/solicitudes/nueva?que=vacacion'),
                  ),
                ],
              ),
            ),
    );
  }
}
