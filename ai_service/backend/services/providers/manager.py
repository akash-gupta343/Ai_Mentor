from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import HTTPException

from backend.config import LLM_TIMEOUT_SECONDS
from backend.schemas.lessons import (
    ExplainCodeRequest,
    Flashcard,
    FlashcardRequest,
    LessonRequest,
    QuizRequest,
    QuizResponse,
    SyllabusRequest,
)
from backend.schemas.summary import SummaryRequest, SummaryResponse
from backend.services.providers.base import UNTRUSTED_INPUT_INSTRUCTION
from backend.services.providers.gemini_provider import (
    GeminiProvider,
    generate_gemini_content,
)
from backend.services.providers.groq_provider import (
    GroqProvider,
    generate_groq_content,
)
from backend.services.providers.llm_service import generate_with_fallback
from backend.services.providers.validation import (
    ProviderGenerationError,
    validate_lesson_script,
)
from backend.utils.logging_utils import log_event, short_error

logger = logging.getLogger(__name__)

gemini_provider = GeminiProvider()
groq_provider = GroqProvider()


def _response_text(response: Any, provider: str) -> str:
    """Extract non-empty text from a provider response."""

    if provider == "groq":
        choices = getattr(response, "choices", None) or []
        message = getattr(choices[0], "message", None) if choices else None
        text = getattr(message, "content", None)
    else:
        text = getattr(response, "text", None)

    if not isinstance(text, str) or not text.strip():
        raise ValueError(f"{provider} returned an empty response.")

    return text.strip()


def _clean_json_response(text: str) -> str:
    """Remove optional Markdown fences around generated JSON."""

    cleaned = text.strip()

    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[-1]

    if cleaned.endswith("```"):
        cleaned = cleaned[:-3]

    return cleaned.strip()


def generate_lesson_script(data: LessonRequest) -> tuple[str, str, str]:
    """Generate a validated lesson script using centralized fallback."""

    def generate_gemini():
        result = gemini_provider.generate_lesson_script(data, timeout=LLM_TIMEOUT_SECONDS)
        script, provider, model = result
        return validate_lesson_script(script), provider, model

    def generate_groq():
        result = groq_provider.generate_lesson_script(data, timeout=LLM_TIMEOUT_SECONDS)
        script, provider, model = result
        return validate_lesson_script(script), provider, model

    try:
        result, _ = generate_with_fallback(
            generate_gemini,
            generate_groq,
            task_name="Lesson script",
        )
        return result

    except Exception as error:
        raise ProviderGenerationError("Lesson generation failed.") from error


def generate_syllabus(data: SyllabusRequest) -> dict[str, Any]:
    """Generate a course syllabus using centralized fallback."""

    try:
        result, _ = generate_with_fallback(
            lambda: gemini_provider.generate_syllabus(data, timeout=LLM_TIMEOUT_SECONDS),
            lambda: groq_provider.generate_syllabus(data, timeout=LLM_TIMEOUT_SECONDS),
            task_name="Syllabus",
        )
        return result

    except Exception as error:
        logger.error("Syllabus generation failed: %s", short_error(error))
        raise HTTPException(
            status_code=503,
            detail="Failed to generate syllabus",
        ) from error


def generate_quiz(data: QuizRequest) -> QuizResponse | dict[str, Any]:
    """Generate and validate a quiz with two validation attempts."""

    system_instruction = f"""
    {UNTRUSTED_INPUT_INSTRUCTION}

    Generate a multiple-choice quiz based on the lesson text provided in the
    JSON data. Respond with ONLY a valid JSON object, without markdown or code
    fences, using this structure:
    {{
      "questions": [
        {{
          "question": "Question text",
          "options": [
            "Option A",
            "Option B",
            "Option C",
            "Option D"
          ],
          "correct_index": 0,
          "explanation": "Explanation of why the answer is correct."
        }}
      ]
    }}

    Generate exactly 4 questions. Each question must have exactly 4 options,
    a correct_index from 0 to 3, and a clear explanation.
    """

    user_data = {"lesson": data.lesson}

    for attempt in range(2):
        try:
            log_event(
                "RUN",
                "Generating quiz",
                attempt=f"{attempt + 1}/2",
            )

            def generate_gemini():
                response = generate_gemini_content(
                    system_instruction,
                    user_data,
                    timeout=LLM_TIMEOUT_SECONDS,
                )
                return _response_text(response, "gemini")

            def generate_groq():
                response = generate_groq_content(
                    system_instruction,
                    user_data,
                    max_tokens=2000,
                    timeout=LLM_TIMEOUT_SECONDS,
                )
                return _response_text(response, "groq")

            try:
                text, provider = generate_with_fallback(
                    generate_gemini,
                    generate_groq,
                    task_name="Quiz",
                )
            except Exception as provider_error:
                log_event(
                    "WARN",
                    "Quiz provider generation failed",
                    error=short_error(provider_error),
                )
                return {"questions": []}

            quiz_data = json.loads(_clean_json_response(text))
            validated_quiz = QuizResponse.model_validate(quiz_data)

            if len(validated_quiz.questions) != 4:
                raise ValueError("Quiz must contain exactly 4 questions.")

            for question in validated_quiz.questions:
                if len(question.options) != 4:
                    raise ValueError("Each question must contain exactly 4 options.")
                if not 0 <= question.correct_index < 4:
                    raise ValueError("correct_index must be between 0 and 3.")

            log_event(
                "OK",
                "Quiz generated and validated",
                provider=provider,
            )
            return validated_quiz

        except Exception as error:
            log_event(
                "WARN",
                "Quiz generation attempt failed",
                attempt=attempt + 1,
                error=short_error(error),
            )

            if attempt == 1:
                return {"questions": []}

    return {"questions": []}


