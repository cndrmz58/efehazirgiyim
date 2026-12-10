import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrintMenu } from './PrintMenu'

afterEach(() => vi.unstubAllGlobals())

describe('Yazdır menüsü', () => {
  it('üç nokta menüsünden tarayıcının yazdırma penceresini açar', async () => {
    const user = userEvent.setup()
    const print = vi.fn()
    vi.stubGlobal('print', print)
    const { container } = render(<PrintMenu />)

    const trigger = container.querySelector('summary') as HTMLElement
    expect(trigger).toHaveAttribute('aria-label', 'Daha fazla işlem')
    const menu = trigger.parentElement
    expect(menu).not.toHaveAttribute('open')
    await user.click(trigger)
    expect(menu).toHaveAttribute('open')
    await user.click(screen.getByRole('button', { name: 'Yazdır' }))

    expect(print).toHaveBeenCalledOnce()
    expect(menu).not.toHaveAttribute('open')
  })
})