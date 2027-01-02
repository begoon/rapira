# Rapira

A TypeScript / Bun interpreter for **РАПИРА** — the Soviet educational programming language designed in the early 1980s under G. A. Zvenigorodsky as part of the *Школьница* (Shkolnitsa) school computing system for the Агат (Agat) microcomputer.

> **▶ Try it in your browser: <https://rapira-lang.org>**

> **▶ Run it from your terminal:** `npx rapira factorial.rap`

```rapira
ФУНК ФАКТ (Н);
   ИМЕНА: Р, И;
   1 -> Р;
   ДЛЯ И ОТ 1 ДО Н ::
      Р * И -> Р
   ВСЕ
РЕЗ: Р
КНЦ;

ДЛЯ Н ОТ 0 ДО 6 ::
   ? "Факториал", Н, " равен", ФАКТ(Н)
ВСЕ;
```

An authentic screenshot of a Rapira program from that era, part of a railway game:

![Screenshot of a Rapira listing, lines 247–278, with the procedure ВПЕРЕД that moves a train](./assets/rapira-example.png)

## Overview

The interpreter follows the 1985 description of the language: Russian keywords, case-insensitive names, tuples `< >`, sets `<* *>` and records `<¤ ¤>`, procedures with input, output and in-out parameters, and functions that end with `РЕЗ:`. [`SPEC.md`](./SPEC.md) lists what is supported and where it differs from the original.

You can use it in two ways:

- In the browser, at <https://rapira-lang.org>. The editor runs programs as you type, marks errors, steps through code line by line and makes links for sharing. It is available in Russian and English.
- On the command line, with `npx rapira`. It runs `.rap` files, has an interactive mode, can work with files and saves drawings as SVG.

Both support graphics: the original drawing procedures (`ЛИН`, `ПРЯМ`, `ОБЛ` and others) and a turtle, Чертёжник, with commands such as `ВПЕРЕД` and `НАПРАВО`.

The source is in `src/` (interpreter), `cli/` (command line) and `web/` (site). Programs in `tests/snippets/` serve both as tests and as the examples on the site.

## Install

The CLI ships as a self-contained Node bundle. With Node ≥ 18 you can run it without cloning:

```sh
npx rapira FILE.rap                           # run a program
npx rapira FILE.rap --svg out.svg             # capture turtle graphics
npx rapira FILE.rap --lang en                 # messages in English
npx rapira                                    # multi-line REPL (Ctrl-D to quit)
```

With Bun, use `bunx rapira` instead. The [command-line guide](https://rapira-lang.org/en/docs/cli/) covers the rest.

Or install globally:

```sh
npm install -g rapira
rapira FILE.rap
```

## Develop

For local development you'll want Bun (it runs the tests and the dev server natively):

```sh
bun install
bun test                                      # run the tests
bun run cli/index.ts examples/factorial.rap   # ФАКТ(0..7)
bun run cli/index.ts FILE.rap --debug          # step debugger: ШАГ, ПУСК, ВЫХОД
bun run dev                                   # playground on http://localhost:10000
bun run cli:build                             # bundle the CLI to dist/rapira.js
```

If you have [`just`](https://github.com/casey/just) installed, you can use the recipe names — `just test`, `just dev`, `just run examples/turtle_star.rap --svg star.svg`, etc.

## Examples

| File | What it shows |
| ---- | ------------- |
| `examples/hello.rap` | canonical `ВЫВОД: "Здравствуй, мир!"` |
| `examples/factorial.rap` | `ФУНК` with trailing `РЕЗ:`, `ДЛЯ … ОТ … ДО`, integer math |
| `examples/turtle_square.rap` | Чертёжник draws a square via `ПОВТОР … РАЗА :: ВПЕРЕД(50); НАПРАВО(90)` |
| `examples/turtle_star.rap` | five-pointed star from a single repeat loop |
| `examples/io_files.rap` | `ОТКРЫТЬ … КАК`, `ВЫВОД В ФАЙЛ`, `ВВОД ИЗ ФАЙЛА ТЕКСТОВ`, `ЗАКРЫТЬ` |
| `examples/io_seek.rap` | `ПОЗИЦИЯ Ф = N` for random-access file reading |

## Documentation

- [`SPEC.md`](./SPEC.md) — the implementation contract: lexical structure, statements, operators, built-ins, what's done vs. honestly deferred.
- [`SPEC.ru.md`](./SPEC.ru.md) — the same in Russian.
- [`web/docs/`](./web/docs/) — getting-started and command-line guides in Russian and English, published with the other documents as the site's docs pages.
- [`RAPIRA.md`](./RAPIRA.md) — the canonical 1985 spec (Фг.00031-01 35 01) reformatted to Markdown from the [agatcomp.ru KOI-8 source](https://agatcomp.ru/agat/Software/Other/ebooks-IKP-KPON/IKP/800.9/rapira/docs/RAPIRAopisanie_jazyka.shtml).
- [`CHANGELOG.md`](./CHANGELOG.md) — what changed in each release.
- [`CLAUDE.md`](./CLAUDE.md) — onboarding notes for working on this codebase.

## News and discussion

News about the project is posted in these places, in Russian, and readers comment there:

- [nedopc.org](http://www.nedopc.org/forum/viewtopic.php?t=24124)
- [zx-pk.ru, Агат section](https://zx-pk.ru/showthread.php?t=36645)
- [Habr article](https://habr.com/en/articles/1127288/)

The first posts of the two forum threads show `assets/rapira-pie.png` and `assets/rapira-snowman.png` straight from this repository, so keep those files where they are.

## License

[MIT](./LICENSE) © Alexander Demin
