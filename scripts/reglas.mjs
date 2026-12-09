// Reglas sobre el código fuente (03-herramientas.md §4, regla 4; revisión I0-9), con la API de
// TypeScript y sin otras dependencias. Corre en el contenedor sin red (subcomando probar) y, desde la
// etapa E, en la CI. Uso: node scripts/reglas.mjs [carpeta o archivo ...]   (por defecto: src scripts)
// El contexto sale de la ruta: .../src/motor/... (motor), .../src/... (app) o .../scripts/... (scripts).
// Cada falta se imprime como "REGLA <id> · <ruta>:<línea> · <mensaje>", y el script sale con 1.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import ts from 'typescript';

const CODIGO = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts']);
const OTRAS_EN_SRC = new Set(['.css', '.html', '.json']);
// Este archivo nombra lo prohibido como datos; la regla de nombres como texto no se le aplica.
const EXENTOS_DE_NOMBRES = new Set(['scripts/reglas.mjs']);
const NOMBRES_HTML = new Set(['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'srcdoc', 'srcDoc']);
const ESCRITURA_DOCUMENTO = new Set(['write', 'writeln']);
const TEMPORIZADORES = new Set(['setTimeout', 'setInterval']);
const ETIQUETAS_PROHIBIDAS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'base', 'link', 'meta']);
const ATRIBUTOS_URL = new Set(['href', 'src', 'action', 'formAction', 'formaction', 'srcset', 'srcSet', 'poster', 'data']);
const IMPORTACIONES_APP = new Set(['preact', 'preact/hooks', 'preact/jsx-runtime', '@sqlite.org/sqlite-wasm']);
const IMPORTACIONES_SCRIPTS = new Set(['esbuild', 'typescript']);
const DATE_LOCAL = new Set([
  'getFullYear', 'getMonth', 'getDate', 'getDay', 'getHours', 'getMinutes', 'getSeconds', 'getMilliseconds',
  'getTimezoneOffset', 'setFullYear', 'setMonth', 'setDate', 'setHours', 'setMinutes', 'setSeconds',
  'setMilliseconds', 'toDateString', 'toTimeString', 'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString',
]);

const faltas = [];

function contexto(ruta) {
  const r = `/${ruta.replace(/\\/g, '/')}`;
  if (r.includes('/src/motor/')) return 'motor';
  if (r.includes('/src/')) return 'app';
  if (r.includes('/scripts/')) return 'scripts';
  return 'app';
}

function archivos(entrada) {
  if (statSync(entrada).isFile()) return [entrada];
  return readdirSync(entrada, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).replace(/\\/g, '/'))
    .sort();
}

