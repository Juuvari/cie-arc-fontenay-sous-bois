import { describe, it, expect } from 'vitest'
import { hashIp } from '@/lib/rate-limit'

describe('hashIp', () => {
  it('is deterministic for the same address and salt', () => {
    expect(hashIp('81.2.3.4', 'sel')).toBe(hashIp('81.2.3.4', 'sel'))
  })

  it('differs between addresses', () => {
    expect(hashIp('81.2.3.4', 'sel')).not.toBe(hashIp('81.2.3.5', 'sel'))
  })

  it('differs between salts, so hashes are not portable across deployments', () => {
    expect(hashIp('81.2.3.4', 'sel-a')).not.toBe(hashIp('81.2.3.4', 'sel-b'))
  })

  it('never returns the address itself', () => {
    expect(hashIp('81.2.3.4', 'sel')).not.toContain('81.2.3.4')
  })
})
