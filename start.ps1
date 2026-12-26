<# 
.SYNOPSIS
Starts the full development environment: Docker Compose, Prisma migrations, seed data, and launches API & web servers.

.NOTES
- Run this script from the project root (where docker-compose.yml lives).
- Requires Docker, Docker Compose, Node.js, and Ollama (for AI).
#>

# 1. Start Docker Compose (detached)
Write-Host "Starting Docker Compose..."
docker compose up -d

# Give containers a moment to start
Start-Sleep -Seconds 10

# 2. Run Prisma migrations
Write-Host "Running Prisma migrations..."
cd apps\api
npx prisma migrate dev --name init

# 3. Seed the database (creates sample users & tickets)
Write-Host "Seeding database..."
cd ..\scripts
node seed.js

# 4. Start API server (background)
Write-Host "Starting API server..."
Start-Process -FilePath "npm" -ArgumentList "run dev:server" -WorkingDirectory "apps\api" -NoNewWindow -PassThru | Out-Null

# 5. Start Next.js web server (background)
Write-Host "Starting Next.js web server..."
Start-Process -FilePath "npm" -ArgumentList "run dev" -WorkingDirectory "web" -NoNewWindow -PassThru | Out-Null

# 6. Optional: Open the UI in the default browser after a short delay
Start-Sleep -Seconds 15

Write-Host "Environment is ready! Open http://localhost:3000 in your browser."