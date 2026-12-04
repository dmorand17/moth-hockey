# Scorekeeping MCP server (beta)

Let an AI client such as Claude or Cursor score a live game. Read this to turn the server on or connect a client.

`/api/mcp` is a remote [MCP](https://modelcontextprotocol.io) server (Streamable HTTP, stateless, built with
[`mcp-handler`](https://github.com/vercel/mcp-handler)). It can only change live games.

## Tools

| Tool | What it does |
| --- | --- |
| `list_games` / `select_game` | List games, or find a game id by team names. |
| `get_game_state` | Score, period, clock and events. |
| `record_goal` / `record_penalty` | Record an event. Optional `period` and `clock` (`"mm:ss"`); defaults to the game's last saved clock. |
| `start_period` / `advance_period` | Start or end a period. |
| `pause_clock` / `resume_clock` | Save a clock you pass. The running clock stays on the scorekeeper screen. |
| `undo_last_event` | Remove the last event. |

- Every tool takes an optional `game_id`. Without one it uses the only live game.
- Players are matched by number or name with the same code as voice (`lib/voice/resolve.ts`). An ambiguous match comes back as a question, not a write.
- Writes go through `lib/scoring/live.ts`, the same functions the scorekeeper's buttons use.

## Turn it on

| Variable | Value |
| --- | --- |
| `MCP_ENABLED` | `1` turns the endpoint on. Otherwise `/api/mcp` answers 404. |
| `MCP_API_TOKEN` | A random secret of at least 32 characters, e.g. `openssl rand -hex 32`. Every request needs `Authorization: Bearer <token>`. |

The token gives scorekeeper powers on live games and nothing else. It is one shared token: rotate it by changing
the env var and redeploying. The route uses the service-role client only after the token check.

## Connect a client

Use a preview URL instead while testing on staging.

Claude Code:

```bash
claude mcp add --transport http moth https://moth-hockey.vercel.app/api/mcp \
  --header "Authorization: Bearer $MOTH_MCP_TOKEN"
```

Cursor (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "moth": {
      "url": "https://moth-hockey.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_API_TOKEN>" }
    }
  }
}
```

Claude Desktop, or any stdio-only client, through `mcp-remote`:

```json
{
  "mcpServers": {
    "moth": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://moth-hockey.vercel.app/api/mcp",
               "--header", "Authorization: Bearer <MCP_API_TOKEN>"]
    }
  }
}
```

## Why the voice agent doesn't use it

LiveKit Agents can load tools from a remote MCP server ([docs](https://docs.livekit.io/agents/logic/tools/mcp/)),
so the voice agent could call this server instead of RPC into the scorekeeper's tab. It doesn't, because then:

- the agent would hold a scorekeeper-level secret,
- writes would no longer run under the scorekeeper's own session,
- the agent couldn't see the browser's running clock and would have to pass `clock` itself, and
- the scorekeeper screen would only show new events after a refresh.

The upside would be voice that works without the scorekeeper page open.
