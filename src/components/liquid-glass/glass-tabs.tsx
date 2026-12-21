'use client'

// GlassTabs — a segmented control whose selection slides as a liquid glass lens.
//
//   const [view, setView] = useState('week')
//   <GlassTabs
//     aria-label="Range"
//     value={view}
//     onValueChange={setView}
//     options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]}
//   />
//
// Behaviour comes from UI SDK's segmented control: a radiogroup with one tab stop, arrow
// keys that move the selection, and a hidden radio per option so `name` submits with a
// form. Needs @ui-sdk/core and @ui-sdk/react. Colours come from the classes below:
// change `highlightClassName` to recolour the lens. COPY VERBATIM. MIT.

import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import type { ReactNode } from 'react'

import { GlassLens } from './glass-lens'

export type GlassTabOption<T extends string> = {
  value: T
  label: ReactNode
  icon?: ReactNode
  disabled?: boolean
  'aria-label'?: string
}

export type GlassTabsProps<T extends string> = {
  options: readonly GlassTabOption<T>[]
  value: T | null
  onValueChange: (value: T) => void
  'aria-label': string
  /** Side by side (default) or stacked. */
  orientation?: 'horizontal' | 'vertical'
  /** Submits the selected value under this name with the form around it. */
  name?: string
  size?: 'sm' | 'md' | 'lg'
  /** Classes of the selected (resting) pill; its background colour is the lens colour. */
  highlightClassName?: string
  /** Optional classes applied to the selected item label/icon (for example `!text-black`). */
  selectedTextClassName?: string
  className?: string
}

const sizes = {
  sm: 'h-7 px-3 text-xs gap-1.5 [&_svg]:size-3.5',
  md: 'h-8 px-3.5 text-[13px] gap-1.5 [&_svg]:size-4',
  lg: 'h-10 px-4 text-sm gap-2 [&_svg]:size-4',
}

// Outer corners concentric with the pill items (`item half-height + p-1`).
const stacked = {
  sm: 'rounded-[18px]',
  md: 'rounded-[20px]',
  lg: 'rounded-[24px]',
}

export function GlassTabs<T extends string>({
  options,
  value,
  onValueChange,
  orientation = 'horizontal',
  name,
  size = 'md',
  highlightClassName = 'bg-white dark:bg-neutral-700',
  selectedTextClassName,
  className = '',
  ...aria
}: GlassTabsProps<T>) {
  const vertical = orientation === 'vertical'
  const corners = /(^|\s)!?rounded-/.test(className) ? '' : vertical ? stacked[size] : 'rounded-full'
  const usesLightHighlightInDark =
    (/\btext-(?:black|neutral-900|neutral-950|zinc-900|zinc-950|slate-900|slate-950)\b/.test(highlightClassName) ||
      (/\bbg-white\b/.test(highlightClassName) && !/\bdark:bg-/.test(highlightClassName)))
  const selectedClasses =
    selectedTextClassName ??
    (usesLightHighlightInDark
      ? 'text-black dark:text-black [[data-glass-traveling]_&]:text-zinc-500 dark:[[data-glass-traveling]_&]:text-zinc-400'
      : 'text-neutral-900 dark:text-white [[data-glass-traveling]_&]:text-neutral-500 dark:[[data-glass-traveling]_&]:text-neutral-400')
  const selectedInnerTextClass = selectedTextClassName
    ? selectedTextClassName
    : usesLightHighlightInDark
      ? 'text-black [[data-glass-traveling]_&]:text-zinc-400'
      : ''

  return (
    <SegmentedControl<T>
      aria-label={aria['aria-label']}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next)
      }}
      orientation={orientation}
      name={name}
      data-glass-host=""
      className={`relative isolate inline-flex ${vertical ? 'flex-col items-stretch' : 'items-center'} gap-1 ${corners} bg-black/[0.05] p-1 dark:bg-white/[0.08] ${className}`}
    >
      <GlassLens value={value} orientation={orientation} />
      {options.map((o) => {
        const selected = o.value === value
        return (
          <SegmentedControlItem
            key={o.value}
            value={o.value}
            disabled={o.disabled}
            aria-label={o['aria-label']}
            className={`relative inline-flex items-center justify-center rounded-full font-semibold whitespace-nowrap transition-colors duration-200 outline-none [[data-glass-moving]_&]:transition-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] [&_svg]:shrink-0 ${sizes[size]} ${
              o.disabled
                ? 'cursor-not-allowed opacity-40 text-neutral-500'
                : selected
                  ? `cursor-pointer ${selectedClasses}`
                  : 'cursor-pointer text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
            }`}
          >
            {selected && (
              <span
                aria-hidden
                data-glass-highlight=""
                className={`absolute inset-0 z-0 rounded-full [[data-glass-moving]_&]:opacity-0 ${highlightClassName}`}
              />
            )}
            {o.icon && (
              <span className={`relative z-20 flex ${selected ? selectedInnerTextClass : ''}`}>
                {o.icon}
              </span>
            )}
            {o.label !== undefined && o.label !== null && o.label !== '' && (
              <span className={`relative z-20 ${selected ? selectedInnerTextClass : ''}`}>
                {o.label}
              </span>
            )}
          </SegmentedControlItem>
        )
      })}
    </SegmentedControl>
  )
}

export default GlassTabs
