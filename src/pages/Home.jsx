import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import {
  Phone, Video, MessageSquare, Image as ImageIcon, Users, Coins, RotateCw, X, Fingerprint, ShieldMinus, ThumbsUp,
} from 'lucide-react'
import { useApp } from '../store/AppStore'
import { Avatar, GradientBox, Chip, EmptyState, Button, Skeleton, HOST_STATUS } from '../components/ui'
import { hostsApi, meApi, ApiError } from '../lib/api'
import { normalizeHostList } from '../lib/normalize'
import { userName } from '../lib/format'
import { useHostGallery } from '../lib/hostGallery'
import { useHostStatus, useSocketConnected, useHostsByStatus } from '../lib/socket'

const TABS = ['All', 'New', 'Popular', 'Following']
const CARD_G = [
  ['#8f7fe0', '#5b28d6'], ['#a99be8', '#6a4fd0'], ['#e6b980', '#c9822b'],
  ['#7fd6a8', '#3f9878'], ['#d68f9b', '#9b3f5f'], ['#8fb0e8', '#4a6bb0'],
]

async function fetchTab(tab) {
  if (tab === 'Following') {
    const res = await meApi.following()
    return normalizeHostList(res.hosts ? res : { hosts: res.following || res })
  }
  const sort = tab === 'Popular' ? 'rating_desc' : undefined
  const res = await hostsApi.list({ page: 1, pageSize: 24, sort })
  return normalizeHostList(res)
}

export default function Home() {
  const { state } = useApp()
  const [tab, setTab] = useState('All')
  const [hosts, setHosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const nav = useNavigate()
  const socketConnected = useSocketConnected()

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    fetchTab(tab)
      .then((list) => alive && setHosts(list))
      .catch((err) => alive && setError(err instanceof ApiError ? err.message : 'Could not load creators'))
      .finally(() => alive && setLoading(false))

    // Online/busy/offline dots update live from `presence:update` + `host:busy` (useHostStatus in
    // CardMedia). This quiet background poll (no skeleton/error flicker) is
    // still what picks up hosts that are new to the list, and resyncs status
    // after any realtime events missed while the socket was down.
    const iv = setInterval(() => {
      fetchTab(tab).then((list) => alive && setHosts(list)).catch(() => { })
    }, 15000)

    return () => { alive = false; clearInterval(iv) }
  }, [tab])

  // The socket clears its live presence on every (re)connect, since any
  // presence:update sent while it was down was missed — resync the list right
  // away rather than showing stale dots until the next 15s poll.
  useEffect(() => {
    if (!socketConnected) return
    let alive = true
    fetchTab(tab).then((list) => alive && setHosts(list)).catch(() => { })
    return () => { alive = false }
  }, [socketConnected]) // eslint-disable-line react-hooks/exhaustive-deps

  const visible = useMemo(
    () => hosts.filter((c) => !state.blocked.some((b) => b.id === c.id)),
    [hosts, state.blocked],
  )
  // Online hosts first, then in a call, then offline — kept up to date as hosts come and go.
  const list = useHostsByStatus(visible)

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-ink">
            Hello, {userName(state.user)} 👋
          </h1>
          <p className="mt-0.5 text-[13px] text-subtle">Discover creators and start real conversations</p>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {TABS.map((t) => <Chip key={t} active={tab === t} onClick={() => setTab(t)}>{t}</Chip>)}
        </div>
      </div>

      {loading ? (
        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i}>
              <Skeleton className="aspect-[4/5] w-full" />
              <Skeleton className="mt-2 h-4 w-2/3" />
              <Skeleton className="mt-1.5 h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : error ? (
        <EmptyState icon={<RotateCw size={26} />} tone="rose" title="Could not load creators" text={error}>
          <Button onClick={() => setTab((t) => t)}>Retry</Button>
        </EmptyState>
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Users size={28} />}
          title={tab === 'Following' ? "You're not following anyone yet" : 'No creators to show'}
          text="Explore creators on the All tab. Followed creators show up here, with a LIVE tag when they go live."
        >
          <Button onClick={() => setTab('All')}>Go to All</Button>
        </EmptyState>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {list.map((c, i) => (
            <CreatorCard key={c.id} c={c} seed={i} onCall={(mode) => nav(`/call/${c.id}?mode=${mode}`)} />
          ))}
        </div>
      )}
    </div>
  )
}

