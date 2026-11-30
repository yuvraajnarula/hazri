# Hazri — convenience targets. Hindi names first, English aliases after.
.PHONY: shuru up band down jaanch test safai clean logs

shuru up:        ## start Hazri on http://localhost:3000
	docker compose up --build -d
	@echo "Ledger tayyar hai -> http://localhost:$${HAZRI_PORT:-3000}"

band down:       ## stop and remove the container
	docker compose down

jaanch test:     ## run the test suites in a throwaway container
	docker compose --profile test run --rm test

logs:            ## follow the container logs
	docker compose logs -f hazri

safai clean:     ## stop and remove the image too
	docker compose down --rmi local --remove-orphans
