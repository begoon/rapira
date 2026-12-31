# Rapira on the command line

You can run Rapira programs on your own computer. The interpreter is the [`rapira`](https://www.npmjs.com/package/rapira) package on npm. There is no separate installation: `npx` or `bunx` downloads it the first time you run it.

## First run

Save a program as `hello.rap`, in UTF-8:

```rapira
2 -> Х;
Х * 5 -> Х;
? Х;
```

If you have [Node.js](https://nodejs.org) 18 or newer:

```sh
npx rapira hello.rap
```

If you have [Bun](https://bun.sh):

```sh
bunx rapira hello.rap
```

Both print `10`. The examples below use `npx`; with Bun, write `bunx` instead and keep the rest.

`npx` and `bunx` may run a version they saved earlier. To get the newest one, add `@latest`:

```sh
npx rapira@latest hello.rap
bunx rapira@latest hello.rap
```

## Installing it

If you use Rapira often, install it and the command gets shorter:

```sh
npm install -g rapira
rapira hello.rap
```

With Bun, the first command is `bun install -g rapira`.

## Interactive session

Without a file name you get an interactive session, which runs each statement as soon as you enter it.

```sh
npx rapira
```

```text
РАПИРА/JS. Ctrl-D — выход.
РАПИРА> 2 ** 10 -> Х;
РАПИРА> ? Х;
 1024
РАПИРА> ДЛЯ К ОТ 1 ДО 3 ::
....> ? К
....> ВСЕ;
 1
 2
 3
```

The `....>` prompt means the statement isn't finished yet. An empty line runs what you have entered as it is. Press Ctrl-D to leave.

## Input

`ВВОД` reads lines from the keyboard. They can also come from a file or another program:

```sh
npx rapira age.rap < answers.txt
```

The program itself can come from another program too. Put `-` in place of the file name:

```sh
echo '? 2 ** 100;' | npx rapira -
```

Standard input is then taken up by the program, so its `ВВОД` finds no data.

### Single keys

`КЛАВ()` waits for a key and returns its symbol, without Enter. `НАЖАТО()` doesn't wait: it returns the key pressed most recently since the last call, or empty text. That suits games, where things move while nobody is pressing anything:

```text
0 -> Х;
ПОВТОР 100 ::
  НАЖАТО() -> К;
  ЕСЛИ К = "→" ТО Х + 1 -> Х ВСЕ;
  ЕСЛИ К = "←" ТО Х - 1 -> Х ВСЕ;
  ? Х;
  ПАУЗА(1)
ВСЕ;
```

Arrow keys give `↑`, `↓`, `←` and `→`. Enter gives the symbol with code 10, so check it with `КОД(К) = 10`. Keys without a symbol, such as F1, are ignored. The keys don't appear on the screen, and Ctrl-C stops the program as usual.

If input comes from a file, both functions read its next character.

## Drawings

A terminal can't show a drawing. `--svg` saves it as an SVG file, which any browser can open:

```sh
npx rapira star.rap --svg star.svg
```

If the program stops with an error, the file has what was drawn before it.

## Files

Unlike the playground on this site, a program here can read and write files with `ОТКРЫТЬ`, `ЗАКРЫТЬ`, `ВЫВОД В ФАЙЛ` and `ВВОД ИЗ ФАЙЛА`, and delete them with `СТЕРЕТЬ`. File names are relative to the directory you run the command in. See the [reference](../../SPEC.md#file-io) for details.

To put everything a program prints into a file, use `ВКЛ ВЫВОД В ФАЙЛ`:

```rapira
ОТКРЫТЬ "отчёт.txt" КАК Ф;
ВКЛ ВЫВОД В ФАЙЛ Ф;
? "ИТОГИ";
```

The output still appears on the screen; `ВЫКЛ ВЫВОД НА ЭКРАН;` turns that off. In the same way, after `ВКЛ ВВОД ИЗ ФАЙЛА Ф;` every `ВВОД` reads its answers from the file instead of the keyboard.

If you stop a program with Ctrl-C, whatever it has written to its files is saved.

A program has access to your files and can delete them for good, so read other people's programs before you run them.

## Debugging

With `--debug` the program pauses before its first line:

```sh
npx rapira hello.rap --debug
```

| Command | Effect |
| ------- | ------ |
| `ШАГ` or Enter | run the next line |
| `ПУСК` | carry on to the next `СТОП` |
| `ИМЕНА` | show the names and their values |
| `ВЫХОД` | abandon the program |

You can also enter any statement, such as `? Х;` or `5 -> Х;`. See the [reference](../../SPEC.md#debugger-6) for details.

## Errors

An error is printed with the file, line, column and the place itself:

```text
bad.rap:2:5: Деление на 0
  ? 1 / 0;
      ^
```

If a program has several syntax errors, all of them are printed at once and the program doesn't start.

On the command line these messages are in Russian unless you ask for English:

```sh
npx rapira bad.rap --lang en
```

Now the first line ends with "Division by 0". The option also works in the interactive session and the debugger.

The command exits with code 1 after an error and 0 after a successful run, which is useful in scripts.

## All options

| Option | Purpose |
| ------ | ------- |
| `-` in place of a file | read the program from standard input |
| `--svg FILE` | save the drawing as SVG |
| `--debug` | pause before the first line |
| `--lang ru`, `--lang en` | language of messages, Russian by default |
| `-v`, `--version` | show the version |
| `-h`, `--help` | show short help |