export function CreatorCard({ c, seed = 0, onCall }) {
  const nav = useNavigate()
  const [from, to] = CARD_G[seed % CARD_G.length]
  const offline = useHostStatus(c.id, c) === 'offline'
  return (
    <div className="group">
      <button onClick={() => nav(`/creator/${c.id}`)} className="block w-full text-left">
        <CardMedia c={c} from={from} to={to} seed={seed} />
      </button>
      {/* Offline hosts can't take calls — only messaging is offered until they come back online. */}
      {offline ? (
        <button
          onClick={() => nav(`/chat/${c.id}`)}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line py-2 text-[13px] font-semibold text-ink opacity-90 transition hover:bg-gray-50 group-hover:opacity-100 dark:hover:bg-white/5"
        >
          <MessageSquare size={15} /> Message
        </button>
      ) : (
        /* Voice and video side by side — the tap starts that call type directly. */
        <div className="mt-2 flex gap-2">
          <button
            onClick={() => onCall('voice')}
            title={`Voice call · ₹${Math.round((c.voiceRatePaise || c.ratePaise || 0) / 100)}/min`}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-brand/40 bg-brand/10 py-2 text-[13px] font-semibold text-brand opacity-90 transition hover:bg-brand/20 group-hover:opacity-100"
          >
            <Phone size={15} /> Call
          </button>
          <button
            onClick={() => onCall('video')}
            title={`Video call · ₹${Math.round((c.ratePaise || 0) / 100)}/min`}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand py-2 text-[13px] font-semibold text-white opacity-90 transition group-hover:opacity-100"
          >
            <Video size={15} /> Video
          </button>
        </div>
      )}
    </div>
  )
}

function CardMedia({ c, from, to, seed }) {
  const status = useHostStatus(c.id, c)
  const photos = useHostGallery(c.id)
  const [idx, setIdx] = useState(0)
  const scrollRef = useRef(null)

  const onScroll = (e) => {
    const el = e.currentTarget
    const i = Math.round(el.scrollLeft / el.clientWidth)
    if (i !== idx) setIdx(i)
  }

  const hasPhotos = photos && photos.length > 0
  // The first gallery photo doubles as the profile pic wherever avatarUrl isn't set.
  const avatarUrl = c.avatarUrl || photos?.[0]?.url || null

  // Auto-advance the carousel every 3s; the timer restarts on every index
  // change (auto or manual swipe), so a manual swipe just resets the clock
  // instead of fighting it.
  useEffect(() => {
    if (!hasPhotos || photos.length < 2) return
    const timer = setInterval(() => {
      const el = scrollRef.current
      if (!el) return
      const next = (idx + 1) % photos.length
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' })
    }, 3000)
    return () => clearInterval(timer)
  }, [hasPhotos, photos, idx])

  return (
    <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-gray-100 dark:bg-white/5">
      {hasPhotos ? (
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="thin-scroll flex h-full w-full snap-x snap-mandatory overflow-x-auto"
        >
          {photos.map((p) => (
            <img
              key={p.id}
              src={p.url}
              alt=""
              draggable={false}
              className="h-full w-full shrink-0 snap-center object-cover"
            />
          ))}
        </div>
      ) : (
        <GradientBox from={from} to={to} seed={seed} className="h-full w-full">
          <div className="absolute inset-0 grid place-items-center">
            <Avatar id={c.id} photoUrl={avatarUrl} size={56} />
          </div>
        </GradientBox>
      )}

      {hasPhotos && photos.length > 1 && (
        <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center gap-1">
          {photos.map((_, i) => (
            <span
              key={i}
              className={`h-1 rounded-full transition-all ${i === idx ? 'w-4 bg-white' : 'w-1.5 bg-white/50'}`}
            />
          ))}
        </div>
      )}

      {c.live && (
        <span className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
          <span className="h-1.5 w-1.5 rounded-full bg-white" /> Live
        </span>
      )}
      <span className="pointer-events-none absolute right-2.5 top-2.5 flex items-center gap-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
        <span className="relative flex h-2 w-2">
          {status !== 'offline' && <span className={`absolute inset-0 animate-ping rounded-full opacity-75 ${HOST_STATUS[status].dot}`} />}
          <span className={`relative h-2 w-2 rounded-full ${HOST_STATUS[status].dot}`} />
        </span>
        {HOST_STATUS[status].label}
      </span>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-3">
        <div className="flex items-center gap-1.5">
          <Avatar id={c.id} photoUrl={avatarUrl} size={20} />
          <span className="truncate text-[14px] font-semibold text-white">{c.name}</span>
        </div>
        <div className="mt-1 flex items-center gap-2.5 text-[11px] text-white/90">
          <span className="flex items-center gap-1 text-gold"><Coins size={11} /> ₹{Math.round(c.ratePaise / 100)}/min</span>
          <span className="flex items-center gap-1"><ImageIcon size={11} /> {c.galleryCount}</span>
        </div>
      </div>
    </div>
  )
}

