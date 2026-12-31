# CLAUDE.md — working on this codebase

Project-level notes for future Claude sessions. The TL;DR: this is a faithful interpreter for the **1985 Agat dialect** of Rapira (not the modern *Rapture* dialect). When in doubt about language semantics, the source of truth order is:

1. [`RAPIRA.md`](./RAPIRA.md) — the canonical 1985 spec, in Russian
2. [`SPEC.md`](./SPEC.md) — what *this* implementation actually does, including documented deviations
3. The code

Where `RAPIRA.md` is brief, the programmer's manual (Фг.00031-01 33 01) often has the details: <https://sourceforge.net/p/mk72r/wiki/rapira/>. It covers the standard procedures, modules, debugging, РОБИК executors and error messages. We found it late, so existing behaviour may differ from it: for example, on the Agat y points up and `МТБ` is in 1/256ths.

## Stack

- Bun for the runtime, test runner, and bundler. No Node, no Vite, no Svelte, no SvelteKit. They were ripped out — don't add them back without a strong reason.
- TypeScript with `allowImportingTsExtensions` so `.ts` extensions appear in imports (`import './foo.ts'`). The web tsconfig (`web/tsconfig.json`) inherits the same convention.
- CodeMirror 6 in the playground; the rest of the playground is plain DOM.
- `just` is optional — every recipe in `Justfile` is a thin wrapper around a `bun run` invocation.

## Commands

| What | Command |
| ---- | ------- |
| Tests | `bun test` |
| Type-check | `bun run typecheck` (root and `web/`) |
| Check the bundled CLI under Node | `bun run cli:build && scripts/check-node-cli.sh` |
| Run a `.rap` file | `bun run cli/index.ts FILE.rap` |
| Render turtle output | `bun run cli/index.ts FILE.rap --svg out.svg` |
| Web dev server | `bun run dev` (port **10000**) |
| Web production build | `bun run build` → `docs/` (GitHub Pages-ready) |
| Bundle CLI for npm | `bun run cli:build` → `dist/rapira.js` |
| Preview npm tarball | `npm pack --dry-run` (or `just pack`) |

## Layout

```
src/                     interpreter core — pure, no I/O dependencies
  lexer.ts               tokeniser; Russian-only keyword table normalised to ru-RU upper-case
  parser.ts              recursive descent → AST
  ast.ts                 AST node types
  interpreter.ts         tree-walker; defines Host interface, BufferedHost
  values.ts              RValue + deep equality + arithmetic dispatch + display
  data.ts                reads the values typed for ВВОД ДАННЫХ
  environment.ts         scope chain
  errors.ts              Pos + RapiraError subclasses
  messages.ts            every interpreter message, in Russian and English
  graphics.ts            GfxEvent typed union + sinks
  raster.ts, font.ts     pixels of lines, arcs, ТКС and СИМРИС
  picture.ts             a drawing as pixels: the canvas, and SVG files of drawings with ОБЛ
  check.ts               warnings before a run: names that are never given a value
  debug.ts               step debugger commands (СТОП / ШАГ / ПУСК / ВЫХОД)
  printer.ts             one output device: keeps program text and traces on separate lines
  fs.ts                  FileSystem capability + InMemoryFileSystem
  stdlib/gfx.ts          documented Agat graphics primitives + Чертёжник turtle
  keywords.ts            bilingual lookup table (Russian-only — "bilingual" is a misnomer left over from earlier; do not add English keywords)

cli/                     Node-backed host: stdin/stdout, NodeFileSystem, SVG renderer
                         Bundled by scripts/cli-build.ts into dist/rapira.js
                         for npm publish (`npx rapira FILE.rap`)
web/                     vanilla DOM + CodeMirror 6 playground
  worker.ts              interpreter in a Web Worker (sync sleep via Atomics.wait)
  docs/                  guide.*.md, cli.*.md — the site's own pages, in Russian and English
  docs.css, theme.css    docs page styles; colour tokens shared with the playground
  lib/                   renderer.ts (canvas), rapira-mode.ts (CodeMirror language + light/dark highlight)

scripts/docs-build.ts    Markdown → docs pages (web/docs, SPEC.md, SPEC.ru.md, RAPIRA.md)
scripts/playground-pages.ts  the bundled page → `/` and `/en/`; English example titles
scripts/web-build.ts     Bun-only build driver (replaces Vite). Also copies tests/snippets/ → docs/examples/

tests/
  snippets/              *.rap + *.expected.txt / *.expected.svg — runner walks the directory
  *.test.ts              unit tests grouped by layer

examples/                .rap files for the CLI; not the same as tests/snippets/

RAPIRA.md                the 1985 spec
SPEC.md                  this implementation's contract
SPEC.ru.md               the same in Russian; change both together
```

