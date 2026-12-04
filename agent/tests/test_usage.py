import json

import httpx
from livekit.agents.metrics.usage import InterruptionModelUsage, LLMModelUsage, STTModelUsage, TTSModelUsage

from moth_agent.usage import events_from_model_usage, model_label, report_session_usage

USAGE = [
    LLMModelUsage(
        provider="livekit",
        model="openai/gpt-4.1-mini",
        input_tokens=1000,
        input_cached_tokens=400,
        output_tokens=50,
    ),
    STTModelUsage(provider="livekit", model="deepgram/nova-3", audio_duration=90.0),
    TTSModelUsage(provider="livekit", model="cartesia/sonic-3", characters_count=120, audio_duration=8.0),
    InterruptionModelUsage(provider="livekit", model="adaptive"),
]


def quantities(events):
    return {(e["model"], e["metric"]): e["quantity"] for e in events}


def test_splits_llm_input_into_uncached_and_cached():
    q = quantities(events_from_model_usage(USAGE))
    assert q[("openai/gpt-4.1-mini", "llm_input_tokens")] == 600
    assert q[("openai/gpt-4.1-mini", "llm_cached_tokens")] == 400
    assert q[("openai/gpt-4.1-mini", "llm_output_tokens")] == 50


def test_stt_and_tts_quantities():
    q = quantities(events_from_model_usage(USAGE))
    assert q[("deepgram/nova-3", "stt_audio_seconds")] == 90
    assert q[("cartesia/sonic-3", "tts_audio_seconds")] == 8
    assert q[("cartesia/sonic-3", "tts_characters")] == 120


def test_ignores_unrelated_usage_and_drops_zero_rows():
    assert all(e["model"] != "adaptive" for e in events_from_model_usage(USAGE))
    assert events_from_model_usage([STTModelUsage(provider="x", model="y", audio_duration=0.0)]) == []


def test_model_label_keeps_inference_ids_and_prefixes_bare_plugin_models():
    assert model_label("livekit", "deepgram/nova-3") == "deepgram/nova-3"
    assert model_label("deepgram", "nova-3") == "deepgram/nova-3"
    assert model_label("livekit", "nova-3") == "nova-3"


def mock_client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_posts_events_and_agent_minutes_with_the_bearer_token():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={})

    res = await report_session_usage(
        url="https://site.test/api/admin/usage/ingest",
        token="t" * 32,
        source="scorekeeper_agent",
        session_id="moth-game-x:job-1",
        game_id="9f79815c-89c0-453b-8187-da42399495dd",
        user_id=None,
        session_seconds=120,
        model_usage=USAGE,
        client=mock_client(handler),
    )
    assert res.ok and res.status == 200
    assert seen["url"] == "https://site.test/api/admin/usage/ingest"
    assert seen["auth"] == "Bearer " + "t" * 32
    body = seen["body"]
    assert (body["source"], body["session_id"]) == ("scorekeeper_agent", "moth-game-x:job-1")
    assert (body["game_id"], body["user_id"]) == ("9f79815c-89c0-453b-8187-da42399495dd", None)
    assert quantities(body["events"])[("livekit/agent-session", "agent_session_minutes")] == 2


async def test_network_failure_and_server_error_return_not_ok_without_raising():
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("network down")

    common = dict(url="https://x/api", token="t", source="other", session_id="s", game_id=None, user_id=None)
    bad = await report_session_usage(**common, session_seconds=1, model_usage=[], client=mock_client(down))
    assert not bad.ok and bad.error
    unavailable = await report_session_usage(
        **common, session_seconds=1, model_usage=[], client=mock_client(lambda r: httpx.Response(503))
    )
    assert not unavailable.ok and unavailable.status == 503


async def test_sends_nothing_when_there_is_no_usage():
    def fail(request: httpx.Request) -> httpx.Response:
        raise AssertionError("should not post")

    res = await report_session_usage(
        url="u",
        token="t",
        source="other",
        session_id="s",
        game_id=None,
        user_id=None,
        session_seconds=0,
        model_usage=[],
        client=mock_client(fail),
    )
    assert res.ok
