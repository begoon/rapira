import { lex, type Token, type TokenKind } from './lexer.ts';
import { ParseError, type LexError, type SourceError } from './errors.ts';
import { msg, same, wanted, type Message } from './messages.ts';
import type {
  Expr, Stmt, Program, LValue, Param, ProcDef, FuncDef,
  CaseWhen, ListedName, LoopHeader, OutputItem, OutputDirection, InputDirection, InputMode,
} from './ast.ts';
import { UNSUPPORTED, UNSUPPORTED_MODES, normalize } from './keywords.ts';

/** Throws the first error. */
export function parse(tokens: Token[]): Program {
  const parser = new Parser(tokens);
  const program = parser.parseProgram();
  if (parser.errors.length > 0) throw parser.errors[0];
  return program;
}

/** Every syntax error in the program, in order. With any, `program` must not be run. */
export function parseSource(src: string, firstLine = 1): { program: Program; errors: SourceError[] } {
  const { tokens, errors } = lex(src, firstLine);
  const parser = new Parser(tokens, errors);
  const program = parser.parseProgram();
  return { program, errors: [...errors, ...parser.errors].sort((a, b) => a.pos!.offset - b.pos!.offset) };
}

/** Words that begin a statement and are unlikely to be anything else at the start of a line. */
const STATEMENT_WORDS: ReadonlySet<TokenKind> = new Set<TokenKind>([
  'PROC', 'FUNC', 'IF', 'CASE', 'WHILE', 'REPEAT', 'FOR', 'OUT', 'QUESTION', 'IN',
  'CONTROL', 'STOP', 'EXIT', 'OPEN', 'CLOSE', 'POSITION', 'ERASE',
]);

/** Regex matching identifier-shaped text (letter then letters/digits/underscore). */
const IDENT_RE = /^[A-Za-z\p{Script=Cyrillic}][A-Za-z\p{Script=Cyrillic}0-9_]*$/u;

/** Is this token usable as an identifier in operand/name positions? */
function isWordToken(t: Token): boolean {
  if (t.kind === 'IDENT') return true;
  // Any keyword token whose printable text is identifier-shaped is contextually
  // available as an identifier ("имена различаются от ключевых слов контекстно").
  return IDENT_RE.test(t.text);
}

/** Source spelling of the tokens `eat` may ask for without a description. */
const SPELLING: Partial<Record<TokenKind, string>> = {
  LPAREN: '(', RPAREN: ')', RBRACK: ']', COLON: ':', SEMI: ';',
};

function expected(what: Message, got: Token): ParseError {
  const atEnd = got.kind === 'EOF';
  return new ParseError(msg.expected(what, atEnd ? null : got.text), got.pos, atEnd);
}

class Parser {
  private i = 0;
  /** Depth of currently-open `< … >` tuple literals; while > 0 the comparison
   *  parser does not consume a bare `>` as a binary operator. */
  private tupleDepth = 0;

  /** When parsing the discriminant of a `ВЫБОР expr ИЗ …`, the trailing `ИЗ`
   *  must remain available as the case keyword. Setting this suppresses the
   *  membership binary operator inside that single expression. */
  private noOfBinop = false;

  readonly errors: ParseError[] = [];

  /** What ends each statement list now being parsed, outermost first. */
  private readonly openLists: TokenKind[][] = [];

  constructor(private readonly tokens: Token[], private readonly lexErrors: LexError[] = []) {}

  // ---- error recovery ----
  //
  // After an error the parser goes on, to find the others. A made-up error is
  // worse than a missed one, so blocks keep their structure whatever happens in
  // their headings, and an error that may follow from an earlier one is dropped.

  private report(error: ParseError): void {
    const { offset, line } = error.pos!;
    if (this.errors.some((e) => e.pos!.offset === offset)) return;
    if (this.lexErrors.length > 0) { // a token is missing nearby
      const before = this.tokens[this.i - 1]?.pos.line;
      if (this.at('EOF') || this.lexErrors.some(({ pos }) => pos!.line === line || pos!.line === before)) return;
    }
    this.errors.push(error);
  }

  /** Report what `parseInner` throws and skip the rest of the statement. */
  private guarded<T>(fallback: T, parseInner: () => T, until?: TokenKind): T {
    const first = this.i;
    try {
      return parseInner();
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.report(e);
      if (this.i === first && !this.at('SEMI', 'EOF') && !this.atCloser()) this.i++;
      while (!this.atStatementBoundary(until)) this.i++;
      return fallback;
    }
  }

  private atStatementBoundary(until?: TokenKind): boolean {
    const t = this.peek();
    if (t.kind === 'SEMI' || t.kind === 'EOF' || t.kind === until || this.atCloser()) return true;
    return this.startsLine() && STATEMENT_WORDS.has(t.kind);
  }

  private startsLine(): boolean {
    return this.i === 0 || this.tokens[this.i - 1]!.pos.line < this.peek().pos.line;
  }

