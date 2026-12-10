import { EllipsisVertical, Printer } from 'lucide-react'
import { useRef } from 'react'
import { tr } from '../locales/tr'

export function PrintMenu() {
  const menu = useRef<HTMLDetailsElement>(null)

  function printPage() {
    if (menu.current) menu.current.open = false
    window.print()
  }

  return (
    <details className="print-menu" ref={menu}>
      <summary className="print-menu-trigger" aria-label={tr.printMenu.moreActions} title={tr.printMenu.moreActions}>
        <EllipsisVertical size={19} aria-hidden="true" />
      </summary>
      <div className="print-menu-popover">
        <button type="button" className="print-menu-item" onClick={printPage}>
          <Printer size={16} aria-hidden="true" />{tr.printMenu.print}
        </button>
      </div>
    </details>
  )
}