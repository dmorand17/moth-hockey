// MOTH voice scorekeeper agent: push-to-talk ("walkie-talkie") over LiveKit.
//
// Flow: the app's token route dispatches this agent by name into the room
// `moth-game-<gameId>-<session>`. The agent waits for the scorekeeper, reads the game
// state over RPC, and keeps its audio input OFF. The tab calls start_turn on
// press and end_turn on release (manual turn control), so nothing is
// transcribed between presses.
// Docs: https://docs.livekit.io/agents/logic/turns/#manual
//       https://docs.livekit.io/transport/data/rpc/
//       https://docs.livekit.io/agents/server/agent-dispatch/

import { ServerOptions, cli, defineAgent, inference, voice, type JobContext } from '@livekit/agents';
import { EnhancerModel, audioEnhancement } from '@livekit/plugins-ai-coustics';
import { RoomEvent, TrackSource, type RemoteParticipant, type RemoteTrackPublication } from '@livekit/rtc-node';
import { fileURLToPath } from 'node:url';
import { config } from './config.ts';
import { buildInstructions, keytermsFrom, type GameState } from './instructions.ts';
import { RPC_PREFIX, createTools } from './tools.ts';
import { parseDispatchMetadata } from './dispatch.ts';
import { reportSessionUsage, type ModelUsageLike } from './usage.ts';

const RPC_TIMEOUT_MS = 10_000;
// Most a greeting waits for the scorekeeper's mic (the mic prompt can be slow).
const MIC_WAIT_MS = 8_000;

// The tab publishes its mic last, once it can play the agent's audio, so a
// greeting sent before then is lost. Resolves when the mic is up, or on timeout.
function micPublished(room: JobContext['room'], identity: string): Promise<void> {
  const isMic = (p: RemoteTrackPublication) => p.source === TrackSource.SOURCE_MICROPHONE;
  const who = room.remoteParticipants.get(identity);
  if (who && [...who.trackPublications.values()].some(isMic)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      room.off(RoomEvent.TrackPublished, onPublished);
      resolve();
    };
    const onPublished = (pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (p.identity === identity && isMic(pub)) done();
    };
    const timer = setTimeout(done, MIC_WAIT_MS);
    room.on(RoomEvent.TrackPublished, onPublished);
  });
}

export default defineAgent({
  entry: async (ctx: JobContext) => {
    await ctx.connect();
    const participant = await ctx.waitForParticipant();
    if (!participant.identity.startsWith(config.identityPrefix)) {
      console.warn(`[moth-voice] unexpected participant ${participant.identity}; leaving`);
      ctx.shutdown('unexpected participant');
      return;
    }
    const scorekeeper = participant.identity;
    const local = ctx.room.localParticipant!;

    const call = async (tool: string, args: Record<string, unknown>) => {
      try {
        return await local.performRpc({
          destinationIdentity: scorekeeper,
          method: `${RPC_PREFIX}${tool}`,
          payload: JSON.stringify(args),
          responseTimeout: RPC_TIMEOUT_MS,
        });
      } catch (e) {
        console.error(`[moth-voice] rpc ${tool} failed`, e);
        return JSON.stringify({ ok: false, error: 'The scorekeeper screen did not respond. Nothing was recorded.' });
      }
    };

    // Prime the prompt and STT keyterms with this game's rosters.
    let state: GameState | null = null;
    try {
      const res = JSON.parse(await call('get_game_state', {})) as { ok: boolean; data?: GameState };
      if (res.ok && res.data) state = res.data;
    } catch {
      /* the agent can still call get_game_state itself */
    }

    const session = new voice.AgentSession({
      stt: new inference.STT({ model: config.sttModel, language: config.sttLanguage }),
      llm: new inference.LLM({ model: config.llmModel }),
      tts: new inference.TTS({ model: config.ttsModel, voice: config.ttsVoice }),
      keytermsOptions: { keyterms: keytermsFrom(state) },
      turnHandling: { turnDetection: 'manual' },
    });

    // Report this session's usage to the app's cost tracker (docs/COSTS.md).
    const startedAt = Date.now();
    ctx.addShutdownCallback(async () => {
      if (!config.usageIngestUrl || !config.usageIngestToken) return;
      const { gameId, userId } = parseDispatchMetadata(ctx.job.metadata);
      const res = await reportSessionUsage({
        url: config.usageIngestUrl,
        token: config.usageIngestToken,
        source: 'scorekeeper_agent',
        sessionId: `${ctx.room.name}:${ctx.job.id}`,
        gameId,
        userId,
        sessionMs: Date.now() - startedAt,
        modelUsage: session.usage.modelUsage as ModelUsageLike[],
      });
      if (!res.ok) console.warn('[moth-voice] usage report failed', res);
    });

    await session.start({
      agent: voice.Agent.create({ instructions: buildInstructions(state), tools: createTools(call) }),
      room: ctx.room,
      inputOptions: {
        participantIdentity: scorekeeper,
        ...(config.noiseCancellation
          ? { noiseCancellation: audioEnhancement({ model: EnhancerModel.QuailVfS }) }
          : {}),
      },
    });

    // Forward each finished line (what the scorekeeper said, what the agent said)
    // to the tab, which saves it to the game's voice log. Tool calls are logged
    // by the tab itself, with their results.
    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, (ev) => {
      const item = ev.item;
      if (item.type !== 'message' || (item.role !== 'user' && item.role !== 'assistant')) return;
      const text = item.textContent?.trim();
      if (text) void call('log', { kind: item.role === 'user' ? 'user' : 'agent', text });
    });

    // The session closes when the scorekeeper's tab disconnects (reload, Leave).
    // Leave the room with it: an agent left behind looks ready to a rejoining tab
    // but fails every turn, and the empty room lets the next join dispatch afresh.
    session.on(voice.AgentSessionEventTypes.Close, (ev) => ctx.shutdown(`session closed: ${ev.reason}`));

    // Closed channel: listen only while the button is held.
    session.input.setAudioEnabled(false);

    const fromScorekeeper = (caller: string) => caller === scorekeeper;
    local.registerRpcMethod('start_turn', async (data) => {
      if (!fromScorekeeper(data.callerIdentity)) return 'denied';
      session.interrupt();
      session.clearUserTurn();
      session.input.setAudioEnabled(true);
      return 'ok';
    });
    local.registerRpcMethod('end_turn', async (data) => {
      if (!fromScorekeeper(data.callerIdentity)) return 'denied';
      session.input.setAudioEnabled(false);
      session.commitUserTurn();
      return 'ok';
    });
    local.registerRpcMethod('cancel_turn', async (data) => {
      if (!fromScorekeeper(data.callerIdentity)) return 'denied';
      session.input.setAudioEnabled(false);
      session.clearUserTurn();
      return 'ok';
    });

    // TTS only, no LLM call: confirms the channel is open.
    await micPublished(ctx.room, scorekeeper);
    session.say('Ready for scorekeeping.');
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: config.agentName,
  }),
);
