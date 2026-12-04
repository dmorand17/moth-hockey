# Milkman voice options

A short list of voices worth trying for the Milkman. Read it when you want to change how the Milkman sounds.
The voices come from LiveKit Inference's [suggested voices](https://docs.livekit.io/agents/models/tts/),
checked December 2026.

## Change the voice

1. Open **`/admin/settings`** as an admin.
2. Pick a voice below. Each ID is `model:voice`.
3. Put the part before the colon in the TTS model field, and the part after it in the TTS voice field.
4. Tap **Test voice** to hear it, then save. The next call uses it.

See [Change the models or voice](./MILKMAN.md#change-the-models-or-voice) for the full rules.

## Expressive mode

The Milkman runs in [expressive mode](https://docs.livekit.io/agents/models/tts/expressive/). The agent adds
emotion, emphasis and pauses to its speech. Only Fish Audio, Cartesia and Inworld voices support it. Other
voices still work, but they read replies flat.

## Voices with expressive mode

| Voice | Provider | Sound | Model:voice |
|---|---|---|---|
| Edward | Inworld | Fast-talking, emphatic American male. Closest to a play-by-play caller. | `inworld/inworld-tts-2:Edward` |
| Blake | Cartesia | Energetic American adult male | `cartesia/sonic-3:a167e0f3-df7e-4d52-a9c3-f949145efdab` |
| Jordan | Fish Audio | Motivational speaker | `fishaudio/s2.1-pro:79d0bd3e4e5444b18f7b6d89b5927bf1` |
| Adrian | Fish Audio | Friendly, casual American male | `fishaudio/s2.1-pro:bf322df2096a46f18c579d0baa36f41d` |
| Ethan | Fish Audio | A curious explainer. The current default. | `fishaudio/s2.1-pro:536d3a5e000945adb7038665781a4aca` |
| Ashley | Inworld | Warm, natural American female | `inworld/inworld-tts-2:Ashley` |
| Jacqueline | Cartesia | Confident, young American female | `cartesia/sonic-3:9626c31c-bec5-4cca-baa8-f8ba9e84c8bc` |
| Hannah | Fish Audio | A conversational specialist | `fishaudio/s2.1-pro:9a9cf47702da476aa4629e2506d4a857` |

Fish Audio voices also run on the newer `fishaudio/s3-pro` model (English only).

## Voices without expressive mode

| Voice | Provider | Sound | Model:voice |
|---|---|---|---|
| Helios | xAI | Upbeat, energetic | `xai/tts-1:helios` |
| Atlas | xAI | Confident, commanding, announcer-like | `xai/tts-1:atlas` |
| Sterling | Gradium | Warm, energetic American male with theatrical flair | `gradium/default:6MFfc37kq0sBjBjy` |
| Astra | Rime | Chipper, upbeat American female | `rime/coda:astra` |

## Find more voices

Each provider has many more voices. Their catalogs are linked from the provider pages under
[TTS models](https://docs.livekit.io/agents/models/tts/). LiveKit can also clone a
[custom voice](https://docs.livekit.io/agents/models/tts/custom-voices/) from a short audio sample, such as
your league's announcer. Only clone someone who has agreed to it.
