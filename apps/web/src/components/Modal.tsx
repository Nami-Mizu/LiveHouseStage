import { type ReactNode, useEffect, useId, useRef } from 'react'

interface ModalProps {
  title: string
  eyebrow?: string
  size?: 'medium' | 'wide'
  className?: string
  onClose: () => void
  children: ReactNode
}

export function Modal({
  title,
  eyebrow,
  size = 'medium',
  className,
  onClose,
  children,
}: ModalProps) {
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
    <div className="modal-backdrop" role="presentation">
      <button
        type="button"
        className="modal-dismiss"
        aria-label="关闭对话框"
        tabIndex={-1}
        onClick={onClose}
      />
      <section
        className={`modal-panel modal-panel-${size}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="modal-header">
          <div>
            {eyebrow ? <p className="modal-eyebrow">{eyebrow}</p> : null}
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button"
            aria-label="关闭"
            onClick={onClose}
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <title>关闭</title>
              <path
                d="M5 5l10 10M15 5L5 15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  )
}