function revisar(ruta) {
  const tipo = contexto(ruta);
  const ext = extname(ruta);
  if (!CODIGO.has(ext)) {
    if (tipo === 'scripts' && ruta.includes('/ganchos/')) return;
    if ((tipo === 'app' || tipo === 'motor') && OTRAS_EN_SRC.has(ext)) return;
    faltas.push(`REGLA extension · ${ruta}:1 · extensión no permitida aquí (${ext || 'sin extensión'})`);
    return;
  }
  const texto = readFileSync(ruta, 'utf8');
  const clase = ext === '.tsx' ? ts.ScriptKind.TSX : ext === '.jsx' ? ts.ScriptKind.JSX
    : ['.ts', '.mts', '.cts'].includes(ext) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const fuente = ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true, clase);
  const linea = (nodo) => fuente.getLineAndCharacterOfPosition(nodo.getStart(fuente)).line + 1;
  const falta = (id, nodo, mensaje) => faltas.push(`REGLA ${id} · ${ruta}:${linea(nodo)} · ${mensaje}`);
  for (const d of fuente.parseDiagnostics ?? []) {
    const n = fuente.getLineAndCharacterOfPosition(d.start ?? 0).line + 1;
    faltas.push(`REGLA analisis · ${ruta}:${n} · ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
  }
  const exentoDeNombres = EXENTOS_DE_NOMBRES.has(ruta.replace(/\\/g, '/').replace(/^\.\//, ''));
  const permitidas = tipo === 'scripts' ? IMPORTACIONES_SCRIPTS : IMPORTACIONES_APP;

  const revisarImportacion = (nodo, especificador) => {
    if (!especificador || !ts.isStringLiteralLike(especificador)) {
      falta('importacion', nodo, 'importación con un nombre que no es texto fijo');
      return;
    }
    const nombre = especificador.text;
    if (nombre.startsWith('./') || nombre.startsWith('../')) return;
    if (tipo === 'scripts' && nombre.startsWith('node:')) return;
    if (!permitidas.has(nombre)) falta('importacion', nodo, `importa "${nombre}", fuera de la lista blanca`);
  };

  const visitar = (nodo) => {
    // Nombres que escriben HTML: como propiedad, como texto y como clave de un objeto.
    if (ts.isPropertyAccessExpression(nodo) && NOMBRES_HTML.has(nodo.name.text)) falta('html', nodo, `usa ${nodo.name.text}`);
    if (ts.isPropertyAccessExpression(nodo) && ESCRITURA_DOCUMENTO.has(nodo.name.text) && nodo.expression.getText(fuente) === 'document') {
      falta('html', nodo, `usa document.${nodo.name.text}`);
    }
    if (!exentoDeNombres && ts.isStringLiteralLike(nodo) && NOMBRES_HTML.has(nodo.text)) falta('html', nodo, `nombra ${nodo.text} como texto`);
    if ((ts.isPropertyAssignment(nodo) || ts.isMethodDeclaration(nodo) || ts.isShorthandPropertyAssignment(nodo))
      && nodo.name && ts.isIdentifier(nodo.name) && NOMBRES_HTML.has(nodo.name.text)) {
      falta('html', nodo, `usa ${nodo.name.text} como clave`);
    }
    // eval, Function y temporizadores con texto.
    if (ts.isIdentifier(nodo) && nodo.text === 'eval') falta('eval', nodo, 'usa eval');
    if ((ts.isCallExpression(nodo) || ts.isNewExpression(nodo)) && ts.isIdentifier(nodo.expression) && nodo.expression.text === 'Function') {
      falta('eval', nodo, 'usa Function');
    }
    if (ts.isCallExpression(nodo)) {
      const llamada = nodo.expression;
      const nombre = ts.isIdentifier(llamada) ? llamada.text : ts.isPropertyAccessExpression(llamada) ? llamada.name.text : '';
      const primero = nodo.arguments[0];
      if (TEMPORIZADORES.has(nombre) && !(primero && (ts.isArrowFunction(primero) || ts.isFunctionExpression(primero)))) {
        falta('eval', nodo, `${nombre} sin una función escrita ahí mismo`);
      }
      if (llamada.kind === ts.SyntaxKind.ImportKeyword) revisarImportacion(nodo, nodo.arguments[0]);
      if (ts.isIdentifier(llamada) && llamada.text === 'require') falta('importacion', nodo, 'usa require');
    }
    // Importaciones.
    if (ts.isImportDeclaration(nodo) || (ts.isExportDeclaration(nodo) && nodo.moduleSpecifier)) revisarImportacion(nodo, nodo.moduleSpecifier);
    // JSX.
    if (ts.isJsxOpeningElement(nodo) || ts.isJsxSelfClosingElement(nodo)) {
      const etiqueta = nodo.tagName.getText(fuente);
      if (ETIQUETAS_PROHIBIDAS.has(etiqueta)) falta('jsx', nodo, `etiqueta <${etiqueta}>`);
    }
    if (ts.isJsxAttribute(nodo)) {
      const nombre = nodo.name.getText(fuente);
      if (nombre === 'dangerouslySetInnerHTML') falta('jsx', nodo, 'usa dangerouslySetInnerHTML');
      if (nombre === 'style') falta('jsx', nodo, 'usa la prop style; los estilos van por clases');
      if (ATRIBUTOS_URL.has(nombre) && !(nodo.initializer && ts.isStringLiteral(nodo.initializer))) {
        falta('jsx', nodo, `${nombre} con un valor que no es texto fijo`);
      }
    }
    if (ts.isJsxSpreadAttribute(nodo)) falta('jsx', nodo, 'propiedades esparcidas: no se pueden revisar');
    // Motor: nada de fechas en la zona local.
    if (tipo === 'motor') {
      if (ts.isPropertyAccessExpression(nodo) && DATE_LOCAL.has(nodo.name.text)) falta('motor', nodo, `usa ${nodo.name.text}, que depende de la zona local`);
      if (ts.isPropertyAccessExpression(nodo) && nodo.name.text === 'parse' && nodo.expression.getText(fuente) === 'Date') falta('motor', nodo, 'usa Date.parse');
      if (ts.isNewExpression(nodo) && nodo.expression.getText(fuente) === 'Date') {
        const args = nodo.arguments ?? [];
        if (args.length > 1 || (args.length === 1 && (ts.isStringLiteralLike(args[0]) || ts.isTemplateExpression(args[0])))) {
          falta('motor', nodo, 'new Date con texto o con varios argumentos');
        }
      }
    }
    ts.forEachChild(nodo, visitar);
  };
  visitar(fuente);
}

const entradas = process.argv.slice(2);
for (const entrada of entradas.length ? entradas : ['src', 'scripts']) {
  for (const ruta of archivos(entrada)) revisar(ruta);
}
if (faltas.length) {
  console.error(`Reglas: ${faltas.length} faltas.\n${faltas.join('\n')}`);
  process.exit(1);
}
console.log('Reglas: sin faltas.');
