# ResolveIQ Redis Failover Test Procedure

Tests that the API degrades gracefully when Redis is unavailable and recovers when it returns.
Required for the multi-instance deployment story (Task 4 remaining gap in MASTER_10_OF_10_ROADMAP.md).

## Prerequisites

- Staging environment deployed with Redis (`docs/operations/STAGING_DEPLOY.md`)
- `REDIS_URL` set to a Redis instance that can be stopped/started
- API running with `NODE_ENV=production`

## Test 1: Redis Outage → In-Memory Degradation

### Step 1: Verify Redis is healthy
```bash
curl -s http://localhost:4000/api/v1/metrics -H "Authorization: Bearer $METRICS_TOKEN" | grep resolveiq_redis_up
# Expected: resolveiq_redis_up 1
```

### Step 2: Stop Redis
```bash
docker compose -f docker-compose.yml --profile observability stop redis
# or: redis-cli shutdown nosave
```

### Step 3: Verify API continues operating
```bash
# Rate limiting should still work (in-memory per-process)
curl -s -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@resolveiq.local","password":"Admin@12345"}'
# Expected: 201 (login works)

# SSE notifications should fall back to polling
curl -s -N http://localhost:4000/api/v1/notifications/stream \
  -H "Cookie: access_token=..." \
  --max-time 5
# Expected: 200 text/event-stream with keep-alive ping

# Metrics should show redis_down
curl -s http://localhost:4000/api/v1/metrics -H "Authorization: Bearer $METRICS_TOKEN" | grep resolveiq_redis_up
# Expected: resolveiq_redis_up 0
```

### Step 4: Verify in-memory rate limiting works independently per instance
```bash
# Make more requests than the per-instance limit
for i in $(seq 1 350); do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:4000/api/v1/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"nonexistent@test.local","password":"wrong"}'
done | sort | uniq -c
# Expected: mix of 201/401 and 429 (rate limited), not all 500
```

## Test 2: Redis Recovery

### Step 1: Restart Redis
```bash
docker compose -f docker-compose.yml --profile observability start redis
# or: redis-server --daemonize yes
```

### Step 2: Verify recovery
```bash
curl -s http://localhost:4000/api/v1/metrics -H "Authorization: Bearer $METRICS_TOKEN" | grep resolveiq_redis_up
# Expected: resolveiq_redis_up 1 (within 60s of Redis returning)

# Permission claims cache should repopulate from Redis
# Rate limiting should be shared across instances again
```

## Test 3: Cross-Instance SSE Fan-Out (Two API Instances)

### Step 1: Start two API instances
```bash
# Instance 1
PORT=4000 REDIS_URL=redis://redis:6379 node dist/main.js &

# Instance 2  
PORT=4001 REDIS_URL=redis://redis:6379 node dist/main.js &
```

### Step 2: Subscribe to SSE on Instance 1
```bash
curl -s -N http://localhost:4000/api/v1/notifications/stream \
  -H "Cookie: access_token=..." &
SSE_PID=$!
```

### Step 3: Create a notification from Instance 2
```bash
curl -s -X POST http://localhost:4001/api/v1/notifications \
  -H "Cookie: access_token=..." \
  -H "Content-Type: application/json" \
  -d '{"userId":"...","type":"test","title":"Fan-out test","body":"Cross-instance delivery"}'
```

### Step 4: Verify SSE on Instance 1 receives the event
```bash
# Expected: text/event-stream message with the notification
# Kill the SSE process when done
kill $SSE_PID
```

## Expected Results

| Test | Redis Down | Redis Recovered |
|------|-----------|-----------------|
| API responds | 200 | 200 |
| Rate limiting works | Yes (per-process) | Yes (shared) |
| SSE works | Yes (polling fallback) | Yes (Redis pub/sub) |
| `resolveiq_redis_up` | 0 | 1 |
| No data loss | Yes (rows are source of truth) | Yes |
| Cross-instance fan-out | N/A | Yes |

## Known Limitation

With several API instances, a client may miss a push from another instance during Redis outage. The web client's bounded polling (every 30s after 3 errors) covers this gap. Redis pub/sub is the documented extension point for cross-instance delivery when Redis is healthy.