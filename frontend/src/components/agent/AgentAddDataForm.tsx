import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Loader2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import AgentServicePicker from '@/components/agent/AgentServicePicker';
import {
  AgentDataService,
  CUSTOM_SERVICE,
  getApiError,
  notifyAgentDataChanged,
  type AgentCompany,
  type UploadResult,
} from '@/services/agent-data.service';

const emptyForm = { name: '', phone: '', location: '', email: '', notes: '' };

interface Props {
  /** Called after records were saved, so the list behind the form can refresh. */
  onAdded: () => void;
}

export default function AgentAddDataForm({ onAdded }: Props) {
  const [companies, setCompanies] = useState<AgentCompany[]>([]);
  const [companyId, setCompanyId] = useState<string>('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [addedCount, setAddedCount] = useState(0);
  const [services, setServices] = useState<string[]>([]);
  const [customService, setCustomService] = useState('');
  const [tab, setTab] = useState('single');

  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    AgentDataService.getCompanies()
      .then(setCompanies)
      .catch((err) => toast.error(getApiError(err, 'Could not load companies.')));
  }, []);

  const selectedCompany = companies.find((c) => String(c.id) === companyId);
  const companyName = selectedCompany?.name;

  // Each company has its own services, so a new company starts with nothing selected
  const handleCompanyChange = (id: string) => {
    setCompanyId(id);
    setServices([]);
    setCustomService('');
  };

  const setField = (key: keyof typeof emptyForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) { toast.error('Please choose a company.'); return; }
    if (!form.name.trim()) { toast.error('Name is required.'); return; }
    if (!form.phone.trim()) { toast.error('Phone number is required.'); return; }
    const customOn = services.includes(CUSTOM_SERVICE);
    if (customOn && !customService.trim()) {
      toast.error('Describe the custom service, or untick "Custom / Other".');
      return;
    }

    setSaving(true);
    try {
      await AgentDataService.create({
        company: Number(companyId),
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        location: form.location.trim(),
        notes: form.notes.trim(),
        services: customOn ? services : services.filter((s) => s !== CUSTOM_SERVICE),
        custom_service: customOn ? customService.trim() : '',
      });
      toast.success(`Saved for ${companyName}.`);
      setAddedCount((n) => n + 1);
      setForm(emptyForm);
      setServices([]);
      setCustomService('');
      nameInputRef.current?.focus();
      notifyAgentDataChanged();
      onAdded();
    } catch (err) {
      toast.error(getApiError(err, 'Could not save this record.'));
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async () => {
    if (!companyId) { toast.error('Please choose a company.'); return; }
    if (!file) { toast.error('Please choose a file.'); return; }
    setUploading(true);
    setResult(null);
    try {
      const res = await AgentDataService.upload(file, Number(companyId));
      setResult(res);
      if (res.created > 0) {
        toast.success(`${res.created} records added for ${companyName}.`);
        notifyAgentDataChanged();
        onAdded();
      } else {
        toast.warning('No new records were added.');
      }
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      toast.error(getApiError(err, 'Upload failed.'));
    } finally {
      setUploading(false);
    }
  };

  const handleTemplate = async () => {
    try {
      await AgentDataService.downloadTemplate();
    } catch {
      toast.error('Could not download the template.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="company">Company <span className="text-destructive">*</span></Label>
        <Select value={companyId} onValueChange={handleCompanyChange}>
          <SelectTrigger id="company" aria-label="Company">
            <SelectValue placeholder="Choose the company this data is for" />
          </SelectTrigger>
          <SelectContent>
            {companies.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          The admin will assign this data to an employee of the company you pick.
        </p>
      </div>

      {/* Services follow the company; for uploads they come from the file's "services" column */}
      {selectedCompany && tab === 'single' && (
        <AgentServicePicker
          company={selectedCompany}
          selected={services}
          customText={customService}
          onSelectedChange={setServices}
          onCustomTextChange={setCustomService}
        />
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="single" className="flex-1 sm:flex-none">Single entry</TabsTrigger>
          <TabsTrigger value="upload" className="flex-1 sm:flex-none">Upload file</TabsTrigger>
        </TabsList>

        {/* Single entry */}
        <TabsContent value="single" className="mt-4">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="name">Name <span className="text-destructive">*</span></Label>
                <Input id="name" ref={nameInputRef} value={form.name} onChange={setField('name')} maxLength={100} placeholder="Contact name" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone">Phone <span className="text-destructive">*</span></Label>
                <Input id="phone" value={form.phone} onChange={setField('phone')} inputMode="tel" maxLength={20} placeholder="10-digit mobile number" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="location">Location</Label>
                <Input id="location" value={form.location} onChange={setField('location')} maxLength={255} placeholder="City or area" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" value={form.email} onChange={setField('email')} placeholder="Optional" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" value={form.notes} onChange={setField('notes')} rows={3} placeholder="Anything else the team should know" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {addedCount > 0 ? `${addedCount} added in this session` : ''}
              </p>
              <Button type="submit" disabled={saving}>
                {saving ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving...</> : 'Save'}
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* Upload */}
        <TabsContent value="upload" className="mt-4 space-y-4">
          <div className="rounded-xl border border-dashed p-4 sm:p-6 text-center space-y-3">
            <FileSpreadsheet className="w-10 h-10 mx-auto text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Upload an Excel (.xlsx) or CSV file with the columns <strong>name</strong>, <strong>phone</strong>,
              and optionally <strong>location</strong>, <strong>notes</strong>, <strong>email</strong>, <strong>services</strong>.
              Write service names separated by commas; anything not in the list is saved as a custom service.
              The template's second sheet lists the names for each company. Up to 5,000 rows.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
              <Input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                aria-label="Data file"
                className="max-w-xs"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }}
              />
              <Button type="button" variant="outline" onClick={handleTemplate}>
                <Download className="w-4 h-4 mr-2" />
                Template
              </Button>
            </div>
          </div>

          <div className="flex justify-end">
            <Button onClick={handleUpload} disabled={uploading || !file}>
              {uploading
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Uploading...</>
                : <><UploadCloud className="w-4 h-4 mr-2" />Upload</>}
            </Button>
          </div>

          {result && (
            <div className="rounded-xl border bg-background/60 p-4 space-y-3" role="status">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div><p className="text-2xl font-bold text-green-600">{result.created}</p><p className="text-xs text-muted-foreground">Added</p></div>
                <div><p className="text-2xl font-bold text-yellow-600">{result.duplicates}</p><p className="text-xs text-muted-foreground">Duplicates</p></div>
                <div><p className="text-2xl font-bold text-red-600">{result.invalid}</p><p className="text-xs text-muted-foreground">Invalid</p></div>
                <div><p className="text-2xl font-bold">{result.total_rows}</p><p className="text-xs text-muted-foreground">Rows in file</p></div>
              </div>
              {result.errors.length > 0 && (
                <div>
                  <p className="text-sm font-medium mb-1">Skipped rows</p>
                  <ul className="max-h-40 overflow-y-auto text-xs text-muted-foreground space-y-0.5 list-disc pl-5">
                    {result.errors.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
