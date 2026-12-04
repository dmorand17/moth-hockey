# Milkman voice options

Voices worth trying for the Milkman on a sports site, from LiveKit Inference's
[suggested voices](https://docs.livekit.io/agents/models/tts/) (checked December 2026). Set the TTS model and
voice on **`/admin/settings`**. Each ID below is `model:voice`: the part before the colon is the TTS model, the part
after it is the voice.

The Milkman runs in [expressive mode](https://docs.livekit.io/agents/models/tts/expressive/): the agent adds
emotion, emphasis and pauses to its speech. Only Fish Audio, Cartesia and Inworld voices support it. Voices from
other providers still work, but they read the replies flat.

## With expressive mode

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

## Without expressive mode

| Voice | Provider | Sound | Model:voice |
|---|---|---|---|
| Helios | xAI | Upbeat, energetic | `xai/tts-1:helios` |
| Atlas | xAI | Confident, commanding, announcer-like | `xai/tts-1:atlas` |
| Sterling | Gradium | Warm, energetic American male with theatrical flair | `gradium/default:6MFfc37kq0sBjBjy` |
| Astra | Rime | Chipper, upbeat American female | `rime/coda:astra` |

## Finding more

Each provider has many more voices than this list. Their catalogs are linked from the provider pages under
[TTS models](https://docs.livekit.io/agents/models/tts/). LiveKit can also clone a
[custom voice](https://docs.livekit.io/agents/models/tts/custom-voices/) from a short audio sample, for example
your league's announcer. Only clone someone who has agreed to it.