## Gotchas

### Contextual keyword recognition

The Agat spec (§2.2) says identifiers are distinguished from keywords *contextually*. In particular `И` (logical AND) is also a valid identifier (commonly a loop variable in `ДЛЯ И ОТ 1 ДО Н`). The lexer always tokenises keyword words as their keyword kind; the parser then accepts any identifier-shaped keyword token as a name in two positions:

- `parser.ts :: expectIdent()` — wherever the parser explicitly wants a name (loop var, parameter, local, field key, file handle)
- `parser.ts :: parseAtom()` — operand positions in expressions

If you add a new keyword and find loop variables breaking, this is why.

### `<>` vs `<` `>` ambiguity

`<…>` is a tuple literal; `<` and `>` are comparison operators. The parser tracks `tupleDepth`: while inside `<…>` it refuses to consume a bare `>` as a binary operator. A similar `noOfBinop` flag suppresses `ИЗ` as the membership operator inside `ВЫБОР expr ИЗ …` so the trailing `ИЗ` remains a keyword.

### Two assignment operators

Spec form: `выражение -> имя`. Modern form: `имя := выражение`. Both desugar to the same `Assign` node. Don't add other forms without spec backing.

### Case-insensitivity

Implementation A1.3 (the one the spec describes) is case-insensitive. Identifiers are stored in their original case for display, but `Token.value` for an `IDENT` is the normalised upper-case form (`String.prototype.toLocaleUpperCase('ru-RU')`). Environment lookups and keyword matching use the normalised form.

### `<¤ … ¤>` records and the `<$ … $>` alias

Records use the international currency sign `¤`. On Soviet КОИ-8 hardware the `$` glyph slot was remapped to `¤`, so `<$ … $>` is accepted as the ASCII-keyboard alias. Both produce identical AST.

### Names in routines, spaces before numbers

`Env.set` gives a new name to the global scope; a routine owns only its parameters and `ИМЕНА`, so use `declare` for those. `ВЫВОД` puts a space before a top-level number (`displayItem` in `src/values.ts`): in tests and examples write `? "А =", А`, and expect ` 5\n` from `? 5`.

### FileSystem is a host capability, not core

`Host.fs?: FileSystem` is optional. Three implementations:

- `NodeFileSystem` (`cli/fs.ts`) — backs the CLI via `node:fs`.
- `InMemoryFileSystem` (`src/fs.ts`) — backs `BufferedHost`, used by tests.
- The web worker host has **no** `fs` — any file op throws `Файлы недоступны в этой среде исполнения`. The playground is sandboxed by absence, not by special-case code. Don't add `fs` to the worker.

An open file is an `RValue` that holds a `FileHandle`, a new object for each opening. Programs also use a file by its name where the variable is out of sight or holds something else, so look handles up with `Interpreter.fileNamed` or `fileArg`, not in `Env`. `Env.get` marks a file as `copied`, and then reopening its name doesn't close it.

### ПАУЗА

