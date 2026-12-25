import { useOpenBugReport } from '../../store/bugReport'

/**
 * "Report a bug" in every phone header, running sessions included. Hidden by
 * CSS outside the phone layout, so shared screens look the same as before there.
 * Guests have no account to report from and get no button.
 */
export default function BugButton() {
  const open = useOpenBugReport()
  if (!open) return null
  return (
    <button className="m-bug" onClick={open} aria-label="Report a bug" title="Report a bug">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M8 9a4 4 0 0 1 8 0M7 9h10v5a5 5 0 0 1-10 0zM12 9v10M3 13h4M17 13h4M4 7l3 3M20 7l-3 3M4 20l4-3M20 20l-4-3" />
      </svg>
    </button>
  )
}
