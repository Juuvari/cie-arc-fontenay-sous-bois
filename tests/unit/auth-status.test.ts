import { describe, it, expect } from 'vitest'
import { destinationFor } from '@/lib/auth-status'

describe('destinationFor', () => {
  it('sends an unauthenticated visitor to the login page', () => {
    expect(destinationFor({ status: null, hasProfileDetails: false, emailConfirmed: false }))
      .toBe('/connexion')
  })

  it('sends a signed-up user with no details to the complement step', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: false, emailConfirmed: true }))
      .toBe('/inscription/complement')
  })

  it('sends a completed pending user to the waiting page', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: true, emailConfirmed: true }))
      .toBe('/compte/en-attente')
  })

  it('sends a pending user with an unconfirmed email to the waiting page', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: true, emailConfirmed: false }))
      .toBe('/compte/en-attente')
  })

  it('sends a suspended member to the waiting page', () => {
    expect(destinationFor({ status: 'suspended', hasProfileDetails: true, emailConfirmed: true }))
      .toBe('/compte/en-attente')
  })

  it('lets an approved member through', () => {
    expect(destinationFor({ status: 'approved', hasProfileDetails: true, emailConfirmed: true }))
      .toBeNull()
  })

  it('requires the complement step even when details are missing on an approved account', () => {
    expect(destinationFor({ status: 'approved', hasProfileDetails: false, emailConfirmed: true }))
      .toBe('/inscription/complement')
  })
})
