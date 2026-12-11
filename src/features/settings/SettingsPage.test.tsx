import { createClient, type AuthChangeEvent, type Session, type User } from '@supabase/supabase-js'
import { act, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SettingsPage } from './SettingsPage'

it('hesap değişikliği sırasında önceki hesabın geciken bilgilerini göstermez', async () => {
  const client = createClient('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const makeUser = (id: string, email: string): User => ({
    id, email, user_metadata: { first_name: email, last_name: 'Test' }, app_metadata: {},
    aud: 'authenticated', created_at: '2026-01-01T00:00:00Z',
  })
  const first = makeUser('first', 'first@example.com')
  const second = makeUser('second', 'second@example.com')
  const session = (user: User): Session => ({
    user, access_token: 'test', refresh_token: 'test', token_type: 'bearer', expires_in: 3600,
  })
  let callback: (event: AuthChangeEvent, value: Session | null) => void = () => undefined
  vi.spyOn(client.auth, 'onAuthStateChange').mockImplementation((listener) => {
    callback = listener
    return { data: { subscription: { id: 'test', callback: listener, unsubscribe: () => undefined } } }
  })
  let resolveFirst: (value: { data: { user: User }; error: null }) => void = () => undefined
  const pending = new Promise<{ data: { user: User }; error: null }>((resolve) => { resolveFirst = resolve })
  vi.spyOn(client.auth, 'getUser').mockReturnValueOnce(pending)
    .mockResolvedValueOnce({ data: { user: second }, error: null })

  render(<SettingsPage client={client} />)
  await act(async () => callback('INITIAL_SESSION', session(first)))
  await waitFor(() => expect(client.auth.getUser).toHaveBeenCalledTimes(1))
  await act(async () => callback('SIGNED_IN', session(second)))
  expect(await screen.findByText('second@example.com')).toBeVisible()
  await act(async () => resolveFirst({ data: { user: first }, error: null }))
  expect(screen.queryByText('first@example.com')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Ad', { exact: true })).toHaveValue('second@example.com')
})
