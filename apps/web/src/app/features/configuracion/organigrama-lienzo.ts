import { NIVELES_ORGANIZACIONALES } from '@asistencia/shared';
import type { CargoFlujo, PersonaFlujo } from './flujo-permisos';

/**
 * El dibujo del organigrama como el oficial (v13, ADR-098): una franja por
 * nivel, cada cargo del color de su area colgando del cargo al que reporta, y
 * la red de sucursales en columnas (una por sede) con la linea punteada del
 * visto bueno. Solo calcula posiciones: la pagina pone las cajas y las lineas.
 */

export const ANCHO_CAJA = 164;
/** Ancho de una columna: la caja y el aire entre cajas. */
export const PASO = 188;
/** Margen izquierdo del dibujo (los nombres de las franjas van en una columna aparte). */
export const ROTULO = 16;
export const CABECERA = 50;
export const FILA_PERSONA = 20;
export const MAX_PERSONAS = 3;
const MARGEN_FRANJA = 22;
const SEPARACION = 14;
/** Lo que se le suma abajo a la red para el texto que la explica. */
const PIE_RED = 30;
/** Aire a cada lado de la red (en columnas), para las lineas que bajan a sus filas. */
const ORILLA_RED = 0.25;

export interface CajaOrg {
  clave: string;
  cargo: CargoFlujo;
  /** En la red de sucursales, solo la gente de esa sede. */
  personas: PersonaFlujo[];
  sede: string | null;
  x: number;
  y: number;
  alto: number;
}

export interface LineaOrg {
  d: string;
  tipo: 'solida' | 'discontinua' | 'punteada';
  color: string;
}

export interface FranjaOrg {
  etiqueta: string;
  detalle: string | null;
  y: number;
  alto: number;
}

export interface RedOrg {
  x: number;
  y: number;
  ancho: number;
  alto: number;
  texto: string;
  color: string;
}

export interface LienzoOrg {
  cajas: CajaOrg[];
  lineas: LineaOrg[];
  franjas: FranjaOrg[];
  redes: RedOrg[];
  ancho: number;
  alto: number;
}

export function altoCaja(personas: number): number {
  if (personas === 0) return CABECERA + 24;
  return (
    CABECERA +
    10 +
    Math.min(personas, MAX_PERSONAS) * FILA_PERSONA +
    (personas > MAX_PERSONAS ? 14 : 0)
  );
}

const NIVELES: string[] = NIVELES_ORGANIZACIONALES.map((n) => n.clave);

/** Una red de sucursales: quien da el visto bueno en cada sede y su equipo. */
interface Red {
  da: CargoFlujo;
  /** Los cargos que llevan su visto bueno (linea punteada). */
  equipo: CargoFlujo[];
  /** Los que dependen de el sin visto bueno (linea solida desde su caja en cada sede). */
  dependen: CargoFlujo[];
  sedes: string[];
}

interface Nodo {
  tipo: 'cargo' | 'red';
  cargo: CargoFlujo | null;
  red: Red | null;
  hijos: Nodo[];
  laterales: Nodo[];
  franja: number;
  /** Centro, en columnas desde el borde izquierdo del dibujo. */
  cx: number;
  /** Columna de la izquierda que ocupa (la red ocupa varias). */
  x0: number;
}

/** Quien se dibuja como hijo de quien: el primer cargo de arriba que se ve. */
export function padresVisibles(
  cargos: CargoFlujo[],
  visibles: CargoFlujo[],
): Map<CargoFlujo, CargoFlujo | null> {
  const porNombre = new Map(cargos.map((c) => [c.nombre.toLowerCase(), c]));
  const jefaturaDe = (areaId: number | null) =>
    areaId === null ? undefined : visibles.find((c) => c.jefatura && c.areaId === areaId);
  const salida = new Map<CargoFlujo, CargoFlujo | null>();
  for (const c of visibles) {
    // Los cargos fuera del catalogo cuelgan de la jefatura de su area.
    if (!c.enCatalogo) {
      salida.set(c, jefaturaDe(c.areaId) ?? null);
      continue;
    }
    const vistos = new Set<CargoFlujo>([c]);
    let actual = c.reportaA ? porNombre.get(c.reportaA.toLowerCase()) : undefined;
    let padre: CargoFlujo | null = null;
    while (actual && !vistos.has(actual)) {
      if (visibles.includes(actual)) {
        padre = actual;
        break;
      }
      vistos.add(actual);
      actual = actual.reportaA ? porNombre.get(actual.reportaA.toLowerCase()) : undefined;
    }
    salida.set(c, padre);
  }
  return salida;
}