  /** A word that ends a block or a branch, and is not used as a name here. */
  private atCloser(): boolean {
    if (!this.at('ALL', 'KNC', 'ELSE', 'RES', 'BANG')) return false;
    const next = this.peek(this.at('EOF') ? 0 : 1).kind;
    if (this.at('RES')) return next === 'COLON';
    return !['ASSIGN', 'LPAREN', 'LBRACK', 'DOT'].includes(next);
  }

  /** The heading of a block, up to and including the `end` that opens its body. */
  private heading<T>(fallback: T, end: TokenKind, what: Message, parseInner: () => T): T {
    const errorsBefore = this.errors.length;
    const result = this.guarded(fallback, parseInner, end);
    if (this.match(end)) return result;
    if (this.errors.length > errorsBefore) return result; // reported already
    this.report(expected(what, this.peek()));
    // Go past what is in the way; if there is no `end` at all, the body starts here.
    const here = this.i;
    const sameLine = end === 'SEMI'; // a later `;` belongs to some statement
    while (!this.atStatementBoundary(end) && !(sameLine && this.startsLine())) this.i++;
    if (!this.match(end) && !sameLine) this.i = here;
    return result;
  }

  /** The word that ends a block. A missing one is reported and taken as given. */
  private closing(kind: TokenKind, what: Message): boolean {
    if (this.match(kind)) return true;
    // An unclosed text or comment may have swallowed it.
    if (this.lexErrors.length === 0) this.report(expected(what, this.peek()));
    return false;
  }

  /** Parse inside an unambiguous bracket pair, where the enclosing tuple's `>`
   *  and the enclosing ВЫБОР's `ИЗ` cannot occur, so both are operators again. */
  private bracketed<T>(parseInner: () => T): T {
    const { tupleDepth, noOfBinop } = this;
    this.tupleDepth = 0;
    this.noOfBinop = false;
    try {
      return parseInner();
    } finally {
      this.tupleDepth = tupleDepth;
      this.noOfBinop = noOfBinop;
    }
  }

  private parseExpressionList(): Expr[] {
    const items = [this.parseExpression()];
    while (this.match('COMMA')) items.push(this.parseExpression());
    return items;
  }

  // ---- token helpers ----

  private peek(k = 0): Token { return this.tokens[this.i + k]!; }
  private at(...kinds: TokenKind[]): boolean { return kinds.includes(this.peek().kind); }
  private advance(): Token { return this.tokens[this.i++]!; }

  private eat(kind: TokenKind, what?: Message): Token {
    const t = this.peek();
    if (t.kind !== kind) {
      throw expected(what ?? wanted.symbol(SPELLING[kind] ?? kind), t);
    }
    return this.advance();
  }

  private match(...kinds: TokenKind[]): Token | null {
    if (this.at(...kinds)) return this.advance();
    return null;
  }

  /** Does the k-th token from here end a statement? Closing words such as ВСЕ are
   *  identifier-shaped, so an optional name has to rule them out first. */
  private atStatementEnd(k = 0): boolean {
    return ['SEMI', 'EOF', 'ALL', 'ELSE', 'KNC', 'RES', 'BANG'].includes(this.peek(k).kind);
  }

  // Optional trailing semicolons are allowed in many places.
  private skipSemis(): void {
    while (this.match('SEMI')) { /* consume */ }
  }

  // ---- program ----

  parseProgram(): Program {
    return { body: this.parseStmtList() };
  }

  // ---- statements ----

  /** Parse a single statement. Does NOT consume the trailing `;`. */
  private parseStatement(): Stmt {
    const t = this.peek();
    switch (t.kind) {
      case 'PROC':    return this.parseProcDef();
      case 'FUNC':    return this.parseFuncDef();
      case 'IF':      return this.parseIf();
      case 'CASE':    return this.parseCase();
      case 'WHILE':
      case 'REPEAT':
      case 'FOR':     return this.parseLoop();
      case 'OUT':
      case 'QUESTION':return this.parseOutput();
      case 'IN':      return this.parseInput();
      case 'CONTROL': return this.parseControl();
      case 'STOP':    this.advance(); return { kind: 'Stop', pos: t.pos };
      case 'EXIT':    this.advance(); return { kind: 'Exit', pos: t.pos };
      case 'RUN':     this.advance(); return { kind: 'Run',  pos: t.pos };
      case 'OPEN':     return this.parseFileOpen();
      case 'CLOSE':    return this.parseFileClose();
      case 'POSITION': return this.parseFilePosition();
      case 'ERASE':    return { kind: 'FileErase', pos: this.advance().pos, path: this.parseExpression() };
      case 'ROBIK':   // language directives (§2): accepted, no effect
      case 'RAPIRA':
      case 'STEP':    // ШАГ is an answer to the debugger; like ПУСК, no effect in a program
        if (!this.atStatementEnd(1)) break; // otherwise an ordinary name
        this.advance();
        return { kind: 'Empty', pos: t.pos };
      case 'SEMI':    // empty statement
        return { kind: 'Empty', pos: t.pos };
    }
    if (this.atWordStatement('ВКЛ') || this.atWordStatement('ВЫКЛ')) return this.parseSwitch();
    if (this.atWordStatement('КАТАЛОГ')) return this.parseCatalogue();
    return this.parseAssignOrCall();
  }

