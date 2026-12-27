import { randomUUID } from 'node:crypto';
import type { AnswerInput, Question, QuestionSet } from '../../shared/questions';

function field(raw: unknown, limit: number) {
  if (typeof raw !== 'string' || raw.length > limit) throw Error('Invalid question or answer length');
  return raw.trim();
}

function normalize(raw: unknown): Question[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 5) throw Error('Expected 1–5 questions');
  return raw.map(q => {
    const prompt = field(q?.prompt, 400);
    const list = q.options === undefined ? [] : q.options;
    if (!prompt || !Array.isArray(list) || list.length > 6 ||
        (q.multiple !== undefined && typeof q.multiple !== 'boolean')) throw Error('Invalid question');
    const options = list.map(o => field(o, 120));
    const recommended = q.recommended;
    if (options.includes('') || new Set(options).size !== options.length ||
        (recommended !== undefined && (!Number.isInteger(recommended) || !options[recommended])))
      throw Error('Invalid question options');
    return { prompt, options, multiple: !!q.multiple, recommended };
  });
}

interface Listener {
  pane: string;
  deliver: (text: string | null, remote: boolean) => void;
}
interface Entry extends QuestionSet {
  cid: string;
  signature: string;
  listeners: Map<string, Listener>;
}

// A decision only exists for the lifetime of its requesting runs. Never reuse an old answer.
export class QuestionBroker {
  private entries = new Map<string, Entry>();

  ask(cid: string, run: string, raw: unknown, listener: Listener) {
    const questions = normalize(raw);
    const signature = JSON.stringify(questions);
    const entries = [...this.entries.values()].filter(e => e.cid === cid);
    const entry: Entry = entries.find(e => e.signature === signature) ?? {
      cid, signature, id: randomUUID(), questions, createdAt: Date.now(), listeners: new Map()
    };
    if (!entry.listeners.has(run)) {
      if (entries.filter(e => e.listeners.has(run)).length >= 3) throw Error('Resolve pending questions first');
      entry.listeners.set(run, listener);
      this.entries.set(entry.id, entry);
    }
    return { id: entry.id, questions, createdAt: entry.createdAt };
  }

  cancel(run: string) {
    for (const e of this.entries.values()) {
      const listener = e.listeners.get(run);
      if (!listener) continue;
      e.listeners.delete(run);
      if (!e.listeners.size) this.entries.delete(e.id);
      listener.deliver(null, false);
    }
  }

  answer(pane: string, input: AnswerInput) {
    const e = this.entries.get(input.id);
    if (!e || e.cid !== input.cid || e.listeners.get(input.run)?.pane !== pane ||
        !Array.isArray(input.answers) || input.answers.length !== e.questions.length) return false;
    let text: string;
    try {
      const lines = e.questions.map((q,i) => {
        const { choices, text } = input.answers[i];
        if (!Array.isArray(choices) || choices.length > (q.multiple ? q.options.length : 1) ||
            new Set(choices).size !== choices.length ||
            choices.some(k => !Number.isInteger(k) || !q.options[k])) throw Error('Invalid selection');
        const answer = [...choices.map(k => q.options[k]), field(text, 1000)].filter(Boolean).join(' · ');
        if (!answer) throw Error('Missing answer');
        return q.prompt + '\n→ ' + answer;
      });
      text = [...lines, field(input.note ?? '', 500)].filter(Boolean).join('\n\n');
    } catch { return false; }
    this.entries.delete(e.id);
    for (const l of e.listeners.values()) l.deliver(text, input.remote === true);
    return true;
  }
}
