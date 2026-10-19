import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/uso.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../cuenta/cuenta_sheet.dart';
import '../historias/story_viewer.dart';
import '../registro/permisos_tab.dart';
import '../shell/shell_page.dart';

/// Mi perfil (seccion 7.10): foto con aro, 3 numeros, nombre y cargo, los
/// botones, la credencial digital con QR, y las pestanas Resumen · Asistencia · Documentos.
class PerfilPage extends ConsumerStatefulWidget {
  const PerfilPage({super.key, this.pestana});
  final String? pestana;
  @override
  ConsumerState<PerfilPage> createState() => _PerfilPageState();
}

class _PerfilPageState extends ConsumerState<PerfilPage> {
  late String _tab = const ['res', 'asis', 'doc'].contains(widget.pestana) ? widget.pestana! : 'res';

  @override
  Widget build(BuildContext context) {
    final api = ref.watch(apiProvider);
    final u = ref.watch(usuarioProvider);
    final ficha = ref.watch(miFichaProvider).value;
    final vac = ref.watch(vacacionesProvider).value;
    final md = ref.watch(miDiaProvider).value;
    final r = md?.resumen;
    final nombre = ficha?.nombre ?? u?.nombre ?? '';
    final cargo = ficha?.cargo;
    final lugar = [ficha?.area, ficha?.sucursal].whereType<String>().join(' · ');
    final hoy = md?.hoy ?? iso(DateTime.now());
    final mes = ref.watch(asistenciaMesProvider(hoy.substring(0, 7))).value;
    return PaginaConBarra(
      titulo: 'Mi perfil',
      child: ListView(
        padding: const EdgeInsets.only(bottom: 84 + 24),
        children: [
          // Encabezado
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: Row(
              children: [
                Semantics(
                  button: true,
                  label: 'Cambiar foto',
                  child: InkWell(
                    onTap: () => cambiarFoto(context, ref),
                    customBorder: const CircleBorder(),
                    child: Container(
                      width: 90,
                      height: 90,
                      padding: const EdgeInsets.all(3),
                      decoration: const BoxDecoration(shape: BoxShape.circle, gradient: anilloHistoria),
                      child: Container(
                        decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: AppColors.surface, width: 3)),
                        clipBehavior: Clip.antiAlias,
                        child: InitialsAvatar(nombre, tam: 78, fotoUrl: ficha?.fotoUrl, api: api, fondo: AppColors.blueBg, tinta: AppColors.blue),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 18),
                Expanded(
                  child: Row(
                    children: [
                      // Sin permiso para ver el saldo (ADR-076) va lo gozado.
                      Expanded(
                        child: vac != null && !vac.saldoVisible
                            ? _Stat(valor: dias(vac.usados), etiqueta: 'días gozados')
                            : _Stat(valor: vac == null ? '—' : dias(vac.saldo), etiqueta: 'días vacación'),
                      ),
                      Expanded(child: _Stat(valor: '${r?.retrasoMinutos ?? 0} min', etiqueta: 'retraso mes', color: AppColors.oraInk)),
                      Expanded(child: _Stat(valor: dias(r?.permisosDias ?? 0), etiqueta: 'permisos mes')),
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
                Text(nombre, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                if (cargo != null || lugar.isNotEmpty)
                  Text([?cargo, if (lugar.isNotEmpty) lugar].join(' · '), style: const TextStyle(fontSize: 14, color: AppColors.mute, height: 1.4)),
                if (ficha?.jefeDirecto != null)
                  Text.rich(
                    TextSpan(children: [const TextSpan(text: 'Reporta a '), TextSpan(text: ficha!.jefeDirecto, style: const TextStyle(fontWeight: FontWeight.w900))]),
                    style: const TextStyle(fontSize: 14, height: 1.4),
                  ),
                if (md?.dia?.turnoTexto != null) Text('Turno ${md!.dia!.turnoTexto}', style: AppText.num(14, FontWeight.w400, height: 1.4)),
              ],
            ),
          ),
          // Botones
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: Row(
              children: [
                Expanded(child: _BotonChico('Mis marcas', alTocar: () => context.go('/registro/asistencia'))),
                const SizedBox(width: 6),
                Expanded(child: _BotonChico('Nueva solicitud', alTocar: () => context.push('/registro/permisos/nueva'))),
                const SizedBox(width: 6),
                SizedBox(
                  width: 40,
                  child: _BotonChico('', icono: Icons.settings_outlined, etiqueta: 'Configuración', alTocar: () => context.push('/config')),
                ),
              ],
            ),
          ),
          // Credencial
          _Credencial(nombre: nombre, cargo: cargo, pin: ficha?.pin, desde: ficha?.fechaIngreso, empleadoId: ficha?.empleadoId),
          // Pestanas
          Container(
            margin: const EdgeInsets.only(top: 22),
            decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: AppColors.line))),
            child: Row(
              children: [
                for (final t in const [('res', 'Resumen'), ('asis', 'Asistencia'), ('doc', 'Documentos')])
                  Expanded(
                    child: Semantics(
                      selected: _tab == t.$1,
                      button: true,
                      child: InkWell(
                        onTap: () => setState(() => _tab = t.$1),
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: _tab == t.$1 ? AppColors.ink : Colors.transparent, width: 2))),
                          alignment: Alignment.center,
                          child: Text(t.$2, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: _tab == t.$1 ? AppColors.ink : AppColors.faint)),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
            child: switch (_tab) {
              'asis' => _Asistencia(mes: mes, hoy: hoy),
              'doc' => _Documentos(ficha: ficha),
              _ => _Resumen(vac: vac, mes: mes, hoy: hoy),
            },
          ),
        ],
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.valor, required this.etiqueta, this.color});
  final String valor;
  final String etiqueta;
  final Color? color;
  @override
  Widget build(BuildContext context) => Column(
    children: [
      Text(valor, style: AppText.num(19, FontWeight.w900, color: color ?? AppColors.ink)),
      Text(etiqueta, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.ink2)),
    ],
  );
}

class _BotonChico extends StatelessWidget {
  const _BotonChico(this.texto, {this.icono, this.etiqueta, required this.alTocar});
  final String texto;
  final IconData? icono;
  final String? etiqueta;
  final VoidCallback alTocar;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: etiqueta ?? texto,
    child: Material(
      color: AppColors.soft,
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        onTap: alTocar,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          height: 36,
          padding: EdgeInsets.symmetric(horizontal: icono == null ? 8 : 0),
          alignment: Alignment.center,
          child: icono != null
              ? Icon(icono, size: 18)
              : Text(texto, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
        ),
      ),
    ),
  );
}