export function armarLienzo(cargos: CargoFlujo[], verVacantes: boolean): LienzoOrg {
  const visibles = cargos.filter((c) => verVacantes || !c.vacante);
  const padres = padresVisibles(cargos, visibles);
  const porNombre = new Map(visibles.map((c) => [c.nombre.toLowerCase(), c]));

  // Las redes de sucursales: un cargo que da el visto bueno y lo ocupan en
  // varias sedes (Encargado Operativo de Sucursal). Quien lo da en una sola
  // sede (Coordinador de Soporte) queda en el arbol con su linea punteada.
  const redes: Red[] = [];
  const enRed = new Set<CargoFlujo>();
  for (const nombre of new Set(
    visibles.map((c) => c.vistoBuenoDe?.toLowerCase()).filter((x): x is string => !!x),
  )) {
    const da = porNombre.get(nombre);
    if (!da) continue;
    const sedesDa = [...new Set(da.personas.map((p) => p.sucursal))];
    if (sedesDa.length < 2) continue;
    const equipo = visibles.filter((c) => c.vistoBuenoDe?.toLowerCase() === nombre && c !== da);
    // Lo que cuelga de quien da el visto bueno sin llevarlo tambien va por sede:
    // si no, quedaria suelto, sin jefe ni linea.
    const dependen = visibles.filter(
      (c) => padres.get(c) === da && c.relacion === 'jerarquica' && !equipo.includes(c),
    );
    const otras = [
      ...new Set([...equipo, ...dependen].flatMap((c) => c.personas.map((p) => p.sucursal))),
    ].filter((s) => !sedesDa.includes(s));
    redes.push({ da, equipo, dependen, sedes: [...sedesDa, ...otras.sort()] });
    enRed.add(da);
    for (const c of [...equipo, ...dependen]) enRed.add(c);
  }
  const redDe = (c: CargoFlujo) => redes.find((r) => r.da === c);

  const franjaPropia = (c: CargoFlujo) => {
    const i = c.nivel ? NIVELES.indexOf(c.nivel) : -1;
    return i >= 0 ? i : null;
  };
  const ULTIMA = NIVELES.length - 1;
  /** La franja de una fila de la red: la suya, siempre debajo de quien da el visto bueno y sin pasar del nivel 5. */
  const franjaFila = (c: CargoFlujo, franjaRed: number) =>
    Math.min(ULTIMA, Math.max(franjaPropia(c) ?? franjaRed + 1, franjaRed + 1));

  // El arbol: cada nodo con sus hijos (de arriba abajo) y sus laterales (staff y
  // asesoria externa, al costado). La red entra donde estaria quien da el visto bueno.
  const vistos = new Set<CargoFlujo>();
  const nodoRed = (red: Red, franjaPadre: number | null): Nodo => {
    vistos.add(red.da);
    for (const e of [...red.equipo, ...red.dependen]) vistos.add(e);
    const propia =
      franjaPropia(red.da) ?? (franjaPadre !== null ? Math.min(ULTIMA, franjaPadre + 1) : 0);
    return {
      tipo: 'red',
      cargo: null,
      red,
      hijos: [],
      laterales: [],
      franja: franjaPadre !== null ? Math.max(propia, franjaPadre) : propia,
      cx: 0,
      x0: 0,
    };
  };
  const armar = (c: CargoFlujo, franjaPadre: number | null): Nodo => {
    vistos.add(c);
    const lateral = c.relacion !== 'jerarquica';
    // Staff y externos, en la franja de su jefe (como el v13), tengan o no nivel
    // propio: al costado de su jefe no hay lugar en otra franja. Sin nivel ni
    // jefe, un cargo del catalogo es una cabeza (arriba) y uno de afuera va abajo.
    let franja =
      lateral && franjaPadre !== null
        ? franjaPadre
        : (franjaPropia(c) ??
          (franjaPadre !== null ? Math.min(ULTIMA, franjaPadre + 1) : c.enCatalogo ? 0 : ULTIMA));
    // Un hijo no puede quedar arriba de su jefe.
    if (franjaPadre !== null && franja < franjaPadre) franja = franjaPadre;
    const nodo: Nodo = {
      tipo: 'cargo',
      cargo: c,
      red: null,
      hijos: [],
      laterales: [],
      franja,
      cx: 0,
      x0: 0,
    };
    for (const h of visibles) {
      if (padres.get(h) !== c || vistos.has(h)) continue;
      const red = redDe(h);
      if (red) {
        nodo.hijos.push(nodoRed(red, franja));
        continue;
      }
      if (enRed.has(h)) continue;
      const hijo = armar(h, franja);
      (h.relacion !== 'jerarquica' ? nodo.laterales : nodo.hijos).push(hijo);
    }
    return nodo;
  };
  const raices: Nodo[] = [];
  // Una red cuyo dador no tiene jefe a la vista (sin "Reporta a", o con la
  // cadena vacante escondida) es una cabeza mas: si no, desapareceria entera.
  const comoRaiz = (c: CargoFlujo) => {
    const red = redDe(c);
    if (red) raices.push(nodoRed(red, null));
    else if (!enRed.has(c)) raices.push(armar(c, null));
  };
  for (const c of visibles) if (!vistos.has(c) && !padres.get(c)) comoRaiz(c);
  // Lo que quedo suelto (un ciclo en "reporta a"): a la derecha, sin padre.
  for (const c of visibles) if (!vistos.has(c)) comoRaiz(c);

  // ---------- columnas ----------
  const esHoja = (n: Nodo) =>
    n.tipo === 'cargo' && n.hijos.length === 0 && n.laterales.length === 0;
  /** Las hojas de franjas distintas comparten columna, apiladas (como el v13). */
  const columnasDe = (n: Nodo): Array<Nodo | Nodo[]> => {
    const salida: Array<Nodo | Nodo[]> = [];
    for (const h of n.hijos) {
      if (!esHoja(h)) {
        salida.push(h);
        continue;
      }
      const pila = salida.find(
        (s): s is Nodo[] => Array.isArray(s) && !s.some((x) => x.franja === h.franja),
      );
      if (pila) pila.push(h);
      else salida.push([h]);
    }
    // De arriba abajo: la bajada recta llega a la primera sin cruzar a las otras.
    for (const col of salida) if (Array.isArray(col)) col.sort((a, b) => a.franja - b.franja);
    return salida;
  };
  const anchos = new Map<Nodo, number>();
  const ancho = (n: Nodo): number => {
    const ya = anchos.get(n);
    if (ya !== undefined) return ya;
    let a: number;
    if (n.tipo === 'red') a = n.red!.sedes.length + ORILLA_RED * 2;
    else {
      const centro = columnasDe(n).reduce((s, col) => s + (Array.isArray(col) ? 1 : ancho(col)), 0);
      const { izq, der } = repartir(n.laterales);
      const nucleo = Math.max(1, centro);
      const libre = (nucleo - 1) / 2;
      a = nucleo + Math.max(0, izq.length - libre) + Math.max(0, der.length - libre);
    }
    anchos.set(n, a);
    return a;
  };
  const colocar = (n: Nodo, x0: number): void => {
    n.x0 = x0;
    if (n.tipo === 'red') {
      n.cx = x0 + ORILLA_RED + n.red!.sedes.length / 2;
      return;
    }
    // Staff y externos van pegados a su jefe, en su misma franja (como el v13);
    // si el jefe tiene poco debajo, se abre lugar a los costados.
    const { izq, der } = repartir(n.laterales);
    const cols = columnasDe(n);
    const nucleo = Math.max(
      1,
      cols.reduce((s, col) => s + (Array.isArray(col) ? 1 : ancho(col)), 0),
    );
    const libre = (nucleo - 1) / 2;
    let x = x0 + Math.max(0, izq.length - libre);
    const inicio = x;
    for (const col of cols) {
      if (Array.isArray(col)) {
        for (const h of col) {
          h.x0 = x;
          h.cx = x + 0.5;
        }
        x += 1;
      } else {
        colocar(col, x);
        x += ancho(col);
      }
    }
    const fin = Math.max(x, inicio + 1);
    n.cx = (inicio + fin) / 2;
    izq.forEach((l, i) => colocar(l, n.cx - 1.5 - i));
    der.forEach((l, i) => colocar(l, n.cx + 0.5 + i));
  };
  let x = 0;
  for (const r of raices) {
    colocar(r, x);
    x += ancho(r);
  }
  const columnas = Math.max(1, x);

  // ---------- franjas y alturas ----------
  // Cada franja apila, por columna, lo que cae en ella; la red alinea sus filas
  // entre sedes (cada cargo del equipo en la misma altura en todas).
  interface Lugar {
    franja: number;
    columna: string;
    alto: number;
    caja: Omit<CajaOrg, 'y'> | null;
    /** En la red: el cargo de esa fila (las sedes la comparten). */
    fila: string | null;
  }
  const lugares: Lugar[] = [];
  const posX = (cx: number) => ROTULO + cx * PASO - ANCHO_CAJA / 2;
  const recorrer = (n: Nodo): void => {
    if (n.tipo === 'red') {
      const red = n.red!;
      red.sedes.forEach((sede, i) => {
        const cx = n.x0 + ORILLA_RED + i + 0.5;
        const columna = cx.toFixed(2);
        const filas: Array<{ c: CargoFlujo; franja: number }> = [
          { c: red.da, franja: n.franja },
          ...[...red.equipo, ...red.dependen].map((c) => ({ c, franja: franjaFila(c, n.franja) })),
        ];
        for (const { c, franja } of filas) {
          const personas = c.personas.filter((p) => p.sucursal === sede);
          if (personas.length === 0 && !verVacantes) {
            lugares.push({ franja, columna, alto: 0, caja: null, fila: c.nombre });
            continue;
          }
          const caja = {
            clave: `red:${c.nombre}:${sede}`,
            cargo: c,
            personas,
            sede,
            x: posX(cx),
            alto: altoCaja(personas.length),
          };
          lugares.push({ franja, columna, alto: caja.alto, caja, fila: c.nombre });
        }
      });
      return;
    }
    const c = n.cargo!;
    const caja = {
      clave: `cargo:${c.nombre}`,
      cargo: c,
      personas: c.personas,
      sede: null,
      x: posX(n.cx),
      alto: altoCaja(c.personas.length),
    };
    lugares.push({ franja: n.franja, columna: n.cx.toFixed(2), alto: caja.alto, caja, fila: null });
    for (const l of n.laterales) recorrer(l);
    for (const h of n.hijos) recorrer(h);
  };
  raices.forEach(recorrer);

  // En la red, todas las sedes usan el alto de la caja mas alta de esa fila; una
  // sede sin ese cargo (vacantes escondidas) deja el hueco para que las filas
  // sigan alineadas.
  const altoFila = new Map<string, number>();
  for (const l of lugares) {
    if (l.fila && l.caja) altoFila.set(l.fila, Math.max(altoFila.get(l.fila) ?? 0, l.caja.alto));
  }
  for (const l of lugares) {
    if (l.fila) l.alto = altoFila.get(l.fila) ?? 0;
  }

  const altoPorFranja = new Map<number, number>();
  const pilas = new Map<string, Lugar[]>();
  for (const l of lugares) {
    const k = `${l.franja}|${l.columna}`;
    const pila = pilas.get(k) ?? [];
    pila.push(l);
    pilas.set(k, pila);
  }
  for (const [k, pila] of pilas) {
    const franja = Number(k.split('|')[0]);
    const usados = pila.filter((l) => l.alto > 0);
    const alto =
      usados.reduce((s, l) => s + l.alto, 0) + Math.max(0, usados.length - 1) * SEPARACION;
    altoPorFranja.set(franja, Math.max(altoPorFranja.get(franja) ?? 0, alto));
  }
  // La red deja lugar abajo para su texto.
  const ultimaFranjaRed = new Map<Nodo, number>();
  for (const n of todasLasRedes(raices)) {
    const ultima = Math.max(
      n.franja,
      ...[...n.red!.equipo, ...n.red!.dependen].map((c) => franjaFila(c, n.franja)),
    );
    ultimaFranjaRed.set(n, ultima);
    altoPorFranja.set(ultima, (altoPorFranja.get(ultima) ?? 0) + PIE_RED);
  }

  const franjas: FranjaOrg[] = [];
  const yFranja = new Map<number, number>();
  let y = 0;
  NIVELES_ORGANIZACIONALES.forEach((nivel, i) => {
    const contenido = altoPorFranja.get(i);
    if (contenido === undefined) return;
    const alto = contenido + MARGEN_FRANJA * 2;
    yFranja.set(i, y);
    const etiqueta = nivel.nivel === null ? nivel.label : `Nivel ${nivel.nivel}`;
    franjas.push({ etiqueta, detalle: nivel.nivel === null ? null : nivel.label, y, alto });
    y += alto;
  });
  const altoTotal = y;

  // Posicion final de cada caja: su franja y su lugar en la pila.
  const cajas: CajaOrg[] = [];
  const porClave = new Map<string, CajaOrg>();
  for (const [k, pila] of pilas) {
    const franja = Number(k.split('|')[0]);
    let dy = (yFranja.get(franja) ?? 0) + MARGEN_FRANJA;
    for (const l of pila) {
      if (l.caja) {
        const caja: CajaOrg = { ...l.caja, y: dy };
        cajas.push(caja);
        porClave.set(caja.clave, caja);
      }
      if (l.alto > 0) dy += l.alto + SEPARACION;
    }
  }

  // ---------- lineas ----------
  const lineas: LineaOrg[] = [];
  const GRIS = '#94a3b8';
  const centro = (c: CajaOrg) => c.x + ANCHO_CAJA / 2;
  const abajo = (c: CajaOrg) => c.y + c.alto;
  const cajaNodo = (n: Nodo) => (n.cargo ? porClave.get(`cargo:${n.cargo.nombre}`) : undefined);
  const cajaRed = (red: Red, c: CargoFlujo, sede: string) =>
    porClave.get(`red:${c.nombre}:${sede}`);
  const r = (v: number) => Math.round(v * 10) / 10;

  const unir = (n: Nodo): void => {
    if (n.tipo === 'red') return;
    const padre = cajaNodo(n);
    if (!padre) return;
    // Hijos: una barra debajo del jefe y una bajada a cada uno.
    const destinos: Array<{ caja: CajaOrg; apilada: boolean }> = [];
    for (const col of columnasDe(n)) {
      if (Array.isArray(col)) {
        col.forEach((h, i) => {
          const c = cajaNodo(h);
          if (c) destinos.push({ caja: c, apilada: i > 0 });
        });
      } else if (col.tipo === 'red') {
        col.red!.sedes.forEach((s) => {
          const c = cajaRed(col.red!, col.red!.da, s);
          if (c) destinos.push({ caja: c, apilada: false });
        });
      } else {
        const c = cajaNodo(col);
        if (c) destinos.push({ caja: c, apilada: false });
      }
    }
    if (destinos.length > 0) {
      const arriba = Math.min(...destinos.map((d) => d.caja.y));
      const barra = arriba - 12;
      if (barra <= abajo(padre) + 2) {
        // Mismo nivel (Accionistas → Directorio): una linea recta.
        for (const d of destinos) {
          lineas.push({
            d: `M${r(centro(padre))},${r(abajo(padre))} L${r(centro(d.caja))},${r(d.caja.y)}`,
            tipo: 'solida',
            color: GRIS,
          });
        }
      } else {
        const xs = destinos.map((d) => (d.apilada ? d.caja.x - 10 : centro(d.caja)));
        const minX = Math.min(centro(padre), ...xs);
        const maxX = Math.max(centro(padre), ...xs);
        let d = `M${r(centro(padre))},${r(abajo(padre))} V${r(barra)} M${r(minX)},${r(barra)} H${r(maxX)}`;
        for (const dest of destinos) {
          if (dest.apilada) {
            const medio = dest.caja.y + CABECERA / 2;
            d += ` M${r(dest.caja.x - 10)},${r(barra)} V${r(medio)} H${r(dest.caja.x)}`;
          } else {
            d += ` M${r(centro(dest.caja))},${r(barra)} V${r(dest.caja.y)}`;
          }
        }
        lineas.push({ d, tipo: 'solida', color: GRIS });
      }
    }
    // Staff y asesoria externa: al costado, discontinua.
    for (const l of n.laterales) {
      const c = cajaNodo(l);
      if (!c) continue;
      const izquierda = centro(c) < centro(padre);
      const xa = izquierda ? padre.x : padre.x + ANCHO_CAJA;
      const xb = izquierda ? c.x + ANCHO_CAJA : c.x;
      const ya = padre.y + CABECERA / 2;
      const yb = c.y + CABECERA / 2;
      const medio = (xa + xb) / 2;
      lineas.push({
        d: `M${r(xa)},${r(ya)} H${r(medio)} V${r(yb)} H${r(xb)}`,
        tipo: 'discontinua',
        color: GRIS,
      });
      unir(l);
    }
    for (const h of n.hijos) unir(h);
  };
  raices.forEach(unir);

  // La red: el jefe de cada cargo del equipo baja por un costado con el color
  // de su area hasta la fila de ese cargo; el visto bueno, punteado en cada sede.
  const marcos: RedOrg[] = [];
  for (const n of todasLasRedes(raices)) {
    const red = n.red!;
    const enSedes = (c: CargoFlujo) =>
      red.sedes.map((s) => cajaRed(red, c, s)).filter((x): x is CajaOrg => !!x);
    const primera = posX(n.x0 + ORILLA_RED + 0.5);
    const ultima = posX(n.x0 + ORILLA_RED + red.sedes.length - 0.5) + ANCHO_CAJA;
    // Un carril por jefe (por afuera de la red, del lado donde esta el jefe) y
    // de ahi una rama a la fila de cada cargo suyo.
    const porJefe = new Map<CajaOrg, CargoFlujo[]>();
    for (const c of red.equipo) {
      const jefe = padres.get(c);
      const cajaJefe = jefe ? porClave.get(`cargo:${jefe.nombre}`) : undefined;
      if (cajaJefe && enSedes(c).length > 0)
        porJefe.set(cajaJefe, [...(porJefe.get(cajaJefe) ?? []), c]);
    }
    const carriles = { izq: 0, der: 0 };
    for (const [cajaJefe, delJefe] of porJefe) {
      const porIzq = centro(cajaJefe) < (primera + ultima) / 2;
      const i = porIzq ? carriles.izq++ : carriles.der++;
      const carril = porIzq ? primera - 20 - i * 8 : ultima + 20 + i * 8;
      const salida = abajo(cajaJefe) + 8 + i * 5;
      const filas = delJefe.map((c) => enSedes(c));
      const hasta = Math.max(...filas.map((f) => Math.min(...f.map((x) => x.y)) - 7));
      let d = `M${r(centro(cajaJefe))},${r(abajo(cajaJefe))} V${r(salida)} H${r(carril)} V${r(hasta)}`;
      for (const f of filas) {
        const yFila = Math.min(...f.map((x) => x.y)) - 7;
        const xs = f.map(centro);
        d += ` M${r(carril)},${r(yFila)} H${r(porIzq ? Math.max(...xs) : Math.min(...xs))}`;
        for (const caja of f) d += ` M${r(centro(caja))},${r(yFila)} V${r(caja.y)}`;
      }
      lineas.push({ d, tipo: 'solida', color: delJefe[0].color ?? GRIS });
    }
    for (const s of red.sedes) {
      const da = cajaRed(red, red.da, s);
      if (!da) continue;
      const ultimas = red.equipo.map((c) => cajaRed(red, c, s)).filter((x): x is CajaOrg => !!x);
      if (ultimas.length > 0) {
        const hasta = Math.max(...ultimas.map((u) => u.y));
        lineas.push({
          d: `M${r(da.x + 14)},${r(abajo(da))} V${r(hasta)}`,
          tipo: 'punteada',
          color: red.da.color ?? GRIS,
        });
      }
      // Los que dependen de el en esa sede, con linea solida por el otro costado.
      const suyos = red.dependen.map((c) => cajaRed(red, c, s)).filter((x): x is CajaOrg => !!x);
      if (suyos.length > 0) {
        const hasta = Math.max(...suyos.map((u) => u.y));
        lineas.push({
          d: `M${r(da.x + ANCHO_CAJA - 14)},${r(abajo(da))} V${r(hasta)}`,
          tipo: 'solida',
          color: red.da.color ?? GRIS,
        });
      }
    }
    const todas = [...enSedes(red.da), ...[...red.equipo, ...red.dependen].flatMap(enSedes)];
    if (todas.length > 0) {
      const top = Math.min(...todas.map((c) => c.y)) - 10;
      const franjaFin = ultimaFranjaRed.get(n) ?? n.franja;
      const fondo =
        (yFranja.get(franjaFin) ?? 0) +
        (altoPorFranja.get(franjaFin) ?? 0) +
        MARGEN_FRANJA * 2 -
        10;
      marcos.push({
        x: primera - 10,
        y: top,
        ancho: ultima - primera + 20,
        alto: fondo - top,
        color: red.da.color ?? GRIS,
        texto: `Red de sucursales · cada cargo depende del jefe de su área (línea de color) · ${red.da.nombre} da el visto bueno de su sede (punteada)`,
      });
    }
  }

  // Visto bueno fuera de una red (Coordinador de Soporte → Técnico Especialista).
  for (const c of visibles) {
    if (!c.vistoBuenoDe || enRed.has(c)) continue;
    const da = porNombre.get(c.vistoBuenoDe.toLowerCase());
    const a = porClave.get(`cargo:${c.nombre}`);
    const b = da ? porClave.get(`cargo:${da.nombre}`) : undefined;
    if (!a || !b) continue;
    const color = da!.color ?? GRIS;
    if (Math.abs(centro(a) - centro(b)) < 1) {
      const xv = b.x + ANCHO_CAJA - 14;
      lineas.push({ d: `M${r(xv)},${r(abajo(b))} V${r(a.y)}`, tipo: 'punteada', color });
    } else {
      const medio = a.y - 8;
      lineas.push({
        d: `M${r(centro(b))},${r(abajo(b))} V${r(medio)} H${r(centro(a))} V${r(a.y)}`,
        tipo: 'punteada',
        color,
      });
    }
  }

  return {
    cajas,
    lineas,
    franjas,
    redes: marcos,
    ancho: ROTULO + columnas * PASO + 24,
    alto: altoTotal,
  };
}

/** Un lateral va a la derecha; con varios, se alternan empezando por la izquierda (Líder | GG | TI). */
function repartir<T>(laterales: T[]): { izq: T[]; der: T[] } {
  if (laterales.length <= 1) return { izq: [], der: laterales };
  return {
    izq: laterales.filter((_, i) => i % 2 === 0),
    der: laterales.filter((_, i) => i % 2 === 1),
  };
}

function todasLasRedes(raices: Nodo[]): Nodo[] {
  const salida: Nodo[] = [];
  const ver = (n: Nodo) => {
    if (n.tipo === 'red') salida.push(n);
    n.laterales.forEach(ver);
    n.hijos.forEach(ver);
  };
  raices.forEach(ver);
  return salida;
}
