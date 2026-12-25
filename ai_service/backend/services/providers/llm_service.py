from __future__ import annotations

import json
import logging
import time
from typing import Callable, TypeVar

from pydantic import ValidationError

from google.genai import errors as gemini_errors
from groq import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AuthenticationError,
    BadRequestError,
    PermissionDeniedError,
    RateLimitError,
)

from backend.utils.logging_utils import short_error

logger = logging.getLogger(__name__)

T = TypeVar("T")

MAX_RETRIES = 3
INITIAL_BACKOFF_SECONDS = 1.0


class LLMConfigurationError(RuntimeError):
    """Raised when a required provider is not configured."""


class LLMAuthenticationError(RuntimeError):
    """Raised when a provider rejects authentication or permissions."""


class LLMGenerationError(RuntimeError):
    """Raised when providers cannot generate usable output."""


def _is_auth_or_configuration_error(error: Exception) -> bool:
    """Identify permanent errors that must not trigger fallback."""

    if isinstance(
        error,
        (
            LLMConfigurationError,
            LLMAuthenticationError,
            AuthenticationError,
            PermissionDeniedError,
            BadRequestError,
        ),
    ):
        return True

    message = str(error).lower()

    if any(
        phrase in message
        for phrase in (
            "client is not configured",
            "not configured",
            "api key",
            "authentication",
            "permission denied",
        )
    ):
        return True

    if isinstance(error, gemini_errors.ClientError):
        return getattr(error, "code", None) != 429

    if isinstance(error, APIStatusError):
        status = getattr(error, "status_code", 0)
        return 400 <= status < 500 and status != 429

    return False


def _is_retryable_error(error: Exception) -> bool:
    """Identify temporary errors that may succeed on another attempt."""

    if isinstance(
        error,
        (
            TimeoutError,
            ConnectionError,
            APITimeoutError,
            APIConnectionError,
            RateLimitError,
        ),
    ):
        return True

    if isinstance(error, APIStatusError):
        return getattr(error, "status_code", 0) >= 500

    if isinstance(error, gemini_errors.ServerError):
        return True

    if isinstance(error, gemini_errors.APIError):
        status = getattr(error, "code", None)
        return status == 429 or (isinstance(status, int) and status >= 500)

    return False


def _is_unusable_response(error: Exception) -> bool:
    """Identify empty or unparseable provider responses."""

    if isinstance(error, (json.JSONDecodeError, ValidationError)):
        return True

    if isinstance(error, ValueError):
        message = str(error).lower()
        return "returned an empty response" in message or "generated lesson is empty" in message

    return False


def _call_with_retry(
    provider_name: str,
    operation: Callable[[], T],
) -> T:
    """Call a provider with bounded retries and exponential backoff."""

    for attempt in range(MAX_RETRIES):
        try:
            return operation()

        except Exception as error:
            if _is_auth_or_configuration_error(error):
                raise

            if not _is_retryable_error(error):
                raise

            if attempt == MAX_RETRIES - 1:
                raise

            delay = INITIAL_BACKOFF_SECONDS * (2**attempt)

            logger.warning(
                "%s temporary failure; retry %s/%s in %.1f seconds: %s",
                provider_name,
                attempt + 1,
                MAX_RETRIES - 1,
                delay,
                short_error(error),
            )
            time.sleep(delay)

    raise LLMGenerationError(f"{provider_name} failed after retries.")


def generate_with_fallback(
    gemini_operation: Callable[[], T],
    groq_operation: Callable[[], T],
    *,
    task_name: str,
) -> tuple[T, str]:
    """Generate with Gemini first and use Groq only for eligible failures."""

    try:
        result = _call_with_retry("Gemini", gemini_operation)

        logger.info("%s generation succeeded using Gemini.", task_name)
        return result, "gemini"

    except Exception as gemini_error:
        if _is_auth_or_configuration_error(gemini_error):
            logger.error(
                "%s Gemini authentication/configuration failure: %s",
                task_name,
                short_error(gemini_error),
            )
            raise

        if not (_is_retryable_error(gemini_error) or _is_unusable_response(gemini_error)):
            logger.error(
                "%s Gemini failed with a non-fallback error: %s",
                task_name,
                short_error(gemini_error),
            )
            raise

        logger.warning(
            "%s Gemini failed; attempting Groq fallback: %s",
            task_name,
            short_error(gemini_error),
        )

    try:
        result = _call_with_retry("Groq", groq_operation)

        logger.info(
            "%s generation succeeded using Groq fallback.",
            task_name,
        )
        return result, "groq"

    except Exception as groq_error:
        logger.error(
            "%s Groq generation failed: %s",
            task_name,
            short_error(groq_error),
        )

        if _is_auth_or_configuration_error(groq_error):
            raise LLMConfigurationError(
                "Groq fallback is unavailable or not configured."
            ) from groq_error

        raise LLMGenerationError(
            f"{task_name} generation failed with both providers."
        ) from groq_error
