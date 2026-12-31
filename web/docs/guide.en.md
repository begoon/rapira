# Getting started with Rapira

Rapira (РАПИРА, "rapier") is a teaching language with Russian keywords. G. A. Zvenigorodsky's group in Novosibirsk created it in the early 1980s for *Школьница* (Shkolnitsa), a school computing system that ran on the Soviet Agat computer. This implementation follows the 1985 language description.

There is nothing to install: every example has a link that opens it in the editor on this site. Change the program and it runs again straight away.

The keywords are in Russian, so each section explains the ones it uses. The [glossary](#glossary) at the end lists them all.

## First program

```rapira-run
ВЫВОД: "Здравствуй, мир!";
? "Дважды два —", 2 * 2;
```

`ВЫВОД:` ("output") prints its values one after another and ends the line. A number gets a space before it. `?` is the short form. Statements are separated by semicolons, and you can break lines wherever you like.

Case doesn't matter: `ВЫВОД`, `Вывод` and `вывод` are the same word. Comments go between `(*` and `*)`.

## Names and assignment

```rapira-run
6 -> ШИРИНА;
7 -> ВЫСОТА;
ШИРИНА * ВЫСОТА -> ПЛОЩАДЬ;
? "Площадь:", ПЛОЩАДЬ;
"теперь это текст" -> ПЛОЩАДЬ;
? ПЛОЩАДЬ;
```

Assignment reads left to right: the value is worked out first, then the arrow `->` puts it into the name. Here the names mean width, height and area. You don't declare names in advance, and one name can hold different kinds of value over time. A name that was never assigned has the value `.пусто` ("empty").

This implementation also accepts the familiar `ШИРИНА := 6`, which the 1985 language didn't have.

## Numbers

```rapira-run
? 7 / 2;
? 6 / 2;
? 7 // 2;
? 2 ** 100;
? SQRT(16);
```

Integers can be as large as you like. `/` gives a fraction when the division isn't exact, `//` is integer division and `**` is power.

## Conditions

```rapira-run
15 -> Т;
ЕСЛИ Т > 25
   ТО ? "жарко"
   ИНАЧЕ ? "не жарко"
ВСЕ;

ВЫБОР ИЗ
     Т < 0            : ? "мороз"
   ! Т >= 0 И Т < 20  : ? "прохладно"
     ИНАЧЕ              ? "тепло"
ВСЕ;
```

`ЕСЛИ … ТО … ИНАЧЕ` is "if … then … else". It ends with `ВСЕ` ("all"), and the `ИНАЧЕ` part is optional. `ВЫБОР ИЗ` ("choice of") tries its conditions in order and runs the first branch that matches. `!` separates the branches.

To compare a single value, put it right after `ВЫБОР`:

```rapira-run
3 -> К;
ВЫБОР К ИЗ
     1    : ? "один"
   ! 2, 3 : ? "два или три"
     ИНАЧЕ  ? "много"
ВСЕ;
```

Comparisons are `=`, `/=` (not equal), `<`, `<=`, `>` and `>=`. Combine them with `И` (and), `ИЛИ` (or) and `НЕ` (not).

## Loops

```rapira-run
ПОВТОР 3 РАЗА ::
   ВЫВОД БПС: "ура! "
ВСЕ;
? "";

ДЛЯ К ОТ 1 ДО 10 ШАГ 3 ::
   ? К, " в квадрате —", К ** 2
ВСЕ;

ДЛЯ БУКВА ИЗ "ДОМ" ::
   ? БУКВА
ВСЕ;

100 -> Х;
ПОКА Х > 10 ::
   Х // 2 -> Х
ВСЕ;
? Х;
```

All four loops have the same shape: a header, `::`, the body and `ВСЕ`.

- `ПОВТОР n РАЗА` repeats n times.
- `ДЛЯ … ОТ … ДО … ШАГ` counts from one number to another with a step.
- `ДЛЯ … ИЗ` goes through the letters of a text or the elements of a tuple or set.
- `ПОКА` repeats while a condition holds.

`БПС` is short for "no line break" and keeps the output on the same line.

## Texts and tuples

```rapira-run
"РАПИРА" -> С;
? С[1], " ", С[2:4], #С;
? С + "!";

<"Синий", "Голубой", "Зелёный"> -> ЦВЕТА;
? ЦВЕТА[2];
"Красный" -> ЦВЕТА[2];
ЦВЕТА + <"Белый"> -> ЦВЕТА;
? ЦВЕТА;
? "Белый" ИЗ ЦВЕТА;
```

A tuple is an ordered collection of any values, including other tuples. Counting starts at 1. `[2:4]` is a slice that includes both ends. `#` gives the length, `+` joins, and `ИЗ` checks whether an element is present. Truth values print as `да` (yes) and `нет` (no).

## Sets

```rapira-run
<* 1, 2, 2, 3 *> -> А;
<* 3, 4 *> -> Б;
? А;
? А + Б;
? А * Б;
? А - Б;
```

Equal elements of a set merge into one. `+` is union, `*` is intersection and `-` is difference.

## Records

```rapira-run
<$ ФИО: "Петров В. Н.", ГОД: 1985 $> -> УЧЕНИК;
? УЧЕНИК.ФИО;
1986 -> УЧЕНИК.ГОД;
? УЧЕНИК.ГОД;
```

A dot reaches a field of a record. The 1985 description writes the record brackets as `<¤ ¤>`, because the Agat had `¤` where other keyboards have `$`. Both forms work.

## Procedures and functions

```rapira-run
ФУНК ФАКТ (Н);
   ИМЕНА: Р, К;
   1 -> Р;
   ДЛЯ К ОТ 1 ДО Н ::
      Р * К -> Р
   ВСЕ
РЕЗ: Р
КНЦ;

? ФАКТ(5);
? ФАКТ(30);
```

`ФУНК` starts a function, `КНЦ` ends it and `ИМЕНА:` lists its local names, loop variables included. A name that isn't listed is shared with the whole program. The result comes from `РЕЗ:` at the very end.

In a procedure (`ПРОЦ`), an arrow on each parameter shows which way the data flows:

| Form | Parameter | What happens |
| ---- | --------- | ------------ |
| `А` | input | the value goes into the procedure, which can't change it |
| `А =>` | output | the result comes back out |
| `<=> А` | in-out | the value goes in and comes back |

```rapira-run
ПРОЦ ПОМЕНЯТЬ (<=> А, <=> Б);
   ИМЕНА: Т;
   А -> Т;
   Б -> А;
   Т -> Б
КНЦ;

ПРОЦ РАЗДЕЛИТЬ (А, Б, ЧАСТНОЕ =>, ОСТАТОК =>);
   А // Б -> ЧАСТНОЕ;
   А - ЧАСТНОЕ * Б -> ОСТАТОК
КНЦ;

"яблоко" -> Х;
"груша" -> У;
ПОМЕНЯТЬ(Х, У);
? Х, " ", У;

РАЗДЕЛИТЬ(17, 5, Ч, О);
? Ч, " и", О, " в остатке";
```

A call always needs its brackets, even with no parameters: `СТАРТОВАТЬ()`. `ВЫХОД` ("exit") leaves the whole procedure, not just the loop.

## Input

```rapira-input
Маша
12
```

```rapira-run
ПРИГЛ("Как тебя зовут? ");
ВВОД ТЕКСТОВ: ИМЯ;
ПРИГЛ("Сколько тебе лет? ");
ВВОД: ЛЕТ;
? ИМЯ, ", через год тебе будет", ЛЕТ + 1;
```

`ВВОД ТЕКСТОВ:` reads a line as text, while `ВВОД:` recognises a number in it. `ПРИГЛ` sets the prompt. On this site you write the input lines in advance, in the box under the program.

## Turtle graphics

The turtle is called Чертёжник ("draftsman"). It crawls over a 256 × 256 screen and leaves a line behind it. It starts in the centre, facing up.

```rapira-run
ЦВЕТ(1);
ПОВТОР 5 РАЗА ::
   ВПЕРЕД(80);
   НАПРАВО(144)
ВСЕ;
```

`ВПЕРЕД` and `НАЗАД` move it forward and back, `НАПРАВО` and `НАЛЕВО` turn it right and left by an angle in degrees, and `ПЕРО_ВВЕРХ()` and `ПЕРО_ВНИЗ()` lift and lower the pen. `ЦВЕТ` sets the colour. You can also draw by coordinates: `ЛИН` draws a line, `ПРЯМ` a rectangle and `ДУГА` an arc or a circle. `ОБЛ` fills the area around a point with the current colour.

```rapira-run
ЦВЕТ(4);
ПРЯМ(80, 130, 180, 200);
ЛИН(80, 130, 130, 80);
ЛИН(130, 80, 180, 130);
ДУГА(130, 110, 10, 10, 0, 360);
ЦВЕТ(11);
ОБЛ(130, 110);
ЦВЕТ(12);
ОБЛ(130, 160);
```

## Finding mistakes

When a program gives a wrong answer, watch what it does. `ВКЛ ПРОКРУТКУ:` prints every value that the names after it get:

```rapira-run
ВКЛ ПРОКРУТКУ: С;
0 -> С;
ДЛЯ К ОТ 1 ДО 4 ::
   С + К -> С
ВСЕ;
```

`ВКЛ СЛЕД` prints each call of a procedure or function and its result, and `ВЫКЛ` turns the messages off. You can also go through a program line by line with the Step button.

## Running it on your computer

You need either Node.js 18 or newer, or Bun:

```sh
npx rapira program.rap
bunx rapira program.rap
```

Programs there can also use files, which the site doesn't have. [Rapira on the command line](./cli.en.md) covers the interactive session, saving drawings and debugging.

## Glossary

| Rapira | Meaning |
| ------ | ------- |
| `ВЫВОД`, `?` | print |
| `ВВОД`, `ТЕКСТОВ`, `ДАННЫХ` | input, of texts, of data |
| `БПС` | no line break |
| `ЕСЛИ`, `ТО`, `ИНАЧЕ` | if, then, else |
| `ВЫБОР`, `ИЗ` | choice, of (also "in" for membership) |
| `ПОВТОР`, `РАЗ`, `РАЗА` | repeat, times |
| `ДЛЯ`, `ОТ`, `ДО`, `ШАГ` | for, from, to, step |
| `ПОКА` | while |
| `ВСЕ` | end of a condition, choice or loop |
| `ПРОЦ`, `ФУНК`, `КНЦ` | procedure, function, end |
| `ИМЕНА`, `РЕЗ` | local names, result |
| `ВЫХОД` | leave the procedure |
| `КОНТРОЛЬ` | assert |
| `И`, `ИЛИ`, `НЕ` | and, or, not |
| `ВИДА` | is of the same kind as |
| `ОТКРЫТЬ`, `ЗАКРЫТЬ`, `СТЕРЕТЬ`, `ФАЙЛ`, `КАК` | open, close, delete, file, as |

## Next

- [Rapira on the command line](./cli.en.md): running it with `npx` or `bunx`.
- [Reference](../../SPEC.md): every statement, operator and built-in of this implementation.
- [The 1985 language description](../../RAPIRA.md): the original document, in Russian.