/// `.cred2.holo2`: franja azul con el logo completo sobre blanco y "CREDENCIAL";
/// cuerpo con nombre, cargo, codigo y QR; pie punteado. Al arrastrar el dedo se
/// inclina hasta ±5° (perspectiva 800), tiene un brillo tornasol que se mueve
/// solo y un reflejo que sigue al dedo; al soltar vuelve con resorte. Al
/// tocarla se abre la hoja "Codigo de acceso".
class _Credencial extends StatefulWidget {
  const _Credencial({required this.nombre, required this.cargo, required this.pin, required this.desde, required this.empleadoId});
  final String nombre;
  final String? cargo;
  final String? pin;
  final String? desde;
  final int? empleadoId;
  @override
  State<_Credencial> createState() => _CredencialState();
}

class _CredencialState extends State<_Credencial> with TickerProviderStateMixin {
  late final AnimationController _brillo = AnimationController(vsync: this, duration: const Duration(seconds: 3))..repeat(reverse: true);
  late final AnimationController _vuelta = AnimationController(vsync: this, duration: const Duration(milliseconds: 500));
  Offset _dedo = const Offset(.3, .3);
  bool _arrastrando = false;
  double _rx = 0, _ry = 0, _rxDesde = 0, _ryDesde = 0;

  @override
  void dispose() {
    _brillo.dispose();
    _vuelta.dispose();
    super.dispose();
  }

