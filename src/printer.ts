/** Where output can go: the console, or an open file. It keeps apart what a program prints,
 *  the messages of ПРОКРУТКА and СЛЕД, and the line numbers of СЛЕД СТРОК. */
export class Printer {
  /** What the line being printed holds: nothing yet, a program's text, or line numbers. */
  private line: 'new' | 'text' | 'numbers' = 'new';

  constructor(private readonly put: (text: string) => void) {}

  write(text: string): void {
    if (text === '') return;
    this.endNumbers();
    this.put(text);
    this.line = text.endsWith('\n') ? 'new' : 'text';
  }

  /** A message on a line of its own. */
  message(text: string): void {
    this.endText();
    this.write(`${text}\n`);
  }

  /** The number of a line being executed, after any others on the same line. */
  lineNumber(n: number): void {
    this.endText();
    this.put(`${this.line === 'numbers' ? ' ' : ''}#${n}`);
    this.line = 'numbers';
  }

  endNumbers(): void {
    if (this.line === 'numbers') this.endLine();
  }

  /** The output continues on a new line, for a reason outside: Enter was typed, or a run ended. */
  startLine(): void {
    this.line = 'new';
  }

  private endText(): void {
    if (this.line === 'text') this.endLine();
  }

  private endLine(): void {
    this.put('\n');
    this.line = 'new';
  }
}
