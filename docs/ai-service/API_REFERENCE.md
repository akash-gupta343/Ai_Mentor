# AI service API reference

Start the service with `npm run dev:ai` from the repository root. See the [AI service README](../../ai_service/README.md) for configuration.

## Authentication and schemas

The development server listens at `http://127.0.0.1:8000`. Use [Swagger UI](http://127.0.0.1:8000/docs), [ReDoc](http://127.0.0.1:8000/redoc), or the [OpenAPI schema](http://127.0.0.1:8000/openapi.json) to inspect parameters, JSON fields and response models.

The OAuth middleware protects these documentation URLs, the file mounts and all API routes except `GET /` and preflight requests. Send `Authorization: Bearer <access-token>` with the configured scope (default `ai:access`). The middleware runs before route handling, so check it alongside the generated schema. Missing or invalid tokens return 401, insufficient scope returns 403, and missing OAuth configuration or an unavailable identity provider can return 503.

Server-side callers must also supply `X-Service-Key` for `/assistant/chat` and `/chunk-text`. Keep this credential on the server.

## HTTP endpoints

| Method | Route                    | Purpose                                                       |
| ------ | ------------------------ | ------------------------------------------------------------- |
| GET    | `/`                      | Confirm the application responds without testing dependencies |
| GET    | `/voices`                | List available narration voices                               |
| POST   | `/generate-syllabus`     | Generate modules and lessons                                  |
| POST   | `/generate-quiz`         | Create multiple-choice questions                              |
| POST   | `/generate-flashcards`   | Generate study cards                                          |
| POST   | `/explain-code`          | Explain, debug or optimize code                               |
| POST   | `/generate`              | Queue lesson generation                                       |
| GET    | `/status/{job_id}`       | Retrieve generation status                                    |
| GET    | `/transcript/{filename}` | Retrieve transcript content                                   |
| POST   | `/generate-summary`      | Summarize a transcript                                        |
| POST   | `/assistant/chat`        | Generate an assistant response                                |
| POST   | `/chunk-text`            | Split text into chunks with document metadata                 |

## Static file mounts

| Method | Route                           | Purpose                               |
| ------ | ------------------------------- | ------------------------------------- |
| GET    | `/video-stream/{filename}`      | Access local video and subtitle files |
| GET    | `/transcript-stream/{filename}` | Access a local transcript file        |

File availability depends on generation and cleanup. A local file may no longer be available after upload.