// "Safety First" sheet shown before every call: the in-call rules, then one
// button per call type with its own per-minute rate. Slides up from the
// bottom on phones; a centred card on wider screens.
const SAFETY_RULES = [
  [Fingerprint, 'In-App Experience Only', 'No sharing personal phone numbers or social handles.'],
  [ShieldMinus, 'Privacy & Security First', 'Never disclose financial details. Report any requests immediately.'],
  [ThumbsUp, 'Respectful Conversations', 'Zero tolerance for harassment, hate speech, or explicit material.'],
]

export function CallModal({ creator, onClose, onStart }) {
  useEffect(() => {
    if (!creator) return
    const h = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [creator, onClose])
  if (!creator) return null
  const rupees = (p) => Math.round((p || 0) / 100)
  const videoRate = rupees(creator.ratePaise)
  const voiceRate = rupees(creator.voiceRatePaise || creator.ratePaise)
  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 animate-fadeIn bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-label={`Call ${creator.name}`}
        className="relative w-full max-w-md animate-sheetUp rounded-t-[28px] border border-line bg-card px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 shadow-2xl sm:rounded-[28px]"
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1.5 text-[13px] font-bold uppercase tracking-[0.12em] text-brand dark:bg-brand/15">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" /> Safety first
          </span>
          <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full bg-gray-100 text-ink hover:bg-gray-200 dark:bg-white/10 dark:hover:bg-white/15">
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {SAFETY_RULES.map(([Icon, title, text]) => (
            <div key={title} className="flex items-center gap-3.5 rounded-2xl border border-line bg-gray-50 p-3.5 dark:bg-white/5">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand text-white"><Icon size={20} /></span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-ink">{title}</span>
                <span className="block text-[13px] leading-snug text-subtle">{text}</span>
              </span>
            </div>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <RateButton icon={<Phone size={18} />} label="Audio call" rate={voiceRate} onClick={() => onStart('voice')} />
          <RateButton icon={<Video size={18} />} label="Video call" rate={videoRate} onClick={() => onStart('video')} />
        </div>
      </div>
    </div>,
    document.body,
  )
}

function RateButton({ icon, label, rate, onClick }) {
  return (
    <button
      onClick={onClick}
      aria-label={`${label}, ₹${rate} per minute`}
      className="flex items-center justify-between gap-2 rounded-2xl bg-brand p-2.5 text-white shadow-lg shadow-brand/25 transition hover:bg-brand-600 active:scale-[0.98]"
    >
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15">{icon}</span>
      <span className="rounded-xl bg-white/15 px-3 py-2 text-[13px]"><b className="text-[17px]">₹{rate}</b>/min</span>
    </button>
  )
}
