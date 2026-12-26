import pytest
from pydantic import ValidationError

from backend.schemas.summary import SummaryRequest, SummaryResponse


@pytest.mark.parametrize(
    "reading_level",
    ["beginner", "intermediate", "advanced"],
)
def test_summary_request_accepts_valid_reading_levels(reading_level):
    request = SummaryRequest(
        topic="Python",
        reading_level=reading_level,
    )

    assert request.reading_level == reading_level


def test_summary_request_defaults_reading_level_to_none():
    request = SummaryRequest(topic="Python")

    assert request.reading_level is None


@pytest.mark.parametrize("reading_level", ["expert", ""])
def test_summary_request_rejects_unsupported_reading_levels(reading_level):
    with pytest.raises(ValidationError):
        SummaryRequest(
            topic="Python",
            reading_level=reading_level,
        )


@pytest.mark.parametrize(
    ("concepts", "expected"),
    [
        (["AI", "AI"], ["AI"]),
        (["Python", "python"], ["Python"]),
        ([" Mass ", "Mass"], ["Mass"]),
        (["AI", "ML", "AI"], ["AI", "ML"]),
    ],
)
def test_key_concepts_are_trimmed_and_deduplicated(concepts, expected):
    response = SummaryResponse(
        introduction="An introduction",
        key_concepts=concepts,
    )

    assert response.key_concepts == expected


@pytest.mark.parametrize("concepts", [[], ["", " "]])
def test_key_concepts_reject_empty_values(concepts):
    with pytest.raises(ValidationError):
        SummaryResponse(
            introduction="An introduction",
            key_concepts=concepts,
        )
