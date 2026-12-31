/**
 * Every message the interpreter can give, in Russian and English. An error
 * carries both and the host picks one: the CLI shows Russian, the playground
 * the language of its page.
 *
 * Keywords and names stay as they are written in programs. This file imports
 * types only, so anything may import it.
 */

import type { RValue } from './values.ts';

export type Lang = 'ru' | 'en';
export type Message = Readonly<Record<Lang, string>>;

const say = (ru: string, en: string): Message => ({ ru, en });

/** Text that needs no translation, such as a keyword. */
export const same = (text: string): Message => say(text, text);

type Kind = RValue['kind'];

/** Names of the kinds of values. ВИД returns the Russian ones. */
export const KIND_NAMES: Record<Kind, Message> = {
  int:     say('целое', 'integer'),
  real:    say('дробное', 'real number'),
  logical: say('логич', 'logical value'),
  text:    say('текст', 'text'),
  tuple:   say('кортеж', 'tuple'),
  set:     say('множ', 'set'),
  record:  say('запись', 'record'),
  file:    say('файл', 'file'),
  empty:   say('пусто', '.пусто, no value'),
  proc:    say('процедура', 'procedure'),
  func:    say('функция', 'function'),
  native:  say('функция', 'function'),
};

/** `need` with the kind of the value that was there instead. */
function got(need: Message, value: RValue): Message {
  const kind = KIND_NAMES[value.kind];
  return say(`${need.ru} (получено: ${kind.ru})`, `${need.en} (got: ${kind.en})`);
}

function gotTwo(need: Message, a: RValue, b: RValue): Message {
  const [l, r] = [KIND_NAMES[a.kind], KIND_NAMES[b.kind]];
  return say(`${need.ru} (получено: ${l.ru} и ${r.ru})`, `${need.en} (got: ${l.en} and ${r.en})`);
}

/** What the parser may be looking for; completes "Expected …". */
export const wanted = {
  symbol: (text: string) => say(`«${text}»`, `“${text}”`),
  procedureName: say('имя процедуры', 'a procedure name'),
  functionName: say('имя функции', 'a function name'),
  mode: say('ВЫВОД, ОТЛАДКУ, ВВОД, СЛЕД, ПРОКРУТКУ или ЗАЩИТУ', 'ВЫВОД, ОТЛАДКУ, ВВОД, СЛЕД, ПРОКРУТКУ or ЗАЩИТУ'),
  device: say('НА ЭКРАН, НА БУМАГУ или В ФАЙЛ', 'НА ЭКРАН, НА БУМАГУ or В ФАЙЛ'),
  listedName: say('имя', 'a name'),
  protection: say('ЗАЩИТУ после ЧАСТ', 'ЗАЩИТУ after ЧАСТ'),
  colonBeforeProtected: say('двоеточие и список имён после ЗАЩИТУ', 'a colon and a list of names after ЗАЩИТУ'),
  names: say('ИМЕН или ВСЕХ ИМЕН', 'ИМЕН or ВСЕХ ИМЕН'),
  localName: say('имя локального объекта', 'a local name'),
  parameterName: say('имя параметра', 'a parameter name'),
  loopVariable: say('имя переменной цикла', 'a loop variable name'),
  fileName: say('имя файла', 'a file name'),
  fieldName: say('имя поля', 'a field name'),
  recordFieldName: say('имя поля записи', 'a record field name'),
  nameAfterApostrophe: say('имя после апострофа', 'a name after the apostrophe'),
  name: say('имя', 'a name'),
  expression: say('выражение', 'an expression'),
  action: say('присваивание или вызов процедуры', 'an assignment or a procedure call'),
  emptyAfterDot: say('«пусто» после точки', '“пусто” after the dot'),
  semicolonAfterProcedureHeading: say('«;» после заголовка процедуры', '“;” after the procedure heading'),
  semicolonAfterFunctionHeading: say('«;» после заголовка функции', '“;” after the function heading'),
  semicolonAfterNames: say('«;» после объявления ИМЕНА', '“;” after the ИМЕНА declaration'),
  semicolonBetweenStatements: say('«;» между предписаниями', '“;” between statements'),
  colonAfterResult: say('«:» после РЕЗ', '“:” after РЕЗ'),
  colonAfterBranch: say('«:» после условия ветви ВЫБОР', '“:” after the condition of a ВЫБОР branch'),
  colonBeforeOutput: say('«:» перед списком вывода', '“:” before the output list'),
  colonBeforeInput: say('«:» перед списком ввода', '“:” before the input list'),
  loopBody: say('«::» перед телом цикла', '“::” before the loop body'),
  equalsInPosition: say('«=» в предписании ПОЗИЦИЯ', '“=” in the ПОЗИЦИЯ statement'),
  tupleEnd: say('«>» в конце кортежа', '“>” at the end of the tuple'),
  setEnd: say('«*>» в конце множества', '“*>” at the end of the set'),
  recordEnd: say('«¤>» в конце записи', '“¤>” at the end of the record'),
  fromOrIn: say('ОТ или ИЗ', 'ОТ or ИЗ'),
  loopKeyword: say('ПОКА, ПОВТОР или ДЛЯ', 'ПОКА, ПОВТОР or ДЛЯ'),
  screenOrPaper: say('ЭКРАН или БУМАГУ после НА', 'ЭКРАН or БУМАГУ after НА'),
  /** `word`, which ends the `construct` begun on an earlier line. */
  closing: (word: string, construct: string, line: number) =>
    say(`${word} для ${construct} из строки ${line}`, `${word} for the ${construct} on line ${line}`),
  loopEnd: (line: number) => say(`ВСЕ для цикла из строки ${line}`, `ВСЕ for the loop on line ${line}`),
};

