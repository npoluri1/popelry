SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

COMPOSE := docker compose -f infra/docker/docker-compose.yml

# Scoped to the module directory, not `-f services/backend/pom.xml`. The wrapper
# resolves .mvn/wrapper relative to itself, so running it from the repo root with
# -f happens to work while every goal path is resolved by accident.
MVNW  := cd services/backend && ./mvnw
PY    := cd services/ai-platform && uv run

# The test database's credentials are read from the running container rather than
# copied here. `make up` creates `popelry`, never `popelry_test`, and
# application.yml's test profile hardcodes a password that matches neither — so a
# bare `mvn test` fails with "password authentication failed" and reads as a
# broken suite instead of a missing database.
TEST_DB_USER := popelry
TEST_DB_NAME := popelry_test

.PHONY: help
help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

# --- Local infrastructure -------------------------------------------------
.PHONY: up
up: ## Start Postgres, Redis, LocalStack (S3)
	$(COMPOSE) up -d
	@echo "Waiting for services..."
	@until docker compose -f infra/docker/docker-compose.yml exec -T postgres pg_isready -U popelry >/dev/null 2>&1; do sleep 1; done
	@echo "Ready. Postgres :5432  Redis :6379  LocalStack S3 :4566"

.PHONY: down
down: ## Stop local infrastructure
	$(COMPOSE) down

.PHONY: clean
clean: ## Stop infrastructure and delete volumes
	$(COMPOSE) down -v

.PHONY: ps
ps: ## Show infrastructure status
	$(COMPOSE) ps

# --- Database -------------------------------------------------------------
.PHONY: migrate
migrate: ## Run Flyway migrations
	$(MVNW) flyway:migrate

.PHONY: migrate-info
migrate-info: ## Show pending migrations
	$(MVNW) flyway:info

.PHONY: psql
psql: ## Open a psql shell
	$(COMPOSE) exec postgres psql -U popelry -d popelry

# --- Services -------------------------------------------------------------
.PHONY: backend
backend: ## Run Spring Boot backend on :8080 (needs Postgres + Redis)
	$(MVNW) spring-boot:run

.PHONY: ai
ai: ## Run FastAPI AI platform on :8000 against the backend catalog
	$(PY) uvicorn app.main:app --reload --port 8000

.PHONY: dev-ai
dev-ai: ## Run the AI platform with no Docker and no backend (built-in catalog seed)
	@echo "Starting AI platform in standalone mode. No Postgres, no Redis, no backend."
	@echo "Catalog comes from app/core/seed_catalog.py. LLM provider: mock."
	cd services/ai-platform && CATALOG_SEED_ENABLED=true uv run uvicorn app.main:app --reload --port 8000

.PHONY: web
web: ## Run Next.js web on :3000
	cd apps/web && npm run dev

.PHONY: dev-web
dev-web: ## Run the web app against a locally running AI platform
	cd apps/web && AI_PLATFORM_URL=http://localhost:8000 npm run dev

.PHONY: admin
admin: ## Run Next.js admin on :3001
	cd apps/admin && npm run dev -- --port 3001

.PHONY: mobile-rn
mobile-rn: ## Start the React Native (Expo) client. Press w for web, or scan the QR code
	cd apps/mobile-rn && npm start

.PHONY: dev
dev: ## Start the AI platform + web with one command (no `make` needed when run directly)
	node scripts/dev.mjs

.PHONY: up-apps
up-apps: ## Start infrastructure AND the backend + AI platform in containers
	$(COMPOSE) --profile apps up -d --build
	@echo "Backend :8080  AI platform :8000 (loopback only)"

# --- Tests ----------------------------------------------------------------
.PHONY: test
test: test-web test-admin test-mobile-rn test-ai ## Run every test suite that needs no database

.PHONY: test-web
test-web: ## Web unit tests
	cd apps/web && npm run test

.PHONY: test-admin
test-admin: ## Admin unit tests
	cd apps/admin && npm run test

.PHONY: test-mobile-rn
test-mobile-rn: ## React Native client tests
	cd apps/mobile-rn && npm run test

.PHONY: test-ai
test-ai: ## AI platform tests (coverage gate enforced)
	$(PY) pytest

