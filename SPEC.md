# Rapira — Language Specification (vanilla Agat dialect)

[По-русски](./SPEC.ru.md)

This document specifies the **vanilla 1985 Agat dialect** of Rapira (Рапира), as implemented in this project. The reference is:

- **Primary source**: Л. С. Бараз, Е. В. Боровиков, Н. Г. Глаголева, П. А. Земцов, Е. В. Налимов, В. А. Цикоза. *Язык программирования Рапира*, описание языка, реализация А1.3 (1985). Re-hosted in the Agat archive: <https://agatcomp.ru/agat/Software/Other/ebooks-IKP-KPON/IKP/800.9/rapira/docs/RAPIRAopisanie_jazyka.shtml>.
- **Context**: Звенигородский Г. А., *Первые уроки программирования*, М.: Наука, 1985.

We do **not** track the modern *Rapture* dialect; we implement the original Soviet-era language as it ran on Агат-7/9 in *Школьница*.

## Sole concession to modernity

The 1985 spec only accepts `->` for assignment (expression-to-name). This implementation **also** accepts `:=` in the usual modern order (`name := expression`); both forms desugar to the same AST. A few built-ins are also ours; they are marked as additions below.

## Lexical structure

### Alphabet

Identifiers and keywords use **Russian and Latin letters interchangeably**. **Case is not significant** in the A1.3 implementation: `ЕСЛИ` = `если` = `Если` etc. (We normalize to upper-case for keyword lookup and reserved-name comparison; identifier *display* preserves the original case.)

### Identifiers (имена)

Simple name: starts with a letter; rest is letters / digits / `_` (underscore).

```rapira
НАШ_УЧЕБНЫЙ_ЯЗЫК_ПРОГРАММИРОВАНИЯ
ТЕК_ИМЯ
i n счёт
```

Compound name: simple names joined by `'` (apostrophe). Used for module-qualified references.

```rapira
МОДУЛЬ'ИМЯ
```

### Comments

Block comments, can span lines, can contain newlines:

```rapira
(* this is a
   multi-line comment *)
```

(No line-comment form.)

### Statement terminator

`;`. Newlines are whitespace; layout is free.

### Literals

- **Integer**: digit sequence — `0`, `42`, `2939837291020292901`. Negative integers are formed by unary `-`. Integers have arbitrary precision.
- **Real**: integer-part `.` fraction-part, optionally followed by exponent `Е` (Cyrillic) or `E` (Latin) and a signed integer. Or integer-part directly followed by exponent.

  ```rapira
  3.141519
  0.3141519Е1
  3141519Е-6
  2E10
  ```

- **Text** (string): `"…"`. Internal `"` is doubled: `"ЛЕДОКОЛ ""АЛЬБАТРОС"""`.
- **Tuple** (кортеж — ordered, indexable): `<e1, e2, …>` and the empty tuple `< >`.
- **Set** (множество — unordered, duplicates collapse, `+ * - ИЗ`): `<* e1, e2, … *>` and the empty set `<* *>`.
- **Record** (запись — named fields, accessed by `.field`): `<¤ имя1: v1, имя2: v2 ¤>`. The ASCII-keyboard form `<$ имя1: v1, имя2: v2 $>` is also accepted: in КОИ-8 the `$` glyph slot was remapped to `¤` on Soviet hardware, so they refer to the same delimiter. Field names are normalised to upper-case for storage/lookup. Read a field with `Р.имя`; assign with `значение -> Р.имя`. Reading an absent field is an error, assigning to one adds it (in the manual the set of fields is fixed). Fields can't repeat. Records compare with universal `=` field-wise.
- **Empty constant**: `.пусто` (the value of an uninitialised name).

## Operators (Appendix 1)

### Unary

| Op   | Meaning                              |
| ---- | ------------------------------------ |
| `-`  | numeric negation                     |
| `#`  | length of text/tuple, cardinality of set |
| `@`  | current 1-based position in an open file: `@Ф` |
| `НЕ` | logical negation                     |

### Binary

| Op   | Meaning                                                 |
| ---- | ------------------------------------------------------- |
| `+`  | numeric sum • text/tuple concatenation • set union      |
| `-`  | numeric difference • set difference                     |
| `*`  | numeric product • set intersection                      |
| `/`  | division; two integers give an integer when the result is exact (`6/2` is `3`, `5/2` is `2.5`) |
| `**` | power (exact for integers; results over ~10 million bits are an error) |
| `//` | integer division                                        |
| `=` `/=` `<` `<=` `>` `>=` | comparisons                                |
| `И` `ИЛИ` | logical                                            |
| `ИЗ` | membership: literal-in-text, element-in-tuple/set      |
| `ВИДА` | "of kind" — structural-type check vs. a template     |