/** Kinds of arguments built-ins ask for; completes "АЛФ expects …". */
const NEEDS = {
  number: say('число', 'a number'),
  numbers: say('числовые аргументы', 'numbers'),
  integer: say('целое', 'an integer'),
  text: say('текст', 'a text'),
  letter: say('текст из одной литеры', 'a text of one character'),
  letterOrEmpty: say('текст из одной литеры или пустой', 'a text of one character, or an empty one'),
  textOrNumber: say('текст или число последним аргументом', 'a text or a number as the last argument'),
  length: say('целую длину', 'an integer length'),
  lengthAndLetter: say('целую длину и текст из одной литеры', 'an integer length and a text of one character'),
  path: say('текстовый путь', 'a path as text'),
  collection: say('кортеж/множество/текст', 'a tuple, set or text'),
  logical: say('логическое', 'a logical value'),
};

const expects = (name: string, need: keyof typeof NEEDS): Message =>
  say(`${name} ожидает ${NEEDS[need].ru}`, `${name} expects ${NEEDS[need].en}`);

const args = (n: number): string => `${n} argument${n === 1 ? '' : 's'}`;

export const msg = {
  // ---- lexer ----
  commentNotClosed: say('Комментарий (* … *) не закрыт', 'The comment (* … *) is not closed'),
  badExponent: say('Неверное дробное число: после Е нужны цифры порядка', 'Invalid real number: Е must be followed by the digits of the exponent'),
  textNotClosed: say('Текст не закрыт кавычкой до конца строки', 'The text has no closing quote before the end of the line'),
  badCharacter: (c: string) => say(`Недопустимый символ «${c}»`, `Unexpected character “${c}”`),

  // ---- parser ----
  expected: (what: Message, found: string | null) => say(
    `Ожидалось ${what.ru}, получено ${found === null ? 'конец программы' : `«${found}»`}`,
    `Expected ${what.en}, got ${found === null ? 'the end of the program' : `“${found}”`}`,
  ),
  nothingToClose: (word: string) => say(
    `«${word}» здесь лишнее: закрывать нечего`,
    `“${word}” has nothing to close here`,
  ),
  functionInOut: say('У функции не может быть возвратных параметров (<=>)', "A function can't have in-out parameters (<=>)"),
  functionOut: say('У функции не может быть выходных параметров (имя =>)', "A function can't have output parameters (name =>)"),
  callNeedsBrackets: (name: string) => say(
    `«${name}» — не предписание; для вызова процедуры нужны скобки: ${name}()`,
    `“${name}” is not a statement; calling a procedure needs brackets: ${name}()`,
  ),
  unsupported: (name: string) => say(
    `${name} есть в описании 1985 года, но здесь не поддерживается`,
    `${name} is in the 1985 description but is not supported here`,
  ),
  notStatement: say(
    'Выражение — не предписание: ожидалось присваивание или вызов процедуры',
    'An expression is not a statement: expected an assignment or a procedure call',
  ),
  notAssignable: say(
    'Присвоить можно только имени, элементу, вырезке или полю',
    'Only a name, an element, a slice or a field can be assigned to',
  ),
  unknownDotName: (name: string) => say(
    `Неизвестное имя «.${name}» (есть только .пусто)`,
    `Unknown name “.${name}” (there is only .пусто)`,
  ),

  duplicateParameter: (name: string) => say(`Параметр «${name}» уже есть`, `There is already a parameter “${name}”`),
  duplicateLocal: (name: string) => say(
    `Имя «${name}» уже есть среди параметров или в ИМЕНА`,
    `“${name}” is already a parameter or listed in ИМЕНА`,
  ),
  duplicateField: (name: string) => say(`Поле «${name}» в записи уже есть`, `The record already has a field “${name}”`),

  // ---- values and operators ----
  notInteger: (n: number) => say(`Значение не представимо целым числом: ${n}`, `The value can't be an integer: ${n}`),
  comparesNumbersOnly: (a: RValue, b: RValue) =>
    gotTwo(say('Сравнения <, > определены только для чисел', 'The comparisons <, > work only on numbers'), a, b),
  membershipNeedsCollection: (v: RValue) =>
    got(say('ИЗ ожидает кортеж/множество/текст справа', 'ИЗ expects a tuple, set or text on the right'), v),
  lengthNeedsCollection: (v: RValue) =>
    got(say('# ожидает текст / кортеж / множество', '# expects a text, tuple or set'), v),
  conditionNotLogical: (v: RValue) =>
    got(say('Условие должно быть логическим', 'A condition must be a logical value'), v),
  noValue: (name: string) => say(`У имени «${name}» нет значения`, `“${name}” has no value`),
  /** `similar` is a name the program does set; `twin` if it even looks the same. */
  neverSet: (name: string, similar: string | null, twin: boolean) => {
    const [ru, en] = similar === null ? ['', '']
      : twin ? [`; «${similar}» выглядит так же, но набрано другими буквами: русскими или латинскими`,
                `; “${similar}” looks the same but is typed in other letters, Russian or Latin`]
      : [`; возможно, это «${similar}»`, `; did you mean “${similar}”?`];
    return say(`имя «${name}» нигде не получает значения${ru}`, `“${name}” is never given a value${en}`);
  },
  warning: say('предупреждение', 'warning'),
  divisionByZero: say('Деление на 0', 'Division by 0'),
  powerTooLarge: say('Слишком большой результат возведения в степень', 'The result of the power is too large'),
  needsNumbers: (a: RValue, b: RValue) =>
    gotTwo(say('Числовая операция требует чисел', 'Arithmetic needs numbers'), a, b),
  operatorUndefined: (op: string, a: RValue, b: RValue) => say(
    `${op} не определён для ${KIND_NAMES[a.kind].ru} и ${KIND_NAMES[b.kind].ru}`,
    `${op} is not defined for: ${KIND_NAMES[a.kind].en} and ${KIND_NAMES[b.kind].en}`,
  ),
  intDivNeedsIntegers: say('// ожидает целые', '// expects integers'),
  minusNeedsNumber: (v: RValue) => got(say('Унарный минус ожидает число', 'Unary minus expects a number'), v),
  indexNotInteger: say('Индекс должен быть целым', 'An index must be an integer'),
  indexOutOfRange: (i: number, length: number) => length === 0
    ? say(`Индекс ${i} вне диапазона 1..0`, `Index ${i} is out of range: there are no elements`)
    : say(`Индекс ${i} вне диапазона 1..${length}`, `Index ${i} is out of range 1..${length}`),
  cannotIndex: (v: RValue) => got(say('Индексирование требует кортеж или текст', 'Only a tuple or text can be indexed'), v),
  cannotSlice: (v: RValue) => got(say('Вырезка требует кортеж или текст', 'Only a tuple or text can be sliced'), v),
  sliceOutOfRange: (from: number, to: number, length: number) => from > to
    ? say(`Вырезка [${from}:${to}]: начало больше конца`, `Slice [${from}:${to}]: the start is after the end`)
    : say(`Вырезка [${from}:${to}] вне диапазона 1..${length}`, `Slice [${from}:${to}] is out of range 1..${length}`),
  sliceBoundNotNumber: (v: RValue) => got(say('Граница вырезки должна быть числом', 'A slice bound must be a number'), v),
  sliceLength: (need: number, given: number) => say(
    `Вырезка длины ${need} не может получить значение длины ${given}`,
    `A slice of length ${need} can't be set to a value of length ${given}`,
  ),
  elementNeedsCharacter: say(
    'Присваивание элементу текста ожидает одиночный символ',
    'An element of a text can only be set to a single character',
  ),
  cannotAssignIndex: (v: RValue) =>
    got(say('Индексное присваивание требует кортеж или текст', 'Only an element of a tuple or text can be assigned to'), v),
  cannotAssignField: (v: RValue) =>
    got(say('Присваивание полю требует запись', 'Only a field of a record can be assigned to'), v),
  cannotAssignSlice: (v: RValue) =>
    got(say('Присваивание срезу требует кортеж или текст', 'Only a slice of a tuple or text can be assigned to'), v),
  sliceNeedsTuple: say('Срезу кортежа можно присвоить только кортеж', 'A slice of a tuple can only be set to a tuple'),
  sliceNeedsText: say('Срезу текста можно присвоить только текст', 'A slice of a text can only be set to a text'),
  noField: (field: string) => say(`В записи нет поля «${field}»`, `The record has no field “${field}”`),
  fieldNeedsRecord: (field: string, v: RValue) => got(say(`.${field} требует запись`, `.${field} needs a record`), v),

  // ---- statements ----
  tooDeep: say('Слишком глубокая рекурсия', 'The recursion is too deep'),
  assertionFailed: say('КОНТРОЛЬ нарушен', 'КОНТРОЛЬ failed: its condition is false'),
  countingLoopNeedsNumbers: say('ДЛЯ … ОТ … ДО … [ШАГ …] ожидает числа', 'ДЛЯ … ОТ … ДО … [ШАГ …] expects numbers'),
  repeatNegative: (n: bigint) => say(
    `ПОВТОР ожидает число не меньше 0 (получено: ${n})`,
    `ПОВТОР expects a number that is not below 0 (got: ${n})`,
  ),
  /** `outside`: the loop is not in the routine that tries, but in one that called it. */
  loopVariableProtected: (name: string, outside: boolean) => say(
    `«${name}» — переменная цикла ДЛЯ, менять её внутри цикла нельзя${outside ? '; своё имя для процедуры объявите в ИМЕНА' : ''}`,
    `“${name}” is the variable of a ДЛЯ loop and can't be changed inside it${outside ? '; list the name in ИМЕНА to give the routine its own' : ''}`,
  ),
  parameterProtected: (name: string) => say(
    `«${name}» — входной параметр, менять его нельзя: возьмите другое имя или параметр <=>`,
    `“${name}” is an input parameter and can't be changed: use another name, or a <=> parameter`,
  ),
  builtInProtected: (name: string) => say(
    `«${name}» — встроенное имя, присвоить ему нельзя`,
    `“${name}” is a built-in name and can't be assigned to`,
  ),
  nameProtected: (name: string) => say(
    `«${name}» защищено: чтобы изменить его, нужно ВЫКЛ ЗАЩИТУ: ${name}`,
    `“${name}” is protected: to change it, use ВЫКЛ ЗАЩИТУ: ${name}`,
  ),
  assignmentRefused: (name: string) => say(
    `Присваивание имени «${name}» не разрешено`,
    `Assigning to “${name}” was not allowed`,
  ),
  protectionFixed: (name: string) => say(
    `Защиту имени «${name}» изменить нельзя: сейчас его защищает система`,
    `The protection of “${name}” can't be changed: the system protects it now`,
  ),
  zeroStep: say('ШАГ не может быть 0', "ШАГ can't be 0"),
  badFormat: say('Недопустимая ширина или точность вывода', 'Invalid output width or precision'),
  compoundAssignment: (name: string) => say(
    `Составные имена пока не поддерживаются в присваивании: ${name}`,
    `Compound names are not supported in assignments yet: ${name}`,
  ),
  compoundName: (name: string) => say(
    `Составные имена пока не поддерживаются: ${name}`,
    `Compound names are not supported yet: ${name}`,
  ),

  dataTextNotClosed: say('ВВОД ДАННЫХ: текст не закрыт кавычкой до конца строки', 'ВВОД ДАННЫХ: the text has no closing quote before the end of the line'),
  dataSeparator: (closing: string, found: string) => say(
    `ВВОД ДАННЫХ: ожидалось «,» или «${closing}», получено «${found}»`,
    `ВВОД ДАННЫХ: expected “,” or “${closing}”, got “${found}”`,
  ),
  dataNotClosed: (closing: string) => say(
    `ВВОД ДАННЫХ: данные закончились, а «${closing}» нет`,
    `ВВОД ДАННЫХ: the input ended without “${closing}”`,
  ),

  // ---- calls ----
  /** A built-in was given the wrong kind of argument. */
  expects,
  expectsGot: (name: string, need: keyof typeof NEEDS, v: RValue) => got(expects(name, need), v),
  argumentNotNumber: (name: string, i: number, v: RValue) => got(
    say(`${name}: аргумент ${i} должен быть числом`, `${name}: argument ${i} must be a number`), v),
  argumentNotInteger: (name: string) =>
    say(`${name}: второй аргумент должен быть целым`, `${name}: the second argument must be an integer`),
  badArgument: (name: string) => say(`${name}: недопустимое значение аргумента`, `${name}: invalid argument value`),
  undefinedFor: (name: string, value: string) => say(`${name} не определён для ${value}`, `${name} is not defined for ${value}`),
  noSuchCharacter: (code: bigint) => say(`АЛФ: нет литеры с кодом ${code}`, `АЛФ: there is no character with code ${code}`),
  negativeRadius: (n: number) => say(
    `ДУГА: радиус не может быть отрицательным (получено: ${n})`,
    `ДУГА: a radius can't be negative (got: ${n})`,
  ),
  badColour: (index: number) => say(`ЦВЕТ: индекс ${index} вне 0..15`, `ЦВЕТ: index ${index} is outside 0..15`),
  badTextColour: (index: number) =>
    say(`ТКС: цвет ${index} — не 0..15 и не 255 (без цвета)`, `ТКС: colour ${index} is neither 0..15 nor 255 (no colour)`),
  nativeArity: (name: string, need: number, given: number) =>
    say(`${name} ожидает ${need} арг., получено ${given}`, `${name} expects ${args(need)}, got ${given}`),
  arity: (name: string, need: number, given: number) =>
    say(`${name}: ожидалось ${need} арг., получено ${given}`, `${name}: expected ${args(need)}, got ${given}`),
  /** `name` is null when an expression, not a name, was called. */
  notDefined: (name: string | null) => say(
    `${name === null ? 'Значение' : `«${name}»`} не определено: нет такой процедуры или функции`,
    `${name === null ? 'The value' : `“${name}”`} is not defined: there is no such procedure or function`,
  ),
  notCallable: (name: string | null, v: RValue) => got(say(
    `${name === null ? 'Значение' : `«${name}»`} — не процедура и не функция`,
    `${name === null ? 'The value' : `“${name}”`} is not a procedure or function`,
  ), v),
  procedureAsFunction: (name: string) => say(
    `Процедура «${name}» вызвана как функция`,
    `The procedure “${name}” is called as a function`,
  ),
  outputNeedsPlace: say(
    'Выходному или возвратному параметру нужно имя, элемент, вырезка или поле, а не выражение',
    'An output or in-out parameter needs a name, an element, a slice or a field, not an expression',
  ),

  // ---- files ----
  filesUnavailable: say('Файлы недоступны в этой среде исполнения', 'Files are not available here'),
  /** The same inside "КФ: …". */
  filesUnavailableHere: say('файлы недоступны в этой среде исполнения', 'files are not available here'),
  fileNameNotText: (name: string) => say(`${name}: имя файла должно быть текстом`, `${name}: the file name must be a text`),
  notFile: (name: string, v: RValue) => got(say(`${name} ожидает открытый файл`, `${name} expects an open file`), v),
  outputFileClosed: (stream: 'ВЫВОД' | 'ОТЛАДКУ', name: string) => say(
    `${stream === 'ВЫВОД' ? 'Вывод' : 'Отладка'} идёт в файл «${name}», а он закрыт: перед ЗАКРЫТЬ нужно ВЫКЛ ${stream} В ФАЙЛ ${name}`,
    `${stream === 'ВЫВОД' ? 'The output goes' : 'Tracing messages go'} to the file “${name}”, which is closed: use ВЫКЛ ${stream} В ФАЙЛ ${name} before ЗАКРЫТЬ`,
  ),
  inputFileClosed: (name: string) => say(
    `Ввод идёт из файла «${name}», а он закрыт: перед ЗАКРЫТЬ нужно ВЫКЛ ВВОД ИЗ ФАЙЛА ${name}`,
    `The input comes from the file “${name}”, which is closed: use ВЫКЛ ВВОД ИЗ ФАЙЛА ${name} before ЗАКРЫТЬ`,
  ),
  fileNotOpen: (handle: string) => say(`файл «${handle}» не открыт`, `the file “${handle}” is not open`),
  badPosition: (n: number) => say(`номер литеры должен быть ≥ 1 (получено: ${n})`, `the character number must be ≥ 1 (got: ${n})`),
  badCount: (n: number) => say(`число литер должно быть ≥ 0 (получено: ${n})`, `the number of characters must be ≥ 0 (got: ${n})`),
  /** `reason`, said about a statement or built-in. */
  within: (name: string, reason: Message) => say(`${name}: ${reason.ru}`, `${name}: ${reason.en}`),
  aboutPath: (path: string, reason: Message) => say(`«${path}»: ${reason.ru}`, `“${path}”: ${reason.en}`),
  fileStillOpen: say('файл открыт, сначала закройте его', 'the file is open, close it first'),
  endOfFile: (handle: string) => say(`в файле «${handle}» закончились данные`, `the file “${handle}” has no more data`),
  noSuchFile: say('нет такого файла или каталога', 'no such file or directory'),
  notDirectory: say('часть пути не является каталогом', 'a part of the path is not a directory'),
  isDirectory: say('это каталог, а не файл', 'this is a directory, not a file'),
  noPermission: say('нет прав доступа', 'permission denied'),
  readOnlyDisk: say('диск доступен только для чтения', 'the disk is read-only'),
  diskFull: say('на диске нет места', 'the disk is full'),
  ioError: (code: string | undefined) => say(
    `ошибка ввода-вывода (${code ?? 'неизвестная ошибка'})`,
    `input/output error (${code ?? 'unknown'})`,
  ),

  // ---- playground ----
  tooMuchOutput: say('Слишком много вывода, программа остановлена', 'Too much output, the program was stopped'),
  tooManyGraphics: say('Слишком много графики, программа остановлена', 'Too many graphics, the program was stopped'),
  debugger: say('отладка', 'debug'),
};