  /** At a statement such as `ВКЛ СЛЕД`? These words are not reserved, so only another
   *  word after the first, or nothing, tells the statement from the use of a name. */
  private atWordStatement(word: string): boolean {
    if (!this.at('IDENT') || normalize(this.peek().text) !== word) return false;
    const next = this.peek(1);
    return this.atStatementEnd(1) || (isWordToken(next) && !['AND', 'OR', 'OF', 'KIND'].includes(next.kind));
  }

  /** ВКЛ and ВЫКЛ (§35). */
  private parseSwitch(): Stmt {
    const { text, pos } = this.advance();
    const on = normalize(text) === 'ВКЛ';
    const next = this.peek(), mode = normalize(next.text);
    if (UNSUPPORTED_MODES.has(mode)) throw new ParseError(msg.unsupported(`${normalize(text)} ${mode}`), pos);
    if (this.match('OUT') || this.matchWord('ОТЛАДКУ')) {
      const device = this.parseOutputDirection();
      if (device.kind === 'default') throw expected(wanted.device, this.peek());
      return { kind: 'Redirect', on, stream: mode === 'ВЫВОД' ? 'program' : 'debug', device, pos };
    }
    if (this.match('IN')) {
      this.eat('OF', same('ИЗ ФАЙЛА'));
      this.match('FILE_GEN'); // optional ФАЙЛА
      return { kind: 'RedirectInput', on, handle: this.normalizedIdent(wanted.fileName), pos };
    }
    if (this.matchWord('СЛЕД')) {
      return { kind: 'Trace', on, what: this.matchWord('СТРОК') ? 'lines' : 'calls', names: null, pos };
    }
    if (this.matchWord('ПРОКРУТКУ')) {
      this.matchWord('ИМЕН');
      return { kind: 'Trace', on, what: 'names', names: this.match('COLON') ? this.parseListedNames() : null, pos };
    }
    const ask = on && this.matchWord('ЧАСТ');
    if (!this.matchWord('ЗАЩИТУ')) throw expected(ask ? wanted.protection : wanted.mode, this.peek());
    this.matchWord('ИМЕН');
    this.eat('COLON', wanted.colonBeforeProtected);
    return { kind: 'Protect', level: ask ? 'ask' : on ? 'full' : null, names: this.parseListedNames(), pos };
  }

  private parseListedNames(): ListedName[] {
    const names: ListedName[] = [];
    do {
      const { pos } = this.peek();
      names.push({ name: this.normalizedIdent(wanted.listedName), pos });
    } while (this.match('COMMA'));
    return names;
  }

  /** КАТАЛОГ (§34). Without ИМЕН it lists the disk, which we don't do. */
  private parseCatalogue(): Stmt {
    const { pos } = this.advance();
    if (this.atStatementEnd() || this.at('TO_DIR', 'IN_DIR') || this.matchWord('ФАЙЛОВ')) {
      throw new ParseError(msg.unsupported('КАТАЛОГ ФАЙЛОВ'), pos);
    }
    const all = this.matchWord('ВСЕХ');
    if (!this.matchWord('ИМЕН')) throw expected(wanted.names, this.peek());
    return { kind: 'Catalogue', all, direction: this.parseOutputDirection(), pos };
  }

  /** НА ЭКРАН, НА БУМАГУ, В [ФАЙЛ] имя, or nothing. */
  private parseOutputDirection(): OutputDirection {
    if (this.match('TO_DIR')) {
      if (this.match('SCREEN')) return { kind: 'screen' };
      if (this.match('PAPER')) return { kind: 'paper' };
      throw expected(wanted.screenOrPaper, this.peek());
    }
    if (this.match('IN_DIR')) {
      this.match('FILE');
      return { kind: 'file', handle: this.normalizedIdent(wanted.fileName) };
    }
    return { kind: 'default' };
  }

  /** Skip a word that isn't reserved, if it comes next. */
  private matchWord(word: string): boolean {
    const found = this.at('IDENT') && normalize(this.peek().text) === word;
    if (found) this.advance();
    return found;
  }

  // ---- routine definitions ----

  private parseProcDef(): ProcDef {
    const start = this.eat('PROC').pos;
    const { name, params } = this.parseRoutineHeading(wanted.procedureName, wanted.semicolonAfterProcedureHeading, true);
    const locals = this.parseNamesDecl(params);
    const body = this.parseStmtList('KNC');
    this.closing('KNC', wanted.closing('КНЦ', `ПРОЦ ${name}`, start.line));
    return { kind: 'ProcDef', name, params, locals, body, pos: start };
  }

