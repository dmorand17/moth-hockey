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
