import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useCopyFeedback } from '@/shared/useCopyFeedback';
import {
  CONNECTOR_DEFAULTS,
  useConnectorTuning,
  type ConnectorTuning,
} from '@/store/connectorTuning';

// TEMPORARY: sliders for the look of the lines between pinned tooltips and their highlights.
// Delete with connectorTuning.ts and its mount in ContentApp once the values are settled.

type Key = Exclude<keyof ConnectorTuning, 'enabled'>;
interface Slider {
  key: Key;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const GROUPS: { title: string; sliders: Slider[] }[] = [
  {
    title: 'Shape',
    sliders: [
      { key: 'curve', label: 'Curve (0 = straight)', min: 0, max: 0.8, step: 0.05 },
      { key: 'markGap', label: 'Gap at highlight', min: -4, max: 8, step: 1, unit: 'px' },
      { key: 'tooltipInset', label: 'Under tooltip', min: 0, max: 16, step: 1, unit: 'px' },
    ],
  },
  {
    title: 'Stroke',
    sliders: [
      { key: 'width', label: 'Width', min: 0.5, max: 4, step: 0.25, unit: 'px' },
      { key: 'opacity', label: 'Opacity', min: 0.1, max: 1, step: 0.05 },
      { key: 'haloWidth', label: 'Halo width', min: 0, max: 12, step: 1, unit: 'px' },
      { key: 'haloOpacity', label: 'Halo opacity', min: 0, max: 0.6, step: 0.05 },
      { key: 'dotRadius', label: 'Dot radius', min: 0, max: 6, step: 0.5, unit: 'px' },
    ],
  },
  {
    title: 'Motion',
    sliders: [
      { key: 'drawMs', label: 'Draw in', min: 0, max: 800, step: 10, unit: 'ms' },
      { key: 'drawDelayMs', label: 'Draw delay', min: 0, max: 400, step: 10, unit: 'ms' },
      { key: 'exitMs', label: 'Retract', min: 0, max: 600, step: 10, unit: 'ms' },
      { key: 'blur', label: 'Blur in/out', min: 0, max: 6, step: 0.5, unit: 'px' },
    ],
  },
  {
    title: 'Emphasis',
    sliders: [
      { key: 'dimOthers', label: 'Dim others on hover', min: 0, max: 100, step: 5, unit: '%' },
      { key: 'hoverBoost', label: 'Hovered thicker by', min: 0, max: 3, step: 0.25, unit: 'px' },
      { key: 'distanceFade', label: 'Fade with length', min: 0, max: 100, step: 5, unit: '%' },
    ],
  },
];

export const ConnectorTuner: React.FC = () => {
  const tuning = useConnectorTuning();
  const [open, setOpen] = useState(true);
  const { copied, copy } = useCopyFeedback();

  const values = Object.fromEntries(
    (Object.keys(CONNECTOR_DEFAULTS) as (keyof ConnectorTuning)[]).map((k) => [k, tuning[k]])
  );

  return (
    <div
      className="fixed top-4 left-4 flex w-[248px] flex-col overflow-hidden rounded-lg bg-bg-elevated text-xs text-text-main shadow-[0_2px_5px_-1px_rgba(0,0,0,0.35)] ring-1 ring-edge"
      style={{ zIndex: 2000, maxHeight: 'calc(100vh - 32px)' }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex shrink-0 cursor-pointer items-center gap-2 px-4 py-2 text-left"
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <span>Connector lines (temporary)</span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 overflow-y-auto px-4 pb-4">
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="text-text-secondary">Show lines</span>
            <input
              type="checkbox"
              checked={tuning.enabled}
              onChange={(e) => tuning.set({ enabled: e.target.checked })}
            />
          </label>
          {GROUPS.map((group) => (
            <div key={group.title} className="flex flex-col gap-2 border-t border-divider pt-2">
              <p className="text-text-secondary">{group.title}</p>
              {group.sliders.map((s) => (
                <label key={s.key} className="flex flex-col gap-1">
                  <span className="flex justify-between">
                    <span className="text-text-secondary">{s.label}</span>
                    <span>
                      {tuning[s.key]}
                      {s.unit}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={tuning[s.key]}
                    onChange={(e) => tuning.set({ [s.key]: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
              ))}
            </div>
          ))}
          <div className="flex gap-2 border-t border-divider pt-2">
            <button
              type="button"
              onClick={() => tuning.reset()}
              className="cursor-pointer rounded-md bg-button px-2 py-1 hover:bg-button-hover"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => void copy(JSON.stringify(values, null, 2))}
              className="flex cursor-pointer items-center gap-1 rounded-md bg-button px-2 py-1 hover:bg-button-hover"
            >
              {copied && <Check size={12} />}
              {copied ? 'Copied' : 'Copy values'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
