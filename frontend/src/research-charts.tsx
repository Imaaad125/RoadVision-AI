import {
  Bar, BarChart, CartesianGrid, LabelList, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { BarShapeProps, TooltipContentProps } from 'recharts'
import { classificationResults, detectionResults, formatResearchPercent } from './research-data'
import './research-charts.css'

const axisTick = { fill: 'var(--color-secondary)', fontSize: 11 }
const labelTick = { fill: 'var(--color-primary)', fontSize: 11 }
const cursor = { fill: 'var(--research-chart-hover)' }
const axisPercent = (value: number) => `${Math.round(value * 100)}%`

function ClassificationBar({ x, y, width, height, payload }: BarShapeProps) {
  const fill = payload?.deployed ? 'var(--color-accent)' : 'var(--research-chart-neutral)'
  return <Rectangle x={x} y={y} width={width} height={height} radius={[0, 4, 4, 0]} fill={fill} />
}

function ClassificationTooltip({ active, label }: TooltipContentProps) {
  const row = classificationResults.find(({ shortName }) => shortName === label)
  if (!active || !row) return null

  return <div className="research-chart-tooltip" role="status">
    <strong>{row.model}</strong>
    <span>Macro F1 <b>{formatResearchPercent(row.macroF1)}</b></span>
    {row.deployed && <small>Deployed classifier</small>}
  </div>
}

export function ClassificationChart() {
  return <div className="research-chart-block">
    <div className="research-chart-frame">
      <ResponsiveContainer width="100%" height={322} minWidth={0}>
        <BarChart layout="vertical" data={classificationResults} title="Original test Macro F1 by classifier"
          accessibilityLayer margin={{ top: 4, right: 48, bottom: 1, left: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 4" />
          <XAxis type="number" domain={[0, 0.6]} ticks={[0, 0.2, 0.4, 0.6]} tick={axisTick}
            axisLine={false} tickLine={false} tickFormatter={axisPercent} />
          <YAxis type="category" dataKey="shortName" width={90} interval={0} tick={axisTick}
            axisLine={false} tickLine={false} tickMargin={7} />
          <Tooltip content={ClassificationTooltip} cursor={cursor} />
          <Bar dataKey="macroF1" name="Macro F1" shape={ClassificationBar} maxBarSize={19} isAnimationActive={false}>
            <LabelList position="right" dataKey="macroF1" offset={6} {...labelTick}
              formatter={value => typeof value === 'number' ? formatResearchPercent(value) : ''} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
    <ul className="research-chart-legend" aria-label="Classification chart legend">
      <li><span className="research-chart-swatch deployed" aria-hidden="true" />Deployed classifier</li>
      <li><span className="research-chart-swatch" aria-hidden="true" />Comparison classifiers</li>
    </ul>
    <details className="research-data-details">
      <summary>View classification data</summary>
      <table>
        <caption className="sr-only">Original test classification comparison</caption>
        <thead><tr><th scope="col">Model</th><th scope="col" className="research-data-value">Macro F1</th><th scope="col">Source</th></tr></thead>
        <tbody>
          {classificationResults.map(row => <tr key={row.model}>
            <th scope="row">{row.model}{row.deployed && <span className="research-data-deployed">Deployed</span>}</th>
            <td className="research-data-value">{formatResearchPercent(row.macroF1)}</td>
            <td>{row.source}</td>
          </tr>)}
        </tbody>
      </table>
    </details>
  </div>
}

const [baseline, detector] = detectionResults
const detectionMetrics = [
  { label: 'mAP50–95', key: 'meanAP' },
  { label: 'mAP50', key: 'map50' },
  { label: 'mAP75', key: 'map75' },
] as const
const detectionChartData = detectionMetrics.map(({ label, key }) => ({
  label, baseline: baseline[key], deployed: detector[key],
}))

function DetectionTooltip({ active, label }: TooltipContentProps) {
  const row = detectionChartData.find(metric => metric.label === label)
  if (!active || !row) return null

  return <div className="research-chart-tooltip" role="status">
    <strong>{row.label}</strong>
    <span>{baseline.shortName} <b>{formatResearchPercent(row.baseline)}</b></span>
    <span>{detector.shortName} <b>{formatResearchPercent(row.deployed)}</b></span>
  </div>
}

export function DetectionChart() {
  return <div className="research-chart-block">
    <div className="research-chart-frame">
      <ResponsiveContainer width="100%" height={322} minWidth={0}>
        <BarChart data={detectionChartData} title="Original test mean average precision by detector"
          accessibilityLayer barGap={7} margin={{ top: 11, right: 10, bottom: 1, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 4" />
          <XAxis dataKey="label" interval={0} tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis domain={[0, 0.4]} ticks={[0, 0.1, 0.2, 0.3, 0.4]} width={39} tick={axisTick}
            axisLine={false} tickLine={false} tickFormatter={axisPercent} />
          <Tooltip content={DetectionTooltip} cursor={cursor} />
          <Bar dataKey="baseline" name={baseline.shortName} radius={[4, 4, 0, 0]} maxBarSize={29}
            fill="var(--research-chart-neutral)" isAnimationActive={false} />
          <Bar dataKey="deployed" name={detector.shortName} radius={[4, 4, 0, 0]} maxBarSize={29}
            fill="var(--color-accent)" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
    <ul className="research-chart-legend" aria-label="Detection chart legend">
      <li><span className="research-chart-swatch" aria-hidden="true" />{baseline.shortName}</li>
      <li><span className="research-chart-swatch deployed" aria-hidden="true" />{detector.shortName} · deployed</li>
    </ul>
    <details className="research-data-details">
      <summary>View detection data</summary>
      <table>
        <caption className="sr-only">Original test detection comparison</caption>
        <thead><tr>
          <th scope="col">Model</th>
          {detectionMetrics.map(metric => <th key={metric.key} scope="col" className="research-data-value">{metric.label}</th>)}
        </tr></thead>
        <tbody>{detectionResults.map(row => <tr key={row.model}>
          <th scope="row">{row.model}{row.deployed && <span className="research-data-deployed">Deployed</span>}</th>
          {detectionMetrics.map(({ key }) => <td key={key} className="research-data-value">{formatResearchPercent(row[key])}</td>)}
        </tr>)}</tbody>
      </table>
      <p>The selected test metrics CSV reports V2 mAP50 and mAP50–95. V2 mAP75 and the baseline scores come from the supplied experiment results.</p>
    </details>
  </div>
}
