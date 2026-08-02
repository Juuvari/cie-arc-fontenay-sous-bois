// "Resend cannot be observed locally" (task-8-report.md) is true but does
// not make the send path untestable: vi.mock on the 'resend' package lets
// this drive the *real* notifyAdminsOfSignup() — real bucket claim, real
// profiles/auth queries — against the real local database, with no change
// to production code. The negative controls (pending admin, suspended
// admin, approved author) are the point: they catch a filter regression
// that a test with only "happy path" admins would miss silently.
//
// signup_notification_log grants service_role only `select, insert`
// (0007_signup_notification_log.sql) — deliberately, so this table cannot
// be cleared between runs the way seedPosts() clears posts. A test that
// used the real current fifteen-minute bucket would therefore be at the
// mercy of whatever a previous run (in the same real-world quarter hour)
// already claimed. Date.now() is mocked to a bucket far in the future
// instead, picked at random per run, so the claim below is always
// genuinely fresh without needing delete privileges this table
// intentionally does not grant.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { serviceClient, deleteUser } from './helpers'

type SendArgs = { from: string; to: string; subject: string; text: string }

const sendMock = vi.fn<(args: SendArgs) => Promise<{ data: { id: string }; error: null }>>(() =>
  Promise.resolve({ data: { id: 'test-id' }, error: null }),
)

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sendMock }
  },
}))

const { notifyAdminsOfSignup } = await import('@/lib/notify-admins')

const testPassword = 'motdepasse-de-test-42'
const senderAddress = 'notify-admins-test-sender@example.test'

// Far-future bucket, unique per run, so repeated local runs cannot collide
// with a bucket an earlier run already claimed — service_role has select and
// insert on this table but not delete, so the test cannot clean up after
// itself.
//
// Offset by a random 15-minute step within a ~570-year span rather than by a
// whole number of years: 365 days is an exact multiple of the 15-minute
// window, so a per-year offset only ever produced 500 distinct buckets for a
// run starting in a given real quarter hour — about a 9% collision chance
// after ten runs, and it bit hardest in exactly the repeated-local-run
// workflow this exists to protect.
const BUCKET_MS = 15 * 60 * 1000
const fakeNow = Date.now() + (1 + Math.floor(Math.random() * 20_000_000)) * BUCKET_MS

let approvedAdmin1Id: string
let approvedAdmin2Id: string
let pendingAdminId: string
let suspendedAdminId: string
let approvedAuthorId: string

const approvedAdmin1Email = `notify-admin-1-${crypto.randomUUID()}@example.test`
const approvedAdmin2Email = `notify-admin-2-${crypto.randomUUID()}@example.test`
const pendingAdminEmail = `notify-admin-pending-${crypto.randomUUID()}@example.test`
const suspendedAdminEmail = `notify-admin-suspended-${crypto.randomUUID()}@example.test`
const approvedAuthorEmail = `notify-author-approved-${crypto.randomUUID()}@example.test`

async function seedProfile(email: string, role: string, status: string) {
  const admin = serviceClient()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: testPassword,
    email_confirm: true,
  })
  if (error || !data.user) throw error ?? new Error('échec de création')
  await admin.from('profiles').update({ status, role }).eq('id', data.user.id)
  return data.user.id
}

/**
 * Vitest runs test files in parallel against the same live local database,
 * and other RLS suites (admin-functions.test.ts, for one) seed their own
 * approved admins that coexist with this suite's during a full `npm test`
 * run. notifyAdminsOfSignup() queries *every* approved admin, not just this
 * file's fixtures, so "the recipient set equals exactly the approved
 * admins" has to be checked against whatever that set actually is at call
 * time — not hardcoded to the two seeded here — for this test to be
 * correct under real parallel execution rather than merely lucky in
 * isolation.
 */
async function currentApprovedAdminEmails(): Promise<string[]> {
  const admin = serviceClient()
  const { data: approved, error: approvedError } = await admin
    .from('profiles')
    .select('id')
    .eq('role', 'admin')
    .eq('status', 'approved')
  if (approvedError) throw approvedError

  const emailById = new Map<string, string>()
  let page = 1
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    for (const u of data.users) emailById.set(u.id, u.email ?? '')
    if (data.users.length < 200) break
    page += 1
  }

  return (approved ?? []).map((a) => emailById.get(a.id) ?? '').filter(Boolean)
}

