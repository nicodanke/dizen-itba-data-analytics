.PHONY: help install run local up down stop logs restart

KEYFILE ?= $(CURDIR)/keyfile.json
PROJECT ?= tp-integrador-493700
BQ_LOCATION ?= southamerica-east1

help: ## Show available commands
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install Node dependencies (npm install)
	npm install

run: install ## Run the app locally (needs keyfile.json for BigQuery)
	GOOGLE_APPLICATION_CREDENTIALS=$(KEYFILE) GOOGLE_CLOUD_PROJECT=$(PROJECT) BQ_LOCATION=$(BQ_LOCATION) npm start

local: run ## Alias for run

up: ## Build and start the stack with Docker (detached)
	docker compose up --build -d

down: ## Stop and remove Docker containers
	docker compose down

stop: down ## Alias for down

logs: ## Follow Docker Compose logs
	docker compose logs -f

restart: down up ## Rebuild and restart Docker stack
