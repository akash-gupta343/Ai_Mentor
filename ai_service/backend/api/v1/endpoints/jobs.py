from fastapi import APIRouter, Path, Response
from backend import config
from backend.services.job_tracker import get_job_status, get_transcript_content
from backend.services.media_processor import BASE_DIR

router = APIRouter()

ACTIVE_JOB_STATUSES = frozenset({"queued", "processing"})


@router.get("/status/{job_id}")
def get_status(
    response: Response,
    job_id: str = Path(..., min_length=1, max_length=150, pattern=r"^[\w-]+$"),
):
    payload = get_job_status(job_id)
    if payload.get("status") in ACTIVE_JOB_STATUSES:
        response.headers["Retry-After"] = str(config.JOB_STATUS_RETRY_AFTER_SECONDS)
    return payload


@router.get("/transcript/{filename}")
def get_transcript(
    filename: str = Path(
        ...,
        min_length=6,
        max_length=200,
        pattern=r"^[\w-]+\.txt$",
    )
):
    return get_transcript_content(BASE_DIR, filename)