CLI **and** web worker both use `Atomics.wait` on a fresh `SharedArrayBuffer` for portable synchronous sleep — works in Node ≥ 18, Bun, and Web Workers. Browsers hide the `SharedArrayBuffer` constructor without cross-origin isolation headers (GitHub Pages can't send them), so the worker falls back to shared `WebAssembly.Memory`. `BufferedHost.pause` records into a `pauses` array so tests assert without sleeping.

### Debugger

`Host.debug?(session)` is called at `СТОП` and after `ШАГ`; the command language is in `src/debug.ts`. Hosts without it just print `СТОП`. The playground can't block for a command, so a pause ends the run (`Paused`) and the page replays it with one more command. Anything a program can observe must therefore repeat exactly: randomness goes through `Host.random`, and a new non-deterministic built-in would need the same treatment.

### Tracing

`ВКЛ СЛЕД` and `ПРОКРУТКУ` print from the interpreter, each message on its own line. `ВКЛ ВЫВОД` and `ОТЛАДКУ` direct the two kinds of output to devices, each with a `Printer` (`src/printer.ts`). So write program output with `Interpreter.printTo`, traces with `writeTrace`, and prompts, which always go to the console, with `Interpreter.write`, never `host.write`, and give variables their values through `Interpreter.assign` (or call `traceValue`), or the trace misses them.

### CLI must work under plain Node, not just Bun

Anything in `cli/` runs in `npx rapira` from Node — no Bun-specific APIs. Don't introduce `Bun.sleepSync`, `Bun.file`, or `Bun.spawn` in `cli/`. The interpreter core in `src/` already avoids these; keep it that way. `scripts/` files run via `bun` so they're free to use Bun APIs.

The program runs in a worker thread, under Bun too: Node needs it for a bigger stack, and only a free main thread can receive Ctrl-C. The interpreter polls `Host.checkpoint` before each statement, and the CLI's throws `Stopped`, so files are saved before the process dies. A blocking read can't be interrupted that way, so use `ConsoleHost.waitForLine`, which saves files first.

`КЛАВ` and `НАЖАТО` need the terminal in raw mode, where only the main thread can read it without blocking. `KEY_MODE` says who has it: the main thread sends keys through `keyPort`, and `waitForLine` takes the terminal back first. In raw mode Ctrl-C is a byte, which the main thread turns into SIGINT. `bun test` has no terminal, so try changes here by hand, in Node as well.

### Values are immutable, except owned tuples

An assignment to `Т[И]` or `Т + <…> -> Т` changes the tuple in place when only that variable refers to it (`owned`, see `src/environment.ts`). `Env.get` gives up ownership; `Env.peek` doesn't, so use `peek` only when the value is let go before any other Rapira code runs. `tests/tuples.test.ts` has the aliasing cases.

### Syntax error recovery

`parseSource` returns every syntax error; `parse` throws the first. After an error `Parser.guarded` skips to the next statement, `heading` keeps a block's structure when its first line is wrong, and `report` drops errors that may follow from an earlier one. A made-up error is worse than a missed one: new syntax that opens a block should use `heading` and `closing`, not `eat`, and get a "one mistake, one error" case in `tests/errors.test.ts`.

### Tests and host hooks

- `BufferedHost.out` collects all writes.
- `BufferedHost.gfx.events` collects all `GfxEvent`s.
- `BufferedHost.fs.snapshot()` reads back what file ops wrote.
- `BufferedHost.pauses` records `ПАУЗА` durations in ms.

Most tests use the `run(src, input?)` convenience in `src/interpreter.ts`; tests that need a custom host construct `BufferedHost` directly.

### Web playground specifics

- Worker is bundled separately as `worker.js`; `main.ts` loads it via `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })`. Both `web/index.html` and `web/worker.ts` are explicit entrypoints in `scripts/web-build.ts` so the output filenames are predictable.
- Light is the default theme. Theme tokens are CSS custom properties under `:root[data-theme='light']` / `[data-theme='dark']`. The CodeMirror highlight extension is also theme-aware (`web/lib/rapira-mode.ts` exports `lightHighlight` / `darkHighlight`).
- Theme swap uses a `Compartment` and `view.dispatch({ effects: editorTheme.reconfigure(...) })` — if you forget to dispatch, the highlight palette won't update until reload.
- The worker streams `progress` messages (`web/lib/playground-host.ts`), so Stop keeps partial output. The page clears the previous output and canvas on the worker's `start` message.
- Share links (`web/lib/share.ts`) carry `[program, input]` as deflated JSON in the URL fragment, `#p=…`. Links people have saved depend on this format, so a change needs a new prefix.
- Input lines come from the textarea up front. Blocking for typed input mid-run would need memory shared with the page, hence the same unavailable headers.

### Version line

The line at the bottom of the playground shows the `package.json` version and the build time. `scripts/web-build.ts` passes both in as `define` constants, read in `web/lib/build-info.ts`.

### Sound

`ЗВОН` and `ЗВУК` go through the graphics events. `PlaygroundHost` sends them on and sleeps while they last, but only in runs the user started: it skips them in reruns after an edit and in debugger replays. `web/lib/sound.ts` schedules them one after another.

### Playground languages

There is one playground. `scripts/playground-pages.ts` writes the bundled page to `/` and `/en/`, differing in `<html lang>` and the head; `main.ts` reads that and takes every visible string from `web/lib/strings.ts`. Don't put text in `main.ts`. A string missing in one language fails the type check. Interpreter messages come from `src/messages.ts`; the page tells the worker its language. A new snippet needs an English title in `EXAMPLE_TITLES_EN`.

### Docs pages

- `scripts/docs-build.ts` renders `/docs/` (Russian) and `/en/docs/` (English) with `Bun.markdown`; `PAGES` maps sources to URLs. All links are relative, so the site works at a domain root and under `/rapira/`.
- A `rapira-run` fence is executed during the build: its output or drawing is put on the page with a link that opens the program in the playground (a share link, `web/lib/share.ts`). `rapira-input` gives input to the next one. A failing example fails the build.
- The two guides must contain the same programs; `tests/docs.test.ts` checks this, and that `SPEC.md` and `SPEC.ru.md`, like the two `cli` pages, have the same outline. When CLI options change, update both `cli` pages.

## Adding a new built-in

Host-free natives (math, predicates, sequence ops) go in `defineNativeFns` at the top of `interpreter.ts`. Host-coupled natives (file ops, sleep, prompt, sound) go in `Interpreter.registerHostNatives()` so they close over `this.host`. Always:

1. Check argument types explicitly with a `RuntimeError` (message in `src/messages.ts`) for mismatches.
2. Use the spec's name as the canonical form. Add a Latin alias only if the spec itself uses Latin (e.g. `ABS` and `SQRT` per Appendix 3).
3. Add at least one test in `tests/builtins.test.ts` or `tests/fs.test.ts`.
4. Update the built-ins table in `SPEC.md` and `SPEC.ru.md`.

## Adding new syntax

1. Add the lexer rule in `src/lexer.ts` if it needs a new token, or extend the keyword table in `src/keywords.ts`.
2. Add an AST variant in `src/ast.ts`.
3. Wire `parseStatement` (or `parseAtom` for expressions) in `src/parser.ts`.
4. Implement evaluation in `src/interpreter.ts`.
5. Tests in the matching `tests/*.test.ts`.
6. If it's a feature mentioned in `RAPIRA.md` but parts are deferred, say so in `SPEC.md`'s "Deferred from MVP" section. Be honest about what's actually working.

## Honest deferrals

These are listed in `SPEC.md`'s "Deferred from MVP" section. If you implement any of them, remove the line from the deferred list (in both languages) and the word from `UNSUPPORTED` in `src/keywords.ts`, and update the relevant numbered chapter in `SPEC.md`.

- РОБИК front-end language (`[…]` predicate-set blocks, §43-46) — the programmer's manual (link at the top) describes executors in §5.10.7–5.10.8; not studied yet. The `РОБИК` directive is parsed but inert.
- Module system (`СТАРТ`, `ФИНИШ`, `ДОСТУПНО`, `МОДУЛЬ`)
- `ЗАПЕРЕТЬ`, `ОТПЕРЕТЬ` file ops (file locks)
- `ВВОД ИЗ ДЗУ` (Soviet disk-storage hardware concept)
- `НА БУМАГУ` printer direction (falls back to stdout)
- `КЛАВ`, `НАЖАТО` in the playground (they work in the CLI) — a run can't wait for the page; same reason as typed `ВВОД`
- Hardware-bound built-ins (`АДРЧ`, `АДРЗ`, `АДРВЫЗ`, `РУЧКА`, `КНОПКА`, `ДЗУ`)
- `ОКСИМ`, `ЭКЦВ` — read pixel/colour from a framebuffer we don't keep
- `ВКЛ`/`ВЫКЛ` of `ВВОД`, `ПРОТОКОЛ` and `МЕНЮ`, `КАТАЛОГ ФАЙЛОВ`, `ЗАПУСК` — switching the input, logging the dialogue, shell ops
- `РЖМ` (graphics modes) — we have one mode; `СИМРИС` stands in for ГЦС by drawing on 8 × 8 pixel cells
- Compound names (`А'Б`) — parsed, an error at run time

## Changelog

Add a line under "Unreleased" in `CHANGELOG.md` with every change a user would notice, in the same commit. Write it for users: what they can do now, not how the code changed. `npm version` dates the section (`scripts/changelog.ts`).

## Style

- Comments in Russian on Rapira-side examples (`.rap` files, snippet test fixtures, SPEC examples). TypeScript comments stay in English.
- Error messages live in `src/messages.ts`, each in Russian and English; errors take a `Message`, not a string. `error.message` is the Russian one. The CLI's own texts are in `cli/strings.ts`, and `--lang` picks the language of both. Add a case to `tests/errors.test.ts` for a new one.
- Source positions (`Pos`) are 1-based for line/col, 0-based for offset. Matches the rest of Rapira's 1-based indexing convention.
- Keep `SPEC.md` honest. If something is parsed-but-not-evaluated, say so. If a built-in's name differs from Appendix 3, document the alias.
