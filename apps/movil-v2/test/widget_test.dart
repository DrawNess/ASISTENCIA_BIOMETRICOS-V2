import 'package:flutter_test/flutter_test.dart';
import 'package:gemmatex_asistencia/core/data/modelos.dart';
import 'package:gemmatex_asistencia/core/utils/fechas.dart';

void main() {
  group('fechas y montos en español de Bolivia', () {
    test('dias habiles: lunes a sabado, ambos incluidos', () {
      expect(habiles('2026-10-14', '2026-10-23'), 9);
      expect(habiles('2026-10-10', '2026-10-11'), 1);
      expect(habiles('2026-10-12', '2026-10-11'), -1);
    });

    test('bs: separador de miles con punto y sin centavos si son cero', () {
      expect(bs(1500), 'Bs 1.500');
      expect(bs(1234.5), 'Bs 1.234,50');
    });

    test('fechas cortas y largas', () {
      expect(diaCorto('2026-10-08'), 'jue 8 oct');
      expect(largaMayus('2026-10-08'), 'Jueves 8 de octubre');
      expect(rangoCorto('2026-10-08', '2026-10-11'), '8 – 11 oct');
      expect(horasTexto(8.8333), '8h 50m');
    });
  });

  group('modelos', () {
    test('iniciales y nombre corto', () {
      expect(iniciales('Jose Luis Gutierrez'), 'JL');
      expect(nombreCorto('Limbert Joel Laurel Mamani'), 'Limbert Joel L.');
    });

    test('un dia de asistencia: turno, llegada y retraso', () {
      final d = DiaAsistencia.desde({
        'fecha': '2026-10-08T00:00:00.000Z',
        'laborable': true,
        'nMarcas': 3,
        'retrasoMin': 12,
        'asignaciones': [
          {'rol': 'entrada_jornada', 'esperado': '08:40', 'marca': '08:52'},
          {'rol': 'salida_descanso', 'esperado': '13:00', 'marca': '13:02'},
          {'rol': 'entrada_descanso', 'esperado': '14:00', 'marca': '13:58'},
          {'rol': 'salida_jornada', 'esperado': '18:30', 'marca': null},
        ],
        'huerfanas': ['19:05:30'],
      });
      expect(d.llegada, '08:52');
      expect(d.turnoTexto, '08:40 – 13:00 · 14:00 – 18:30');
      expect(d.marcas, ['08:52', '13:02', '13:58', '19:05']);
      expect(d.conRetraso, isTrue);
    });
  });

  group('vacaciones: la cuenta del ERP, sin duodecimas (ADR-106)', () {
    test('quien no ve el saldo completo: Total dias, prestados y saldo, sin duodecimas', () {
      final v = Vacaciones.desde({
        'vinculado': true,
        'saldoVisible': false,
        'resumen': {
          'totalDias': 0,
          'adelanto': 4,
          'saldo': -4,
          'tomados': 4,
          'tomadosPrevios': 0,
          'enCurso': {'numero': 1, 'hasta': '2027-01-10', 'ganados': 15},
        },
      });
      expect(v.activosVisible, isTrue);
      expect(v.saldo, -4);
      expect(v.diasActivos, 0);
      expect(v.notas.length, 3);
      expect(v.notas.first, 'Total días 0 · Prestados o anticipo 4');
      expect(v.notas[1], startsWith('Los prestados o anticipo se descuentan'));
      expect(v.notas.last, 'Activación de vacaciones: el 10/01/2027 se activan 15 días.');
    });

    test('el ejemplo aprobado en el ERP: 30 dias activos y 32 gozados', () {
      final v = Vacaciones.desde({
        'vinculado': true,
        'saldoVisible': false,
        'resumen': {'totalDias': 0, 'adelanto': 2, 'saldo': -2, 'tomados': 32, 'tomadosPrevios': 0},
      });
      expect(v.diasActivos, 30);
      expect(v.totalDias, 0);
      expect(v.prestados, 2);
      expect(v.saldo, -2);
    });

    test('RR.HH.: tambien las duodecimas del anio en curso', () {
      final v = Vacaciones.desde({
        'vinculado': true,
        'resumen': {
          'totalDias': 15,
          'adelanto': 0,
          'saldo': 15,
          'proporcionalEnCurso': 7.5,
          'tomados': 0,
          'tomadosPrevios': 0,
          'enCurso': {'numero': 2, 'hasta': '2027-03-03', 'ganados': 15},
        },
      });
      expect(v.totalDias, 15);
      expect(v.diasActivos, 15);
      expect(v.notas[1], contains('Duodécimas del año en curso (no activas)'));
    });

    test('una API anterior no manda la cuenta: no se muestra', () {
      final v = Vacaciones.desde({
        'vinculado': true,
        'saldoVisible': false,
        'resumen': {'tomados': 2, 'tomadosPrevios': 0},
      });
      expect(v.activosVisible, isFalse);
      expect(v.notas, isEmpty);
      expect(v.usados, 2);
    });
  });
}
