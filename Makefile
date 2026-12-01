# The Runlist API Postman collection, headless. `make help` lists the commands.
# Needs Node.js 22+; Docker for the dev stack.
SHELL := /bin/bash

.DEFAULT_GOAL := help
.PHONY: help install env test admin report stack-up stack-down stack-status stack-reset sweep lint act act-list clean

help: ## List the commands
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-13s\033[0m %s\n", $$1, $$2}'

install: ## Install Newman and the HTML reporter (package-lock.json)
	npm ci

env: ## Create .env, taking the admin credentials from ../restapi-spring-runlist/.env
	@test ! -f .env || { echo ".env already exists"; exit 1; }
	@{ echo "# Local settings (git-ignored). See .env.example."; \
	   grep -E '^BASE_URL=' .env.example; \
	   grep -E '^APP_ADMIN_(USERNAME|PASSWORD)=' ../restapi-spring-runlist/.env 2>/dev/null || grep -E '^APP_ADMIN_' .env.example; } > .env
	@chmod 600 .env && echo "Created .env (admin password copied, not shown)."

test: ## Run the collection: every endpoint but the Admin folder
	node run.js

admin: ## Run the collection with the Admin folder (changes the dev catalog until make stack-reset)
	node run.js --admin

report: ## Open the last HTML report
	open reports/report.html 2>/dev/null || xdg-open reports/report.html

# ---- dev stack (shared script with the sibling test repos) -------------------------------------
stack-up: ## Start the local dev stack (DB + API in Docker), or reuse it if it's running
	scripts/dev-stack.sh up

stack-down: ## Stop the dev stack (keeps the data)
	scripts/dev-stack.sh down

stack-status: ## Show the dev stack and whether the API answers
	scripts/dev-stack.sh status

stack-reset: ## Reload the seed and restart the API (removes the Admin folder's catalog rows)
	scripts/dev-stack.sh reset

sweep: ## Delete leftover test users (t<6 hex>.*) of interrupted runs (dev DB only)
	scripts/dev-stack.sh sweep

# ---- workflow ----------------------------------------------------------------------------------
lint: ## Lint the workflow (actionlint, yamllint, if installed)
	@command -v actionlint >/dev/null && actionlint || echo "actionlint not installed: skipped"
	@command -v yamllint >/dev/null && yamllint -s .github || echo "yamllint not installed: skipped"

act: ## Run the GitHub workflow locally with act (stack must be up)
	act workflow_dispatch -W .github/workflows/api-tests.yml --input admin=false --env-file .env --bind

act-list: ## Show the workflow's jobs as act sees them
	act workflow_dispatch -W .github/workflows/api-tests.yml -l

clean: ## Delete the reports
	rm -rf reports newman
