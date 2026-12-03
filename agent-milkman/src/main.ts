// The Milkman: a short, read-only voice Q&A session for signed-in MOTH members.
//
// Flow: the app's token route (signed-in users only) dispatches this agent by
// name into a fresh room `milkman-<uuid>` with metadata carrying the user's id,
// linked player id and a signed tool pass. The agent greets, then listens with
// speech-to-text turn detection and answers using read-only tools that call
// the app's /api/milkman/tools routes. It leaves after IDLE seconds of quiet
// or MAX seconds in total, so a forgotten tab can't run up minutes.
// Docs: https://docs.livekit.io/agents/server/agent-dispatch/
//       https://docs.livekit.io/agents/logic/turns/

import { ServerOptions, cli, defineAgent, inference, voice, type JobContext } from '@livekit/agents';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { config } from './config.ts';
import { buildInstructions, greeting } from './instructions.ts';
import { parseMetadata } from './metadata.ts';
import { callTool, createTools } from './tools.ts';

dotenv.config({ path: '.env.local' });

export default defineAgent({
  entry: async (ctx: JobContext) => {
    const meta = parseMetadata(ctx.job.metadata);
    if (!meta) {
      // Only the app's token route can dispatch us with valid metadata.
      console.warn('[milkman] missing or invalid dispatch metadata; leaving');
      ctx.shutdown('invalid metadata');
      return;
    }

    await ctx.connect();
    const participant = await ctx.waitForParticipant();

    const session = new voice.AgentSession({
      stt: new inference.STT({ model: config.sttModel, language: config.sttLanguage }),
      llm: new inference.LLM({ model: config.llmModel }),
      tts: new inference.TTS({ model: config.ttsModel, voice: config.ttsVoice }),
      turnHandling: { turnDetection: 'stt' },
    });

    await session.start({
      agent: new voice.Agent({
        instructions: buildInstructions(meta),
        tools: createTools((tool, args) => callTool(meta, tool, args, config.toolTimeoutMs)),
      }),
      room: ctx.room,
      inputOptions: { participantIdentity: participant.identity },
    });

    // Cost controls: idle timeout (reset by anyone talking) and a hard cap.
    let idle: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    const end = (why: string, farewell: string | null) => {
      if (ended) return;
      ended = true;
      clearTimeout(idle);
      clearTimeout(cap);
      if (farewell) session.say(farewell, { allowInterruptions: false });
      // Give the farewell a moment to play, then close the room connection.
      setTimeout(() => ctx.shutdown(why), farewell ? 2500 : 0);
    };
    const bump = () => {
      clearTimeout(idle);
      idle = setTimeout(() => end('idle', 'Okay, catch you later.'), config.idleMs);
    };
    const cap = setTimeout(() => end('max duration', "That's my time. Tap me again anytime."), config.maxMs);

    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
      if (ev.newState === 'speaking') bump();
    });
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => {
      if (ev.newState === 'speaking' || ev.newState === 'thinking') bump();
    });
    ctx.room.on('participantDisconnected', (p) => {
      if (p.identity === participant.identity) end('user left', null);
    });

    bump();
    // Static greeting through TTS only: no LLM call.
    session.say(greeting(meta));
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: config.agentName,
  }),
);