There is no separate boolean type per the spec; comparisons yield empty-or-tuple sentinels checked by control constructs. **This implementation** materialises booleans as a distinct type for ergonomics; comparisons evaluate to it and control constructs accept it. (Pragmatic deviation, documented here.)

### Assignment (Section 2.6)

```rapira
expr -> qualified_name ;
qualified_name := expr ;        (* our addition *)
```

Targets may be qualified: `Х`, `К[2]`, `К[5:6]` (slice), `АНКЕТА.ФАМ` (field).

A slice `[a:b]` needs `1 ≤ a ≤ b ≤ length`. A value assigned to it must have the same length. Either bound may be left out (our addition), and then the slice may be empty: `Т[2:]` of a one-character text is `""`.

**`ВКЛ ЗАЩИТУ`** (§35; manual, 5.2.2). After `ВКЛ ЗАЩИТУ: А, Б;` assigning to these names is an error, until `ВЫКЛ ЗАЩИТУ: А, Б;`. After `ВКЛ ЧАСТ ЗАЩИТУ: А;` the program asks each time, `А: ПРИСВАИВАТЬ (Д/Н)?`, and any answer but `Д` stops it with an error. The answer is read like the input of `ВВОД`, on the site from the input box. For a loop variable the question comes once, before the loop.

**Protected names** (manual, 5.2.2 and 5.5.7). These can't be assigned to, or changed in any other way, whole or in part:

- the variable of a `ДЛЯ` loop, until the loop ends;
- an input parameter, in its routine. At a debugger pause it can be changed;
- a built-in of Appendix 3. Other built-ins can, because a 1985 program may use such a name for a variable. A parameter or a name in `ИМЕНА` may be called anything.

## Statements (Section 2.7 / Appendix 2)

### Conditional (§22)

```rapira
ЕСЛИ cond
   ТО список_предписаний
   [ ИНАЧЕ список_предписаний ]
ВСЕ ;
```

### Case (§23) — two forms

```rapira
ВЫБОР ИЗ
        cond1 : stmts
      ! cond2 : stmts
      ! cond3 : stmts
        ИНАЧЕ   stmts
ВСЕ ;

ВЫБОР expr ИЗ
        v1, v2 : stmts
      ! v3     : stmts
        ИНАЧЕ    stmts
ВСЕ ;
```

`!` separates branches.

### Loop (§25) — universal `header :: body ВСЕ`

```rapira
ПОВТОР n РАЗА  ::  ...  ВСЕ        (* РАЗА or РАЗ — both accepted *)
ПОКА cond      ::  ...  ВСЕ
ДЛЯ x ОТ a ДО b [ ШАГ s ] :: ... ВСЕ
ДЛЯ x ИЗ collection ::  ...  ВСЕ
```

`n` can't be negative. `a`, `b` and `s` may be real. The values are then `a + s`, `a + 2*s` and so on, rounded to 15 digits so that `ДЛЯ Х ОТ 0 ДО 0.3 ШАГ 0.1` reaches `0.3`.

### Output (§28)

```rapira
ВЫВОД [ направление ] [ БПС ] : item, item, … ;
?   item, item, … ;          (* shorthand for ВЫВОД : *)
ВЫВОД : Х:10:3 , А , Б:5 ;   (* per-item width and precision *)
```

A number has a space before it, so `? 2**10, 7;` prints ` 1024 7`. With a width it has none if it fits: `12345:5` is `12345`. A text is printed without quotes. Tuples, sets and records are printed as they are written in a program: texts inside have quotes, numbers no extra spaces: `<"а", 1>`. This also applies to output to a file.

With a width, numbers go to the right of their column and texts to the left; a longer text is cut, `"ШКОЛЬНИК":4` is `ШКОЛ`, a longer number is not. Only a real number loses last digits of its fraction, without rounding: `12.345:4` is `12.3`. If its whole part doesn't fit either, it is printed in full. With a second number, the precision, nothing is cut: `Х:10:3` always has 3 digits after the point (in the manual that number is the position of the point). Other values are aligned like texts, but never cut (in the manual a width has no effect on them).