  private parseFuncDef(): FuncDef {
    const start = this.eat('FUNC').pos;
    const { name, params } = this.parseRoutineHeading(wanted.functionName, wanted.semicolonAfterFunctionHeading, false);
    const locals = this.parseNamesDecl(params);
    const body = this.parseStmtList('RES', 'KNC');
    let result: Expr = { kind: 'EmptyLit', pos: start };
    if (this.closing('RES', wanted.closing('РЕЗ', `ФУНК ${name}`, start.line))) {
      result = this.guarded(result, () => {
        this.eat('COLON', wanted.colonAfterResult);
        return this.parseExpression();
      });
    }
    this.match('SEMI');
    this.closing('KNC', wanted.closing('КНЦ', `ФУНК ${name}`, start.line));
    return { kind: 'FuncDef', name, params, locals, body, result, pos: start };
  }

  private parseRoutineHeading(nameWanted: Message, end: Message, allowOutAndInOut: boolean): { name: string; params: Param[] } {
    const heading = { name: '', params: [] as Param[] };
    return this.heading(heading, 'SEMI', end, () => {
      heading.name = this.normalizedIdent(nameWanted);
      if (this.match('LPAREN')) {
        heading.params = this.parseParamList(allowOutAndInOut);
        this.eat('RPAREN');
      }
      return heading;
    });
  }

  /** Parse `ИМЕНА: имя1, имя2, ... ;` declaration if present. */
  private parseNamesDecl(params: Param[] = []): string[] {
    if (!this.at('NAMES')) return [];
    this.advance();
    return this.heading<string[]>([], 'SEMI', wanted.semicolonAfterNames, () => {
      this.eat('COLON');
      const names: string[] = [];
      do {
        const { pos } = this.peek();
        const name = this.normalizedIdent(wanted.localName);
        if (names.includes(name) || params.some((p) => p.name === name)) {
          this.report(new ParseError(msg.duplicateLocal(name), pos));
        }
        names.push(name);
      } while (this.match('COMMA'));
      return names;
    });
  }

  private parseParamList(allowOutAndInOut: boolean): Param[] {
    const params: Param[] = [];
    if (this.at('RPAREN')) return params;
    do {
      const param = this.parseParam(allowOutAndInOut);
      if (params.some((p) => p.name === param.name)) this.report(new ParseError(msg.duplicateParameter(param.name), param.pos));
      params.push(param);
    } while (this.match('COMMA'));
    return params;
  }

  private parseParam(allowOutAndInOut: boolean): Param {
    const t = this.peek();
    // <=> name  →  inout
    if (this.match('INOUT_PARAM')) {
      if (!allowOutAndInOut) throw new ParseError(msg.functionInOut, t.pos);
      const name = this.normalizedIdent(wanted.parameterName);
      return { mode: 'inout', name, pos: t.pos };
    }
    // [=>] name [=>]  — leading => is an explicit "in" marker; trailing => makes it "out"
    this.match('OUT_PARAM'); // consume optional leading =>
    const name = this.normalizedIdent(wanted.parameterName);
    if (this.match('OUT_PARAM')) {
      if (!allowOutAndInOut) throw new ParseError(msg.functionOut, t.pos);
      return { mode: 'out', name, pos: t.pos };
    }
    return { mode: 'in', name, pos: t.pos };
  }

  /** Read statements until any of the given terminator tokens (or EOF); without
   *  terminators, the whole program, where `;` between statements is optional. */
  private parseStmtList(...terms: TokenKind[]): Stmt[] {
    const out: Stmt[] = [];
    this.openLists.push(terms);
    for (;;) {
      this.skipSemis();
      if (this.at(...terms, 'EOF')) break;
      if (this.atCloser()) {
        const t = this.peek();
        if (this.openLists.some((list) => list.includes(t.kind))) break; // our own end is missing
        // Often the end of a block whose beginning had an error.
        if (this.errors.length + this.lexErrors.length === 0) this.report(new ParseError(msg.nothingToClose(t.text), t.pos));
        if (this.advance().kind === 'RES') while (!this.atStatementBoundary()) this.i++; // its expression
        continue;
      }
      if (this.errors.length > 0 && this.at('NAMES') && this.peek(1).kind === 'COLON') {
        this.parseNamesDecl(); // cut off from its heading by an error there
        continue;
      }
      const errorsBefore = this.errors.length;
      const statement = this.guarded(null, () => this.parseStatement());
      if (statement) out.push(statement);
      if (terms.length === 0 || this.at(...terms, 'SEMI', 'EOF') || this.atCloser()) continue;
      if (this.errors.length > errorsBefore) continue; // has just recovered
      this.report(expected(wanted.semicolonBetweenStatements, this.peek()));
      if (!this.startsLine()) while (!this.atStatementBoundary() && !STATEMENT_WORDS.has(this.peek().kind)) this.i++;
    }
    this.openLists.pop();
    return out;
  }