describe('notifyAdminsOfSignup', () => {
  const originalApiKey = process.env.RESEND_API_KEY
  const originalSender = process.env.CONTACT_SENDER

  beforeAll(async () => {
    approvedAdmin1Id = await seedProfile(approvedAdmin1Email, 'admin', 'approved')
    approvedAdmin2Id = await seedProfile(approvedAdmin2Email, 'admin', 'approved')
    pendingAdminId = await seedProfile(pendingAdminEmail, 'admin', 'pending')
    suspendedAdminId = await seedProfile(suspendedAdminEmail, 'admin', 'suspended')
    approvedAuthorId = await seedProfile(approvedAuthorEmail, 'author', 'approved')
  })

  afterAll(async () => {
    await deleteUser(approvedAdmin1Id)
    await deleteUser(approvedAdmin2Id)
    await deleteUser(pendingAdminId)
    await deleteUser(suspendedAdminId)
    await deleteUser(approvedAuthorId)

    if (originalApiKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = originalApiKey
    if (originalSender === undefined) delete process.env.CONTACT_SENDER
    else process.env.CONTACT_SENDER = originalSender
  })

  beforeEach(() => {
    sendMock.mockClear()
    process.env.RESEND_API_KEY = 're_test_key'
    process.env.CONTACT_SENDER = senderAddress
    // Only Date.now() is mocked (not fake timers generally): the function
    // under test makes real HTTP calls to local Supabase, and mocking
    // setTimeout/setInterval as well would risk those hanging instead of
    // completing.
    vi.spyOn(Date, 'now').mockReturnValue(fakeNow)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends one email per approved admin, to exactly the approved admins, and nothing on a repeat in the same bucket', async () => {
    const expectedRecipients = (await currentApprovedAdminEmails()).sort()
    // Sanity check on the fixtures themselves, before trusting the
    // dynamically-computed expectation below to catch anything.
    expect(expectedRecipients).toEqual(
      expect.arrayContaining([approvedAdmin1Email, approvedAdmin2Email]),
    )

    await notifyAdminsOfSignup()

    // One send call per approved admin — not one call with every admin in
    // `to:`, which would leak every administrator's address to every other
    // one.
    expect(sendMock).toHaveBeenCalledTimes(expectedRecipients.length)

    const calls = sendMock.mock.calls.map(([arg]) => arg)

    for (const call of calls) {
      // A shared `to:` header (an array) would put every administrator's
      // address in every other one's inbox — this is the regression the
      // Major finding named explicitly.
      expect(typeof call.to).toBe('string')
      expect(call.from).toBe(senderAddress)

      // The count has to reach the message. Without this, reverting the
      // pending-count bail — so a failed count falls through as `0` — would
      // leave every test green while admins receive "0 demande(s) d'accès
      // en attente" and nothing corrects it for fifteen minutes.
      expect(call.subject).toMatch(/[1-9]\d* demande\(s\)/)
      expect(call.text).toMatch(/[1-9]\d* demande\(s\)/)
    }

    const recipients = calls.map((call) => call.to).sort()
    expect(recipients).toEqual(expectedRecipients)

    // Negative controls: a pending admin, a suspended admin, and an
    // approved author must never appear, however the filter is written —
    // these are what catch a regression like `.eq('status', 'approved')`
    // being dropped or loosened.
    expect(recipients).not.toContain(pendingAdminEmail)
    expect(recipients).not.toContain(suspendedAdminEmail)
    expect(recipients).not.toContain(approvedAuthorEmail)

    // Second call lands in the same fifteen-minute bucket (Date.now() is
    // still mocked to the same instant): the claim was already burned by
    // the call above, so this must send nothing at all.
    sendMock.mockClear()
    await notifyAdminsOfSignup()
    expect(sendMock).not.toHaveBeenCalled()
  })
})
