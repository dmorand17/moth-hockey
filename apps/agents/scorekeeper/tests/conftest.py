import os

import pytest
from dotenv import load_dotenv

load_dotenv(".env.local")


def pytest_collection_modifyitems(config, items):
    if os.environ.get("LIVEKIT_API_KEY"):
        return
    skip = pytest.mark.skip(reason="needs LIVEKIT_API_KEY for LiveKit Inference")
    for item in items:
        if "llm" in item.keywords:
            item.add_marker(skip)
