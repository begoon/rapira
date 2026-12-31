# Changelog

What changed for people who use Rapira, on the command line (`npx rapira`) and at <https://rapira-lang.org>. The site is updated as soon as a change is ready, the npm package with each release.

## Unreleased

### Added

- `ВКЛ ВВОД ИЗ ФАЙЛА Ф;` makes every `ВВОД` take its answers from a file instead of the keyboard, for a demonstration or a test of an interactive program. Files work on the command line, not in the playground.

## 0.14.0 — 2026-12-31

### Added

- `ВКЛ ВЫВОД В ФАЙЛ Ф;` sends everything the program prints to a file as well as to the screen, and `ВЫКЛ ВЫВОД НА ЭКРАН;` leaves only the file. `ВКЛ ОТЛАДКУ` does the same for the messages of `СЛЕД` and `ПРОКРУТКУ`. Files work on the command line, not in the playground.

### Fixed

- `--svg` saves the drawing also when the program stops with an error, so you can see how far it got.

## 0.13.0 — 2026-12-31

### Changed

- Texts inside tuples, sets and records are printed with quotes, `<"а", 1>`, so a text and a number can be told apart.
- A width after a text, `Т:10`, now makes a proper column: the text starts at the left, and one that is too long is cut. Before, it was moved to the right and never cut.
- A real number with a width, `Х:6`, loses last digits of its fraction if it doesn't fit: `12.345:4` prints `12.3`. `Х:6:2` works as before.

## 0.12.0 — 2026-12-31

### Added

- `ВКЛ ЗАЩИТУ: А;` protects a name from being changed until `ВЫКЛ ЗАЩИТУ: А;`. With `ВКЛ ЧАСТ ЗАЩИТУ: А;` the program asks before each change.
- `КАТАЛОГ ИМЕН;` lists the names in use and what kind of value each has.

### Changed

- Lines in the playground are drawn in sharp pixels, as on the Agat, not smoothed.

### Fixed

- `ОБЛ` fills the whole area around a point, in the playground and in SVG files. Before, it only drew a dot.

## 0.11.0 — 2026-12-31

### Added

- `ДУГА` draws arcs, circles and ellipses, as in the 1985 programmer's manual: `ДУГА(128, 128, 50, 50, 0, 360);` is a circle.
- `ВКЛ СЛЕД;` prints every call of your procedures and functions with its result, `ВКЛ ПРОКРУТКУ: А, Б;` every value these names get, and `ВКЛ СЛЕД СТРОК;` the numbers of the lines executed. `ВЫКЛ` turns them off.
- Eleven more examples in the playground: a snowman, a pie chart, a tree, the graph of the sine, a times table, prime numbers, sorting, the Tower of Hanoi, palindromes, counting letters and tracing.

## 0.10.0 — 2026-12-31

### Changed

- A number is printed with a space before it, as on the Agat: `? 3+4, 15*67;` prints ` 7 1005`, not `71005`. Where a text ends with a space before a number, you will now see two. To print a number without the space, give a width: `Х:1`. Numbers written to a file have the space too.
- A name used in a procedure or function is global unless it is a parameter or listed in `ИМЕНА`. Before, a name first assigned there was local. List every name that should stay inside, loop variables too.

Mistakes that used to pass in silence now stop the program with a message, as the 1985 programmer's manual says. A program that relied on them needs a small change.

- The variable of a `ДЛЯ` loop can't be changed inside the loop.
- An input parameter can't be changed in its procedure or function. Copy it to a name listed in `ИМЕНА`, or make it `<=>`.
- The built-in names of the 1985 description, such as `ABS` or `ЛИН`, can't be assigned to.
- A slice must lie inside the text or tuple, so `Т[3:1]` is an error, and a value assigned to a slice must have the same length.
- `ПОВТОР` doesn't accept a negative number.
- Reading a field that a record doesn't have is an error.
- Parameters, names in `ИМЕНА` and fields of a record can't repeat.
- Reading past the end of a file is an error; check `КФ(Ф)` first.
- A file that is open can't be opened again before `ЗАКРЫТЬ`.

### Fixed

- Procedures, functions, their parameters and local names can be written in lower case, `проц п(а);`. Before, they were not found.

## 0.9.0 — 2026-12-31

### Added

- `ТКС` writes text on a drawing in any size, slant and direction, as in the 1985 programmer's manual.
- `СИМРИС` makes points, lines, rectangles and the turtle draw with a symbol.
- A bar chart with labels among the examples.
- `@Ф` gives the current position in a file, as in `ПОЗИЦИЯ Ф = @Ф + 5`.
- An open file can be assigned to another name, put in a tuple or passed to a procedure.
- `?;` and `ВЫВОД:;` print an empty line.
- `ДЛЯ` loops can count in fractions: `ДЛЯ Х ОТ 0 ДО 1 ШАГ 0.1`.
- `ПИ` has the value π.

