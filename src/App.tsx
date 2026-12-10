import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  hasLocalData,
  publishLocalData,
  refreshSharedData,
  setEditorUser,
  subscribeToSharedData,
  supabase,
} from './db/cloud'
import TeamsPage from './features/teams/TeamsPage'
import TeamDetailPage from './features/teams/TeamDetailPage'
import MatchesPage from './features/matches/MatchesPage'
import MatchDetailPage from './features/matches/MatchDetailPage'
import ActionGuidePage from './features/ActionGuidePage'
import type { ID } from './db/types'

type View =
  | { name: 'teams' }
  | { name: 'team'; teamId: ID }
  | { name: 'matches' }
  | { name: 'match'; matchId: ID }
  | { name: 'guide' }

export default function App() {
  const [view, setView] = useState<View>({ name: 'teams' })
  const [session, setSession] = useState<Session | null>(null)
  const [isEditor, setIsEditor] = useState(false)
  const [cloudReady, setCloudReady] = useState(!supabase)
  const [cloudHasData, setCloudHasData] = useState(false)
  const [localHasData, setLocalHasData] = useState(false)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [noticeRetryable, setNoticeRetryable] = useState(false)
  const [email, setEmail] = useState('')
  const [authMessage, setAuthMessage] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [importBusy, setImportBusy] = useState(false)

  useEffect(() => {
    let active = true
    const handleNotice = (event: Event) => {
      const { message, retryable } = (
        event as CustomEvent<{ message: string; retryable?: boolean }>
      ).detail
      setNotice(message)
      setNoticeRetryable(Boolean(retryable))
    }
    const handlePublished = () => setCloudHasData(true)
    window.addEventListener('shared-data-notice', handleNotice)
    window.addEventListener('shared-data-published', handlePublished)

    if (!supabase) {
      setEditorUser(null)
      void hasLocalData().then((hasData) => {
        if (active) setLocalHasData(hasData)
      })
      return () => {
        active = false
        window.removeEventListener('shared-data-notice', handleNotice)
        window.removeEventListener('shared-data-published', handlePublished)
      }
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setIsEditor(false)
      setEditorUser(null)
    })
    const stopRealtime = subscribeToSharedData(() => {
      void refreshSharedData()
        .then((hasData) => {
          if (!active) return
          setCloudHasData(hasData)
          return hasLocalData().then(setLocalHasData)
        })
        .catch((error: unknown) => {
          if (active) {
            setCloudError(error instanceof Error ? error.message : String(error))
          }
        })
    })

    void (async () => {
      const { data, error } = await supabase.auth.getSession()
      if (error) throw error
      if (!active) return
      setSession(data.session)
      setIsEditor(false)
      setEditorUser(null)
      const hasData = await refreshSharedData()
      if (!active) return
      setCloudHasData(hasData)
      setLocalHasData(await hasLocalData())
    })()
      .catch((error: unknown) => {
        if (active) {
          setCloudError(error instanceof Error ? error.message : String(error))
        }
      })
      .finally(() => {
        if (active) setCloudReady(true)
      })

    return () => {
      active = false
      authListener.subscription.unsubscribe()
      stopRealtime()
      window.removeEventListener('shared-data-notice', handleNotice)
      window.removeEventListener('shared-data-published', handlePublished)
    }
  }, [])

  const sessionUserId = session?.user.id

  useEffect(() => {
    if (!supabase || !sessionUserId) {
      setEditorUser(null)
      return
    }

    let active = true
    void (async () => {
      const { data, error } = await supabase.rpc('is_shared_app_editor')
      if (error) throw error
      if (!active) return
      const authorized = data === true
      setIsEditor(authorized)
      setEditorUser(authorized ? sessionUserId : null)
    })().catch((error: unknown) => {
        if (!active) return
        setIsEditor(false)
        setEditorUser(null)
        setAuthMessage(error instanceof Error ? error.message : String(error))
      })
    return () => {
      active = false
    }
  }, [sessionUserId])

  async function handleSignIn(event: FormEvent) {
    event.preventDefault()
    if (!supabase) return
    setAuthBusy(true)
    setAuthMessage(null)
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: window.location.origin,
          shouldCreateUser: false,
        },
      })
      if (error) throw error
      setAuthMessage('Sign-in link sent. Check your email.')
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleSignOut() {
    if (!supabase) return
    const { error } = await supabase.auth.signOut()
    if (error) setAuthMessage(error.message)
    else setAuthMessage(null)
  }

  async function handleImportLocalData() {
    setImportBusy(true)
    setNotice(null)
    try {
      if (await publishLocalData()) {
        setCloudHasData(await hasLocalData())
        setLocalHasData(await hasLocalData())
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setImportBusy(false)
    }
  }

  async function handleRetrySync() {
    if (await publishLocalData()) {
      setNotice(null)
      setNoticeRetryable(false)
    }
  }

  const tab =
    view.name === 'teams' || view.name === 'team'
      ? 'teams'
      : view.name === 'matches' || view.name === 'match'
        ? 'matches'
        : 'guide'

  return (
    <main className="min-h-screen bg-slate-900 text-slate-100">
      <header className="border-b border-slate-800 px-4 py-3">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2">
          <h1 className="text-base font-bold sm:text-lg">Max Stats Volleyball 🏐</h1>
          <nav className="flex gap-1">
            <TabButton active={tab === 'teams'} onClick={() => setView({ name: 'teams' })}>
              Teams
            </TabButton>
            <TabButton active={tab === 'matches'} onClick={() => setView({ name: 'matches' })}>
              Matches
            </TabButton>
            <TabButton active={tab === 'guide'} onClick={() => setView({ name: 'guide' })}>
              Guide
            </TabButton>
          </nav>
        </div>
      </header>
      {supabase && (
        <section className="mx-auto max-w-2xl space-y-2 px-4 py-3">
          {!cloudReady ? (
            <p className="text-sm text-slate-400">Connecting to shared match data…</p>
          ) : session ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-slate-300">
                {isEditor ? 'Editor signed in' : 'Signed in without editor access'}:{' '}
                {session.user.email}
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="text-sky-300 hover:text-sky-200"
              >
                Sign out
              </button>
            </div>
          ) : (
            <form onSubmit={handleSignIn} className="flex flex-wrap items-center gap-2">
              <label htmlFor="editor-email" className="text-sm text-slate-300">
                Editor sign-in
              </label>
              <input
                id="editor-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Editor email"
                className="min-w-40 flex-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm"
              />
              <button
                type="submit"
                disabled={authBusy}
                className="rounded-lg bg-sky-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {authBusy ? 'Sending…' : 'Send sign-in link'}
              </button>
            </form>
          )}
          {authMessage && <p className="text-sm text-slate-300">{authMessage}</p>}
          {cloudError && (
            <p role="alert" className="text-sm text-rose-300">
              Could not load shared data: {cloudError}
            </p>
          )}
          {notice && (
            <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-amber-200">
              <span>{notice}</span>
              {noticeRetryable && session && isEditor && (
                <button
                  type="button"
                  onClick={() => void handleRetrySync()}
                  className="underline underline-offset-2"
                >
                  Retry sync
                </button>
              )}
            </div>
          )}
          {session && isEditor && !cloudHasData && localHasData && (
            <button
              type="button"
              disabled={importBusy}
              onClick={() => void handleImportLocalData()}
              className="rounded-lg border border-emerald-700 px-3 py-1.5 text-sm font-semibold text-emerald-200 hover:bg-emerald-950/40 disabled:opacity-50"
            >
              {importBusy ? 'Importing…' : 'Import this browser’s saved data to the shared app'}
            </button>
          )}
          {session && !isEditor && (
            <p className="text-sm text-amber-200">
              This account is not authorized to edit. Ask the project owner to add its email to
              the editor allowlist.
            </p>
          )}
        </section>
      )}
      {view.name === 'teams' && (
        <TeamsPage
          readOnly={Boolean(supabase && (!session || !isEditor))}
          onOpenTeam={(teamId) => setView({ name: 'team', teamId })}
        />
      )}
      {view.name === 'team' && (
        <TeamDetailPage
          teamId={view.teamId}
          readOnly={Boolean(supabase && (!session || !isEditor))}
          onBack={() => setView({ name: 'teams' })}
        />
      )}
      {view.name === 'matches' && (
        <MatchesPage
          readOnly={Boolean(supabase && (!session || !isEditor))}
          onOpenMatch={(matchId) => setView({ name: 'match', matchId })}
        />
      )}
      {view.name === 'match' && (
        <MatchDetailPage
          matchId={view.matchId}
          readOnly={Boolean(supabase && (!session || !isEditor))}
          onBack={() => setView({ name: 'matches' })}
        />
      )}
      {view.name === 'guide' && <ActionGuidePage />}
    </main>
  )
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
        active ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {children}
    </button>
  )
}