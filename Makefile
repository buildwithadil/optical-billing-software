# Node 26.0.0; install once online, then all test/check targets use local tools.
# Full usage and runner environment variables: scripts/release-local.mjs header.
SHELL := /bin/sh
.DEFAULT_GOAL := help
.PHONY: help runtime install test typecheck build start release-local docker-build docker-run

help:
	@echo 'make install       Locked npm ci (network needed once)'
	@echo 'make test          Offline unit tests and runner syntax check'
	@echo 'make typecheck     Offline Worker and web typechecks'
	@echo 'make build         Disposable web build and isolated Wrangler dry-run'
	@echo 'make start         Disposable local app; supply SETUP_TOKEN in environment'
	@echo 'make release-local Fresh + upgraded D1 readiness; local Chromium required'
	@echo 'make docker-build  Build Linux image (Node 26.0.0 + npm ci)'
	@echo 'make docker-run    Ephemeral local app at localhost:8787; supply SETUP_TOKEN'

runtime:
	@node -e 'if (process.versions.node !== "26.0.0") { console.error("Node 26.0.0 is required; see .nvmrc"); process.exit(1); }'

install: runtime
	npm ci --no-audit --no-fund

test: runtime
	node --check scripts/release-local.mjs
	npm --offline test

typecheck: runtime
	npm --offline run typecheck

build: runtime
	node scripts/release-local.mjs build

start: runtime
	node scripts/release-local.mjs start

release-local: test typecheck
	node scripts/release-local.mjs release

docker-build:
	docker build --tag optical-pos-local .

docker-run:
	@test -n "$$SETUP_TOKEN" || { echo 'Set SETUP_TOKEN in the environment first'; exit 1; }
	docker run --rm --init --publish 127.0.0.1:8787:8787 --env SETUP_TOKEN optical-pos-local
