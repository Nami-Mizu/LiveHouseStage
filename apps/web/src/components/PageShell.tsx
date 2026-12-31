import { type ReactNode, useEffect, useId, useRef } from 'react'
import { Brand } from './Brand'

interface PageShellProps {
  eyebrow: string
  title: string
  description?: string
  className?: string
  onClose: () => void
  children: ReactNode
}

export function PageShell({
  eyebrow,
  title,
  description,
  className,
  onClose,
  children,
}: PageShellProps) {
  const titleId = useId()
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const previousFocus = document.activeElement
    closeButtonRef.current?.focus()
    return () => {
      if (previousFocus instanceof HTMLElement) {
        previousFocus.focus()
      }
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div className="page-shell-backdrop" role="presentation">
      <section
        className={`page-shell${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="page-shell-header">
          <div className="page-shell-topline">
            <Brand subtitle="2.5D 虚拟社交空间 · 官服" />
            <button
              ref={closeButtonRef}
              type="button"
              className="icon-button page-close"
              aria-label="返回主页面"
              onClick={onClose}
            >
              <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">
                <path
                  d="M12.5 4.5 7 10l5.5 5.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
          <div className="page-shell-heading">
            <p className="page-shell-eyebrow">{eyebrow}</p>
            <h2 id={titleId} className="page-shell-title">
              {title}
            </h2>
            {description ? <p className="page-shell-description">{description}</p> : null}
          </div>
        </header>
        <div className="page-shell-body">{children}</div>
      </section>
    </div>
  )
}