  // ---- conditional ----

  private parseIf(): Stmt {
    const start = this.eat('IF').pos;
    const cond = this.heading<Expr>({ kind: 'EmptyLit', pos: start }, 'THEN', same('ТО'), () => this.parseExpression());
    const thenBody = this.parseStmtList('ELSE', 'ALL');
    let elseBody: Stmt[] | null = null;
    if (this.match('ELSE')) {
      elseBody = this.parseStmtList('ALL');
    }
    this.closing('ALL', wanted.closing('ВСЕ', 'ЕСЛИ', start.line));
    return { kind: 'If', cond, then: thenBody, else: elseBody, pos: start };
  }

  // ---- case ----

  private parseCase(): Stmt {
    const start = this.eat('CASE').pos;
    let discriminant: Expr | null = null;
    // `ВЫБОР ИЗ` (conditionless) vs. `ВЫБОР expr ИЗ` (with discriminant)
    if (!this.match('OF')) {
      discriminant = this.heading<Expr>({ kind: 'EmptyLit', pos: start }, 'OF', same('ИЗ'), () => {
        const prev = this.noOfBinop;
        this.noOfBinop = true;
        try {
          return this.parseExpression();
        } finally {
          this.noOfBinop = prev;
        }
      });
    }
    const whens: CaseWhen[] = [];
    // First branch has no leading '!'; subsequent ones do.
    if (!this.at('ELSE', 'ALL')) {
      whens.push(this.parseCaseBranch(discriminant !== null));
      while (this.match('BANG')) {
        whens.push(this.parseCaseBranch(discriminant !== null));
      }
    }
    let elseBody: Stmt[] | null = null;
    if (this.match('ELSE')) {
      elseBody = this.parseStmtList('ALL');
    }
    this.closing('ALL', wanted.closing('ВСЕ', 'ВЫБОР', start.line));
    return { kind: 'Case', discriminant, whens, else: elseBody, pos: start };
  }

  private parseCaseBranch(multiValue: boolean): CaseWhen {
    const startPos = this.peek().pos;
    const values = this.heading<Expr[]>([], 'COLON', wanted.colonAfterBranch, () =>
      multiValue ? this.parseExpressionList() : [this.parseExpression()]);
    const body = this.parseStmtList('BANG', 'ELSE', 'ALL');
    return { values, body, pos: startPos };
  }

  // ---- loops ----

  private parseLoop(): Stmt {
    const start = this.peek().pos;
    const nothing: LoopHeader = { kind: 'Repeat', count: { kind: 'EmptyLit', pos: start }, pos: start };
    const header = this.heading(nothing, 'DCOLON', wanted.loopBody, () => this.parseLoopHeader());
    const body = this.parseStmtList('ALL');
    this.closing('ALL', wanted.loopEnd(start.line));
    return { kind: 'Loop', header, body, pos: start };
  }

  private parseLoopHeader(): LoopHeader {
    const t = this.peek();
    if (this.match('WHILE')) {
      const cond = this.parseExpression();
      return { kind: 'While', cond, pos: t.pos };
    }
    if (this.match('REPEAT')) {
      const count = this.parseExpression();
      this.match('TIMES'); // РАЗ / РАЗА — optional, decorative
      return { kind: 'Repeat', count, pos: t.pos };
    }
    if (this.match('FOR')) {
      const varName = this.normalizedIdent(wanted.loopVariable);
      // ДЛЯ x ИЗ collection  vs.  ДЛЯ x ОТ a ДО b [ШАГ s]
      if (this.match('OF')) {
        const collection = this.parseExpression();
        return { kind: 'ForIn', varName, collection, pos: t.pos };
      }
      this.eat('FROM', wanted.fromOrIn);
      const from = this.parseExpression();
      this.eat('TO', same('ДО'));
      const to = this.parseExpression();
      let step: Expr | null = null;
      if (this.match('STEP')) step = this.parseExpression();
      return { kind: 'ForRange', varName, from, to, step, pos: t.pos };
    }
    throw expected(wanted.loopKeyword, t);
  }

  // ---- I/O ----

  private parseOutput(): Stmt {
    const t = this.peek();
    let suppress = false;
    let direction: OutputDirection = { kind: 'default' };
    if (this.match('QUESTION')) {
      // ?items… — shortcut for ВЫВОД :
    } else {
      this.eat('OUT', same('ВЫВОД'));
      direction = this.parseOutputDirection();
      if (this.match('NLF')) suppress = true;
      this.eat('COLON', wanted.colonBeforeOutput);
    }
    // An empty list prints an empty line. It needs its `;`: a word such as ВСЕ would be a name.
    const items: OutputItem[] = this.at('SEMI', 'EOF') ? [] : [this.parseOutputItem()];
    while (items.length > 0 && this.match('COMMA')) items.push(this.parseOutputItem());
    return { kind: 'Output', direction, suppressNewline: suppress, items, pos: t.pos };
  }

