# Voice scorekeeper

Score a live game by talking instead of tapping. Read this to use it at the rink or to turn it on. The agent
itself (how to run, test and deploy it) is in [`apps/agents/scorekeeper/README.md`](../apps/agents/scorekeeper/README.md).

## Use it

It works like a walkie-talkie: hold, say one thing, let go.

1. On the live scoring screen, tap **Turn on voice** (under **Use your voice**).
2. Wait for **Ready**.
3. Hold the round mic button (or hold Space on a keyboard), say one event, then release.
4. The agent records it and says a quick confirmation ("Goal's in."). The event shows up in the events list.

| Say | What happens |
| --- | --- |
| "Goal Blue twelve, assists seven and twenty-two" | Records a goal. Say "unassisted" or "no" when there was no assist. |
| "Penalty Yellow nine, tripping" | Records a penalty. Add "Avenia shot, saved" for a penalty shot. |
| "Start the period" / "End of period" | Starts or ends the period. |
| "Stop the clock" / "Resume the clock" | Pauses or restarts the clock. |
| "Undo that" | Removes the last event. |
| "Pull up the lineup" | Opens the lineup sheet. |
| "Blue twelve is out" / "Garvin's back in" | Changes the lineup. The sheet opens first so you see the change. |
| "Add sub Jordan Lee for Yellow on defense" | Adds a sub. A sub the league doesn't have yet is created after you confirm the name. |

Tap **?** on the voice panel for the full list (**What can I say?**).

Good to know:

- **Nothing is written on a guess.** If a name or number matches more than one player, or a detail is missing ("Penalty", "Goal Blue", a goal with no assists said), the agent asks first.
- **Events use the clock from when you pressed.** Not from when you let go.
- **Short replies.** After a write the agent says a quick call ("Goal's in.", "Penalty's in.", "Puck's dropped.", "Clock's stopped.", "Scratched that."). The events list shows the details. The voice panel shows no transcript, but what was said is still saved to the game's voice log.
- **The lineup sheet keeps a talk bar.** While the lineup sheet is open, a smaller talk button docks above it so you can keep talking.
- **It pauses to save minutes.** After 3 minutes without a press, or 2 minutes with the page hidden, voice disconnects. Tap the mic to reconnect.
- **Chirps.** A short tone plays when the mic opens and a lower one when it closes. Turn them off with the bell button.
- **Jersey numbers** come from the season roster (`team_players.jersey_number`). Names work without them.

## Turn it on

1. Create a LiveKit Cloud project. The free Build plan is enough to try it.
2. Deploy the agent: see [`apps/agents/scorekeeper/README.md`](../apps/agents/scorekeeper/README.md#deploy).
3. Set these on Vercel (Preview first), then redeploy:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_VOICE_SCOREKEEPER` | `1` shows the voice panel. Anything else hides it, and the token route answers 404. |
| `LIVEKIT_URL` | `wss://<project>.livekit.cloud` |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | From LiveKit Cloud → Settings → API keys. Server-only. |
| `LIVEKIT_AGENT_NAME` | Optional. Defaults to `moth-scorekeeper`. Must match the agent's `LIVEKIT_AGENT_NAME`. |

## How the app side works

| Piece | File | What it does |
| --- | --- | --- |
| Voice panel | `components/VoiceControl.tsx` | Gets a token from `POST /api/voice/token` (admin or scorekeeper, live games only) and joins room `moth-game-<gameId>-<session>`. The token dispatches the agent by name. |
| Push-to-talk | `components/VoiceControl.tsx` | The mic is published but muted. Press unmutes it and calls the agent's `start_turn` RPC; release mutes it and calls `end_turn`. Nothing is sent between presses. |
| Commands | `lib/voice/commands.ts` | Each agent tool is an RPC back to the tab, which runs the normal scoring server actions under the scorekeeper's own session. The agent never touches the database. |
| Name matching | `lib/voice/resolve.ts` | Turns "Blue twelve" or "Garvin" into a player, or a question when it's ambiguous. |
| Help list | `lib/voice/help.ts` | The **What can I say?** examples. A test fails if a voice tool has no example. |

The panel uses LiveKit's `BarVisualizer`, `useVoiceAssistant`, `RoomAudioRenderer` and `StartAudio` (for iOS
autoplay). The talk button itself is custom.
