import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Box, GitCompareArrows, Menu, ScanLine, X } from 'lucide-react'
import { Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import type { KeyboardEvent } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Analyzer } from './analyzer'
import type { CompletedAnalysis } from './analyzer'
import { Results } from './results'
import { Brand, Loading, Panel } from './ui'

const ModelLab = lazy(() => import('./model-lab').then(({ ModelLab }) => ({ default: ModelLab })))

const links = [
  { label: 'Overview', to: '/' },
  { label: 'Analyzer', to: '/analyzer' },
  { label: 'Results', to: '/results' },
  { label: 'Model Lab', to: '/model-lab' },
]

function Layout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuToggleRef = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    if (previousPath.current !== pathname) {
      previousPath.current = pathname
      setMenuOpen(false)
      mainRef.current?.focus({ preventScroll: true })
    }
    window.scrollTo(0, 0)
    const page = links.find(({ to }) => to === (pathname.replace(/\/+$/, '') || '/'))
    document.title = page && page.to !== '/' ? `${page.label} | RoadVision AI` : 'RoadVision AI'
  }, [pathname])

  function handleNavigationKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || !menuOpen) return

    event.preventDefault()
    setMenuOpen(false)
    menuToggleRef.current?.focus()
  }

  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header" onKeyDown={handleNavigationKeyDown} onBlur={(event) => {
      if (menuOpen && !event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false)
    }}>
      <div className="shell nav-row">
        <Brand onClick={() => setMenuOpen(false)} />
        <button ref={menuToggleRef} className="menu-toggle" type="button" aria-controls="site-navigation" aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X /> : <Menu />}
        </button>
        <nav id="site-navigation" aria-label="Main navigation" className={menuOpen ? 'nav-links open' : 'nav-links'}>
          {links.map(({ label, to }) => <NavLink key={to} to={to} end onClick={() => setMenuOpen(false)}>{label}</NavLink>)}
        </nav>
      </div>
    </header>
    <main ref={mainRef} id="main" className="shell main-content" tabIndex={-1}>
      <motion.div className="route-content" key={pathname}
        initial={reduceMotion ? false : { opacity: 0.72, y: 5 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}>
        <Outlet />
      </motion.div>
    </main>
    <footer className="site-footer">
      <div className="shell footer-row">
        <div><Brand /><p>Road damage analysis · Academic prototype</p></div>
        <nav aria-label="Footer navigation">
          <Link to="/analyzer">Analyzer</Link>
          <Link to="/model-lab">Model Lab</Link>
        </nav>
      </div>
    </footer>
  </>
}

const capabilities = [
  { title: 'Damage classification', text: 'Identify multiple types of road damage in a single image.', Icon: ScanLine },
  { title: 'Damage localization', text: 'Locate detected damage with bounding boxes on the road surface.', Icon: Box },
  { title: 'Model agreement', text: 'See where classification and detection agree and which findings need review.', Icon: GitCompareArrows },
]

function Home() {
  const reduceMotion = useReducedMotion()
  const reveal = !reduceMotion && typeof IntersectionObserver !== 'undefined'
  return <>
    <section className="hero">
      <div className="hero-copy">
        <h1>See what the <span>road reveals.</span></h1>
        <p>Upload a road image to classify cracks and potholes, locate detections, and compare the models’ findings.</p>
        <div className="actions">
          <Link to="/analyzer" className="button"><ScanLine size={18} aria-hidden="true" /> Analyze an image <ArrowRight size={17} aria-hidden="true" /></Link>
          <Link to="/model-lab" className="button button-secondary">Explore Model Lab <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
      </div>
      <div className="hero-visual">
        <img src={`${import.meta.env.BASE_URL}road-surface.webp`} width={1280} height={853}
          fetchPriority="high" alt="A pothole in a forest road" />
        <div className="viewfinder" aria-hidden="true"><span /><span /><span /><span /></div>
      </div>
    </section>
    <motion.section className="capabilities" aria-labelledby="capabilities-heading"
      initial={reveal ? { opacity: 0.7, y: 8 } : false}
      whileInView={reveal ? { opacity: 1, y: 0 } : undefined} viewport={{ once: true, amount: 0.16 }}
      transition={{ duration: reveal ? 0.26 : 0, ease: 'easeOut' }}>
      <h2 id="capabilities-heading">From road image to insight</h2>
      <div className="card-grid">
        {capabilities.map(({ title, text, Icon }) => <Panel key={title} className="capability-card">
          <span className="feature-icon"><Icon size={21} aria-hidden="true" /></span>
          <h3>{title}</h3><p>{text}</p>
        </Panel>)}
      </div>
    </motion.section>
  </>
}

export function App() {
  const [analysis, setAnalysis] = useState<CompletedAnalysis | null>(null)
  return <Routes>
    <Route element={<Layout />}>
      <Route index element={<Home />} />
      <Route path="analyzer" element={<Analyzer onResult={setAnalysis} />} />
      <Route path="results" element={<Results analysis={analysis} onResult={setAnalysis} />} />
      <Route path="model-lab" element={<Suspense fallback={<Loading>Loading Model Lab…</Loading>}><ModelLab /></Suspense>} />
      <Route path="*" element={<Panel className="work-panel"><h1>Page unavailable</h1><Link to="/" className="button">Back to overview</Link></Panel>} />
    </Route>
  </Routes>
}
