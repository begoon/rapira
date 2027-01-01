# РОБИК: plan

**Goal:** a child opens the playground, picks an example, and watches an ant carry out commands in Russian.

## Sources
- Language: [Zvenigorodsky's description, 1983](https://ershov.iis.nsk.su/ru/node/772572). I read all 36 scanned sheets; they have the full base syntax and one complete program. [A second copy](https://ershov.iis.nsk.su/ru/node/772570), with a 1985 cover, has the same content and lacks the same sheet.
- Lessons: "Основы программирования", Zvenigorodsky and Yunerman, 1984, for the Agat. It is filed inside [another document](https://ershov.iis.nsk.su/ru/node/772568), scans 27–50. It gives the rules of МУРАВЕЙ, МАШИНИСТ and ДЕЖУРИК, with pictures, programs, exercises and a sample dialogue.
- Executors: the programmer's manual we already use (МУРАВЕЙ, МАШИНИСТ, АРИФ, and §5.10.7–5.10.8).

## What the language is
- Wordy commands with short forms: `ЗНАЧЕНИЕ 287 ПРИСВОИТЬ ИМЕНИ Число;` or `287 ПРИСВОИТЬ Число;`
- `ВЫДАТЬ: …`, `ПРИНЯТЬ: …`, `ЕСЛИ … ТО … ИНАЧЕ …`, `ПОКА … ПОВТОРЯТЬ …`, `ВЫПОЛНИТЬ 5 РАЗ …`
- `ЗАПОМНИТЬ ПРОЦЕДУРУ … ЗАКОНЧИТЬ;` is the only block: a loop or `ЕСЛИ` holds a single command.
- No formulas such as `А + 1`: arithmetic is done by the executor АРИФ.
- `ВКЛЮЧИТЬ МУРАВЕЙ: МАША;` adds an executor and its commands; `МАША: ВВЕРХ;` addresses one of several.

## Steps, each released separately
1. **Base language.** `РОБИК;` on the first line selects it, `РАПИРА;` switches back. A new parser, `src/robik.ts`, builds the same syntax tree, so the interpreter, debugger, `СЛЕД` and share links are reused.
2. **АРИФ and МУРАВЕЙ.** Executors are written in TypeScript, each with its command patterns, state and error conditions. The ant moves one cell at a time and pushes the letter, or the whole row of letters, in front of it; pushing against the edge is an error. The ant's field is drawn on the existing canvas, with a short pause after each move; `--svg` saves the last field.
3. **Playground.** Highlighting, 4–5 examples taken from the 1984 lessons, where the ant pushes letters into words (МИР, then МАШИНА with procedures, then ВЕЛОСИПЕД as an exercise), and a short РОБИК page in Russian and English.
4. **ОБХОДЧИК**, the track inspector from the 1983 text, whose complete program becomes a test. МАШИНИСТ after that, if wanted: the lessons have its full rules and three programs. ДЕЖУРИК, with five commands and no field, would be a small extra.
5. **Not now:** executors written in Rapira. They need modules, which are a project of their own.

## Differences from the originals
- `ГЕН` let you place letters with the keyboard. The playground can't wait for keys, so the field would come from the input box as lines of text, with `$` for the ant.
- `ЧТ` and `ЗП` (load and save a field) work only on the command line.

## Risks
- The sheet with ОБХОДЧИК's exact commands is missing from both copies. The text and the example show all three: `ВПЕРЕД 24 М;`, `НАЗАД 24 М;`, `ОТМЕТИТЬ СТЫК;`. Only their short forms are unknown.
- In the lesson's МАШИНА program the letters end where the picture shows them, but the ant ends one cell further right. Tests should check the letters.
- Commands come from executors, so the parser must know which are switched on. I'd read `ВКЛЮЧИТЬ` while parsing.

## Questions for you
- Stop after step 3 and show it to a few children before going on? I recommend it.
- Is `РОБИК;` on the first line enough, or do you also want a language switch in the playground?