  void _mover(Offset local, Size tam) {
    final p = Offset((local.dx / tam.width).clamp(0.0, 1.0), (local.dy / tam.height).clamp(0.0, 1.0));
    setState(() {
      _arrastrando = true;
      _dedo = p;
      _ry = (p.dx - .5) * 10;
      _rx = -(p.dy - .5) * 10;
    });
  }

  void _soltar() {
    _rxDesde = _rx;
    _ryDesde = _ry;
    setState(() => _arrastrando = false);
    _vuelta.forward(from: 0);
  }

  String get _codigo => widget.pin != null ? widget.pin!.padLeft(4, '0') : '—';

  @override
  Widget build(BuildContext context) {
    final anio = widget.desde?.substring(0, 4);
    final codigo = _codigo;
    final reducir = MediaQuery.disableAnimationsOf(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
      child: LayoutBuilder(
        builder: (context, c) => AnimatedBuilder(
          animation: Listenable.merge([_brillo, _vuelta]),
          builder: (context, child) {
            var rx = _rx, ry = _ry;
            if (!_arrastrando) {
              final k = 1 - AppCurves.spring.transform(_vuelta.value);
              rx = _rxDesde * k;
              ry = _ryDesde * k;
            }
            // `holo`: el brillo va de 20 %,20 % a 80 %,70 % y vuelve; con el dedo encima, lo sigue.
            final t = Curves.easeInOut.transform(_brillo.value);
            final pos = _arrastrando ? _dedo : Offset(.2 + .6 * t, .2 + .5 * t);
            return GestureDetector(
              onTap: () => _codigoDeAcceso(context),
              onPanDown: reducir ? null : (d) => _mover(d.localPosition, c.biggest),
              onPanUpdate: reducir ? null : (d) => _mover(d.localPosition, c.biggest),
              onPanEnd: reducir ? null : (_) => _soltar(),
              onPanCancel: reducir ? null : _soltar,
              child: Transform(
                alignment: Alignment.center,
                transform: Matrix4.identity()
                  ..setEntry(3, 2, 1 / 800)
                  ..rotateX(rx * math.pi / 180)
                  ..rotateY(ry * math.pi / 180),
                child: Stack(
                  children: [
                    child!,
                    if (!reducir)
                      Positioned.fill(
                        child: IgnorePointer(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(18),
                            child: CustomPaint(painter: _BrilloPainter(pos)),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            );
          },
          child: _tarjeta(codigo, anio),
        ),
      ),
    );
  }

  Future<void> _codigoDeAcceso(BuildContext context) {
    ProviderScope.containerOf(context).read(usoProvider).accion('perfil.qr');
    return mostrarHoja<void>(
      context,
      titulo: 'Código de acceso',
      constructor: (_) => _CodigoAcceso(empleadoId: widget.empleadoId, codigo: _codigo, nombre: widget.nombre),
    );
  }

  Widget _tarjeta(String codigo, String? anio) {
    final nombre = widget.nombre;
    final cargo = widget.cargo;
    final empleadoId = widget.empleadoId;
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0xFFCFDDF8)),
        gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Colors.white, Color(0xFFEEF4FF)]),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            color: AppColors.blue,
            child: Row(
              children: [
                Container(
                  height: 24,
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(6)),
                  child: Image.asset('assets/img/logo_gemmatex.png', fit: BoxFit.contain),
                ),
                const Spacer(),
                const Text('CREDENCIAL', style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w900, letterSpacing: 1.5)),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(14),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(nombre, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900, height: 1.35)),
                      if (cargo != null) Text(cargo, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2, height: 1.35)),
                      Text('Código $codigo${anio != null ? ' · desde $anio' : ''}', style: AppText.num(12.5, FontWeight.w700, color: AppColors.ink2, height: 1.35)),
                    ],
                  ),
                ),
                const SizedBox(width: 14),
                Container(
                  width: 76,
                  height: 76,
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.line)),
                  child: Semantics(
                    label: 'Código QR de la credencial',
                    child: QrImageView(
                      data: 'GEMMATEX|${empleadoId ?? ''}|$codigo|$nombre',
                      version: QrVersions.auto,
                      padding: EdgeInsets.zero,
                      eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: AppColors.ink),
                      dataModuleStyle: const QrDataModuleStyle(dataModuleShape: QrDataModuleShape.square, color: AppColors.ink),
                    ),
                  ),
                ),
              ],
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
            decoration: const BoxDecoration(border: Border(top: BorderSide(color: Color(0xFFCFDDF8)))),
            child: const Row(
              children: [
                Icon(Icons.place_outlined, size: 14, color: AppColors.mute),
                SizedBox(width: 6),
                Expanded(child: Text('Muéstrala en portería o al registrar visitas', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.mute))),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// `.hl2` + `.gl2`: brillo tornasol (degradado a 115° que aclara la tarjeta) y
/// un reflejo blanco que sigue al dedo.
class _BrilloPainter extends CustomPainter {
  _BrilloPainter(this.pos);
  final Offset pos;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final dx = (pos.dx - .5) * 2;
    final dy = (pos.dy - .5) * 2;
    final tornasol = LinearGradient(
      begin: Alignment(-1 + dx, -1.2 + dy),
      end: Alignment(1 + dx, 1.2 + dy),
      colors: const [
        Color(0x00FFFFFF),
        Color(0x8CFF78C8),
        Color(0x8C78DCFF),
        Color(0x80FFF078),
        Color(0x00FFFFFF),
      ],
      stops: const [.22, .38, .48, .58, .74],
    );
    canvas.drawRect(rect, Paint()..shader = tornasol.createShader(rect)..blendMode = BlendMode.colorDodge..color = Colors.white.withValues(alpha: .45));
    final reflejo = RadialGradient(
      center: Alignment(-1 + 2 * pos.dx, -1 + 2 * pos.dy),
      radius: .9,
      colors: const [Color(0x80FFFFFF), Color(0x00FFFFFF)],
      stops: const [0, .45],
    );
    canvas.drawRect(rect, Paint()..shader = reflejo.createShader(rect));
  }

  @override
  bool shouldRepaint(covariant _BrilloPainter old) => old.pos != pos;
}

