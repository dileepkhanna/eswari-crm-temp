import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CUSTOM_SERVICE, type AgentCompany } from '@/services/agent-data.service';

/** Heading shown above the dropdown, so the agent knows what kind of choice it is. */
export function serviceHeading(code: string | undefined): string {
  if (code === 'ASE' || code === 'ASE_TECH') return 'Services';
  if (code === 'ESWARI' || code === 'ESWARI_GROUP') return 'Property type';
  if (code === 'ESWARI_CAP') return 'Loan / service purpose';
  return 'Services';
}

interface Props {
  company: AgentCompany;
  selected: string[];
  customText: string;
  onSelectedChange: (next: string[]) => void;
  onCustomTextChange: (text: string) => void;
}

/** Dropdown with a tick box per service of the chosen company, plus "Custom / Other" with a text box. */
export default function AgentServicePicker({ company, selected, customText, onSelectedChange, onCustomTextChange }: Props) {
  const [open, setOpen] = useState(false);
  const heading = serviceHeading(company.code);
  const options = [...company.services, { value: CUSTOM_SERVICE, label: 'Custom / Other' }];
  const customOn = selected.includes(CUSTOM_SERVICE);

  const toggle = (value: string) => {
    onSelectedChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };

  // Keep the order of the list, not the order of clicking
  const selectedLabels = options.filter((o) => selected.includes(o.value)).map((o) => o.label);
  const summary = selectedLabels.length === 0
    ? `Select ${heading.toLowerCase()}`
    : selectedLabels.length <= 2
      ? selectedLabels.join(', ')
      : `${selectedLabels.slice(0, 2).join(', ')} +${selectedLabels.length - 2} more`;

  return (
    <div className="space-y-2">
      <Label htmlFor="services-trigger">
        {heading} <span className="text-xs font-normal text-muted-foreground">(optional, choose one or more)</span>
      </Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id="services-trigger"
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-label={heading}
            className={cn(
              'flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm',
              'ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
              selectedLabels.length === 0 && 'text-muted-foreground',
            )}
          >
            <span className="truncate text-left">{summary}</span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[--radix-popover-trigger-width] p-1"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div role="listbox" aria-multiselectable="true" aria-label={heading} className="max-h-64 overflow-y-auto">
            {options.map((o) => {
              const on = selected.includes(o.value);
              const id = `service-${o.value}`;
              return (
                <label
                  key={o.value}
                  htmlFor={id}
                  role="option"
                  aria-selected={on}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted"
                >
                  <Checkbox id={id} checked={on} onCheckedChange={() => toggle(o.value)} />
                  <span>{o.label}</span>
                </label>
              );
            })}
          </div>
          {selected.length > 0 && (
            <div className="mt-1 flex justify-between border-t px-2 pt-1.5 pb-0.5">
              <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => onSelectedChange([])}>
                Clear
              </button>
              <button type="button" className="text-xs font-medium text-primary" onClick={() => setOpen(false)}>
                Done
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>

      {/* Selected items, each removable without opening the dropdown */}
      {selectedLabels.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {options.filter((o) => selected.includes(o.value)).map((o) => (
            <span key={o.value} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs text-primary">
              {o.label}
              <button type="button" aria-label={`Remove ${o.label}`} onClick={() => toggle(o.value)} className="hover:text-foreground">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {customOn && (
        <Input
          aria-label="Custom service"
          value={customText}
          maxLength={200}
          onChange={(e) => onCustomTextChange(e.target.value)}
          placeholder="Describe what they need"
        />
      )}
    </div>
  );
}
