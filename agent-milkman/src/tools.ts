// The Milkman's function tools. Each one is a read-only call to the app's
// /api/milkman/tools/<name> route, authenticated with the signed pass from the
// dispatch metadata. The agent holds no database key or app secret. The tool
// names and fields must match TOOL_NAMES / ToolArgs in lib/milkman/tools.ts.

import { llm } from '@livekit/agents';
import { z } from 'zod';
import type { MilkmanMetadata } from './metadata.ts';
import { MILKMAN_RPC, type BrowserCall, type ConfirmGate } from './rpc.ts';

type Reply = { ok: boolean; summary?: string; ask?: string; error?: string };
export type Fetcher = typeof fetch;

/** Calls one tool and returns the text the LLM should relay. */
export async function callTool(
  meta: Pick<MilkmanMetadata, 'toolsUrl' | 'toolPass'>,
  tool: string,
  args: Record<string, unknown>,
  timeoutMs = 8000,
  fetcher: Fetcher = fetch,
): Promise<string> {
  try {
    const res = await fetcher(`${meta.toolsUrl}/${tool}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${meta.toolPass}` },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json().catch(() => ({}))) as Reply;
    if (body.ok && body.summary) return body.summary;
    if (body.ask) return `ASK: ${body.ask}`;
    return body.error ?? "I couldn't look that up right now.";
  } catch (e) {
    console.error(`[milkman] tool ${tool} failed`, e);
    return "I couldn't look that up right now.";
  }
}

const team = z.string().nullable().describe('Team as spoken, for example "Giants" or "Blue". Null for the signed-in user\'s own team.');
const player = z.string().nullable().describe('Player as spoken, first and/or last name. Null for the signed-in user.');
const season = z.string().nullable().describe('Season name as spoken, for example "Fall 2025". Null for the current season.');

export const TOOL_DEFS = {
  next_game: { description: 'When a team or player plays next. Null team and player means the signed-in user\'s own team.', parameters: z.object({ team, player }) },
  schedule: {
    description: 'Upcoming games for a team or player over a range.',
    parameters: z.object({
      team,
      player,
      range: z.string().nullable().describe('"today", "tomorrow", "this week", "next week", "this month", or null for the rest of the season.'),
    }),
  },
  standings: { description: 'Team standings for a season.', parameters: z.object({ season }) },
  stat_leaders: {
    description: 'Who leads the league in a stat.',
    parameters: z.object({
      stat: z.enum(['goals', 'assists', 'points', 'penalties']).describe('Penalty minutes also means "penalties".'),
      season,
      limit: z.number().int().min(1).max(10).nullable().describe('How many leaders. Default 3.'),
    }),
  },
  player_stats: { description: 'A player\'s goals, assists, points and penalties. Null player means the signed-in user.', parameters: z.object({ player, season }) },
  team_roster: { description: 'Who is on a team.', parameters: z.object({ team, season }) },
  last_result: { description: 'The most recent final score for a team or player\'s team.', parameters: z.object({ team, player }) },
  current_season: { description: 'The name of the current season.', parameters: z.object({}) },
} as const;

/** Tools that act through the person's open browser tab (see rpc.ts). */
export const BROWSER_TOOL_DEFS = {
  show_page: {
    description: 'Open a page in the person\'s browser tab. Use it when they ask to check, see, show, pull up, or open the standings, the schedule, stats, or the message board.',
    parameters: z.object({ page: z.enum(['standings', 'schedule', 'stats', 'board']) }),
  },
  mark_me_out: {
    description:
      'Start marking the signed-in person out of a game. Only call it after you know whether they mean the current game (their next game) or a future game. It does NOT change anything yet: it returns a read-back to confirm.',
    parameters: z.object({
      game: z.enum(['current', 'future']).describe('"current" is their next game. "future" is any later game.'),
      when: z.string().nullable().describe('For a future game, as spoken: "next week", "December 17", "Thursday", "the Giants game". Null if they did not say.'),
    }),
  },
  post_to_board: {
    description:
      'Start posting a message to the league message board as the signed-in person. Pass their words as dictated. It does NOT post yet: it returns the message to read back and confirm.',
    parameters: z.object({ message: z.string().describe('The message, exactly as the person dictated it, with only punctuation tidied.') }),
  },
  confirm_action: {
    description:
      'Run the mark-out or board post that was just read back. Call it ONLY right after the person clearly said yes to that read-back, and never in the same turn as mark_me_out or post_to_board.',
    parameters: z.object({}),
  },
  cancel_action: {
    description: 'Drop the pending mark-out or board post when the person says no, cancel, or never mind.',
    parameters: z.object({}),
  },
} as const;

const spoken = (r: Awaited<ReturnType<BrowserCall>>): string => (r.ok ? r.say : 'ask' in r ? `ASK: ${r.ask}` : r.error);

/** Runs one browser tool and returns the text the LLM should relay. Exported for tests. */
export async function runBrowserTool(
  name: keyof typeof BROWSER_TOOL_DEFS,
  args: Record<string, unknown>,
  browser: BrowserCall,
  gate: ConfirmGate,
): Promise<string> {
  switch (name) {
    case 'show_page': {
      return spoken(await browser(MILKMAN_RPC.navigate, { page: args.page }));
    }
    case 'mark_me_out': {
      gate.clear();
      const r = await browser(MILKMAN_RPC.markOutPrepare, { game: args.game, when: args.when ?? null });
      if (r.ok && r.pendingId) {
        gate.arm(r.pendingId);
        return `CONFIRM: ${r.say} Say that back in one short sentence, ask if they want you to go ahead, then stop and wait for their answer.`;
      }
      return spoken(r);
    }
    case 'post_to_board': {
      gate.clear();
      const r = await browser(MILKMAN_RPC.boardPrepare, { body: args.message });
      if (r.ok && r.pendingId) {
        gate.arm(r.pendingId);
        return `CONFIRM: The post says: "${r.say}". Read it back word for word, ask if they want it posted, then stop and wait for their answer.`;
      }
      return spoken(r);
    }
    case 'confirm_action': {
      const id = gate.takeConfirmed();
      if (!id) return 'NOT CONFIRMED: nothing was done. Ask the person to say yes to the read-back, or start over if they changed it.';
      return spoken(await browser(MILKMAN_RPC.confirm, { pendingId: id }));
    }
    case 'cancel_action': {
      gate.clear();
      return spoken(await browser(MILKMAN_RPC.cancel, {}));
    }
  }
}

export function createTools(
  call: (tool: string, args: Record<string, unknown>) => Promise<string>,
  browser?: { call: BrowserCall; gate: ConfirmGate },
) {
  const server = createServerTools(call);
  if (!browser) return server;
  const bridge = Object.fromEntries(
    Object.entries(BROWSER_TOOL_DEFS).map(([name, def]) => [
      name,
      llm.tool({
        description: def.description,
        parameters: def.parameters,
        execute: async (args: Record<string, unknown>) => {
          const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null && v !== undefined));
          return runBrowserTool(name as keyof typeof BROWSER_TOOL_DEFS, clean, browser.call, browser.gate);
        },
      }),
    ]),
  );
  return { ...server, ...bridge };
}

function createServerTools(call: (tool: string, args: Record<string, unknown>) => Promise<string>) {
  return Object.fromEntries(
    Object.entries(TOOL_DEFS).map(([name, def]) => [
      name,
      llm.tool({
        description: def.description,
        parameters: def.parameters,
        execute: async (args: Record<string, unknown>) => {
          // Drop nulls so the route sees only what was said.
          const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null && v !== undefined));
          return call(name, clean);
        },
      }),
    ]),
  );
}
