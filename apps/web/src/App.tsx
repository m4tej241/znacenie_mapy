import { useEffect, useRef, useState } from 'react'
import maplibregl, { type MapGeoJSONFeature } from 'maplibre-gl'
import { Protocol } from 'pmtiles'
import 'maplibre-gl/dist/maplibre-gl.css'
import { buildStyle, MIN_EDIT_ZOOM, TRAIL_COLORS, TRAILS_LAYER, TRAILS_SOURCE } from './mapStyle'
import { loadWalked, markWalked, unmarkWalked } from './walked'

const API_KEY = import.meta.env.VITE_MAPY_API_KEY

type Route = { osm_id: number; name: string; ref: string; network: string; color: string }

type Segment = {
  sid: string
  length: number
  routes: Route[]
}

const COLOR_NAMES: Record<string, string> = {
  red: 'červená',
  blue: 'modrá',
  green: 'zelená',
  yellow: 'žltá',
  other: 'iná',
}

function toSegment(f: MapGeoJSONFeature): Segment {
  const p = f.properties
  return { sid: p.sid, length: p.len, routes: JSON.parse(p.routes) }
}

function formatLength(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} m`
}

/** Ako dlho zostane hláška o neúspešnom uložení. */
const SAVE_ERROR_MS = 5000

const featureRef = (sid: string) => ({ source: TRAILS_SOURCE, sourceLayer: TRAILS_LAYER, id: sid })

const protocol = new Protocol()
maplibregl.addProtocol('pmtiles', protocol.tile)

export function App({ userEmail, onSignOut }: { userEmail: string; onSignOut: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const [selected, setSelected] = useState<Segment | null>(null)
  // Moje prejdené úseky (sid) z tabuľky user_segments.
  const [walked, setWalked] = useState<Set<string>>(new Set())
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [mapLoaded, setMapLoaded] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [quickMode, setQuickMode] = useState(false)
  const [showNetwork, setShowNetwork] = useState(true)
  const [zoom, setZoom] = useState(0)

  const quickModeRef = useRef(quickMode)
  quickModeRef.current = quickMode

  // Aktuálne hodnoty pre handlery mapy a asynchrónne volania (stav Reactu v nich môže byť starý).
  const walkedRef = useRef(walked)
  const loadStateRef = useRef(loadState)
  loadStateRef.current = loadState
  // Úseky, ktorých uloženie práve beží.
  const pending = useRef(new Set<string>())
  const saveErrorTimer = useRef<number>()

  function setWalkedOne(sid: string, value: boolean) {
    const next = new Set(walkedRef.current)
    if (value) next.add(sid)
    else next.delete(sid)
    walkedRef.current = next
    setWalked(next)
    mapRef.current?.setFeatureState(featureRef(sid), { walked: value })
  }

  function showSaveError() {
    window.clearTimeout(saveErrorTimer.current)
    setSaveError(true)
    saveErrorTimer.current = window.setTimeout(() => setSaveError(false), SAVE_ERROR_MS)
  }

  function hideSaveError() {
    window.clearTimeout(saveErrorTimer.current)
    setSaveError(false)
  }

  async function toggleWalked(sid: string) {
    if (loadStateRef.current !== 'ready' || pending.current.has(sid)) return
    const wasWalked = walkedRef.current.has(sid)
    pending.current.add(sid)
    // Optimisticky: úsek sa zafarbí hneď, pri chybe sa zmena vráti.
    setWalkedOne(sid, !wasWalked)
    try {
      await (wasWalked ? unmarkWalked(sid) : markWalked(sid))
    } catch {
      setWalkedOne(sid, wasWalked)
      showSaveError()
    } finally {
      pending.current.delete(sid)
    }
  }
  const toggleRef = useRef(toggleWalked)
  toggleRef.current = toggleWalked

  const unmounted = useRef(false)
  useEffect(() => () => {
    unmounted.current = true
    window.clearTimeout(saveErrorTimer.current)
  }, [])

  function load() {
    setLoadState('loading')
    loadWalked().then(
      (sids) => {
        if (unmounted.current) return
        walkedRef.current = sids
        setWalked(sids)
        setLoadState('ready')
      },
      () => {
        if (!unmounted.current) setLoadState('error')
      },
    )
  }
  useEffect(load, [])

  // Feature-state sa dá nastaviť až po načítaní mapy, preto čakáme na mapu aj na označenia.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || loadState !== 'ready') return
    for (const sid of walkedRef.current) map.setFeatureState(featureRef(sid), { walked: true })
  }, [mapLoaded, loadState])

  useEffect(() => {
    if (!API_KEY || !containerRef.current) return
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildStyle(API_KEY),
      center: [19.9, 49.15], // Tatry
      zoom: 11,
      maxZoom: 18,
      hash: true,
      attributionControl: { compact: false },
    })
    mapRef.current = map
    map.addControl(new maplibregl.NavigationControl(), 'top-right')
    map.addControl(new maplibregl.GeolocateControl({}), 'top-right')
    map.addControl(new maplibregl.ScaleControl({}), 'bottom-left')

    map.on('load', () => setMapLoaded(true))

    let hovered: string | null = null
    let selectedSid: string | null = null

    const setHover = (sid: string | null) => {
      if (hovered !== null) map.setFeatureState(featureRef(hovered), { hover: false })
      hovered = sid
      if (sid !== null) map.setFeatureState(featureRef(sid), { hover: true })
    }
    const setSelectedSid = (sid: string | null) => {
      if (selectedSid !== null) map.setFeatureState(featureRef(selectedSid), { selected: false })
      selectedSid = sid
      if (sid !== null) map.setFeatureState(featureRef(sid), { selected: true })
    }

    map.on('mousemove', 'trails-hit', (e) => {
      map.getCanvas().style.cursor = 'pointer'
      setHover((e.features?.[0]?.id as string | undefined) ?? null)
    })
    map.on('mouseleave', 'trails-hit', () => {
      map.getCanvas().style.cursor = ''
      setHover(null)
    })
    map.on('click', (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['trails-hit'] })[0]
      if (!f) {
        setSelectedSid(null)
        setSelected(null)
        return
      }
      if (quickModeRef.current) {
        toggleRef.current(f.id as string)
        return
      }
      setSelectedSid(f.id as string)
      setSelected(toSegment(f))
    })
    map.on('zoomend', () => setZoom(map.getZoom()))
    setZoom(map.getZoom())

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const apply = () => map.setLayoutProperty('trails-network', 'visibility', showNetwork ? 'visible' : 'none')
    if (map.isStyleLoaded()) apply()
    else map.once('load', apply)
  }, [showNetwork])

  if (!API_KEY) {
    return (
      <div className="error">
        Chýba API kľúč Mapy.com. Doplň <code>VITE_MAPY_API_KEY</code> do <code>apps/web/.env.local</code> a reštartuj
        dev server.
      </div>
    )
  }

  const isWalked = selected ? walked.has(selected.sid) : false

  return (
    <>
      <div ref={containerRef} className="map" />

      <a className="mapy-logo" href="https://mapy.com/" target="_blank" rel="noopener">
        <img src="https://api.mapy.com/img/api/logo.svg" alt="Mapy.com" />
      </a>

      <div className="toolbar">
        <label>
          <input type="checkbox" checked={quickMode} onChange={(e) => setQuickMode(e.target.checked)} />
          Rýchly režim
        </label>
        <label>
          <input type="checkbox" checked={showNetwork} onChange={(e) => setShowNetwork(e.target.checked)} />
          Sieť úsekov
        </label>
        <span className="muted">{loadState === 'loading' ? 'Načítavam prejdené úseky…' : `Prejdené: ${walked.size}`}</span>
        <button className="signout" onClick={onSignOut} title={userEmail}>
          Odhlásiť sa
        </button>
      </div>

      {zoom < MIN_EDIT_ZOOM && <div className="hint">Priblíž mapu na označovanie trás</div>}

      <div className="bottom">
        {loadState === 'error' ? (
          <div className="toast" role="alert">
            Prejdené úseky sa nepodarilo načítať.
            <button className="toast__action" onClick={load}>
              Skúsiť znova
            </button>
          </div>
        ) : (
          saveError && (
            <div className="toast" role="alert">
              Úsek sa nepodarilo uložiť. Skús to znova.
              <button className="toast__close" onClick={hideSaveError} aria-label="Zavrieť">
                ×
              </button>
            </div>
          )
        )}

        {selected && !quickMode && (
          <div className="panel">
            <button className="close" onClick={() => setSelected(null)} aria-label="Zavrieť">
              ×
            </button>
            <div className="routes">
              {selected.routes.map((r) => (
                <div key={r.osm_id} className="route">
                  <span className="swatch" style={{ background: TRAIL_COLORS[r.color] ?? TRAIL_COLORS.other }} />
                  <span>
                    {r.name || r.ref || 'Bez názvu'}
                    <span className="muted"> · {COLOR_NAMES[r.color] ?? r.color}</span>
                  </span>
                </div>
              ))}
            </div>
            <div className="muted">
              Dĺžka úseku: {formatLength(selected.length)} · ID {selected.sid}
            </div>
            <button
              className={isWalked ? 'secondary' : 'primary'}
              disabled={loadState !== 'ready'}
              onClick={() => toggleWalked(selected.sid)}
            >
              {isWalked ? 'Zrušiť označenie' : 'Označiť ako prejdené'}
            </button>
          </div>
        )}
      </div>
    </>
  )
}
