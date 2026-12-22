// What the content loader has to tell Farrel.
//
// Every message names a file inside my-site/ (and a line when known) and says,
// in one or two plain sentences, what is wrong and how to fix it.

export type MessageLevel = 'error' | 'warning' | 'todo' | 'note';

export interface Message {
  /**
   * error:   the site cannot be built until this is fixed.
   * warning: something was ignored or replaced by a default.
   * todo:    something still says TODO and is left off the site.
   * note:    worth knowing, nothing to fix.
   */
  level: MessageLevel;
  /** Path inside my-site/, e.g. "projects/igem-2025.md". */
  file: string;
  /** Line in that file, counting from 1, when known. */
  line?: number;
  /** For todo messages: the field (or kind of text) that still says TODO. */
  field?: string;
  text: string;
}

/** Collects messages for one file. */
export class MessageList {
  constructor(
    private readonly sink: Message[],
    readonly file: string,
  ) {}

  private add(level: MessageLevel, text: string, line?: number, field?: string): void {
    const message: Message = { level, file: this.file, text };
    if (line !== undefined) message.line = line;
    if (field !== undefined) message.field = field;
    this.sink.push(message);
  }

  error(text: string, line?: number): void {
    this.add('error', text, line);
  }
  warning(text: string, line?: number): void {
    this.add('warning', text, line);
  }
  todo(field: string, text: string, line?: number): void {
    this.add('todo', text, line, field);
  }
  note(text: string, line?: number): void {
    this.add('note', text, line);
  }
}
