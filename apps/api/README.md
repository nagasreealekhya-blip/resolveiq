# Incident Ticketing Module

This module provides a complete incident‑ticketing workflow for the AI‑Powered IT Service Management platform.

## Features
- **CRUD** operations for tickets (create, read, update, close)
- **Role‑based access control** (`incident:manage` permission)
- **Audit logging** of ticket state changes
- **AI‑assisted summarization** using Ollama (with graceful fallback)
- **Paginated list** and **detail view** in the front‑end
- **Dockerized** for consistent local development

## Prerequisites
- Node.js 18+ (LTS)
- Docker & Docker Compose
- PostgreSQL (used via Docker Compose)
- Ollama running locally (default `http://localhost:11434`)

## Setup

```bash
# 1️⃣ Clone the repo (if you haven't already)
git clone <repo-url>
cd <repo-root>

# 2️⃣ Start the stack (API, DB) with Docker Compose
docker compose up -d

# 3️⃣ Run Prisma migrations
cd apps/api
npx prisma migrate dev --name init   # creates the tables

# 4️⃣ Start the NestJS API in watch mode
npm run start:dev   # or whatever script you use (e.g., `nest start --watch`)

# 5️⃣ Start the Next.js front‑end
cd ../../web
npm run dev
```

The API will be reachable at `http://localhost:3000`.  
The front‑end will proxy `/api/*` to the NestJS server, so you can open `http://localhost:3000/tickets` in your browser.

## Environment Variables (API)

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string (e.g., `postgresql://postgres:password@db:5432/itsm`) |
| `NODE_ENV` | Typically `development` or `production` |
| `JWT_SECRET` | Strong secret for signing JWTs (keep it out of source control) |
| `ACCESS_TOKEN_TTL` | Token lifetime in seconds (optional) |

## API Endpoints

| Method | Path | Description | Auth Required |
|--------|------|-------------|---------------|
| `POST` | `/tickets` | Create a new ticket | ✅ (`incident:manage`) |
| `GET` | `/tickets` | List all tickets (paginated) | ✅ (any authenticated user) |
| `GET` | `/tickets/:id` | Get a single ticket | ✅ |
| `PATCH` | `/tickets/:id` | Update ticket fields (status, assignee, etc.) | ✅ (`incident:manage`) |
| `POST` | `/tickets/:id/summary` | Get AI‑generated summary (or fallback) | ✅ (`incident:manage`) |

## Testing

Unit tests are written with Jest and can be run with:

```bash
cd apps/api
npm test
```

End‑to‑end UI tests are written with Cypress (located under `apps/web/cypress`). Run them with:

```bash
cd ../../web
npm run cypress:open   # or `npm run cypress:run` for headless
```

## Docker

The API is containerized via the `Dockerfile` in `apps/api`. To build and run the container locally:

```bash
docker build -t incident-ticketing-api .
docker run -p 3000:3000 \
  -e DATABASE_URL=postgresql://postgres:password@host.docker.internal:5432/itsm \
  -e NODE_ENV=development \
  incident-ticketing-api
```

(Replace `host.docker.internal` with the actual host IP if needed.)

## Documentation

OpenAPI (Swagger) spec is automatically generated from the NestJS decorators and can be viewed at:

```
http://localhost:3000/api-json
```

## Future Enhancements
- Add pagination metadata to list endpoints.
- Implement full comment CRUD with AI summarization per comment.
- Add webhook notifications for ticket status changes.
- Provide a GraphQL gateway for more flexible queries.

---

**Happy hacking!** 🚀