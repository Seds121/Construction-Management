'use client';
import { MODULE_KEYS, MODULE_LABELS, type ModuleKey } from '@seds/permissions';

export function ModulePicker({ value, onChange, disabled }: { value: ModuleKey[]; onChange: (v: ModuleKey[]) => void; disabled?: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {MODULE_KEYS.map((k) => (
        <label key={k} className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm">
          <input
            type="checkbox"
            disabled={disabled}
            checked={value.includes(k)}
            onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))}
          />
          {MODULE_LABELS[k]}
        </label>
      ))}
    </div>
  );
}
