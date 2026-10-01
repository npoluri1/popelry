# syntax=docker/dockerfile:1.7
# Wheels built once, into a layer the application never has to rebuild.

FROM python:3.12-slim-bookworm AS build
# The venv must be created at the same absolute path it ends up at in the
# runtime stage. uv writes the interpreter path into every console script's
# shebang (e.g. `#!/app/.venv/bin/python`); building under /build and copying to
# /app leaves shebangs pointing at a directory that does not exist in the
# runtime image, so `uvicorn` dies with "no such file or directory".
WORKDIR /app

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

COPY --from=ghcr.io/astral-sh/uv:0.5.1 /uv /usr/local/bin/uv

# Project files only, so the dependency layer caches independently of source.
COPY pyproject.toml uv.lock* ./

# `--no-dev` matters: test tooling in a production image is tooling an attacker
# can use.
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project

COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev

# ---------------------------------------------------------------------------

FROM python:3.12-slim-bookworm AS runtime

# No compiler, no git, no build tooling. curl is for the healthcheck only.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 1001 --no-create-home aiuser

WORKDIR /app

COPY --from=build --chown=aiuser:aiuser /app /app

USER aiuser
EXPOSE 8000

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PATH="/app/.venv/bin:$PATH"

# One worker per container. Scale with containers, not processes: a single
# process makes a runaway request visible instead of spread across N.
ENV WEB_CONCURRENCY=1

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://localhost:8000/health || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
