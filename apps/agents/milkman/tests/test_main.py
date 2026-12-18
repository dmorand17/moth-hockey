from milkman.main import make_ender


class FakeSession:
    def __init__(self, fail=False):
        self.said = []
        self.fail = fail

    def say(self, text, **kwargs):
        if self.fail:
            raise RuntimeError("AgentSession isn't running")
        self.said.append(text)


def run(session, *calls):
    scheduled, shutdowns = [], []

    def call_later(delay, fn, *args):
        scheduled.append(delay)
        fn(*args)

    end = make_ender(session, lambda why: shutdowns.append(why), call_later)
    for why, farewell in calls:
        end(why, farewell)
    return scheduled, shutdowns


def test_farewell_then_shutdown_after_the_grace():
    session = FakeSession()
    scheduled, shutdowns = run(session, ("idle", "Okay, catch you later."))
    assert session.said == ["Okay, catch you later."]
    assert scheduled == [2.5] and shutdowns == ["idle"]


def test_shutdown_still_happens_when_the_session_already_closed():
    scheduled, shutdowns = run(FakeSession(fail=True), ("idle", "Okay, catch you later."))
    assert shutdowns == ["idle"]


def test_ends_only_once():
    _, shutdowns = run(FakeSession(), ("session closed", None), ("idle", "Okay, catch you later."))
    assert shutdowns == ["session closed"]


def test_announces_the_reason_once_so_the_tab_can_say_why():
    announced = []
    end = make_ender(FakeSession(), lambda why: None, lambda delay, fn, *args: None, announced.append)
    end("idle", "Okay, catch you later.")
    end("user left", None)
    assert announced == ["idle"]


def test_end_attribute_matches_the_app():
    from pathlib import Path

    from milkman.main import END_ATTRIBUTE

    app = (Path(__file__).parents[3] / "web/lib/milkman/ended.ts").read_text()
    assert f'END_ATTRIBUTE = "{END_ATTRIBUTE}"' in app