/// La hoja "Codigo de acceso": QR grande que se renueva cada 10 s, con la
/// barra que se vacia y "Se renueva en N s".
class _CodigoAcceso extends StatefulWidget {
  const _CodigoAcceso({required this.empleadoId, required this.codigo, required this.nombre});
  final int? empleadoId;
  final String codigo;
  final String nombre;
  @override
  State<_CodigoAcceso> createState() => _CodigoAccesoState();
}

class _CodigoAccesoState extends State<_CodigoAcceso> {
  Timer? _t;
  int _segundos = DateTime.now().millisecondsSinceEpoch ~/ 1000;

  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 1), (_) => setState(() => _segundos = DateTime.now().millisecondsSinceEpoch ~/ 1000));
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ventana = _segundos ~/ 10;
    final quedan = 10 - _segundos % 10;
    return Column(
      children: [
        Container(
          width: 236,
          height: 236,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(22), border: Border.all(color: AppColors.line)),
          child: Semantics(
            label: 'Código QR de acceso',
            child: QrImageView(
              data: 'GEMMATEX|${widget.empleadoId ?? ''}|${widget.codigo}|$ventana',
              version: QrVersions.auto,
              padding: EdgeInsets.zero,
              eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: AppColors.ink),
              dataModuleStyle: const QrDataModuleStyle(dataModuleShape: QrDataModuleShape.square, color: AppColors.ink),
            ),
          ),
        ),
        const SizedBox(height: 14),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: SizedBox(
                width: 60,
                height: 6,
                child: ColoredBox(
                  color: AppColors.blueBg,
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: AnimatedContainer(duration: const Duration(seconds: 1), width: 60 * quedan / 10, color: AppColors.blue),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Text.rich(
              TextSpan(
                children: [
                  const TextSpan(text: 'Se renueva en '),
                  TextSpan(text: '$quedan', style: AppText.num(13.5, FontWeight.w900, color: AppColors.ink2)),
                  const TextSpan(text: ' s'),
                ],
              ),
              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: AppColors.ink2),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Text(
          'Muéstralo en portería o al registrar visitas · Código ${widget.codigo}',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.mute),
        ),
        const SizedBox(height: 6),
      ],
    );
  }
}

