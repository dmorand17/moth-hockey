// The agent's function tools. Each one is a thin RPC to the scorekeeper's
// browser tab, which resolves names in code and runs the existing MOTH server
// action under the scorekeeper's own session (see lib/voice/commands.ts in
// the app). The tool names must match VOICE_TOOLS in lib/voice/protocol.ts.
//
// After a write, we speak a one-word ack (or the clarify/error text) with
// session.say and return ToolResult({ replyRequired: false }) so the LLM
// does not generate a second reply. The scorekeeper screen shows the details.

import { llm, ToolResult, type ToolOptions } from '@livekit/agents';
import { z } from 'zod';

export const RPC_PREFIX = 'moth.';

/** Calls one tool on the scorekeeper tab and returns its JSON result string. */
export type ToolCaller = (tool: string, args: Record<string, unknown>) => Promise<string>;

// One spoken word per successful write. Clarifications and failures speak more.
export const WRITE_ACK: Record<string, string> = {
  record_goal: 'Logged.',
  record_penalty: 'Logged.',
  start_period: 'Started.',
  resume_clock: 'Started.',
  pause_clock: 'Stopped.',
  set_clock: 'Done.',
  advance_period: 'Done.',
  undo_last_event: 'Undone.',
  open_lineup: 'Opened.',
};

type ToolJson = { ok?: boolean; say?: string; ask?: string; error?: string };

export type SpeechSink = { say: (text: string) => unknown };

// Turn a tab RPC result into a spoken reply, skipping the LLM when we can.
export function replyFromTool(raw: string, ack: string | null, speech: SpeechSink | undefined): unknown {
  let parsed: ToolJson;
  try {
    parsed = JSON.parse(raw) as ToolJson;
  } catch {
    return raw;
  }
  if (parsed.ok && ack) {
    speech?.say(ack);
    return new ToolResult(raw, { replyRequired: false });
  }
  const more = typeof parsed.ask === 'string' ? parsed.ask : typeof parsed.error === 'string' ? parsed.error : null;
  if (more) {
    speech?.say(more);
    return new ToolResult(raw, { replyRequired: false });
  }
  return raw;
}

const exec =
  (call: ToolCaller, tool: string, ack: string | null) =>
  async (args: Record<string, unknown>, opts?: ToolOptions) =>
    replyFromTool(await call(tool, args), ack, opts?.ctx.session);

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
        scorer: z
          .string()
          .nullable()
          .describe('The goal scorer as spoken, for example "12" or "Morand". Null if not said yet.'),
        assists: z
          .array(z.string())
          .max(2)
          .nullable()
          .describe('Up to two assisting players as spoken, first assist first. Null or empty if unassisted.'),
      }),
      execute: exec(call, 'record_goal', WRITE_ACK.record_goal),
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
      execute: exec(call, 'record_penalty', WRITE_ACK.record_penalty),
    }),
    llm.tool({
      name: 'start_period',
      description: 'Puck drop: start the game clock for the current period.',
      parameters: noArgs,
      execute: exec(call, 'start_period', WRITE_ACK.start_period),
    }),
    llm.tool({
      name: 'advance_period',
      description:
        'End the current period and move to the next one (first, second, third, overtime). The new period starts with the clock stopped.',
      parameters: noArgs,
      execute: exec(call, 'advance_period', WRITE_ACK.advance_period),
    }),
    llm.tool({
      name: 'pause_clock',
      description: 'Stop the game clock (whistle).',
      parameters: noArgs,
      execute: exec(call, 'pause_clock', WRITE_ACK.pause_clock),
    }),
    llm.tool({
      name: 'resume_clock',
      description: 'Restart the stopped game clock.',
      parameters: noArgs,
      execute: exec(call, 'resume_clock', WRITE_ACK.resume_clock),
    }),
    llm.tool({
      name: 'set_clock',
      description:
        'Set the game clock to a time, for "set the clock to", "update the time to", or "the clock should be". Does not start or stop it.',
      parameters: z.object({
        clock: z.string().describe('Time remaining as M:SS, for example "10:02" for "ten oh two" or "ten minutes two seconds".'),
      }),
      execute: exec(call, 'set_clock', WRITE_ACK.set_clock),
    }),
    llm.tool({
      name: 'undo_last_event',
      description:
        'Delete the most recent goal or penalty, for "undo", "scratch that", or "delete that". Adjusts the score.',
      parameters: noArgs,
      execute: exec(call, 'undo_last_event', WRITE_ACK.undo_last_event),
    }),
    llm.tool({
      name: 'open_lineup',
      description:
        'Open the lineup editor on the scorekeeper screen so they can check players in or out, add a sub, or create a new sub. Does not change any data itself. Use for "set lineup", "open lineup", or "lineup".',
      parameters: noArgs,
      execute: exec(call, 'open_lineup', WRITE_ACK.open_lineup),
    }),
  ];
}
