// The agent's function tools. Each one is a thin RPC to the scorekeeper's
// browser tab, which resolves names in code and runs the existing MOTH server
// action under the scorekeeper's own session (see lib/voice/commands.ts in
// the app). The tool names must match VOICE_TOOLS in lib/voice/protocol.ts.

import { llm } from '@livekit/agents';
import { z } from 'zod';

export const RPC_PREFIX = 'moth.';

/** Calls one tool on the scorekeeper tab and returns its JSON result string. */
export type ToolCaller = (tool: string, args: Record<string, unknown>) => Promise<string>;

const noArgs = z.object({});

export function createTools(call: ToolCaller) {
  return [
    llm.tool({
      name: 'get_game_state',
      description:
        'Read the current score, period, clock, rosters with jersey numbers, and the last few events. Read-only. Use it to answer questions or when you are unsure who is playing.',
      parameters: noArgs,
      execute: async () => call('get_game_state', {}),
    }),
    llm.tool({
      name: 'record_goal',
      description:
        'Record a goal. Pass players exactly as spoken: a jersey number ("12"), a name ("Garvin"), or both. The app resolves them against the game roster and stamps the period and clock.',
      parameters: z.object({
        team: z
          .string()
          .nullable()
          .describe('Scoring team as spoken, usually a color like "Blue". Null if not said.'),
        scorer: z.string().describe('The goal scorer as spoken, for example "12" or "Morand".'),
        assists: z
          .array(z.string())
          .max(2)
          .nullable()
          .describe('Up to two assisting players as spoken, first assist first. Null or empty if unassisted.'),
      }),
      execute: async (args) => call('record_goal', args),
    }),
    llm.tool({
      name: 'record_penalty',
      description:
        'Record a penalty and its penalty shot. In this league every penalty gives the other team a penalty shot, taken by the player who drew the penalty. Pass every detail heard so far, including details from earlier turns about the same penalty.',
      parameters: z.object({
        team: z
          .string()
          .nullable()
          .describe('Team that committed the penalty, as spoken. Null if not said.'),
        offender: z.string().describe('Player who committed the penalty, as spoken.'),
        penalty: z.string().describe('The infraction as spoken, for example "tripping" or "high stick".'),
        shot_taker: z
          .string()
          .nullable()
          .describe('Player on the other team who took the penalty shot. Null if not said yet.'),
        shot_result: z
          .enum(['goal', 'saved'])
          .nullable()
          .describe('Whether the penalty shot scored ("goal") or was stopped ("saved"). Null if not said yet.'),
      }),
      execute: async (args) => call('record_penalty', args),
    }),
    llm.tool({
      name: 'start_period',
      description: 'Puck drop: start the game clock for the current period.',
      parameters: noArgs,
      execute: async () => call('start_period', {}),
    }),
    llm.tool({
      name: 'advance_period',
      description:
        'End the current period and move to the next one (first, second, third, overtime). The new period starts with the clock stopped.',
      parameters: noArgs,
      execute: async () => call('advance_period', {}),
    }),
    llm.tool({
      name: 'pause_clock',
      description: 'Stop the game clock (whistle).',
      parameters: noArgs,
      execute: async () => call('pause_clock', {}),
    }),
    llm.tool({
      name: 'resume_clock',
      description: 'Restart the stopped game clock.',
      parameters: noArgs,
      execute: async () => call('resume_clock', {}),
    }),
    llm.tool({
      name: 'undo_last_event',
      description:
        'Delete the most recent goal or penalty, for "undo", "scratch that", or "delete that". Adjusts the score.',
      parameters: noArgs,
      execute: async () => call('undo_last_event', {}),
    }),
  ];
}
