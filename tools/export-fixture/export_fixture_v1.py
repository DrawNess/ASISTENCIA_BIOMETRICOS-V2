#!/usr/bin/env python3
"""
Exporta el fixture de regresion del motor (ADR-005).

Lee una COPIA del asistencia.db de V1 y produce un JSON con:
  - config: ajustes, horarios globales, tolerancias especiales, feriados
  - empleados (con overrides de horario)
  - marcaciones del rango
  - esperado: lo que el motor de V1 (reporte.construir) calculo, EXACTO

El motor V2 (libs/domain/motor) debe reproducir `esperado` a partir de las
entradas, en su modo compatibilidad V1 (turno de 2 bloques).

Uso:
  python3 export_fixture_v1.py --db /ruta/asistencia.db \
      --desde 2026-01-01 --hasta 2026-06-30 \
      [--v1 /ruta/BIOMETRICO-V1] [--out out/fixture.json]

El asistencia.db real vive en el NAS; copiarlo antes:
  scp Gemmatex-Admin@192.168.100.250:/volume1/docker/asistencia/data/asistencia.db .
"""

import argparse
import dataclasses
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import types
from datetime import datetime
from pathlib import Path


def stub_openpyxl() -> None:
    """reporte.py importa openpyxl a nivel de modulo; construir() no lo usa."""

    class Anything:
        def __init__(self, *args, **kwargs):
            pass

    fake = types.ModuleType("openpyxl")
    fake.Workbook = Anything
    styles = types.ModuleType("openpyxl.styles")
    for name in ["Alignment", "Border", "Font", "PatternFill", "Side"]:
        setattr(styles, name, Anything)
    utils = types.ModuleType("openpyxl.utils")
    utils.get_column_letter = lambda i: "A"
    prot = types.ModuleType("openpyxl.workbook.protection")
    prot.WorkbookProtection = Anything
    wb = types.ModuleType("openpyxl.workbook")
    wb.protection = prot
    sys.modules.update(
        {
            "openpyxl": fake,
            "openpyxl.styles": styles,
            "openpyxl.utils": utils,
            "openpyxl.workbook": wb,
            "openpyxl.workbook.protection": prot,
        }
    )


def rows(con: sqlite3.Connection, sql: str, params: tuple = ()) -> list[dict]:
    con.row_factory = sqlite3.Row
    return [dict(r) for r in con.execute(sql, params).fetchall()]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", required=True, help="copia de asistencia.db (V1)")
    parser.add_argument("--desde", required=True, help="YYYY-MM-DD")
    parser.add_argument("--hasta", required=True, help="YYYY-MM-DD")
    parser.add_argument(
        "--v1",
        default=str(Path(__file__).resolve().parents[3] / "BIOMETRICO-V1"),
        help="ruta al repo BIOMETRICO-V1 (para importar su motor)",
    )
    parser.add_argument("--out", default=None, help="archivo de salida")
    args = parser.parse_args()

    db_path = Path(args.db).resolve()
    if not db_path.exists():
        sys.exit(f"No existe {db_path}")

    # V1 lee DATA_DIR/asistencia.db: trabajar sobre un directorio temporal
    # con una copia — jamas sobre el archivo original.
    tmp_dir = tempfile.mkdtemp(prefix="fixture-v1-")
    shutil.copy(db_path, Path(tmp_dir) / "asistencia.db")
    os.environ["DATA_DIR"] = tmp_dir
    sys.path.insert(0, args.v1)

    stub_openpyxl()
    from app import reporte  # noqa: E402  (motor V1 real)

    con = sqlite3.connect(Path(tmp_dir) / "asistencia.db")

    fixture = {
        "meta": {
            "generado": datetime.now().isoformat(timespec="seconds"),
            "fuente_db": str(db_path),
            "rango": {"desde": args.desde, "hasta": args.hasta},
            "motor": "V1 reporte.construir",
        },
        "config": {
            "ajustes": {
                r["clave"]: r["valor"] for r in rows(con, "SELECT clave, valor FROM ajustes")
            },
            "horarios_globales": rows(con, "SELECT * FROM horarios_globales"),
            "tolerancias_especiales": rows(con, "SELECT * FROM tolerancias_especiales"),
            "feriados": rows(
                con,
                "SELECT * FROM feriados WHERE fecha BETWEEN ? AND ? ORDER BY fecha",
                (args.desde, args.hasta),
            ),
        },
        "empleados": rows(con, "SELECT * FROM empleados ORDER BY pin"),
        "horarios_empleado": rows(con, "SELECT * FROM horarios_empleado ORDER BY pin"),
        "marcaciones": rows(
            con,
            "SELECT sn, pin, punch_time, status, verify FROM marcaciones "
            "WHERE fecha BETWEEN ? AND ? ORDER BY pin, punch_time",
            (args.desde, args.hasta),
        ),
    }

    empleados_rep, resumen = reporte.construir(args.desde, args.hasta)
    fixture["esperado"] = {
        "empleados": [dataclasses.asdict(e) for e in empleados_rep],
        "resumen": resumen,
    }

    out = Path(
        args.out
        or Path(__file__).parent / "out" / f"fixture-{args.desde}-a-{args.hasta}.json"
    )
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(fixture, default=str, ensure_ascii=False, indent=1))

    n_marcas = len(fixture["marcaciones"])
    n_emp = len(fixture["esperado"]["empleados"])
    print(f"Fixture OK: {out}")
    print(f"  marcaciones: {n_marcas} | empleados en reporte: {n_emp}")


if __name__ == "__main__":
    main()
