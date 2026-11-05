"""FastAPI application entry point."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import astrology, guardrails, health, intake, matching

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

# Never log message content. PII minimization is a log-format decision, not
# something to remember at each call site.
logging.getLogger("app.llm").setLevel(logging.WARNING)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    logging.info("ai-platform starting")
    yield
    logging.info("ai-platform shutting down")


app = FastAPI(
    title="popelry AI Platform",
    version="0.1.0",
    description=(
        "AI orchestration for popelry. Intake, matching, translation, summary. "
        "AI output is always a proposal: the backend re-validates before anything persists."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001"],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id", "X-Correlation-Id"],
)

app.include_router(health.router, tags=["health"])
app.include_router(intake.router, prefix="/internal/v1", tags=["intake"])
# Ranking is separate from intake on purpose: classification and matching have
# different failure modes. Intake needs a model, so it can be rate limited or
# degraded on a provider outage; matching is arithmetic over the backend's own
# data, so it keeps working when every LLM provider is down. Composing them into
# one endpoint would make the second fail whenever the first did.
app.include_router(matching.router, prefix="/internal/v1", tags=["matching"])
# Astrology (horoscope, kundli, match, report) is deterministic arithmetic, so it
# lives under the same internal prefix as intake — clients reach it through the
# backend or the web server, never directly — and it keeps working with every
# LLM provider down.
app.include_router(astrology.router, prefix="/internal/v1/astrology", tags=["astrology"])
# Guardrail coverage counts (G5). Internal like intake: the counts name kinds,
# never values, so the endpoint cannot leak what it is measuring.
app.include_router(guardrails.router, prefix="/internal/v1", tags=["guardrails"])


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    # Log the correlation id, return a generic message. Never leak a traceback,
    # SQL, or an internal hostname to a client.
    logging.exception(
        "unhandled error correlation_id=%s", getattr(request.state, "correlation_id", None)
    )
    return JSONResponse(status_code=500, content={"error": {"code": "INTERNAL_ERROR"}})
