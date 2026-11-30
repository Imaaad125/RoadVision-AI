import { AlertCircle, LoaderCircle, ScanLine } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export function Brand({ onClick }: { onClick?: () => void }) {
  return <Link to="/" className="brand" onClick={onClick}>
    <span className="brand-mark"><ScanLine size={21} aria-hidden="true" /></span>
    <span>RoadVision <strong>AI</strong></span>
  </Link>
}

export function PageHeading({ title, children }: { title: string; children: ReactNode }) {
  return <header className="page-heading">
    <h1>{title}</h1>
    <p>{children}</p>
  </header>
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{children}</section>
}

export function Loading({ children }: { children: ReactNode }) {
  return <div className="notice" role="status"><LoaderCircle className="animate-spin" size={19} aria-hidden="true" />{children}</div>
}

export function ErrorNotice({ message }: { message: string }) {
  return <div className="notice error" role="alert"><AlertCircle size={19} aria-hidden="true" />{message}</div>
}
