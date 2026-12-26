/// <reference types="cypress" />

describe('Incident Ticketing UI', () => {
  beforeEach(() => {
    // Visit the tickets page before each test
    cy.visit('/tickets')
  })

  it('should display the ticket list', () => {
    cy.get('ul').should('exist')
    cy.get('li').should('have.length.greaterThan', 0)
  })

  it('should navigate to ticket detail and show AI summary', () => {
    // Assume there is at least one ticket with a known title
    cy.get('ul li').first().as('firstTicket')
    cy.get('@firstTicket').click()

    // Verify we are on the detail page
    cy.url().should('include', '/tickets/')
    cy.get('h2').should('contain', 'Sample ticket') // adjust to actual title

    // Click the AI summarize button
    cy.get('button').contains('Summarize with AI').click()

    // Wait for the AI request and verify summary appears
    cy.get('p').contains('AI Summary:').should('exist')
    cy.get('p').contains('AI Summary:').should('not.be.empty')
  })
})