// ---------------------------------------------------------------- resumen

class _Resumen extends ConsumerWidget {
  const _Resumen({required this.vac, required this.mes, required this.hoy});
  final Vacaciones? vac;
  final MiAsistencia? mes;
  final String hoy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final permisos = ref.watch(misPermisosProvider).value ?? const <Permiso>[];
    final pendientesVac = permisos.where((p) => p.enTramite && p.esVacacion).fold<double>(0, (s, p) => s + p.dias);
    final enTramite = permisos.where((p) => p.enTramite).firstOrNull;
    final dias_ = (mes?.dias ?? const <DiaAsistencia>[]).where((d) => d.nMarcas > 0 && d.fecha.compareTo(hoy) <= 0).toList();
    final total = dias_.fold<int>(0, (s, d) => s + d.retrasoMin);
    final peor = dias_.where((d) => d.retrasoMin > 0).fold<DiaAsistencia?>(null, (m, d) => m == null || d.retrasoMin > m.retrasoMin ? d : m);
    final maxMin = dias_.fold<int>(0, (m, d) => d.retrasoMin > m ? d.retrasoMin : m);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  const Expanded(child: Text('Vacaciones', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900))),
                  Text('Gestión ${vac?.gestionEnCurso ?? deIso(hoy).year}', style: AppText.secundarioChico),
                ],
              ),
              const SizedBox(height: 6),
              Text.rich(
                TextSpan(
                  children: [
                    // Sin permiso para ver el saldo (ADR-076): lo gozado, sin la barra de ganados.
                    TextSpan(text: vac == null ? '—' : dias(vac!.saldoVisible ? vac!.saldo : vac!.usados), style: AppText.num(32, FontWeight.w900)),
                    TextSpan(
                      text: vac != null && !vac!.saldoVisible ? ' días gozados' : ' días disponibles',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.mute),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              if (vac != null && !vac!.saldoVisible)
                Text('El saldo lo informa RR.HH.', style: AppText.secundarioChico)
              else
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: vac == null || vac!.ganados <= 0 ? 0 : (vac!.usados / vac!.ganados).clamp(.015, 1),
                    minHeight: 8,
                    backgroundColor: const Color(0xFFEEF0F4),
                    color: AppColors.blue,
                  ),
                ),
              const SizedBox(height: 12),
              Row(
                children: [
                  if (vac == null || vac!.saldoVisible) Expanded(child: _Mini('Ganados', vac == null ? '—' : dias(vac!.ganados))),
                  Expanded(child: _Mini(vac != null && !vac!.saldoVisible ? 'Gozados' : 'Usados', vac == null ? '—' : dias(vac!.usados))),
                  Expanded(child: _Mini('Pendientes', dias(pendientesVac))),
                ],
              ),
              const SizedBox(height: 12),
              Boton('Pedir vacaciones', primario: true, mini: true, icono: const Icon(Icons.add_rounded), alTocar: () => context.push('/registro/permisos/nueva?tipo=vacacion')),
            ],
          ),
        ),
        const SizedBox(height: 12),
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  const Expanded(child: Text('Retraso por día', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900))),
                  Text(mesNombre(deIso(hoy))[0].toUpperCase() + mesNombre(deIso(hoy)).substring(1), style: AppText.secundarioChico),
                ],
              ),
              if (dias_.isEmpty)
                const Padding(padding: EdgeInsets.only(top: 10), child: Text('Todavía no hay marcas este mes.', style: TextStyle(fontSize: 12.5, color: AppColors.mute, fontWeight: FontWeight.w600)))
              else ...[
                SizedBox(
                  height: 104,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(2, 10, 2, 0),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        for (final d in dias_.take(12)) ...[
                          Expanded(
                            child: Semantics(
                              button: true,
                              label: '${deIso(d.fecha).day} de ${mesNombre(deIso(d.fecha))}: ${d.retrasoMin} min',
                              child: InkWell(
                                onTap: () => context.go('/registro/asistencia?dia=${d.fecha}'),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    Container(
                                      width: 24,
                                      height: (4 + (maxMin == 0 ? 0 : d.retrasoMin / maxMin * 62)).clamp(4, 66).toDouble(),
                                      decoration: BoxDecoration(
                                        color: d.retrasoMin > 0 ? AppColors.ora : AppColors.grn,
                                        borderRadius: const BorderRadius.vertical(top: Radius.circular(5), bottom: Radius.circular(2)),
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text('${deIso(d.fecha).day}', style: AppText.num(11, FontWeight.w800, color: AppColors.mute)),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Total $total min${peor != null ? ' · el más alto fue el ${diaCorto(peor.fecha)} (${peor.retrasoMin} min)' : ' · sin retrasos'}',
                  style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.mute),
                ),
              ],
            ],
          ),
        ),
        if (enTramite != null) ...[
          const SizedBox(height: 12),
          AppCard(
            alTocar: () => context.go('/registro/permisos'),
            child: Row(
              children: [
                Container(width: 38, height: 38, decoration: BoxDecoration(color: AppColors.yelBg, borderRadius: BorderRadius.circular(11)), child: const Icon(Icons.description_outlined, size: 20, color: AppColors.yelInk)),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${enTramite.tipoTexto} · ${rangoCorto(enTramite.desde, enTramite.hasta)}', style: const TextStyle(fontWeight: FontWeight.w800)),
                      Text('Pendiente de ${enTramite.estado == 'aprobado_jefe' || !enTramite.tieneJefe ? 'RR.HH.' : 'tu jefe'}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute)),
                    ],
                  ),
                ),
                const StatusChip('En trámite', tono: TonoChip.yel),
                const SizedBox(width: 6),
                const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.faint),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _Mini extends StatelessWidget {
  const _Mini(this.k, this.v);
  final String k;
  final String v;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(k, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.mute)),
      Text(v, style: AppText.num(16, FontWeight.w900)),
    ],
  );
}

// ---------------------------------------------------------------- asistencia

class _Asistencia extends StatelessWidget {
  const _Asistencia({required this.mes, required this.hoy});
  final MiAsistencia? mes;
  final String hoy;

  @override
  Widget build(BuildContext context) {
    final hoyD = deIso(hoy);
    final primero = DateTime(hoyD.year, hoyD.month, 1);
    final n = DateTime(hoyD.year, hoyD.month + 1, 0).day;
    final offset = primero.weekday - 1;
    final porFecha = {for (final d in mes?.dias ?? const <DiaAsistencia>[]) d.fecha: d};
    final ultimos = (mes?.dias ?? const <DiaAsistencia>[]).where((d) => d.nMarcas > 0).toList()..sort((a, b) => b.fecha.compareTo(a.fecha));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Expanded(child: Text(mesTexto(hoyD), style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900))),
                  Text('Toca un día', style: AppText.secundarioChico),
                ],
              ),
              const SizedBox(height: 8),
              GridView.count(
                crossAxisCount: 7,
                mainAxisSpacing: 4,
                childAspectRatio: 1 / 1.25,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                children: [
                  for (final l in 'LMMJVSD'.split(''))
                    Center(child: Text(l, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.mute))),
                  for (var i = 0; i < offset; i++) const SizedBox.shrink(),
                  for (var d = 1; d <= n; d++)
                    () {
                      final f = iso(DateTime(hoyD.year, hoyD.month, d));
                      final x = porFecha[f];
                      final futuro = f.compareTo(hoy) > 0;
                      final conMarca = x != null && x.nMarcas > 0;
                      final color = conMarca
                          ? (x.retrasoMin > 0 ? AppColors.ora : AppColors.grn)
                          : (!futuro ? const Color(0xFFD6D9E0) : Colors.transparent);
                      final apagado = futuro || (!conMarca && (x?.libre ?? true));
                      return Semantics(
                        button: conMarca,
                        label: '$d',
                        child: InkWell(
                          onTap: conMarca ? () => context.go('/registro/asistencia?dia=$f') : null,
                          borderRadius: BorderRadius.circular(16),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Container(
                                width: 32,
                                height: 32,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(shape: BoxShape.circle, border: f == hoy ? Border.all(color: AppColors.blue, width: 2) : null),
                                child: Text('$d', style: AppText.num(13.5, FontWeight.w800, color: f == hoy ? AppColors.blue : (apagado ? const Color(0xFFC3C5CC) : AppColors.ink))),
                              ),
                              const SizedBox(height: 3),
                              Container(width: 6, height: 6, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
                            ],
                          ),
                        ),
                      );
                    }(),
                ],
              ),
              const SizedBox(height: 10),
              const Wrap(
                spacing: 12,
                children: [
                  _Ley(AppColors.grn, 'A tiempo'),
                  _Ley(AppColors.ora, 'Con retraso'),
                  _Ley(Color(0xFFD6D9E0), 'Libre'),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        AppCard(
          padding: EdgeInsets.zero,
          child: Column(
            children: [
              if (ultimos.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Text('Todavía no hay marcas este mes.', style: TextStyle(fontSize: 13, color: AppColors.mute, fontWeight: FontWeight.w600))),
              for (final d in ultimos.take(4))
                InkWell(
                  onTap: () => context.go('/registro/asistencia?dia=${d.fecha}'),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                    decoration: BoxDecoration(border: d != ultimos.first ? const Border(top: BorderSide(color: AppColors.line)) : null),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 40,
                          child: Column(
                            children: [
                              Text(dowCorto(deIso(d.fecha)), style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
                              Text('${deIso(d.fecha).day}', style: AppText.num(20, FontWeight.w900, height: 1.1)),
                            ],
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('${d.llegada ?? '—'} → ${d.salida ?? '—'}', style: AppText.num(14, FontWeight.w900)),
                              Text(d.fecha == hoy ? 'en curso' : (d.turnoTexto != null ? 'Turno ${d.turnoTexto}' : (d.turno ?? '')), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute), maxLines: 1, overflow: TextOverflow.ellipsis),
                            ],
                          ),
                        ),
                        d.retrasoMin > 0 ? StatusChip('+${d.retrasoMin} min', tono: TonoChip.ora) : const StatusChip('A tiempo', tono: TonoChip.grn),
                      ],
                    ),
                  ),
                ),
              InkWell(
                onTap: () => context.go('/registro/asistencia'),
                child: Container(
                  padding: const EdgeInsets.all(12),
                  decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.line))),
                  alignment: Alignment.center,
                  child: const Text('Ver todas mis marcas', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: AppColors.blue)),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Ley extends StatelessWidget {
  const _Ley(this.c, this.t);
  final Color c;
  final String t;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(width: 10, height: 10, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(5))),
      const SizedBox(width: 5),
      Text(t, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.ink2)),
    ],
  );
}

