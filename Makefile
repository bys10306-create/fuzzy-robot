# Football Academy Analyzer — developer shortcuts.
# Works on Linux/macOS and on Windows with GNU make (e.g. choco install make).
# Every target has an equivalent pnpm/python command listed in README.md.

SHELL := /bin/sh
PNPM  ?= corepack pnpm
PY    ?= python

.PHONY: help install dev build test lint format vision-test vision-serve \
        up down logs apps-up apps-down e2e clean

help:
	@echo "Targets:"
	@echo "  install       Install JS dependencies (pnpm install)"
	@echo "  dev           Run API + Web in watch mode"
	@echo "  build         Build all JS/TS projects"
	@echo "  test          Run JS/TS tests"
	@echo "  lint          Type-check all JS/TS projects"
	@echo "  format        Format with Prettier"
	@echo "  vision-test   Run Python vision tests"
	@echo "  vision-serve  Start the vision FastAPI service"
	@echo "  up            Start infrastructure (Postgres, Redis, MinIO, Keycloak)"
	@echo "  down          Stop infrastructure"
	@echo "  logs          Follow infrastructure logs"
	@echo "  apps-up       Build and start api + web + vision in Docker"
	@echo "  apps-down     Stop the Docker apps"
	@echo "  clean         Remove build outputs and caches"

install:
	$(PNPM) install

dev:
	$(PNPM) dev

build:
	$(PNPM) build

test:
	$(PNPM) test

lint:
	$(PNPM) lint

format:
	$(PNPM) format

vision-test:
	cd services/vision && $(PY) -m pytest -q

vision-serve:
	cd services/vision && $(PY) -m uvicorn service:app --reload --port 8000

up:
	$(PNPM) infra:up

down:
	$(PNPM) infra:down

logs:
	$(PNPM) infra:logs

apps-up:
	$(PNPM) apps:up

apps-down:
	$(PNPM) apps:down

clean:
	$(PNPM) clean
	rm -rf apps/*/dist apps/web/.next libs/*/dist
	find services/vision -name __pycache__ -type d -prune -exec rm -rf {} +
	rm -rf services/vision/.pytest_cache services/vision/.ruff_cache
