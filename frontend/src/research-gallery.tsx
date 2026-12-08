import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, FileImage, ImagePlus, Maximize2, X } from 'lucide-react'
import { researchFigures, verifyResearchFigure } from './research-figures'
import { ErrorNotice, Loading, Panel } from './ui'
import './research-gallery.css'

type Figure = (typeof researchFigures)[number]
const categories = ['All figures', ...new Set(researchFigures.map((figure) => figure.category))]

function useLocalFigure(file: File | undefined) {
  const [preview, setPreview] = useState<{ file: File; url: string }>()
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])
  return preview?.file === file ? preview?.url : undefined
}

function FigureCard({ figure, file, open }: { figure: Figure; file?: File; open: () => void }) {
  const url = useLocalFigure(file)
  return <Panel className="research-figure-card">
    {url ? <button type="button" className="research-figure-preview" aria-label={`Expand ${figure.title}`} onClick={open}>
      <img src={url} alt={figure.alt} loading="lazy" decoding="async" width={figure.width} height={figure.height} />
      <span aria-hidden="true"><Maximize2 size={17} /></span>
    </button> : <div className="research-figure-pending"><FileImage size={17} aria-hidden="true" /> Original available for local review</div>}
    <div className="research-figure-copy">
      <p className="research-figure-split">{figure.split}</p>
      <h3>{figure.title}</h3>
      <p>{figure.caption}</p>
    </div>
  </Panel>
}

function FigureDialog({ figure, file, canNavigate, move, dismiss }: {
  figure: Figure
  file: File
  canNavigate: boolean
  move: (direction: number) => void
  dismiss: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const url = useLocalFigure(file)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    closeButton.current?.focus()
  }, [])

  function handleKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (!canNavigate || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      move(event.key === 'ArrowLeft' ? -1 : 1)
    }
  }

  return <dialog ref={dialog} className="research-figure-dialog" aria-labelledby="research-figure-title"
    aria-describedby="research-figure-description" onKeyDown={handleKeys} onClose={dismiss}>
    <div className="research-dialog-header">
      <div><p>{figure.split}</p><h3 id="research-figure-title">{figure.title}</h3></div>
      <button ref={closeButton} type="button" className="button button-secondary button-small" aria-label="Close figure"
        onClick={() => dialog.current?.close()}><X size={19} aria-hidden="true" /></button>
    </div>
    {url && <img className="research-dialog-image" src={url} alt={figure.alt} width={figure.width} height={figure.height} />}
    <p id="research-figure-description">{figure.caption}</p>
    <div className="research-dialog-actions">
      {canNavigate && <>
        <button type="button" className="button button-secondary button-small" onClick={() => move(-1)}>
          <ArrowLeft size={16} aria-hidden="true" /> Previous
        </button>
        <button type="button" className="button button-secondary button-small" onClick={() => move(1)}>
          Next <ArrowRight size={16} aria-hidden="true" />
        </button>
      </>}
      {url && <a href={url} target="_blank" rel="noopener noreferrer" className="button button-secondary button-small">
        Open original size <ArrowUpRight size={16} aria-hidden="true" />
      </a>}
    </div>
  </dialog>
}

export function ResearchGallery() {
  const [category, setCategory] = useState(categories[0])
  const [localFiles, setLocalFiles] = useState<ReadonlyMap<number, File>>(() => new Map())
  const [activeId, setActiveId] = useState<number | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const importButton = useRef<HTMLButtonElement>(null)
  const visible = researchFigures.filter((figure) => category === categories[0] || category === figure.category)
  const available = visible.filter((figure) => localFiles.has(figure.id))
  const active = available.find((figure) => figure.id === activeId)
  const activeFile = active && localFiles.get(active.id)

  async function selectFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length) return

    setChecking(true)
    setError('')
    try {
      const checked = await Promise.all(files.map(async (file) => ({ file, figure: await verifyResearchFigure(file) })))
      setLocalFiles((previous) => {
        const next = new Map(previous)
        for (const { file, figure } of checked) {
          if (figure) next.set(figure.id, file)
        }
        return next
      })
      const rejected = checked.filter(({ figure }) => !figure).length
      if (rejected) setError(`${rejected} file${rejected === 1 ? ' did' : 's did'} not match the verified manifest. Choose the original PNGs from the research folder.`)
    } catch {
      setError('Could not verify these files. Open the gallery on localhost or HTTPS and try again.')
    } finally {
      setChecking(false)
    }
  }

  function move(direction: number) {
    const index = available.findIndex((figure) => figure.id === activeId)
    const next = (index + direction + available.length) % available.length
    setActiveId(available[next].id)
  }

  return <>
    <Panel className="research-gallery-controls">
      <div>
        <h3>Local review</h3>
        <p>Select original PNGs from the extracted research folder. Files stay in this tab and are checked against the manifest. Publication permissions are pending.</p>
      </div>
      <div className="research-gallery-actions">
        <input ref={input} type="file" accept=".png,image/png" multiple hidden aria-label="Original research figures" onChange={selectFiles} />
        <button ref={importButton} type="button" className="button button-small" disabled={checking} onClick={() => input.current?.click()}>
          <ImagePlus size={17} aria-hidden="true" /> Select figures
        </button>
        {localFiles.size > 0 && <button type="button" className="button button-secondary button-small" disabled={checking}
          onClick={() => { setLocalFiles(new Map()); setError(''); importButton.current?.focus() }}>Clear figures</button>}
      </div>
      {checking && <Loading>Verifying figure hashes…</Loading>}
      {error && <ErrorNotice message={error} />}
    </Panel>
    <div className="research-gallery-filter">
      <label htmlFor="research-figure-category">Category</label>
      <select id="research-figure-category" value={category} onChange={(event) => setCategory(event.currentTarget.value)}>
        {categories.map((name) => <option key={name}>{name}</option>)}
      </select>
      <p role="status">{localFiles.size} of {researchFigures.length} figures loaded</p>
    </div>
    <div className="research-gallery-grid">
      {visible.map((figure) => <FigureCard key={figure.id} figure={figure} file={localFiles.get(figure.id)} open={() => setActiveId(figure.id)} />)}
    </div>
    {active && activeFile && <FigureDialog figure={active} file={activeFile} canNavigate={available.length > 1}
      move={move} dismiss={() => setActiveId(null)} />}
  </>
}
