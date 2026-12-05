import { useEffect, useRef, useState } from 'preact/hooks';
import { isHexColor } from '../../shared/settings';

const PALETTE: [string, string][] = [
  ['39ff14', 'Neon green'],
  ['00d9ff', 'Cyan'],
  ['9b72ff', 'Purple'],
  ['ff4ca0', 'Pink'],
  ['ffb020', 'Amber'],
  ['ffffff', 'White'],
];

const hexToHsv = (hex: string): [number, number, number] => {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return [Math.round(hue) % 360, Math.round(max ? (delta / max) * 100 : 0), Math.round(max * 100)];
};

const hsvToHex = (hue: number, saturation: number, value: number): string => {
  const h = hue;
  const s = saturation / 100;
  const v = value / 100;
  const channel = (n: number): string => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(Math.min(k, 4 - k, 1), 0)) * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return channel(5) + channel(3) + channel(1);
};

interface Props {
  prefix: '' | 'bg-';
  label: string;
  value: string;
  onChange(value: string): void;
}

export function ColorField({ prefix, label, value, onChange }: Props) {
  const [text, setText] = useState(value ? `#${value}` : '');
  const [hue, setHue] = useState(110);
  const [saturation, setSaturation] = useState(92);
  const [brightness, setBrightness] = useState(100);
  const square = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setText(value ? `#${value}` : '');
    if (isHexColor(value)) {
      const [h, s, v] = hexToHsv(value);
      setHue(h);
      setSaturation(s);
      setBrightness(v);
    }
  }, [value]);

  const pick = (h: number, s: number, v: number): void => {
    setHue(h);
    setSaturation(s);
    setBrightness(v);
    onChange(hsvToHex(h, s, v));
  };

  const pickSquare = (event: PointerEvent): void => {
    const rect = square.current!.getBoundingClientRect();
    const nextSaturation = Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * 100);
    const nextBrightness = Math.round((1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))) * 100);
    pick(hue, nextSaturation, nextBrightness);
  };

  const background = prefix === 'bg-';
  return (
    <fieldset
      id={`${prefix}color-field`}
      style={{ '--picker-color': background ? 'var(--background-color,var(--accent))' : 'var(--accent)' }}
    >
      <legend>{label}</legend>
      {PALETTE.map(([swatch, name]) => (
        <button
          class="swatch"
          type="button"
          style={{ '--swatch': `#${swatch}` }}
          aria-label={name}
          aria-pressed={swatch === value.toLowerCase()}
          onClick={() => onChange(swatch)}
        />
      ))}
      <input
        id={`${prefix}color`}
        class="color-hex"
        aria-label={`${label} in hex format`}
        value={text}
        maxLength={7}
        pattern="#[0-9a-fA-F]{6}"
        spellcheck={false}
        placeholder={background ? 'Same as text' : undefined}
        onInput={event => {
          const next = event.currentTarget.value;
          setText(next);
          onChange(next.replace(/^#/, ''));
        }}
      />
      <details class="color-picker">
        <summary>
          <span class="color-preview" aria-hidden="true" />
          Pick color
        </summary>
        <div class="color-panel">
          <div
            id={`${prefix}color-square`}
            class="color-square"
            aria-hidden="true"
            style={{ '--hue': String(hue) }}
            ref={square}
            onPointerDown={event => {
              if (event.button !== 0) return;
              square.current!.setPointerCapture?.(event.pointerId);
              pickSquare(event as PointerEvent);
            }}
            onPointerMove={event => {
              if (square.current?.hasPointerCapture(event.pointerId)) pickSquare(event as PointerEvent);
            }}
          >
            <span id={`${prefix}color-marker`} class="color-marker" style={{ left: `${saturation}%`, top: `${100 - brightness}%` }} />
          </div>
          <label>
            Hue
            <input
              class="hue"
              type="range"
              min="0"
              max="359"
              value={hue}
              onInput={event => pick(Number(event.currentTarget.value), saturation, brightness)}
            />
          </label>
          <label>
            Saturation
            <input
              type="range"
              min="0"
              max="100"
              value={saturation}
              onInput={event => pick(hue, Number(event.currentTarget.value), brightness)}
            />
          </label>
          <label>
            Brightness
            <input
              type="range"
              min="0"
              max="100"
              value={brightness}
              onInput={event => pick(hue, saturation, Number(event.currentTarget.value))}
            />
          </label>
        </div>
      </details>
    </fieldset>
  );
}
