from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from backend.schemas.lessons import SyllabusRequest
from backend.services.providers import manager as provider_manager
from backend.services.model_streams import syllabus_events
from backend.services.streaming import SSE_HEADERS

router = APIRouter()


@router.post("/generate-syllabus")
def generate_syllabus(data: SyllabusRequest, request: Request = None):
    """
    Generate a structured course syllabus using AI.

    Tries Gemini first and falls back to Groq if Gemini fails.
    This endpoint is synchronous and may take several seconds to complete.

    Returns:
        A JSON object containing generated modules and lessons,
        or an error message if both AI providers fail.
    """
    if request and "text/event-stream" in request.headers.get("accept", ""):
        return StreamingResponse(
            syllabus_events(data), media_type="text/event-stream", headers=SSE_HEADERS
        )
    return provider_manager.generate_syllabus(data)
