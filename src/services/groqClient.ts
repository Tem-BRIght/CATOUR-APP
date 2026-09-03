// src/services/groqClient.ts
// ─────────────────────────────────────────────────────────────────────────
// Shared Groq chat client for all AI features in CATOUR.
// Routes through the `groqChat` Cloud Function which holds the API key
// server-side. Extracted from aiService.ts / proximityAIService.ts to
// eliminate duplication and enable centralized rate-limiting/retries later.
// ─────────────────────────────────────────────────────────────────────────

import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';

// ── Types ────────────────────────────────────────────────────────────────────

export interface GroqChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GroqChatRequest {
  messages: GroqChatMessage[];
  model?: string;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
}

export interface GroqChatResponse {
  reply: string;
}

// ── Callable client ──────────────────────────────────────────────────────────

/**
 * callGroqChat
 * Sends a chat completion request to the `groqChat` Cloud Function.
 * The real Groq API key is held server-side; the client never sees it.
 */
export const callGroqChat = httpsCallable<GroqChatRequest, GroqChatResponse>(
  functions,
  'groqChat',
);
