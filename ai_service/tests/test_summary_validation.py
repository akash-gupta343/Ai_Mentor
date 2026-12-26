
import pytest
from pydantic import ValidationError

from backend.schemas.summary import SummaryResponse


def valid_summary():
    return {
        "introduction": "A" * 1000,
        "key_concepts": [f"Concept {i}" for i in range(1, 9)],

    }


def test_accepts_summary_at_maximum_limits():
    summary = SummaryResponse.model_validate(valid_summary())

    assert len(summary.introduction) == 1000
    assert len(summary.key_concepts) == 8


def test_rejects_introduction_over_1000_characters():
    data = valid_summary()
    data["introduction"] = "A" * 1001

    with pytest.raises(ValidationError):
        SummaryResponse.model_validate(data)


def test_rejects_more_than_8_key_concepts():
    data = valid_summary()
    data["key_concepts"] = ["Concept"] * 9

    with pytest.raises(ValidationError):
        SummaryResponse.model_validate(data)


def test_rejects_key_concept_over_250_characters():
    data = valid_summary()
    data["key_concepts"][0] = "A" * 251

    with pytest.raises(ValidationError):
        SummaryResponse.model_validate(data)


def test_accepts_key_concept_at_250_characters():
    data = valid_summary()
    data["key_concepts"][0] = "A" * 250

    summary = SummaryResponse.model_validate(data)

    assert len(summary.key_concepts[0]) == 250
def test_summary_preserves_whitespace_trimming_behavior():
    data = {
        "introduction": "  Introduction text  ",
        "key_concepts": ["  Concept A  ", "", "   ", "Concept B  "],
    }

    summary = SummaryResponse.model_validate(data)

    assert summary.introduction == "Introduction text"
    assert summary.key_concepts == ["Concept A", "Concept B"]