  private parseOutputItem(): OutputItem {
    const expr = this.parseExpression();
    let width: Expr | null = null, precision: Expr | null = null;
    if (this.match('COLON')) {
      width = this.parseExpression();
      if (this.match('COLON')) precision = this.parseExpression();
    }
    return { expr, width, precision };
  }

  private parseInput(): Stmt {
    const t = this.eat('IN');
    let direction: InputDirection = { kind: 'console' };
    let mode: InputMode = 'default';
    if (this.match('OF')) { // ИЗ
      if (this.match('DZU')) {
        direction = { kind: 'dzu' };
      } else {
        this.match('FILE_GEN'); // optional ФАЙЛА
        direction = { kind: 'file', handle: this.normalizedIdent(wanted.fileName) };
      }
    }
    if (this.match('TEXTS')) mode = 'texts';
    else if (this.match('DATA')) mode = 'data';
    this.eat('COLON', wanted.colonBeforeInput);
    const targets: LValue[] = [this.parseLValue()];
    while (this.match('COMMA')) targets.push(this.parseLValue());
    return { kind: 'Input', direction, mode, targets, pos: t.pos };
  }

  private parseControl(): Stmt {
    const start = this.eat('CONTROL').pos;
    const cond = this.parseExpression();
    return { kind: 'Control', cond, pos: start };
  }

  /**
   * ОТКРЫТЬ путь КАК имя       — open a file at `путь`, label as `имя`
   * ОТКРЫТЬ имя                — the file is called `имя`, spelled as in the source
   */
  private parseFileOpen(): Stmt {
    const start = this.eat('OPEN').pos;
    const first = this.peek();
    if (isWordToken(first) && this.atStatementEnd(1)) {
      this.advance();
      const path: Expr = { kind: 'TextLit', value: first.text, pos: first.pos };
      return { kind: 'FileOpen', path, handle: normalize(first.text), pos: start };
    }
    const path = this.parseExpression();
    this.eat('AS', same('КАК'));
    const handle = this.normalizedIdent(wanted.fileName);
    return { kind: 'FileOpen', path, handle, pos: start };
  }

  /** ЗАКРЫТЬ [имя] — without a name, closes every open file */
  private parseFileClose(): Stmt {
    const start = this.eat('CLOSE').pos;
    const handle = this.atStatementEnd() ? null : this.normalizedIdent(wanted.fileName);
    return { kind: 'FileClose', handle, pos: start };
  }

  /** ПОЗИЦИЯ выражение = выражение. A bare name is the file's own; anything else gives
   *  its name as text. `=` separates the two, so the left one can't be a comparison. */
  private parseFilePosition(): Stmt {
    const start = this.eat('POSITION').pos;
    const first = this.peek();
    let handle: Expr;
    if (isWordToken(first) && this.peek(1).kind === 'EQ') {
      this.advance();
      handle = { kind: 'TextLit', value: first.text, pos: first.pos };
    } else {
      handle = this.parseAdditive();
    }
    this.eat('EQ', wanted.equalsInPosition);
    const value = this.parseExpression();
    return { kind: 'FilePosition', handle, value, pos: start };
  }

  /** expect an identifier and return its canonical (upper-case) form. */
  private normalizedIdent(what: Message): string {
    return normalize(this.expectIdent(what));
  }

  // ---- assignment / call ----

  private parseAssignOrCall(): Stmt {
    const start = this.peek().pos;
    const expr = this.parseExpression();

    // Canonical Agat:  expression -> qualified_name.
    // Our addition:    qualified_name := expression.
    // We support both by examining what follows.
    if (this.at('ASSIGN')) {
      const tok = this.advance();
      if (tok.text === ':=') {
        // LHS we just parsed is the target; RHS is the value.
        const value = this.parseExpression();
        const target = this.exprToLValue(expr);
        return { kind: 'Assign', target, value, pos: start };
      } else {
        // tok.text === '->' — LHS is value, RHS is target.
        const targetExpr = this.parseExpression();
        const target = this.exprToLValue(targetExpr);
        return { kind: 'Assign', target, value: expr, pos: start };
      }
    }

    // Otherwise: a Call at the statement level becomes a procedure-call statement.
    if (expr.kind === 'Call') {
      return { kind: 'ProcCall', callee: expr.callee, args: expr.args, pos: start };
    }
    const name = expr.kind === 'Name' ? expr.segments.join("'") : null;
    if (name !== null && UNSUPPORTED.has(name)) throw new ParseError(msg.unsupported(name), expr.pos);
    if (this.at('EOF')) throw expected(wanted.action, this.peek());
    if (name !== null) {
      throw new ParseError(msg.callNeedsBrackets(name), expr.pos);
    }
    throw new ParseError(msg.notStatement, expr.pos);
  }