// ---------------------------------------------------------------- documentos

class _Documentos extends ConsumerWidget {
  const _Documentos({required this.ficha});
  final MiFicha? ficha;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final docs = ref.watch(documentosProvider);
    final api = ref.watch(apiProvider);
    final ingreso = ficha?.fechaIngreso;
    String antiguedad() {
      if (ingreso == null) return '';
      final a = deIso(ingreso);
      final hoy = DateTime.now();
      var anios = hoy.year - a.year;
      if (hoy.month < a.month || (hoy.month == a.month && hoy.day < a.day)) anios--;
      return ' · $anios ${anios == 1 ? 'año' : 'años'}';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppCard(
          padding: EdgeInsets.zero,
          child: docs.when(
            loading: () => const Cargando(alto: 80),
            error: (e, _) => Padding(padding: const EdgeInsets.all(14), child: Text(describirError(e), style: AppText.secundario)),
            data: (lista) => lista.isEmpty
                ? const Padding(padding: EdgeInsets.all(14), child: Text('Todavía no hay documentos publicados.', style: TextStyle(fontSize: 13, color: AppColors.mute, fontWeight: FontWeight.w600)))
                : Column(
                    children: [
                      for (var i = 0; i < lista.length; i++)
                        () {
                          final d = lista[i];
                          final (bg, ink) = AppColors.avatares[const ['blu', 'pur', 'ora', 'yel'][i % 4]]!;
                          return InkWell(
                            onTap: () => abrirDocumento(context, api, d),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              decoration: BoxDecoration(border: i > 0 ? const Border(top: BorderSide(color: AppColors.line)) : null),
                              child: Row(
                                children: [
                                  Container(width: 38, height: 38, decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(11)), child: Icon(Icons.description_outlined, size: 19, color: ink)),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(d.titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                                        Text(d.descripcion ?? d.categoriaTexto, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute), maxLines: 1, overflow: TextOverflow.ellipsis),
                                      ],
                                    ),
                                  ),
                                  const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.faint),
                                ],
                              ),
                            ),
                          );
                        }(),
                    ],
                  ),
          ),
        ),
        const Padding(padding: EdgeInsets.fromLTRB(0, 10, 0, 0), child: Text('Datos laborales', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: AppColors.blue))),
        const SizedBox(height: 8),
        AppCard(
          padding: EdgeInsets.zero,
          child: Column(
            children: [
              for (final (i, kv) in [
                ('Código', ficha?.pin.padLeft(4, '0') ?? '—'),
                ('Ingreso', ingreso != null ? '${corta(ingreso)}${antiguedad()}' : '—'),
                ('Cargo', ficha?.cargo ?? '—'),
                ('Sucursal', ficha?.sucursal ?? '—'),
                ('Jefe inmediato', ficha?.jefeDirecto ?? '—'),
              ].indexed)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                  decoration: BoxDecoration(border: i > 0 ? const Border(top: BorderSide(color: AppColors.line)) : null),
                  child: Row(
                    children: [
                      Text(kv.$1, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.mute)),
                      const SizedBox(width: 10),
                      Expanded(child: Text(kv.$2, textAlign: TextAlign.right, style: AppText.num(13.5, FontWeight.w900))),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Abre un PDF de la empresa en el navegador (la sesion va en el enlace que la app ya tiene; el navegador vuelve a pedir la clave si hace falta).
Future<void> abrirDocumento(BuildContext context, Api api, Documento d) async {
  final uri = Uri.parse(api.url('/documentos/${d.id}/archivo'));
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) mostrarToast(context, 'No se pudo abrir ${d.titulo}');
}

/// Para que `Pasos` quede disponible desde el perfil sin importar la pestana.
typedef PasosSolicitud = Pasos;
