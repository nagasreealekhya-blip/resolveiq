# Getting Started

## Prerequisites

- **Node.js** 18.x LTS
- **Docker** and **Docker Compose**
- **PostgreSQL** (handled by Docker in this project)
- **Ollama** (for AI summarization, default endpoint `http://localhost:11434`)

## 1. Clone the repository

```bash
git clone <repo-url>
cd <repo-root>
```

## 2. Install dependencies

```bash
# Install root dependencies (if any)
npm install

# Install API dependencies
cd apps/api
npm install
cd ../../web
npm install
```

## 3. Start the Docker stack

```bash
docker compose up -d
```

This brings up PostgreSQL (port 5432) and the API container (port 3000). The API will wait for the DB to be ready.

## 4. Run Prisma migrations

```bash
cd apps/api
npx prisma migrate dev --name init   # creates tables
```

> **Tip:** If you make schema changes later, run `npx prisma migrate dev --name <description>` to generate a new migration.

## 5. Seed the database (optional but recommended)

```bash
cd apps/api/scripts
node seed.js
```

This creates a few sample users and tickets, which are useful for local development and Cypress tests.

## 5. Run the development servers

### API (NestJS)

```bash
cd ../../apps/api
npm run dev:server   # or `npm run dev:watch` for hot reload
```

The API will be available at `http://localhost:3000`.

### Web (Next.js)

```bash
cd ../../web
npm run dev
```

The web app will be available at `http://localhost:3000`. The `next.config.js` file proxies `/api/*` to the NestJS server, so you can use relative URLs.

## 6. Run the test suite

### Unit / Integration tests (API)

```bash
cd ../../apps/api
npm test
```

### End‑to‑end UI tests (Cypress)

```bash
cd ../../web
npm run cypress:open   # opens Cypress UI
# or
npm run cypress:run    # runs headless
```

Cypress tests are located under `apps/web/cypress/integration/`. The example test `incident.cy.ts` verifies the ticket list, navigation to detail, and the AI‑summary flow.

## 7. Linting & Formatting (optional)

```bash
# Run linting
cd apps/api
npm run lint

# Run formatting (if configured)
npm run lint:fix
```

## 8. Building for production

```bash
# Build API
cd ../../apps/api
npm run build

# Build web
cd ../../web
npm run build
```

You can then serve the built files with any static server (e.g., `docker run -p 80:80 nginx`).

---

### Quick Reference Commands

| Action | Command |
|--------|---------|
| Start DB & API | `docker compose up -d` |
| Run migrations | `npx prisma migrate dev --name <name>` |
| Seed data | `node apps/api/scripts/seed.js` |
| Start API | `npm run dev:server` (in `apps/api`) |
| Start web | `npm run dev` (in `web`) |
| Run unit tests | `npm test` (in `apps/api`) |
| Run Cypress UI tests | `npm run cypress:open` (in `web`) |
| Run Cypress headless | `npm run cypress:run` (in `web`) |

---

**Happy coding!** 🚀