### Changed

- Very large and very small numbers are printed as on the Agat, `0.9227Е126` instead of `9.227e+125`.

### Fixed

- `ВВОД ДАННЫХ` reads tuples, sets and texts in quotes, even over several lines, and accepts commas between values. Before, `<1, 2>` became the text `<1,`.
- Opening another file under a name in use saves what was written to the first one. Before, it was lost.

## 0.8.0 — 2026-12-31

### Added

- On the command line, `КЛАВ()` waits for a single key and `НАЖАТО()` tells which key was pressed without waiting, so programs can be games. Arrow keys give `↑`, `↓`, `←`, `→`.

## 0.7.0 — 2026-12-31

### Added

- All syntax errors in a program are shown at once, on the command line and in the playground, instead of only the first.
- `КФ(Ф)`, `ЧТФ(Ф, N)` and `ПОЗИЦИЯ_В(Ф)` take a file's name as it is, as in the 1985 description. The name as text still works.
- `ПОЗИЦИЯ` takes any expression that gives the file's name.
- The reference lists everything from the 1985 description that is not supported.

### Changed

- Words of the 1985 description that are not supported, such as `ВКЛ` or `КЛАВ`, say so instead of asking for brackets or claiming the name is undefined.
- `ВВОД ИЗ ДЗУ` is an error. It used to read ordinary input.

### Fixed

- `-#Т` works, and `#Т ** 2` is the square of the length.

## 0.6.0 — 2026-12-31

### Added

- The playground plays `ЗВОН` and `ЗВУК` when a program is started with Run or Step, and the program waits while a sound lasts.
- A melody among the examples.
- On the command line, `--lang en` for messages in English, `--version`, and `-` in place of a file name to read the program from standard input.
- This changelog.

### Fixed

- A program that only makes sounds no longer opens an empty drawing area.

## 0.5.0 — 2026-12-31

### Added

- A warning before a run about names that nothing in the program gives a value to, with a suggestion: `имя «СУМА» нигде не получает значения; возможно, это «СУММА»`. It also points out Latin letters typed in place of Russian ones.
- A playground layout for phones.

### Changed

- An operation on a name without a value says which name it is.
- Appending to a long tuple and changing its elements no longer copies it each time. A program doing this with 100,000 elements went from 19 s to 0.14 s.
- Simple loops are about 15% slower, and recursion under Bun is limited to about 4,000 levels instead of 5,000.

### Fixed

- What a program has written to its files is saved when it is stopped with Ctrl-C, when the terminal is closed, or when the reader of its output goes away.

## 0.4.0 — 2026-12-31

### Added

- `СТЕРЕТЬ` deletes a file. A missing file, a directory and a file that is still open are errors.
- The site moved to <https://rapira-lang.org>. It has guides, a command-line page and a reference in Russian and English, and an English version of the playground.
- Error messages in English in the English playground.

## 0.3.0 — 2026-12-31

### Added

- A step debugger. `СТОП` pauses the program, `ШАГ` runs one line, `ПУСК` continues and `ВЫХОД` ends it; at a pause, names can be read and changed. On the command line, `--debug` pauses before the first line.
- The playground marks the place of an error in the editor.
- Links that share a program together with its input.

### Changed

- `СТОП` pauses when input comes from a terminal. It used to print `СТОП` and go on, as it still does with piped input.

## 0.2.0 — 2026-12-31

### Added

- The rest of the 1985 index and file syntax: `Т[И, К]`, `ОТКРЫТЬ ИФ`, `ВВОД ИЗ ИФ`, `ЗАКРЫТЬ` without a name.
- An input box and Run and Stop buttons in the playground, which now shows output while the program runs.

## 0.1.3 — 2026-12-31

### Changed

- Errors are in Russian and give the line and column, with the source line and a pointer to the place.

### Fixed

- Integers are exact at any size, and dividing integers evenly gives an integer.
- `ВЫХОД` leaves only the procedure it is in. It used to end the whole program.
- `ВВОД` no longer hangs at the end of input.
- Files left open are saved when the program ends with an error.
- Recursion about 37,000 levels deep works under Node; it used to fail after some 400.

## 0.1.2 — 2026-05-24

### Changed

- The interactive mode runs each statement on Enter, and Ctrl-D quits.
- The examples no longer write to `/tmp`.

## 0.1.1 — 2026-05-24

First release on npm: an interpreter for the 1985 Agat dialect with an interactive mode, file input and output, and drawings saved as SVG.