  private exprToLValue(e: Expr): LValue {
    switch (e.kind) {
      case 'Name':  return { kind: 'Name',  segments: e.segments, pos: e.pos };
      case 'Index': return { kind: 'Index', obj: this.exprToLValue(e.obj), index: e.index, pos: e.pos };
      case 'Slice': return { kind: 'Slice', obj: this.exprToLValue(e.obj), from: e.from, to: e.to, pos: e.pos };
      case 'Field': return { kind: 'Field', obj: this.exprToLValue(e.obj), field: e.field, pos: e.pos };
      default:
        throw new ParseError(msg.notAssignable, e.pos);
    }
  }

  private parseLValue(): LValue {
    const e = this.parsePostfix(this.parseAtom());
    return this.exprToLValue(e);
  }

  // ---- expressions: precedence climb ----

  parseExpression(): Expr { return this.parseOr(); }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.at('OR')) {
      const t = this.advance();
      const right = this.parseAnd();
      left = { kind: 'BinOp', op: 'or', left, right, pos: t.pos };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.at('AND')) {
      const t = this.advance();
      const right = this.parseNot();
      left = { kind: 'BinOp', op: 'and', left, right, pos: t.pos };
    }
    return left;
  }

  private parseNot(): Expr {
    if (this.at('NOT')) {
      const t = this.advance();
      const operand = this.parseNot();
      return { kind: 'UnOp', op: 'not', operand, pos: t.pos };
    }
    return this.parseComparison();
  }

  /** Comparisons + ИЗ + ВИДА. Non-chaining: pick at most one. */
  private parseComparison(): Expr {
    const left = this.parseAdditive();
    const t = this.peek();
    const op = (() => {
      switch (t.kind) {
        case 'EQ':   return 'eq';
        case 'NEQ':  return 'neq';
        case 'LT':   return 'lt';
        // Inside a tuple literal, `>` is the closer, not a comparison.
        case 'GT':   return this.tupleDepth > 0 ? null : 'gt';
        case 'LEQ':  return 'leq';
        case 'GEQ':  return 'geq';
        case 'OF':   return this.noOfBinop ? null : 'in'; // ИЗ as binary operator
        case 'KIND': return 'kind';   // ВИДА
        default:     return null;
      }
    })();
    if (!op) return left;
    this.advance();
    const right = this.parseAdditive();
    return { kind: 'BinOp', op, left, right, pos: t.pos };
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative();
    while (this.at('PLUS', 'MINUS')) {
      const t = this.advance();
      const right = this.parseMultiplicative();
      left = { kind: 'BinOp', op: t.kind === 'PLUS' ? 'add' : 'sub', left, right, pos: t.pos };
    }
    return left;
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary();
    while (this.at('STAR', 'SLASH', 'INTDIV')) {
      const t = this.advance();
      const right = this.parseUnary();
      const op = t.kind === 'STAR' ? 'mul' : t.kind === 'SLASH' ? 'div' : 'intdiv';
      left = { kind: 'BinOp', op, left, right, pos: t.pos };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.at('MINUS')) {
      const t = this.advance();
      const operand = this.parsePower();
      return { kind: 'UnOp', op: 'neg', operand, pos: t.pos };
    }
    return this.parsePower();
  }

  /** `#` and `@` belong to the operand right after them (§16), so `#Т ** 2` is `(#Т) ** 2`. */
  private parseLength(): Expr {
    if (!this.at('HASH', 'AT')) return this.parsePostfix(this.parseAtom());
    const t = this.advance();
    const operand = this.parsePostfix(this.parseAtom());
    return { kind: 'UnOp', op: t.kind === 'HASH' ? 'len' : 'at', operand, pos: t.pos };
  }

  private parsePower(): Expr {
    const base = this.parseLength();
    if (this.at('POWER')) {
      const t = this.advance();
      const right = this.parseUnary(); // right-associative
      return { kind: 'BinOp', op: 'pow', left: base, right, pos: t.pos };
    }
    return base;
  }

  /** Apply postfix operators (.field, [i,...], [a:b], (...)) to a primary. */
  private parsePostfix(expr: Expr): Expr {
    for (;;) {
      if (this.match('DOT')) {
        const field = this.expectIdent(wanted.fieldName);
        expr = { kind: 'Field', obj: expr, field: normalize(field), pos: expr.pos };
        continue;
      }
      if (this.match('LBRACK')) {
        const obj = expr;
        expr = this.bracketed(() => this.parseIndexOrSlice(obj));
        continue;
      }
      if (this.match('LPAREN')) {
        const args = this.at('RPAREN') ? [] : this.bracketed(() => this.parseExpressionList());
        this.eat('RPAREN');
        expr = { kind: 'Call', callee: expr, args, pos: expr.pos };
        continue;
      }
      return expr;
    }
  }

  /** `[ {выр [: выр]}через, ]` (§11). Each item applies to the result of the one
   *  before, so `x[i, j]` is `x[i][j]`. Either end of a slice may be omitted. */
  private parseIndexOrSlice(obj: Expr): Expr {
    let result = obj;
    do {
      const first = this.at('COLON') ? null : this.parseExpression();
      if (this.match('COLON')) {
        const to = this.at('RBRACK', 'COMMA') ? null : this.parseExpression();
        result = { kind: 'Slice', obj: result, from: first, to, pos: obj.pos };
      } else {
        result = { kind: 'Index', obj: result, index: first!, pos: obj.pos };
      }
    } while (this.match('COMMA'));
    this.eat('RBRACK');
    return result;
  }

  // ---- atoms ----

  private parseAtom(): Expr {
    const t = this.peek();
    switch (t.kind) {
      case 'INT':  this.advance(); return { kind: 'IntLit',  value: t.value as bigint, pos: t.pos };
      case 'REAL': this.advance(); return { kind: 'RealLit', value: t.value as number, pos: t.pos };
      case 'TEXT': this.advance(); return { kind: 'TextLit', value: t.value as string, pos: t.pos };
      case 'LPAREN': {
        this.advance();
        const e = this.bracketed(() => this.parseExpression());
        this.eat('RPAREN');
        return e;
      }
      case 'LT':   return this.parseTupleLit();
      case 'GT':
        // A bare `>` here can only mean an empty closing — flag clearly.
        break;
      case 'LSET': return this.parseSetLit();
      case 'LREC': return this.parseRecordLit();
      case 'DOT':  return this.parseDotName();      // .пусто and similar reserved-name forms
      case 'IDENT': return this.parseCompoundName();
    }
    // Per the Agat spec, words are distinguished from keywords contextually.
    // In operand position, any identifier-shaped token (including ones the
    // lexer happened to recognise as a keyword, like `И` / `ИЗ`) refers to a name.
    if (isWordToken(t)) return this.parseCompoundName();
    throw expected(wanted.expression, t);
  }

  /** `< … >` tuple literal, including empty `<>`. */
  private parseTupleLit(): Expr {
    const start = this.eat('LT').pos;
    const items: Expr[] = [];
    if (!this.match('GT')) {
      this.tupleDepth++;
      try {
        items.push(this.parseExpression());
        while (this.match('COMMA')) items.push(this.parseExpression());
      } finally {
        this.tupleDepth--;
      }
      this.eat('GT', wanted.tupleEnd);
    }
    return { kind: 'TupleLit', items, pos: start };
  }

  private parseSetLit(): Expr {
    const start = this.eat('LSET').pos;
    let items: Expr[] = [];
    if (!this.match('RSET')) {
      items = this.bracketed(() => this.parseExpressionList());
      this.eat('RSET', wanted.setEnd);
    }
    return { kind: 'SetLit', items, pos: start };
  }

  private parseRecordLit(): Expr {
    const start = this.eat('LREC').pos;
    const fields: { name: string; value: Expr }[] = [];
    if (!this.at('RREC')) {
      do {
        const { text, pos } = this.peek();
        const field = this.parseRecordField();
        if (fields.some((f) => f.name === field.name)) this.report(new ParseError(msg.duplicateField(text), pos));
        fields.push(field);
      } while (this.match('COMMA'));
    }
    this.eat('RREC', wanted.recordEnd);
    return { kind: 'RecordLit', fields, pos: start };
  }

  private parseRecordField(): { name: string; value: Expr } {
    const name = normalize(this.expectIdent(wanted.recordFieldName));
    this.eat('COLON');
    const value = this.bracketed(() => this.parseExpression());
    return { name, value };
  }

  private parseDotName(): Expr {
    const start = this.eat('DOT').pos;
    const name = this.expectIdent(wanted.emptyAfterDot);
    if (normalize(name) === 'ПУСТО') return { kind: 'EmptyLit', pos: start };
    throw new ParseError(msg.unknownDotName(name), start);
  }

  /** identifier ('identifier)*  — compound name. */
  private parseCompoundName(): Expr {
    const t = this.peek();
    if (!isWordToken(t)) {
      throw expected(wanted.name, t);
    }
    this.advance();
    const segments: string[] = [normalize(t.text)];
    while (this.at('APOS')) {
      this.advance();
      segments.push(normalize(this.expectIdent(wanted.nameAfterApostrophe)));
    }
    return { kind: 'Name', segments, pos: t.pos };
  }

  /** Accept either an IDENT or any identifier-shaped keyword token. */
  private expectIdent(what: Message): string {
    const t = this.peek();
    if (!isWordToken(t)) {
      throw expected(what, t);
    }
    this.advance();
    return t.text;
  }
}
