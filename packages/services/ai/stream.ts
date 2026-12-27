/**
 * Word-by-word replies (T8.3): the assistant answers in JSON (`{"kind", "reply", …}`),
 * so while that JSON is still arriving we pull out the text of `reply` and pass it on,
 * but only for an answer or a question (a tool step's reply is not shown). Escapes are
 * decoded as they come; a half-received escape waits for the rest.
 */
export type AgentStreamEvent =
  /** A new model step started: forget the text shown so far. */
  { type: "reset" } | { type: "text"; text: string };

type Kind = "answer" | "question" | "tool";

export class ReplyExtractor {
  private buffer = "";
  private kind: Kind | null = null;
  /** Index in `buffer` where the reply's text starts, once found. */
  private start = -1;
  /** How far into the reply has been decoded. */
  private pos = 0;
  private done = false;
  /** Decoded text held back until we know the step is an answer or a question. */
  private held = "";

  constructor(private readonly emit: (text: string) => void) { }

  push(chunk: string): void {
    if (this.done) return;
    this.buffer += chunk;
    if (this.kind === null) {
      const m = /"kind"\s*:\s*"(answer|question|tool)"/.exec(this.buffer);
      if (m) this.kind = m[1] as Kind;
    }
    if (this.start < 0) {
      const m = /"reply"\s*:\s*"/.exec(this.buffer);
      if (!m) return;
      this.start = m.index + m[0].length;
      this.pos = this.start;
    }
    let out = "";
    while (this.pos < this.buffer.length) {
      const c = this.buffer[this.pos]!;
      if (c === '"') {
        this.done = true;
        break;
      }
      if (c !== "\\") {
        out += c;
        this.pos += 1;
        continue;
      }
      const next = this.buffer[this.pos + 1];
      if (next === undefined) break; // wait for the rest of the escape
      if (next === "u") {
        const hex = this.buffer.slice(this.pos + 2, this.pos + 6);
        if (hex.length < 4) break;
        out += /^[0-9a-f]{4}$/i.test(hex) ? String.fromCharCode(parseInt(hex, 16)) : "";
        this.pos += 6;
        continue;
      }
      const simple: Record<string, string> = {
        n: "\n",
        t: "\t",
        r: "",
        b: "",
        f: "",
        '"': '"',
        "\\": "\\",
        "/": "/",
      };
      out += simple[next] ?? "";
      this.pos += 2;
    }
    this.give(out);
  }

  private give(text: string): void {
    if (this.kind === "tool") return;
    if (this.kind === null) {
      this.held += text;
      return;
    }
    const all = this.held + text;
    this.held = "";
    if (all) this.emit(all);
  }
}