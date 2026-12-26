#!/usr/bin/env node
const { execSync } = require('child_process');

// Run Prisma migration (you can pass a custom name if desired)
execSync('npx prisma migrate dev', { stdio: 'inherit' });