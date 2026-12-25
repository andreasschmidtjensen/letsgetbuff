import { useState } from 'react'
import { useStore } from '../../store/store'
import { useEinkMode } from '../../store/einkMode'
import { setPhoneLayout } from '../../lib/mobileUi'
import { isGuestMode } from '../../store/guest'
import { isoWeekKey } from '@letsgetbuff/shared'
import type { Privilege, Tab } from '@letsgetbuff/shared'
import HomeView from '../../views/HomeView'
import WorkoutView from '../../views/WorkoutView'
import StretchView from '../../views/StretchView'
import HomeTrainingView from '../../views/HomeTrainingView'
import MetricsView from '../../views/MetricsView'
import MilestonesView from '../../views/MilestonesView'
import SettingsView from '../../views/SettingsView'
import ProgramGuideView from '../../views/ProgramGuideView'
import HistoryView from '../../views/HistoryView'
import TestModeBanner from '../TestModeBanner'
import GuestBanner from '../GuestBanner'
import VersionBadge from '../VersionBadge'
import BugButton from './BugButton'
import { BackIcon } from './icons'

const PAGES: { id: Tab; label: string }[][] = [
  [
    { id: 'history', label: 'History' },
    { id: 'metrics', label: 'Body metrics' },
    { id: 'milestones', label: 'Goals' },
  ],
  [
    { id: 'stretch', label: 'Stretch program' },
    { id: 'hometraining', label: 'Home circuit program' },
    { id: 'guide', label: 'Program guide' },
  ],
]

/** Phone layout: the start screen, and one menu for everything else. */
export default function PhoneShell({ username, level, onLogout, tab, onTab }: {
  username: string; level: Privilege; onLogout: () => void; tab: Tab; onTab: (t: Tab) => void
}) {
  const { state, dispatch } = useStore()
  const { setEinkMode } = useEinkMode()
  const [menu, setMenu] = useState(false)
  const training = tab === 'home' || tab === 'workout'
  const week = isoWeekKey(new Date())
  const skipped = state.skippedWeeks.includes(week)
  const link = (id: Tab, label: string) => <button key={id} onClick={() => { setMenu(true); onTab(id) }}>{label}</button>

  return (
    <div className="m-app">
      {isGuestMode() ? <GuestBanner onExit={onLogout} /> : <TestModeBanner />}
      {training && !menu && (
        state.startDate
          ? <WorkoutView username={username} level={level} onNavigate={onTab} phone onMenu={() => setMenu(true)} />
          : <main className="m-page"><HomeView onNavigate={onTab} /></main>
      )}

      {training && menu && (
        <>
          <header className="m-bar">
            <button className="m-bar-btn" onClick={() => setMenu(false)}><BackIcon /> Train</button>
            <span className="m-bar-tools"><BugButton />{username}</span>
          </header>
          <main className="m-page m-menu">
            {PAGES.map((group, i) => <div key={i} className="m-menu-group">{group.map(p => link(p.id, p.label))}</div>)}
            <div className="m-menu-group">
              {link('settings', 'Settings')}
              <button onClick={() => dispatch({ type: skipped ? 'UNSKIP_WEEK' : 'SKIP_WEEK', weekKey: week })}>
                {skipped ? 'Undo skipping this week' : 'Skip this week'}
              </button>
              <button onClick={() => setEinkMode(true)}>Switch to e-ink</button>
              <button onClick={() => setPhoneLayout(false)}>Back to the old layout</button>
            </div>
            <div className="m-version"><VersionBadge /></div>
          </main>
        </>
      )}

      {!training && (
        <>
          <header className="m-bar">
            <button className="m-bar-btn" onClick={() => onTab('home')}><BackIcon /> {menu ? 'Menu' : 'Train'}</button>
            <BugButton />
          </header>
          <main className="m-page">
            {tab === 'stretch' && <StretchView />}
            {tab === 'hometraining' && <HomeTrainingView />}
            {tab === 'history' && <HistoryView username={username} />}
            {tab === 'metrics' && <MetricsView />}
            {tab === 'milestones' && <MilestonesView />}
            {tab === 'guide' && <ProgramGuideView />}
            {tab === 'settings' && <SettingsView onLogout={onLogout} level={level} />}
          </main>
        </>
      )}
    </div>
  )
}