`БПС` ("без перевода строки") suppresses the trailing newline. An empty list, `?;` or `ВЫВОД:;`, prints an empty line; the `;` is required, because `? ВСЕ` would print the name `ВСЕ`.

Real numbers from 10¹⁵ up that have a fraction, all real numbers from 10²¹ up, and those below 0.0001 are printed with an exponent, as on the Agat: `0.9227Е126`, `0.15Е-06`.

`НА ЭКРАН` and `НА БУМАГУ` both write to standard output. For files, see *File I/O* below.

**Switching the output** (§35; programmer's manual, §5.8.2). `ВКЛ ВЫВОД В ФАЙЛ Ф;` sends everything the program prints to the open file `Ф` as well, until `ВЫКЛ ВЫВОД В ФАЙЛ Ф;`. The screen stays on; `ВЫКЛ ВЫВОД НА ЭКРАН;` turns it off:

```rapira
ОТКРЫТЬ "отчёт.txt" КАК Ф;
ВКЛ ВЫВОД В ФАЙЛ Ф;      (* на экран и в файл *)
ВЫКЛ ВЫВОД НА ЭКРАН;     (* только в файл *)
? "ИТОГИ";
ВЫВОД НА ЭКРАН: "ГОТОВО"; (* одна строка только на экран *)
```

A direction in `ВЫВОД` or `КАТАЛОГ` applies to that statement alone. `ВКЛ ОТЛАДКУ` and `ВЫКЛ ОТЛАДКУ` do the same for the messages of `СЛЕД` and `ПРОКРУТКУ`. Input prompts, the questions of `ЧАСТ ЗАЩИТУ` and error messages always go to the screen. The file must be open; if it is closed while output goes to it, the next output is an error. The Agat allowed at most three files at a time, we set no limit. `ВКЛ ПРОТОКОЛ` (everything, with the dialogue itself) is not implemented.

### Input (§31)

```rapira
ВВОД [ ТЕКСТОВ | ДАННЫХ ] : target, target, … ;
```

- `ТЕКСТОВ` reads a whole line for each target, as text.
- `ДАННЫХ` reads values written as in a program: numbers, texts in quotes, tuples and sets of these. Commas, spaces and line ends separate them, and a tuple or set may take several lines. The rest of the last line is dropped. A word without quotes is read as text (our addition). A mistake in the data is a run-time error; on the Agat the program asked again.
- With neither word, a line is split at spaces, and each piece is a number if it looks like one, otherwise text. (In the manual this is the same as `ТЕКСТОВ`.)

**Switching the input** (§35; programmer's manual, §5.8.2). After `ВКЛ ВВОД ИЗ ФАЙЛА Ф;` every `ВВОД` that doesn't name a file itself reads the open file `Ф`, from its current position, until `ВЫКЛ ВВОД ИЗ ФАЙЛА Ф;`. No prompt is printed. Reading past the end of the file, or after it is closed, is an error, and the input returns to the keyboard. The questions of `ЧАСТ ЗАЩИТУ`, `КЛАВ` and `НАЖАТО` always use the keyboard.

### Routine call

```rapira
ИМЯ(arg1, arg2, …) ;
expr(arg1, …) ;        (* expr must evaluate to a procedure *)
```

### Assert / debug (§24, §26, §27)

```rapira
КОНТРОЛЬ cond ;      (* assertion; failure prints "СРАБОТАЛ КОНТРОЛЬ" *)
СТОП ;                (* pause, see Debugger *)
ВЫХОД ;               (* leave the current routine; at top level, end the program *)
```

`ВЫХОД` is not a loop break: it leaves the whole enclosing `ПРОЦ` or `ФУНК`, as the `ПОИСК` example in Appendix 4 requires. Output and in-out parameters are still written back, and a function still evaluates its `РЕЗ:`.

## Procedures and functions (Section 2.8 / §38–§42)

### Parameter modes — three-arrow scheme

| Form          | Meaning  | Direction of arrow |
| ------------- | -------- | ------------------ |
| `name`        | input    | none / `=>` before is optional |
| `name =>`     | output   | arrow points outward, after the name |
| `<=> name`    | inout    | arrow points both ways, before the name |

This is the canonical Agat convention; the arrow shape literally depicts the direction of data flow at the call boundary.

### Procedure

```rapira
ПРОЦ ИМЯ [ ( params ) ] ;
   [ ИМЕНА: local1, local2 ; ]
   список_предписаний
КНЦ ;
```

### Function

The function body is followed by a **trailing `РЕЗ:` predicate** specifying the result expression:

```rapira
ФУНК ИМЯ [ ( params ) ] ;
   [ ИМЕНА: local1, local2 ; ]
   список_предписаний
РЕЗ: выражение [ ; ]
КНЦ ;
```

Functions take only input parameters (§42).

**Names** (manual, 5.5.4). Parameters and the names in `ИМЕНА` belong to the call. Any other name is global, also when the routine is the first to assign to it or uses it as a loop variable. (In the manual, a name that is not in `ИМЕНА` may also belong to the calling routine. Here it never does.)

### Example

```rapira
ФУНК ФАКТ (Н) ;
   ИМЕНА: Р, И ;
   1 -> Р ;
   ДЛЯ И ОТ 1 ДО Н ::
      Р * И -> Р
   ВСЕ ;
РЕЗ: Р
КНЦ ;

ПРОЦ ПОМЕНЯТЬ ( <=> А, <=> Б ) ;
   ИМЕНА: Т ;
   А -> Т ;
   Б -> А ;
   Т -> Б
КНЦ ;
```

## Compound names and qualifications (§10–§12)

A qualified name has the form `name { qualifier }*` where each qualifier is:

- `. имя` — field access on a record
- `[ expr ]` — index (1-based) into tuple/text
- `[ expr1 : expr2 ]` — slice into tuple/text, inclusive both ends; either end may be omitted
- several of these separated by commas — each applies to the result of the one before, so `Т[1, 2]` is `Т[1][2]`, for reading and assignment

Indices in an assignment target are evaluated once. For output and in-out arguments that happens at the call, so the result goes to the element named there even if the procedure changes the index variable.

## Reserved words

In addition to operators, the following are reserved (case-insensitive):

```
ЕСЛИ ТО ИНАЧЕ ВСЕ
ВЫБОР ИЗ ВИДА
ПОВТОР РАЗ РАЗА ПОКА ДЛЯ ОТ ДО ШАГ
ПРОЦ ФУНК КНЦ РЕЗ ИМЕНА
ВЫВОД ВВОД БПС НА В ИЗ ДАННЫХ ТЕКСТОВ ЭКРАН БУМАГУ ФАЙЛ ФАЙЛА ДЗУ
КОНТРОЛЬ СТОП ВЫХОД ПУСК ШАГ
И ИЛИ НЕ
СТАРТ ФИНИШ ДОСТУПНО МОДУЛЬ
ОТКРЫТЬ ЗАКРЫТЬ ПОЗИЦИЯ КАК ЗАПЕРЕТЬ ОТПЕРЕТЬ СТЕРЕТЬ
РОБИК РАПИРА
```

## Built-ins (Appendix 3)

### Functions

| Spec name | Aliases              | Meaning                              |
| --------- | -------------------- | ------------------------------------ |
| `АБС(Х)`  | `ABS`                | absolute value (spec lists Latin `ABS` in App. 3) |
| `ЦЕЛЧ(Х)` |                      | integer part (truncation)            |
| `SQRT(Х)` | `КОР`                | square root                          |
| `SIN(Х)`, `COS(Х)` |             | sine and cosine, argument in radians (our addition) |
| `LN(Х)`   |                      | natural logarithm (our addition)     |
| `ПИ`      |                      | not a function but a name with the value π, which a program may change |
| `ДСЧ()`   |                      | random real in [0; 1)                |
| `КОД(Л)`  |                      | char code of single-character text   |
| `АЛФ(N)`  |                      | character for code                   |
| `ФТЕКСТ(N, Л)` |                 | text of length N filled with char Л |
| `ФКОРТ(N, П)`  |                 | tuple of N copies of П               |
| `ВИД(Х)`       |                 | name of the value's kind, as text (our addition) |
| `КФ(Ф)`        |                 | end-of-file check, returns `"Д"` / `"Н"` |
| `ЧТФ(Ф, N)`    |                 | next N characters from file as text   |
| `ПОЗИЦИЯ_В(имя)` |               | current 1-based file position (our addition) |

### Procedures

I/O & system:

| Name             | Meaning                                              |
| ---------------- | ---------------------------------------------------- |
| `ПАУЗА(N)`       | sleep N/10 seconds (CLI and web worker: `Atomics.wait`; tests: recorded, no-op) |
| `ЗВОН()`         | bell (`beep` GfxEvent)                               |
| `ЗВУК(N1, N2)`   | tone (`tone` GfxEvent; N1 = duration in 1/10 sec, N2 = freq Hz, 0 = a rest) |
| `КЛАВ()`         | waits for a key and returns its symbol (CLI only)       |
| `НАЖАТО()`       | the symbol of the key pressed, or `""`; doesn't wait (CLI only) |
| `ПРИГЛ(Л)`       | sets the prompt text printed before each console `ВВОД` |

Graphics (emit events to host `GraphicsSink` — see *Graphics architecture* below):

| Name                          | Meaning                       |
| ----------------------------- | ----------------------------- |
| `ЦВЕТ(N)`                     | set current draw colour (0..15) |
| `ОКНО(Кх1, Ку1, Кх2, Ку2)`    | set drawing window            |
| `ПОЗ(Кх, Ку)`                 | move cursor                   |
| `ОТСЧЕТ(Кх, Ку)`              | set coordinate origin         |
| `МТБ(Sх, Sу)`                 | set per-axis scales           |
| `ТЧК(Кх, Ку)`                 | draw point                    |
| `ЛИН(Кх1, Ку1, Кх2, Ку2)`     | draw line                     |
| `ПРЯМ(Кх1, Ку1, Кх2, Ку2)`    | draw rectangle (stroke)       |
| `ДУГА(Кх, Ку, Rх, Rу, НАЧ, КОН)` | draw an arc of an ellipse, see below |
| `ОБЛ(Кх, Ку)`                 | flood-fill area from point    |
| `СИМРИС(Л)`                   | draw points, lines and rectangles with a symbol, see below |
| `ТКС(Хн, Ун, Хс, Ус, Хг, Уг, Хв, Ув, Рх, Ру, Цс, Цф, Т)` | draw text, see below |
| `ОЧИСТИТЬ()`                  | clear surface (our addition)  |

**Arcs — `ДУГА`** (programmer's manual, §5.9.3.3; not in the 1985 description). Draws part of the ellipse with centre `(Кх, Ку)` and radii `Rх`, `Rу`, anticlockwise from angle `НАЧ` to `КОН` in degrees, which may be fractional. 0° is towards larger X and 90° is up on the screen, whichever way Y points. If `КОН` is behind `НАЧ`, the arc goes on past 360°: `270, 90` is the right half. A difference of 360 or more is the whole ellipse. On an ellipse the angle is the one before stretching, so 45° is not on its diagonal.

```rapira
ДУГА(128, 128, 50, 50, 0, 360);    (* окружность *)
ДУГА(128, 128, 30, 30, 200, 340);  (* улыбка *)
```

**Filling — `ОБЛ`**. Paints the connected area that has the colour of the given point, in the current colour. Any other colour stops it, so the outline must be closed: the paint gets out through a gap one pixel wide, but not between the pixels of a sloping line. A point off the canvas does nothing. An SVG file of a drawing with `ОБЛ` holds pixels, not lines, so it doesn't get finer when enlarged.

**Text on a drawing — `ТКС`**. Works as in the programmer's manual (§5.9.3.3). A symbol is a matrix 6 dots wide and 8 high. Dot *i* of row *j*, counting columns from the left and rows from the bottom, in symbol number *N* is at

```text
Х = Хн + (N - 1) * Хс + (i - 1) * Хг + (j - 1) * Хв
У = Ун + (N - 1) * Ус + (i - 1) * Уг + (j - 1) * Ув
```

and is drawn as a rectangle `Рх` by `Ру` pixels: in colour `Цс` if it belongs to the symbol, in `Цф` if it is background. Colour 255 means "don't draw". So text can be stretched, slanted, mirrored or vertical. Here y points down, so upright text needs a negative `Ув`. The last argument may also be a number (our addition).

```rapira
(* обычная надпись: чёрная, без фона *)
ТКС(20, 40,  6, 0,  1, 0,  0, -1,  1, 1,  0, 255, "Привет!");
(* вдвое крупнее, белым по синему *)
ТКС(20, 80,  12, 0,  2, 0,  0, -2,  2, 2,  15, 4, "Привет!");
```

**Drawing with a symbol — `СИМРИС`**. On the Agat this worked in the modes where the screen is made of symbols, such as ГЦС with 32 × 32 of them. We have a single mode, so after `СИМРИС("*")` the commands `ТЧК`, `ЛИН`, `ДУГА`, `ПРЯМ` and the turtle fill the 8 × 8 pixel cells they pass through with that symbol. Coordinates are still in pixels, and a cell holds one symbol, the last one. `СИМРИС("")` goes back to dots (our addition).

## Чертёжник — turtle extension (this implementation)

The original *Школьница* system included a turtle-style executor called **Чертёжник** ("Draftsman") accessed through the РОБИК front-end language. РОБИК and its executors are described in the programmer's manual (Фг.00031-01 33 01, §5.10.7–5.10.8, [a copy](https://sourceforge.net/p/mk72r/wiki/rapira/)). We do **not** implement the РОБИК language itself. (The `РОБИК` directive is parsed but is currently inert.)

Instead, we expose the Чертёжник executor as ordinary Rapira procedures. The turtle keeps internal `(x, y, heading, pen)` state and desugars its commands into `line` events on the same graphics stream as `ЛИН`. Default state: at canvas centre `(128, 128)`, heading `0°` (up), pen down. Angles in degrees, clockwise.

| Procedure              | Effect                                                    |
| ---------------------- | --------------------------------------------------------- |
| `ВПЕРЕД(N)`            | move `N` units in current heading; emit line if pen down  |
| `НАЗАД(N)`             | move `N` units backwards                                  |
| `НАПРАВО(D)`           | rotate heading clockwise by `D` degrees                   |
| `НАЛЕВО(D)`            | rotate heading counter-clockwise by `D` degrees           |
| `КУРС(D)`              | set absolute heading to `D` degrees                       |
| `ПЕРО_ВВЕРХ()`         | lift pen — subsequent moves don't draw                    |
| `ПЕРО_ВНИЗ()`          | lower pen                                                 |
| `ДОМОЙ()`              | jump to `(128, 128)`, heading `0`, without drawing        |
| `В_ТОЧКУ(Х, У)`        | jump to absolute coordinates (draws if pen down)          |
| `ЧЕРТЕЖНИК_X()`        | current x (read-only)                                     |
| `ЧЕРТЕЖНИК_Y()`        | current y                                                 |
| `ЧЕРТЕЖНИК_КУРС()`     | current heading in degrees                                |

Example:

```rapira
(* draw a square *)
ПОВТОР 4 РАЗА ::
   ВПЕРЕД(50);
   НАПРАВО(90)
ВСЕ;
```

## Graphics architecture

The interpreter core never imports a drawing surface. Each graphics procedure emits a typed event onto an injected `GraphicsSink`:

```ts
type GfxEvent =
  | { type: 'clear' }
  | { type: 'color', index: number }     // ЦВЕТ index
  | { type: 'window', x1: number, y1: number, x2: number, y2: number }
  | { type: 'origin', x: number, y: number }
  | { type: 'scale',  sx: number, sy: number }
  | { type: 'cursor', x: number, y: number }
  | { type: 'point',  x: number, y: number }
  | { type: 'line',   x1: number, y1: number, x2: number, y2: number }
  | { type: 'rect',   x1: number, y1: number, x2: number, y2: number }
  | { type: 'arc',    x: number, y: number, rx: number, ry: number, from: number, to: number }
  | { type: 'fill',   x: number, y: number }
  | { type: 'symbol', symbol: string }    // СИМРИС; '' for dots again
  | { type: 'text', … }                    // ТКС, see src/graphics.ts
  | { type: 'beep' }                     // ЗВОН
  | { type: 'tone',   freqHz: number, durationMs: number };  // ЗВУК
```

The playground plays sounds when a program is started with the Run or Step button, not when it reruns after an edit. The program waits while a sound lasts. The CLI is silent and doesn't wait.

Hosts (CLI → SVG; web → `<canvas>`) consume the stream. The Agat colour palette (16 indexed colours of Агат-9 in high-resolution mode) is mapped to RGB in the host.

Default canvas is 256 × 256 (Агат-7 high-res), origin top-left, y-down. On the Agat the origin was bottom-left with y up, so a drawing program from the 1980s comes out upside down here.

## File I/O

`ОТКРЫТЬ` and `ЗАКРЫТЬ` plus the file-directed forms of `ВЫВОД` and `ВВОД` are supported through an optional `FileSystem` capability on the Host:

```rapira
ОТКРЫТЬ "data.txt" КАК Ф;        (* path → handle *)
ВЫВОД В ФАЙЛ Ф : "первая строка";
ВЫВОД В ФАЙЛ Ф : "вторая строка";
ЗАКРЫТЬ Ф;

ОТКРЫТЬ "data.txt" КАК Ф;
ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : А, Б;  (* читаем построчно *)
ЗАКРЫТЬ Ф;
```

Handle identifiers are normalised to upper-case at parse time (so `Ф` and `ф` refer to the same handle). `ВВОД ИЗ ФАЙЛА … ДАННЫХ : …` reads values as described under *Input*. Blank lines are skipped in this mode. Reading past the end of a file is an error, also for `ЧТФ`; `КФ` tells when to stop. At the end of console input `ТЕКСТОВ` gives the empty text and the other forms `.пусто`. In the playground, console input is the lines of the input box.

Some parts are optional (§32, §36):

```rapira
ОТКРЫТЬ ИФ;                      (* то же, что ОТКРЫТЬ "ИФ" КАК ИФ *)
ВВОД ИЗ ИФ : А;                  (* ФАЙЛА можно опустить *)
ЗАКРЫТЬ;                         (* закрыть все открытые файлы *)
```

The 1985 text gives this syntax without its meaning. We take the file name from the handle, spelled as in the program (this matters on case-sensitive disks), and let `ЗАКРЫТЬ` without a name close every open file.

An open file is a value (`ВИД` gives `файл`), held by the variable named after `КАК`. It can be assigned, put in a tuple or passed to a routine, and every copy refers to the same open file and position. Opening another file under the same name closes the first, unless it was copied. A file that is open can't be opened again. If the variable is given another value, the file stays open and its name still works (in the manual it is closed).

Text written to a file reaches the disk when the file is closed, when the program ends, and before the program waits for input or in `ПАУЗА`. The CLI also saves open files after an error or Ctrl-C.

**Random access — `ПОЗИЦИЯ`**. The spec form `ПОЗИЦИЯ имя = выражение` (§36) sets the file's read/write cursor to a 1-based character offset:

```rapira
ОТКРЫТЬ "data.txt" КАК Ф;
ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : ШАПКА;
ПОЗИЦИЯ Ф = 1;                   (* rewind to the start *)
ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : СНОВА;
ЗАКРЫТЬ Ф;
```

Position 1 is the first character. Values past EOF clamp to one-past-end. Position 0 or negative is an error. The grammar allows any expression before `=`: a bare name is the file's name in the program, and anything else must give a file or its name as text, as in `ПОЗИЦИЯ "Ф" = 1` or `ПОЗИЦИЯ (ИМЯ) = 1`. Until `ПОЗИЦИЯ` is used on a handle, writes append to the file; afterwards they overwrite at the cursor and advance it.

`ПОЗИЦИЯ_В(имя)` (our addition — not in the original spec) returns the current 1-based position, like `@Ф`; `КФ`, `ЧТФ` and `ПОЗИЦИЯ_В` take the file's name as it is, `КФ(Ф)`, or as text, `КФ("Ф")`.

**Deleting — `СТЕРЕТЬ`** (§36) takes the file's name on disk as text, not a handle:

```rapira
СТЕРЕТЬ "data.txt";
```

The 1985 text gives only the syntax. Here deletion is immediate and permanent. It is an error if the file doesn't exist, is a directory, or is still open: close it first.

`ЗАПЕРЕТЬ`, `ОТПЕРЕТЬ` are reserved keywords but not yet implemented.

**Host capability**: The CLI host (`cli/index.ts` → `cli/fs.ts`) provides `NodeFileSystem` backed by `node:fs`. The web playground host omits `fs` entirely, so any file op throws `Файлы недоступны в этой среде исполнения` — keeps the playground sandboxed. Tests use `InMemoryFileSystem` from `src/fs.ts`.

## Debugger (§6)

`СТОП` pauses the program before going on. At a pause, any statements can be executed in the scope of the paused routine, to look at names or change them, and three words control the program:

| Command | Effect |
| ------- | ------ |
| `ПУСК`  | carry on to the next `СТОП` |
| `ШАГ`   | execute the next line, then pause again; enters procedures and functions, and pauses on every pass of a loop |
| `ВЫХОД` | abandon the whole program |

The line shown is the one about to be executed. Statements sharing a line are one step. `ПУСК;` and `ШАГ;` written in a program have no effect.

- **CLI**: `--debug` pauses before the first line. Without it, `СТОП` pauses only when input is a terminal; with piped input it prints `СТОП` and the program goes on. Enter is short for `ШАГ`, and `ИМЕНА` (our addition) lists the names.
- **Playground**: the buttons do the same, and names are always shown. Each command re-runs the program from the start with the same input and random numbers, so stepping after a long computation repeats it.

**Tracing** (§35; programmer's manual, §5.6.3) prints what the program does as it runs. `ВКЛ` turns a kind of message on, `ВЫКЛ` turns it off.

| Statement | Messages |
| --------- | -------- |
| `ВКЛ ПРОКРУТКУ: А, Б;` | each value given to these names: `А = 125`, or `А[...] = 5` for a part of it. Without a list, all names |
| `ВКЛ СЛЕД;` | each call of the program's own procedures and functions, `ЦЕЛЬ(12)`, and its end: `ЦЕЛЬ => 5`, or `КОНЕЦ РАБОТЫ "СТРЕЛА"` for a procedure |
| `ВКЛ СЛЕД СТРОК;` | the numbers of the lines executed: `#12 #13 #25` |

`ПРОКРУТКУ ИМЕН` is the same as `ПРОКРУТКУ`. Names count wherever they are, also as loop variables and parameters written to. `ВЫКЛ СЛЕД` turns off `СЛЕД СТРОК` too. After `ВКЛ ПРОКРУТКУ;`, `ВЫКЛ ПРОКРУТКУ: А;` leaves out `А`. Messages go to the screen, or where `ВКЛ ОТЛАДКУ` sends them (see *Output*), each on a line of its own, and long values are cut. The words are not reserved.

**Names in use** (§34; manual, §5.2.1). `КАТАЛОГ ИМЕН;` prints the program's procedures and functions, then the names that have a value, with the kind of each. `КАТАЛОГ ВСЕХ ИМЕН;` adds names whose value is `.пусто`. `НА ЭКРАН` or `В ФАЙЛ Ф` may follow. In a routine its own names come first.

```text
-- КАТАЛОГ ПРОЦЕДУР --
     СЧЁТ................ ПРОЦ
-- КАТАЛОГ ИМЕН --
*    СУММА............... ЦЕЛ
 (П) ТАБЛИЦА............. КОРТ
```

`*` marks a name listed in `ВКЛ ПРОКРУТКУ:`. The letter tells the protection: `П` full, `Ч` partial, `А` a loop variable or an input parameter. `КАТАЛОГ ФАЙЛОВ`, the list of files on the disk, is not implemented.

## Errors

Error messages exist in Russian and English (`src/messages.ts`): the CLI prints the Russian ones, or the English ones with `--lang en`, the playground those in the language of its page. They carry a 1-based line and column, for syntax and runtime errors alike. The CLI prints `файл:строка:столбец: сообщение` followed by the source line and a caret; the playground marks the place in the editor and shows the position in its status bar. A program with syntax errors doesn't start, and all of them are reported at once (the CLI prints at most 20). An error that may only follow from an earlier one is left out, so correcting some can reveal others. In the REPL, lines are numbered across the whole session. Recursion depth is limited by the host's stack: roughly 35 000 levels of a simple function in the CLI under Node, about 4 000 under Bun, and fewer in the playground. Runaway recursion, functions outside their domain (`SQRT(-1)`, `LN(0)`) and failed file operations are ordinary runtime errors.

Reading a name that has no value gives `.пусто` (§2.4), so a misspelled name is not an error by itself. Two things help to find it. An operation that needs a value names the variable: `У имени «СУМА» нет значения`. And before running, the CLI and the playground warn about names that nothing in the program gives a value to, suggesting a similar name if there is one. The REPL doesn't warn.

## Deferred from MVP

- Modules (`СТАРТ`, `ФИНИШ`, `ДОСТУПНО`, `МОДУЛЬ`)
- Robic-mode predicate sets (`'[' … ']'` blocks)
- File-state operators `ЗАПЕРЕТЬ`, `ОТПЕРЕТЬ`
- `ВВОД ИЗ ДЗУ` and `ДЗУ` (disk storage; not modelled)
- `НА БУМАГУ` printer direction (currently falls back to stdout)
- `ВКЛ` and `ВЫКЛ` for `ПРОТОКОЛ` and `МЕНЮ` (logging the dialogue), `КАТАЛОГ ФАЙЛОВ`, `ЗАПУСК`
- `РУЧКА`, `КНОПКА` (game paddles)
- `АДРЧ`, `АДРЗ`, `АДРВЫЗ` (memory and machine code)
- `ОКСИМ`, `ЭКЦВ` (reading the screen back)
- `РЖМ` (graphics modes)
- Compound names such as `А'Б` (accepted by the parser, an error when used)

Using one of these words is an error that says it is not supported, with two exceptions noted above: `НА БУМАГУ`, and the directive `РОБИК`, which has no effect. They can still be used as names of your own.