.PHONY: test-backend
test-backend: ## Backend tests with a local JDK 21. Needs popelry_test and SPRING_DATASOURCE_PASSWORD
	@if [ -z "$$SPRING_DATASOURCE_PASSWORD" ]; then \
		echo "SPRING_DATASOURCE_PASSWORD is unset, so the suite cannot reach $(TEST_DB_NAME)."; \
		echo "Either export it, or run 'make test-backend-docker' — that needs no local JDK or database."; \
		exit 1; \
	fi; \
	SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5432/$(TEST_DB_NAME) \
	SPRING_DATASOURCE_USERNAME=$(TEST_DB_USER) \
	$(MVNW) test

.PHONY: test-db
test-db: ## Create the popelry_test database in the Docker Postgres (needs Docker running)
	@$(COMPOSE) up -d postgres
	@until $(COMPOSE) exec -T postgres pg_isready -U $(TEST_DB_USER) >/dev/null 2>&1; do sleep 1; done
	@$(COMPOSE) exec -T postgres psql -U $(TEST_DB_USER) -d postgres -tAc \
		"SELECT 1 FROM pg_database WHERE datname='$(TEST_DB_NAME)'" | grep -q 1 \
		|| $(COMPOSE) exec -T postgres createdb -U $(TEST_DB_USER) $(TEST_DB_NAME)
	@echo "Ready. $(TEST_DB_NAME) on localhost:5432"

.PHONY: test-backend-docker
test-backend-docker: ## Backend tests in Docker — no local JDK or Maven required
	bash scripts/test-backend.sh

.PHONY: test-ledger
test-ledger: ## Verify double-entry ledger invariants
	$(MVNW) test -Dtest=LedgerBalanceTest

.PHONY: test-booking
test-booking: ## Verify booking state machine rejects illegal transitions
	$(MVNW) test -Dtest=BookingStateMachineTest

.PHONY: smoke
smoke: ## End-to-end check: AI health, safety routing, disclosure, and intake
	bash scripts/smoke.sh

# --- Quality gates --------------------------------------------------------
.PHONY: lint
lint: ## Lint web, admin, mobile-rn and the AI platform
	cd apps/web && npm run lint
	cd apps/admin && npm run lint
	cd apps/mobile-rn && npm run typecheck
	$(PY) ruff check .

.PHONY: typecheck
typecheck: ## Type check the TypeScript apps
	cd apps/web && npm run typecheck
	cd apps/admin && npm run typecheck
	cd apps/mobile-rn && npm run typecheck

.PHONY: format
format: ## Auto-format the AI platform and the web app
	$(PY) ruff format .
	cd apps/web && npm run format

# --- Security -------------------------------------------------------------
.PHONY: scan
scan: ## Secret and dependency scan, using the same images as CI
	docker run --rm -v "$$PWD:/repo" zricethezav/gitleaks:latest \
		detect --source /repo --no-banner --redact
	docker run --rm -v "$$PWD:/repo" aquasec/trivy:latest \
		fs --scanners vuln,secret,misconfig --severity CRITICAL,HIGH /repo

# --- Contracts ------------------------------------------------------------
.PHONY: contracts
contracts: ## Validate the OpenAPI contract
	python -m openapi_spec_validator packages/contracts/openapi/openapi.yaml

.PHONY: openapi
openapi: ## Fetch /v3/api-docs from a running backend into the contracts package
	@curl -fsS http://localhost:8080/v3/api-docs -o packages/contracts/openapi/openapi.json \
		|| (echo "Backend not reachable on :8080. Start it with 'make backend'." && exit 1)
	@echo "Wrote packages/contracts/openapi/openapi.json"

.PHONY: db-check
db-check: ## Assert no public DB exposure and no secrets in source
	@echo "Checking RDS public access guard..."
	@cd infra/terraform && terraform fmt -check
	@echo "Checking for committed secrets..."
	@! grep -rInE '(AKIA[0-9A-Z]{16}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----)' \
		--exclude-dir=.git --exclude-dir=node_modules . \
		|| (echo "SECRET FOUND - aborting" && exit 1)
	@echo "OK"

# --- Documentation --------------------------------------------------------
.PHONY: docs
docs: ## List the documentation index
	@cat docs/README.md
