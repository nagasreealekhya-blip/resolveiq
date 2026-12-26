#!/usr/bin/env node
const { PrismaClient } = require('@prisma/client')

const prisma = new PrismaClient()

async function main() {
  // Create a few sample users (owners)
  const owner1 = await prisma.user.upsert({
    where: { email: 'alice@example.com' },
    update: {},
    create: {
      email: 'alice@example.com',
      name: 'Alice Owner',
    },
  })

  const owner2 = await prisma.user.upsert({
    where: { email: 'bob@example.com' },
    update: {},
    create: {
      email: 'bob@example.com',
      name: 'Bob Owner',
    },
  })

  // Create sample tickets
  const ticket1 = await prisma.ticket.create({
    data: {
      title: 'Sample ticket 1',
      description: 'This is a sample ticket for demonstration.',
      status: 'OPEN',
      owner: { connect: { id: owner1.id } },
    },
  })

  const ticket2 = await prisma.ticket.create({
    data: {
      title: 'Sample ticket 2',
      description: 'Another sample ticket.',
      status: 'IN_PROGRESS',
      owner: { connect: { id: owner2.id } },
      assignee: { connect: { id: owner1.id } }, // Bob assigned to Alice's ticket
    },
  })

  console.log('Seed complete!')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })