// The Milkman's function tools. Each one is a read-only call to the app's
// /api/milkman/tools/<name> route, authenticated with the signed pass from the
// dispatch metadata. The agent holds no database key or app secret. The tool
// names and fields must match TOOL_NAMES / ToolArgs in lib/milkman/tools.ts.

import { llm } from '@livekit/agents';
import { z } from 'zod';
import type { MilkmanMetadata } from './metadata.ts';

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

export function createTools(call: (tool: string, args: Record<string, unknown>) => Promise<string>) {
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
