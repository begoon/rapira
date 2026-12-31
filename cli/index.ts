#!/usr/bin/env node
/**
 * Rapira CLI.
 *
 *   rapira FILE.rap [options]           run a program; `-` reads it from stdin
 *   rapira [options]                    start REPL
 *
 * The REPL is line-buffered: statements accumulate until you submit an
 * empty line, then the buffer is executed as one program. Use Ctrl-D
 * (EOF) to quit.
 *
 * The shebang says `node` (not `bun`) because npm/npx invokes binaries via
 * the node shim on Windows. We rely on Atomics.wait for sync sleep so the
 * code stays portable across Node and Bun.
 */

import { readSync as fsReadSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { isatty } from "node:tty";
import { Worker, isMainThread, workerData } from "node:worker_threads";

import { unsetNames } from "../src/check.ts";
import { debugCommand, describeCalls, literal, type DebugAction, type DebugSession } from "../src/debug.ts";
import { LexError, ParseError, RapiraError, errorText } from "../src/errors.ts";
import { BufferingSink, type GraphicsSink } from "../src/graphics.ts";
import { Interpreter, type Host } from "../src/interpreter.ts";
import { msg, type Lang } from "../src/messages.ts";
import { tokenize } from "../src/lexer.ts";
import type { Program } from "../src/ast.ts";
import { parse, parseSource } from "../src/parser.ts";
import { version } from "../package.json";
import { NodeFileSystem } from "./fs.ts";
import { STRINGS } from "./strings.ts";
import { eventsToSvg } from "./svg.ts";

// ---- Stopping early ----
// The program runs in a worker thread, which never gets back to its event loop,
// so the main thread receives Ctrl-C and leaves a note here for it to find.

const INTERRUPTED = 0; // set by the main thread
const READING = 1;     // set by the worker while it waits for input
const control: Int32Array<SharedArrayBuffer> =
    isMainThread ? new Int32Array(new SharedArrayBuffer(8)) : workerData;

/** Thrown to abandon the program, saving its files on the way out. */
class Stopped {
    constructor(readonly exitCode: number) {}
}

// ---- Synchronous output ----
// In a worker thread process.stdout is relayed by the main thread, so a prompt
// would not appear until after the blocking read it belongs to.

function writeFd(fd: number, s: string): void {
    const bytes = Buffer.from(s, "utf8");
    let done = 0;
    while (done < bytes.length) {
        try {
            done += writeSync(fd, bytes, done);
        } catch (e) {
            const code = (e as NodeJS.ErrnoException).code;
            if (code === "EPIPE") throw new Stopped(1); // reader has gone, e.g. `| head`
            if (code !== "EAGAIN") throw e;
            sleepSync(1);
        }
    }
}

const writeOut = (s: string): void => writeFd(1, s);
const writeErr = (s: string): void => writeFd(2, s);

/** Portable synchronous sleep: works in Node and Bun without a child process. */
function sleepSync(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

interface Args {
    /** `-` for a program on stdin; null for the REPL. */
    file: string | null;
    svgOut: string | null;
    debug: boolean;
}

/** `--name=value` as two arguments. */
const argv = process.argv.slice(2).flatMap((a) => {
    const [, name, value] = /^(--[a-z]+)=(.*)$/s.exec(a) ?? [];
    return name ? [name, value!] : [a];
});

/** Read by both threads, so found apart from the parsing, which also reports mistakes. */
const lang: Lang = argv[argv.lastIndexOf("--lang") + 1] === "en" && argv.includes("--lang") ? "en" : "ru";
const t = STRINGS[lang];

function parseArgs(): Args {
    const out: Args = { file: null, svgOut: null, debug: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]!;
        if (a === "-h" || a === "--help") {
            printHelp();
            process.exit(0);
        }
        if (a === "-v" || a === "--version") {
            writeOut(`${version}\n`);
            process.exit(0);
        }
        if (a === "--lang") {
            const next = argv[++i];
            if (next !== "ru" && next !== "en") die("--lang must be ru or en");
            continue;
        }
        if (a === "--svg") {
            const next = argv[++i];
            if (!next) die("--svg requires a path");
            out.svgOut = next;
            continue;
        }
        if (a === "--debug") {
            out.debug = true;
            continue;
        }
        if (a.startsWith("-") && a !== "-") die(`Unknown option: ${a}`);
        if (out.file !== null) die(`Unexpected extra argument: ${a}`);
        out.file = a;
    }
    if (out.file === "-" && out.debug && !isatty(0)) die("--debug needs the terminal, so it can't read the program from stdin");
    return out;
}

function printHelp(): void {
    writeOut(`Rapira — interpreter for vanilla Agat Rapira (Рапира).

Usage:
  rapira FILE.rap [options]           Run a program
  rapira - [options]                  Run a program read from standard input
  rapira [options]                    Start REPL (Ctrl-D to quit)

Options:
  --svg PATH                          Write captured graphics to SVG
  --debug                             Pause before the first line; ШАГ steps, ПУСК runs on.
                                      Without it, СТОП pauses when input is a terminal
  --lang ru|en                        Language of messages, Russian by default
  -v, --version                       Show the version
  -h, --help                          Show this help
`);
}

function die(msg: string): never {
    writeErr(`rapira: ${msg}\n`);
    process.exit(2);
}

// ---- Real-stdin/stdout Host ----

class ConsoleHost implements Host {
    gfx: GraphicsSink;
    fs: NodeFileSystem = new NodeFileSystem();
    private inputBuffer: string[] = [];
    /** Absent when input is piped: СТОП would then read the program's data as commands. */
    debug?: (session: DebugSession) => DebugAction;
    /** Program text, for showing the line of a pause; the REPL replaces it as it grows. */
    source = "";

    constructor(gfx: GraphicsSink, debug: boolean, private readonly sourceName: string) {
        this.gfx = gfx;
        if (debug || isatty(0)) this.debug = (session) => this.askDebugger(session);
    }

    private debuggerExplained = false;

    /** Prompts go to stderr, so redirected program output stays clean. */
    private askDebugger(session: DebugSession): DebugAction {
        const { line } = session.pos;
        if (!this.debuggerExplained) {
            this.debuggerExplained = true;
            writeErr(`${t.debugHelp}\n`);
        }
        const calls = describeCalls(session.calls, t.moreCalls);
        writeErr(`${this.sourceName}:${line}${calls ? t.inRoutine(calls) : ""}\n  ${this.source.split("\n")[line - 1] ?? ""}\n`);

        while (true) {
            writeErr(t.debugPrompt);
            const text = this.waitForLine();
            if (text === null) {
                writeErr("\n");
                return "run";
            }
            if (text.trim() === "") return "step";
            if (/^\s*имена[\s;]*$/i.test(text)) {
                for (const { name, value, local } of session.names()) {
                    writeErr(`  ${name} = ${literal(value)}${local ? "" : `  ${t.globalName}`}\n`);
                }
                continue;
            }
            // Number the command after the program, to tell whose line an error is on.
            const programLines = this.source.split("\n").length;
            try {
                const action = debugCommand(session, text, programLines + 1);
                if (action) return action;
            } catch (e) {
                if (!(e instanceof RapiraError)) throw e;
                const inCommand = e.pos !== undefined && e.pos.line > programLines;
                if (inCommand) writeErr(`${e.text[lang]}\n  ${text}\n  ${caretIndent(text, e.pos!.col)}^\n`);
                else reportError(e, this.source, this.sourceName);
            }
        }
    }

    write(s: string): void {
        writeOut(s);
    }
    writeln(): void {
        writeOut("\n");
    }

    feedLines(lines: string[]): void {
        this.inputBuffer.push(...lines);
    }

    readLine(): string | null {
        if (this.inputBuffer.length > 0) return this.inputBuffer.shift()!;
        return this.waitForLine();
    }

    pause(ms: number): void {
        if (ms <= 0) return;
        this.saveFiles();
        Atomics.wait(control, INTERRUPTED, 0, ms); // a sleep that Ctrl-C ends
        this.checkpoints = 0; // look right after it
    }

    private checkpoints = 0;

    /** Looks only every 16th time, as an atomic read per statement slows loops noticeably. */
    checkpoint(): void {
        if ((this.checkpoints++ & 15) === 0) this.stopIfInterrupted();
    }

    private stopIfInterrupted(): void {
        if (Atomics.load(control, INTERRUPTED)) throw new Stopped(130);
    }

    /** A thread blocked in a read can't be asked to save anything, so save first. */
    waitForLine(): string | null {
        this.saveFiles();
        Atomics.store(control, READING, 1);
        this.stopIfInterrupted();
        try {
            return readLineSync();
        } finally {
            Atomics.store(control, READING, 0);
        }
    }

    private saveFiles(): void {
        try {
            this.fs.saveAll();
        } catch {
            // Still unsaved, so closing the file tries again and reports it.
        }
    }
}

/**
 * Blocking line read from fd 0, portable across Node and Bun. Returns:
 *   - the line text (without the trailing newline) on a successful read
 *   - "" when the user pressed Enter on an empty line
 *   - null when stdin is at EOF (Ctrl-D / closed pipe)
 *
 * The REPL distinguishes the second case ("submit buffer") from the third
 * ("quit"); for ВВОД the third means end of input.
 */
function readLineSync(): string | null {
    const chunks: number[] = [];
    const buf = new Uint8Array(1);
    let gotAny = false;
    while (true) {
        let n = 0;
        try {
            n = fsReadSync(0, buf, 0, 1, null);
        } catch {
            n = 0;
        }
        if (n === 0) return gotAny ? Buffer.from(chunks).toString("utf8") : null;
        gotAny = true;
        const b = buf[0]!;
        if (b === 0x0a) break; // \n
        if (b === 0x0d) continue; // \r — skip
        chunks.push(b);
    }
    return Buffer.from(chunks).toString("utf8");
}

// ---- Pretty error reporting ----

/** Blank out the text before a column, keeping tabs so a caret lines up under it. */
function caretIndent(line: string, col: number): string {
    return line.slice(0, col - 1).replace(/[^\t]/g, " ");
}

function reportError(e: unknown, source: string, sourceName: string): void {
    if (e instanceof RapiraError) {
        const where = e.pos ? `:${e.pos.line}:${e.pos.col}` : "";
        writeErr(`${sourceName}${where}: ${e.text[lang]}\n`);
        if (e.pos) {
            const line = source.split("\n")[e.pos.line - 1] ?? "";
            writeErr(`  ${line}\n`);
            writeErr(`  ${caretIndent(line, e.pos.col)}^\n`);
        }
    } else {
        writeErr(`${sourceName}: ${errorText(e)[lang]}\n`);
    }
}

const MAX_SYNTAX_ERRORS = 20;

/** Parse a program, or report everything wrong with it and return null. `source` is what
 *  positions refer to, when it has more before the program than the program's own lines. */
function parseOrReport(program: string, firstLine: number, source: string, sourceName: string): Program | null {
    const { program: parsed, errors } = parseSource(program, firstLine);
    if (errors.length === 0) return parsed;
    for (const e of errors.slice(0, MAX_SYNTAX_ERRORS)) reportError(e, source, sourceName);
    if (errors.length > MAX_SYNTAX_ERRORS) writeErr(`${t.moreErrors(errors.length - MAX_SYNTAX_ERRORS)}\n`);
    return null;
}

/** Save files the program left open. Returns false (after reporting) on failure. */
function flushFiles(host: ConsoleHost, source: string, sourceName: string): boolean {
    try {
        host.fs.closeAll();
        return true;
    } catch (e) {
        reportError(e, source, sourceName);
        return false;
    }
}

// ---- Run a file ----

/** Read all of stdin. Nothing is lost if Ctrl-C ends this, so it counts as a wait for input. */
function readStdin(): string {
    Atomics.store(control, READING, 1);
    const lines: string[] = [];
    for (let line = readLineSync(); line !== null; line = readLineSync()) lines.push(line);
    Atomics.store(control, READING, 0);
    return lines.join("\n");
}

function runFile(file: string, args: Args): void {
    const path = file === "-" ? "<stdin>" : file;
    let source: string;
    try {
        source = file === "-" ? readStdin() : readFileSync(file, "utf8");
    } catch (e) {
        die(`cannot read ${path}: ${(e as NodeJS.ErrnoException).code ?? e}`);
    }
    const gfx = args.svgOut ? new BufferingSink() : undefined;
    const host = new ConsoleHost(gfx ?? noopSink(), args.debug, path);
    const interp = new Interpreter(host);
    host.source = source;
    if (args.debug) interp.pauseAtStart();
    let ok = true;
    let stopped: Stopped | undefined;
    try {
        const program = parseOrReport(source, 1, source, path);
        if (!program) process.exit(1);
        for (const { text, pos } of unsetNames(program, (name) => interp.isBuiltIn(name))) {
            writeErr(`${path}:${pos.line}:${pos.col}: ${msg.warning[lang]}: ${text[lang]}\n`);
        }
        interp.run(program);
    } catch (e) {
        if (e instanceof Stopped) stopped = e;
        else reportError(e, source, path);
        ok = false;
    }
    // Flush before exiting: process.exit() would skip a `finally` block.
    if (!flushFiles(host, source, path)) ok = false;
    if (stopped) throw stopped;
    if (!ok) process.exit(1);
    if (gfx && args.svgOut) {
        writeFileSync(args.svgOut, eventsToSvg(gfx.events));
        writeErr(`rapira: wrote ${gfx.events.length} graphics events to ${args.svgOut}\n`);
    }
}

function noopSink(): GraphicsSink {
    return {
        emit() {
            /* discard */
        },
    };
}

// ---- REPL ----

function runRepl(args: Args): void {
    const gfx = args.svgOut ? new BufferingSink() : undefined;
    const host = new ConsoleHost(gfx ?? noopSink(), args.debug, "<repl>");
    const interp = new Interpreter(host);

    writeOut(`${t.replBanner}\n`);

    const buffer: string[] = [];
    // Everything run so far. Each input is parsed at its line within the session,
    // so an error inside an earlier procedure still shows that procedure's line.
    let session = "";
    const prompt = (): void => {
        writeOut(buffer.length === 0 ? "РАПИРА> " : "....> ");
    };
    prompt();

    const runBuffer = (): void => {
        const src = buffer.join("\n") + "\n";
        buffer.length = 0;
        const linesBefore = session.split("\n").length - 1;
        session += src;
        host.source = session;
        try {
            const program = parseOrReport(src, linesBefore + 1, session, "<repl>");
            if (program) interp.run(program);
        } catch (e) {
            if (e instanceof Stopped) {
                flushFiles(host, session, "<repl>");
                throw e;
            }
            reportError(e, session, "<repl>");
        }
    };

    while (true) {
        const line = host.waitForLine();

        // True EOF (Ctrl-D / closed pipe): flush any pending buffer, then quit.
        if (line === null) {
            if (buffer.length > 0) runBuffer();
            writeOut("\n");
            break;
        }

        // Empty line with nothing buffered: just re-prompt.
        if (line === "" && buffer.length === 0) {
            prompt();
            continue;
        }

        // Empty line with content buffered: force-execute (even if syntactically
        // incomplete — the parse error will be surfaced by runBuffer).
        if (line === "") {
            runBuffer();
            prompt();
            continue;
        }

        buffer.push(line);

        // Auto-execute when the buffer parses cleanly. If it fails because the
        // parser ran out of tokens looking for more, keep buffering. Anything
        // else is a real error — surface it now and clear.
        const verdict = classifyInput(buffer.join("\n"));
        if (verdict !== "incomplete") runBuffer();
        prompt();
    }

    const saved = flushFiles(host, "", "<repl>");

    if (gfx && args.svgOut) {
        writeFileSync(args.svgOut, eventsToSvg(gfx.events));
        writeErr(`\nrapira: wrote ${gfx.events.length} graphics events to ${args.svgOut}\n`);
    }
    if (!saved) process.exit(1);
}

/**
 * Decide whether the in-progress REPL input is a complete program,
 * incomplete (parser/lexer ran out of input looking for more), or
 * syntactically broken in a way we should surface immediately.
 */
function classifyInput(src: string): "complete" | "incomplete" | "error" {
    try {
        parse(tokenize(src));
        return "complete";
    } catch (e) {
        const incomplete = (e instanceof LexError || e instanceof ParseError) && e.incomplete;
        return incomplete ? "incomplete" : "error";
    }
}

// ---- Main ----

/**
 * Rapira calls nest on the JavaScript stack, and Node's default of about 1 MB
 * allows only some 400 levels of Rapira recursion. A worker can have a bigger
 * stack without --stack-size, which crashes when it exceeds the OS limit.
 */
const STACK_SIZE_MB = 64;

function main(): void {
    try {
        const args = parseArgs();
        if (args.file) runFile(args.file, args);
        else runRepl(args);
    } catch (e) {
        if (!(e instanceof Stopped)) throw e;
        process.exit(e.exitCode);
    }
}

/** How long a program may take to notice that it was interrupted. */
const STOP_DEADLINE_MS = 2000;

/** Have Ctrl-C and the like let the program save its files before we die of the signal. */
function handleSignals(worker: Worker): void {
    let received: NodeJS.Signals | undefined;
    const dieOf = (signal: NodeJS.Signals): void => {
        process.removeAllListeners(signal);
        process.kill(process.pid, signal);
    };
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
        process.on(signal, () => {
            // One Ctrl-C can arrive twice: from the terminal and passed on by npx.
            if (received) return;
            received = signal;
            if (Atomics.load(control, READING)) return dieOf(signal);
            Atomics.store(control, INTERRUPTED, 1);
            Atomics.notify(control, INTERRUPTED);
            setTimeout(() => {
                writeErr(`rapira: ${t.notStopped}\n`);
                dieOf(signal);
            }, STOP_DEADLINE_MS);
        });
    }
    worker.on("exit", (code) => {
        if (received) dieOf(received);
        else process.exit(code);
    });
}

if (isMainThread) {
    const worker = new Worker(new URL(import.meta.url), {
        argv: process.argv.slice(2),
        workerData: control,
        resourceLimits: { stackSizeMb: STACK_SIZE_MB },
    });
    worker.on("error", (e) => {
        writeErr(`rapira: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exit(1);
    });
    handleSignals(worker);
} else {
    main();
}
