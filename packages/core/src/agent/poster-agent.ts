import type Anthropic from '@anthropic-ai/sdk';
import { AgentError } from '../config/errors';
import type { Logger } from '../config/logger';
import type { AniListClient, JikanClient } from '../images';
import { SYSTEM_PROMPT, buildUserPrompt, type StoryContext } from './prompts';
import type { PosterSpec } from './schemas';
import { AgentSession, createAgentTools, type InspectedImage } from './tools';

export interface PosterAgentResult {
  spec: PosterSpec;
  candidates: InspectedImage[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  transcript: TranscriptEntry[];
}

export interface TranscriptEntry {
  type: 'tool_use' | 'server_tool_use' | 'text';
  name?: string;
  text?: string;
  input?: unknown;
}

export interface PosterAgentConfig {
  client: Anthropic;
  model: string;
  anilist: AniListClient;
  jikan: JikanClient;
  log: Logger;
  maxIterations?: number;
}

/**
 * Researches one news story and returns a validated poster spec.
 * Claude drives the loop (web search, artwork lookup, image inspection) and ends by calling submit_poster.
 */
export class PosterAgent {
  constructor(private readonly config: PosterAgentConfig) {}

  async run(story: StoryContext): Promise<PosterAgentResult> {
    const { client, model, log } = this.config;
    const started = Date.now();
    const session = new AgentSession();
    const tools = createAgentTools(session, {
      anilist: this.config.anilist,
      jikan: this.config.jikan,
    }).all;

    const runner = client.beta.messages.toolRunner({
      model,
      max_tokens: 16_000,
      system: SYSTEM_PROMPT,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      max_iterations: this.config.maxIterations ?? 20,
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 6 }, ...tools],
      messages: [{ role: 'user', content: buildUserPrompt(story) }],
    });

    const transcript: TranscriptEntry[] = [];
    let inputTokens = 0;
    let outputTokens = 0;

    for await (const message of runner) {
      inputTokens += message.usage.input_tokens;
      outputTokens += message.usage.output_tokens;

      for (const block of message.content) {
        if (block.type === 'tool_use') {
          transcript.push({ type: 'tool_use', name: block.name, input: block.input });
        } else if (block.type === 'server_tool_use') {
          transcript.push({ type: 'server_tool_use', name: block.name, input: block.input });
        } else if (block.type === 'text' && block.text.trim()) {
          transcript.push({ type: 'text', text: block.text });
        }
      }

      if (message.stop_reason === 'refusal') {
        throw new AgentError('The model declined to process this story (safety refusal).');
      }
      // The runner does not resume server-tool pauses on its own.
      if (message.stop_reason === 'pause_turn') {
        runner.pushMessages({ role: 'assistant', content: message.content });
      }
      if (session.submitted) break;
    }

    if (!session.submitted) {
      const lastText = [...transcript].reverse().find((e) => e.type === 'text')?.text;
      throw new AgentError(
        `Agent finished without submitting a poster${lastText ? `: ${lastText.slice(0, 300)}` : '.'}`,
      );
    }

    const durationMs = Date.now() - started;
    log.info({ model, inputTokens, outputTokens, durationMs }, 'poster agent finished');
    return {
      spec: session.submitted,
      candidates: [...session.inspected.values()],
      model,
      inputTokens,
      outputTokens,
      durationMs,
      transcript,
    };
  }
}
