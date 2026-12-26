"""Streaming adapters for the assistant and syllabus endpoints."""

from google.genai import types

from backend.config import GEMINI_API_KEY, LLM_TIMEOUT_SECONDS
from backend.schemas.lessons import SyllabusResponse
from backend.services.assistant_service import (
    MESSAGES,
    OUT_OF_SCOPE_MARKER,
    classify_error,
    clean_reply,
    prepare_assistant_prompt,
)
from backend.services.providers.base import extract_json, serialize_user_data, syllabus_prompt
from backend.services.providers.gemini_provider import get_gemini_client
from backend.services.providers import manager
from backend.services.streaming import event


def gemini_stream(instruction, contents, *, json_mode=False):
    client = get_gemini_client()
    if client is None:
        raise RuntimeError("Gemini is not configured")
    options = {
        "system_instruction": instruction,
        "http_options": types.HttpOptions(timeout=LLM_TIMEOUT_SECONDS * 1000),
    }
    if json_mode:
        options["response_mime_type"] = "application/json"
    return client.models.generate_content_stream(
        model=manager.gemini_provider.model_name,
        contents=contents,
        config=types.GenerateContentConfig(**options),
    )


class ReplyDeltas:
    """Hold possible control lines until they can be classified."""

    prefixes = (
        "ROUTE:",
        "SYSTEM INSTRUCTION:",
        "SYSTEM INSTRUCTIONS:",
        "INTERNAL INSTRUCTION:",
        "INTERNAL INSTRUCTIONS:",
        "INTERNAL RESPONSE:",
        "SUPPLIED USER CONTEXT:",
        "LANGUAGE:",
    )

    def __init__(self):
        self.pending = ""
        self.line_open = False
        self.hidden = False
        self.first = True

    def feed(self, text):
        output = []
        for char in text:
            if self.hidden:
                if char == "\n":
                    self.hidden = False
                    self.line_open = False
                continue
            if self.line_open:
                output.append(char)
                if char == "\n":
                    self.line_open = False
                continue
            self.pending += char
            candidate = self.pending.lstrip().upper()
            if self.first and OUT_OF_SCOPE_MARKER.startswith(candidate):
                continue
            if self.first and candidate.startswith(OUT_OF_SCOPE_MARKER):
                self.hidden = True
                self.pending = ""
                continue
            if any(candidate.startswith(prefix) for prefix in self.prefixes):
                self.hidden = True
                self.pending = ""
                continue
            if any(prefix.startswith(candidate) for prefix in self.prefixes):
                continue
            output.append(self.pending)
            self.pending = ""
            self.line_open = char != "\n"
            self.first = False
        return "".join(output)

    def finish(self):
        if self.first and OUT_OF_SCOPE_MARKER.startswith(self.pending.lstrip().upper()):
            return ""
        return self.pending


def assistant_events(data):
    if not GEMINI_API_KEY or GEMINI_API_KEY == "your_gemini_api_key":
        yield event("error", {"category": "config"})
        return
    instruction, contents = prepare_assistant_prompt(data)
    instruction += "\nPut any ROUTE directive on its own final line."
    deltas = ReplyDeltas()
    parts = []
    try:
        for chunk in gemini_stream(instruction, contents):
            reasons = [
                str(getattr(c, "finish_reason", None)).split(".")[-1]
                for c in (getattr(chunk, "candidates", None) or [])
            ]
            if any(
                r in {"SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT"} for r in reasons
            ):
                yield event("error", {"category": "moderated"})
                return
            text = getattr(chunk, "text", None) or ""
            parts.append(text)
            delta = deltas.feed(text)
            if delta:
                yield event("delta", {"text": delta})
        raw = "".join(parts)
        if raw.lstrip().startswith(OUT_OF_SCOPE_MARKER):
            yield event("done", {"reply": MESSAGES["out_of_scope"], "route": None, "refused": True})
            return
        reply, route = clean_reply(raw)
        if not reply:
            yield event("error", {"category": "malformed_response"})
            return
        tail = deltas.finish()
        if tail:
            yield event("delta", {"text": tail})
        yield event("done", {"reply": reply, "route": route, "refused": False})
    except Exception as error:
        yield event("error", {"category": classify_error(error)})


def syllabus_events(data):
    instruction, user_data = syllabus_prompt(data)
    emitted = False
    try:
        parts = []
        for chunk in gemini_stream(instruction, serialize_user_data(user_data), json_mode=True):
            text = getattr(chunk, "text", None) or ""
            if text:
                parts.append(text)
                emitted = True
                yield event("delta", {"text": text})
        result = SyllabusResponse.model_validate(extract_json("".join(parts))).model_dump()
    except Exception:
        # A fallback starts a new response; discard any incomplete JSON preview.
        if emitted:
            yield event("reset", {})
        try:
            result = manager.groq_provider.generate_syllabus(data)
        except Exception:
            yield event("error", {"category": "unavailable"})
            return
    yield event("done", {"data": result})
