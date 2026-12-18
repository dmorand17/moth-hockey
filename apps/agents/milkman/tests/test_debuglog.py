import json
from pathlib import Path

from milkman.debuglog import LOG_TOPIC, tool_log_message

APP_LOG = Path(__file__).resolve().parents[3] / "web/lib/milkman/log.ts"


def test_one_message_per_batch_with_name_args_output_and_error():
    msg = json.loads(
        tool_log_message(
            [
                ("show_page", '{"page": "stats"}', "Opened stats.", False),
                ("player_stats", "{}", "boom", True),
            ]
        )
    )
    assert msg == {
        "calls": [
            {"name": "show_page", "args": '{"page": "stats"}', "output": "Opened stats.", "error": False},
            {"name": "player_stats", "args": "{}", "output": "boom", "error": True},
        ]
    }


def test_long_outputs_are_cut_so_one_message_stays_small():
    msg = json.loads(tool_log_message([("standings", "{}", "x" * 5000, False)]))
    out = msg["calls"][0]["output"]
    assert len(out) <= 401 and out.endswith("…")


def test_topic_matches_the_tab():
    assert f'"{LOG_TOPIC}"' in APP_LOG.read_text()
