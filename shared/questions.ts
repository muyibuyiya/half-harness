import type { ToolDefinition } from './types';

export interface Question {
  prompt: string;
  options: string[];
  multiple: boolean;
  recommended?: number;
}
export interface QuestionSet {
  id: string;
  questions: Question[];
  createdAt: number;
}
export interface AnswerInput {
  cid: string;
  run: string;
  id: string;
  answers: { choices: number[]; text: string }[];
  note?: string;
  remote?: boolean;
}

export const askUserTool: ToolDefinition = {
  name: 'ask_user', risk: 'read', source: 'collab',
  description: 'Ask the user about material decisions you cannot infer. Bundle related questions. Set wait=false only to continue independent work. Answers arrive as user messages. Never assume a choice, request secrets or use this as permission to execute tools.',
  inputSchema: {
    type: 'object', required: ['questions'], properties: {
      wait: { type: 'boolean', description: 'Wait for the answer before proceeding (default true).' },
      questions: { type: 'array', minItems: 1, maxItems: 5, items: {
        type: 'object', required: ['prompt'], properties: {
          prompt: { type: 'string', maxLength: 400 },
          options: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 120 } },
          multiple: { type: 'boolean' },
          recommended: { type: 'integer', description: 'Zero-based option index. No automatic selection.' }
        }
      } }
    }
  }
};