def generate_flashcards(data: FlashcardRequest) -> list[Flashcard]:
    """Generate study flashcards using centralized fallback."""

    system_instruction = f"""
    {UNTRUSTED_INPUT_INSTRUCTION}

    Create the requested number of study flashcards from the lesson transcript
    in the JSON data. Focus on distinct, important concepts and concise question-
    and-answer pairs. Do not introduce facts that are not supported by the
    transcript. Return only a valid JSON array, without markdown or code fences,
    containing objects with id, front, back, and hint fields. Each card must
    have a unique question and useful hint. Number IDs from 1 through the
    requested count.
    """

    user_data = {
        "count": data.count,
        "transcript": data.transcript,
    }

    for attempt in range(2):
        try:

            def generate_gemini():
                response = generate_gemini_content(
                    system_instruction,
                    user_data,
                    timeout=LLM_TIMEOUT_SECONDS,
                )
                return _response_text(response, "gemini")

            def generate_groq():
                response = generate_groq_content(
                    system_instruction,
                    user_data,
                    max_tokens=3000,
                    temperature=0.4,
                    timeout=LLM_TIMEOUT_SECONDS,
                )
                return _response_text(response, "groq")

            try:
                text, _ = generate_with_fallback(
                    generate_gemini,
                    generate_groq,
                    task_name="Flashcards",
                )
            except Exception as provider_error:
                logger.error(
                    "Flashcard provider generation failed: %s",
                    short_error(provider_error),
                )
                raise HTTPException(
                    status_code=503,
                    detail="Failed to generate flashcards",
                ) from provider_error

            flashcard_data = json.loads(_clean_json_response(text))

            if not isinstance(flashcard_data, list) or len(flashcard_data) != data.count:
                raise ValueError(f"Expected exactly {data.count} flashcards.")

            cards = [Flashcard.model_validate(card) for card in flashcard_data]

            if len({card.front.strip().casefold() for card in cards}) != data.count:
                raise ValueError("Flashcard questions must be unique.")

            return [
                Flashcard.model_validate({**card.model_dump(), "id": index})
                for index, card in enumerate(cards, start=1)
            ]

        except HTTPException:
            raise

        except Exception as error:
            logger.warning(
                "Flashcard generation attempt %s failed: %s",
                attempt + 1,
                short_error(error),
            )

    raise HTTPException(
        status_code=503,
        detail="Failed to generate flashcards",
    )


def generate_summary(data: SummaryRequest) -> SummaryResponse:
    """Generate an introduction and key concepts using centralized fallback."""

    system_instruction = f"""
    {UNTRUSTED_INPUT_INSTRUCTION}

    Write a lesson summary for the topic in the JSON data. Respond with ONLY a
    valid JSON object, without markdown or code fences, using this structure:
    {{
      "introduction": "A clear introduction paragraph of 3 to 5 sentences.",
      "key_concepts": ["Concept 1", "Concept 2"]
    }}

    Provide 5 to 8 key concepts. Each key concept must be a short, distinct
    phrase or a single sentence. Do not include any other fields.
    """

    user_data = {"topic": data.topic}

    for attempt in range(2):
        try:
            log_event(
                "RUN",
                "Generating summary",
                attempt=f"{attempt + 1}/2",
            )

            def generate_gemini():
                response = generate_gemini_content(
                    system_instruction,
                    user_data,
                    timeout=LLM_TIMEOUT_SECONDS,
                )
                return _response_text(response, "gemini")

            def generate_groq():
                response = generate_groq_content(
                    system_instruction,
                    user_data,
                    max_tokens=1500,
                    temperature=0.4,
                    timeout=LLM_TIMEOUT_SECONDS,
                )
                return _response_text(response, "groq")

            try:
                text, provider = generate_with_fallback(
                    generate_gemini,
                    generate_groq,
                    task_name="Summary",
                )
            except Exception as provider_error:
                logger.error(
                    "Summary provider generation failed: %s",
                    short_error(provider_error),
                )
                raise HTTPException(
                    status_code=503,
                    detail="Failed to generate summary",
                ) from provider_error

            summary = SummaryResponse.model_validate(json.loads(_clean_json_response(text)))

            log_event(
                "OK",
                "Summary generated and validated",
                provider=provider,
            )
            return summary

        except HTTPException:
            raise

        except Exception as error:
            log_event(
                "WARN",
                "Summary generation attempt failed",
                attempt=attempt + 1,
                error=short_error(error),
            )

    raise HTTPException(
        status_code=503,
        detail="Failed to generate summary",
    )


def explain_code(data: ExplainCodeRequest) -> dict[str, Any]:
    """Explain, debug, or optimize code using centralized fallback."""

    try:
        result, _ = generate_with_fallback(
            lambda: gemini_provider.explain_code(data, timeout=LLM_TIMEOUT_SECONDS),
            lambda: groq_provider.explain_code(data, timeout=LLM_TIMEOUT_SECONDS),
            task_name="Code explanation",
        )
        return result

    except Exception as error:
        logger.error(
            "Code explanation failed: %s",
            short_error(error),
        )
        raise HTTPException(
            status_code=502,
            detail="Both AI providers failed to analyze the code.",
        ) from error
