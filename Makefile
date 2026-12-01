# Runlist API tests (Postman / Newman). `make help` lists the commands; docs/RUNNING.md explains them.
# Needs Node.js 22+ and Docker (for the dev stack).
SHELL := /bin/bash
PARALLEL ?= 4
RUN := node scripts/run.js --parallel $(PARALLEL)
REPORT := reports/allure-report/index.html

.DEFAULT_GOAL := help
.PHONY: help install env build check-build stack-up stack-down stack-status stack-reset sweep \
        test smoke regression full green area one admin serial list selftest coverage \
        report serve open lint format pipeline act act-list newman clean

help: ## List the commands
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-13s\033[0m %s\n", $$1, $$2}'

install: ## Install the pinned dependencies (package-lock.json)
	npm ci

env: ## Create .env, taking the admin credentials from ../restapi-spring-runlist/.env
	@test ! -f .env || { echo ".env already exists"; exit 1; }
	@{ echo "# Local settings (git-ignored). See .env.example."; \
	   grep -E '^BASE_URL=' .env.example; \
	   grep -E '^APP_ADMIN_(USERNAME|PASSWORD)=' ../restapi-spring-runlist/.env 2>/dev/null || grep -E '^APP_ADMIN_' .env.example; } > .env
	@chmod 600 .env && echo "Created .env (admin password copied, not shown)."

# ---- collections --------------------------------------------------------------------------------
build: ## Build the Postman collections from src/ into collection/ (commit them)
	node scripts/build.js

check-build: ## Fail when collection/ is out of date with src/
	node scripts/build.js --check

# ---- dev stack ---------------------------------------------------------------------------------
stack-up: ## Start the local dev stack (DB + API in Docker), or reuse it if it's running
	scripts/dev-stack.sh up

stack-down: ## Stop the dev stack (keeps the data)
	scripts/dev-stack.sh down

stack-status: ## Show the dev stack and whether the API answers
	scripts/dev-stack.sh status

stack-reset: ## Reload the seed and restart the API (also removes the admin cases' catalog rows)
	scripts/dev-stack.sh reset

sweep: ## Delete leftover test users of interrupted runs (dev DB only)
	scripts/dev-stack.sh sweep

# ---- tests (Newman, parallel shards) ------------------------------------------------------------
test: ## Everything but the opt-in admin cases (the default run)
	$(RUN)

smoke: ## p1: every H1 (each endpoint's happy path)
	$(RUN) --include p1

regression: ## p1 + p2: every build
	$(RUN) --include p1ORp2

full: ## Everything, admin included (needs APP_ADMIN_PASSWORD; leaves catalog rows)
	$(RUN) --admin

green: ## Everything except admin and the known API differences (docs/FINDINGS.md)
	$(RUN) --exclude known-issue

area: ## One area: make area AREA=playlists (auth, account, users, tracks, catalog, cross…)
	$(RUN) --include $(AREA)

one: ## One case or endpoint by ID: make one CASE=T-PL-01-H1 (or CASE=T-PL-01)
	$(RUN) --case $(CASE)

admin: ## Only the admin cases (opt-in)
	$(RUN) --include admin

serial: ## Only the cases that compare shared counters
	$(RUN) --include serial

list: ## List the cases a selection picks: make list INCLUDE=playlistsANDhappy
	node scripts/run.js --list $(if $(INCLUDE),--include $(INCLUDE),) --admin

newman: build ## The committed collection with plain Newman, as in the Postman app (no tags, no shards)
	npx newman run collection/runlist-api-tests.postman_collection.json \
	  -e environment/runlist-dev.postman_environment.json --reporters cli

selftest: ## The framework's own tests (no API needed)
	node --test selftest/

coverage: ## Map every design case to its Postman case (docs/COVERAGE.md)
	node scripts/coverage.js --write docs/COVERAGE.md

# ---- reports -----------------------------------------------------------------------------------
report: ## Build the Allure 3 report from the last run (reports/allure-report)
	npx --yes allure@3 generate reports/allure-results
	@echo "Open: $(REPORT)   Newman's own: reports/html/*.html"

serve: report ## Build the Allure report and open it
	@$(MAKE) --no-print-directory open

open: ## Open the last built Allure report
	open $(REPORT) 2>/dev/null || xdg-open $(REPORT)

# ---- quality -----------------------------------------------------------------------------------
lint: ## ESLint (source, cases, scripts) + yamllint and actionlint (workflow), if installed
	npx eslint .
	@command -v yamllint >/dev/null && yamllint -s .github || echo "yamllint not installed: skipped"
	@command -v actionlint >/dev/null && actionlint || echo "actionlint not installed: skipped"

format: ## Fix what ESLint can fix
	npx eslint . --fix

# ---- pipeline ----------------------------------------------------------------------------------
pipeline: ## Run the CI pipeline locally: checks, self-tests, stack, tests, reports, gate
	scripts/pipeline.sh

act: ## Run the GitHub workflow itself locally with act (stack must be up); results land in reports/
	act workflow_dispatch -W .github/workflows/api-tests.yml \
	  --input include="$(INCLUDE)" --input admin=false \
	  --env-file .env --bind

act-list: ## Show the workflow's jobs as act sees them
	act workflow_dispatch -W .github/workflows/api-tests.yml -l

clean: ## Delete reports
	rm -rf reports newman
