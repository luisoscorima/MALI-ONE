import { FormEvent, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Archive, ArchiveRestore, BarChart3, ChevronDown, Copy, Download, FileSpreadsheet, Pencil, QrCode, Trash2, Upload } from 'lucide-react';
import type { QrStyleDto, ShortLinkDto, UpdateShortLinkDto } from '@mali-one/shared';
import { DEFAULT_QR_STYLE, formatLimaDateTime } from '@mali-one/shared';
import { IconActionButton } from '@/components/icon-action-button';
import { api } from '@/lib/api';
import { formatLinkDestination } from '@/lib/format-link';
import { downloadLinksExcel } from '@/lib/links-export';
import {
  formatTagsInput,
  parseTagsInput,
  parseWhatsappTarget,
} from '@/lib/parse-tags';
import { useToast } from '@/contexts/toast-context';
import { useConfirm } from '@/hooks/use-confirm';
import { AlertBanner, EmptyState, Spinner, TableSkeleton } from '@/components/feedback';
import { LinksBulkFileUpload, LinksBulkImport } from '@/components/links-bulk-import';
import { PageHeader } from '@/components/page-header';
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Pagination,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableShell,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@/components/ui';

const QrDesignerPanel = lazy(() =>
  import('@/components/qr-designer-panel').then((m) => ({
    default: m.QrDesignerPanel,
  })),
);
const LinkStatsPanel = lazy(() =>
  import('@/components/link-stats-panel').then((m) => ({
    default: m.LinkStatsPanel,
  })),
);

type Tab = 'url' | 'file' | 'whatsapp';
type DatePeriod = '7d' | '30d' | '90d' | 'current-month' | 'previous-month' | 'all';

function formatUtcDate(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getLimaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
}

function getDatePeriodRange(period: DatePeriod) {
  if (period === 'all') return {};
  const today = getLimaToday();
  let from = new Date(today);
  let to = new Date(today);

  if (period === 'current-month') {
    from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  } else if (period === 'previous-month') {
    from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
    to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
  } else {
    const days = period === '7d' ? 7 : period === '90d' ? 90 : 30;
    from.setUTCDate(from.getUTCDate() - (days - 1));
  }

  return { createdFrom: formatUtcDate(from), createdTo: formatUtcDate(to) };
}

interface EditLinkState {
  link: ShortLinkDto;
  url: string;
  phone: string;
  text: string;
  tags: string;
  catalogCursoId: string;
  catalogProgramaId: string;
  catalogSedeId: string;
  leadSourceSlug: string;
  leadCampaign: string;
  saving: boolean;
}

type CatalogOptions = {
  cursos: Array<{ id: string; nombre: string }>;
  programas: Array<{ id: string; nombre: string }>;
  sedes: Array<{ id: string; nombre: string }>;
  fuentes: Array<{ id: string; nombre: string }>;
};

const EMPTY_CATALOG_OPTIONS: CatalogOptions = { cursos: [], programas: [], sedes: [], fuentes: [] };

function CatalogFields({
  options,
  cursoId,
  programaId,
  sedeId,
  fuenteId,
  campaign,
  onCurso,
  onPrograma,
  onSede,
  onFuente,
  onCampaign,
}: {
  options: CatalogOptions;
  cursoId: string;
  programaId: string;
  sedeId: string;
  fuenteId: string;
  campaign: string;
  onCurso: (value: string) => void;
  onPrograma: (value: string) => void;
  onSede: (value: string) => void;
  onFuente: (value: string) => void;
  onCampaign: (value: string) => void;
}) {
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <CatalogSelect label="Curso" value={cursoId} options={options.cursos} onChange={onCurso} />
        <CatalogSelect label="Programa" value={programaId} options={options.programas} onChange={onPrograma} />
        <CatalogSelect label="Sede" value={sedeId} options={options.sedes} onChange={onSede} />
      </div>
      {/* Captación de CRM Educación: de dónde vienen los leads de este enlace. Un enlace por lugar donde se publica. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <CatalogSelect label="Fuente" value={fuenteId} options={options.fuentes} onChange={onFuente} />
        <label className="grid gap-2 text-sm">
          <span>Campaña (opcional)</span>
          <Input placeholder="ej. VeraneArte 2027" value={campaign} onChange={(e) => onCampaign(e.target.value)} maxLength={120} />
        </label>
      </div>
    </div>
  );
}

function CatalogSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ id: string; nombre: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-2 text-sm">
      <span>{label}</span>
      <Select value={value || '__none__'} onValueChange={(next) => onChange(next === '__none__' ? '' : next)}>
        <SelectTrigger>
          <SelectValue placeholder="Ninguno" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">Ninguno</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.nombre}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

function TagsField({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
}) {
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-2 block text-sm text-muted">
        Etiquetas (opcional, separadas por coma)
      </span>
      <Input
        id={id}
        placeholder="campana, ventas, qr-flyer"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="mt-1 text-xs text-muted">
        Minúsculas, números, guiones y guiones bajos. Máx. 10 etiquetas.
      </p>
    </label>
  );
}

function ImportDisclosure({
  id,
  open,
  onToggle,
  children,
}: {
  id: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={id}
        >
          <FileSpreadsheet className="size-4" />
          Importar
          <ChevronDown
            className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </Button>
      </div>
      {open && (
        <div id={id} className="mt-4 space-y-4">
          {children}
        </div>
      )}
    </div>
  );
}

export function LinksPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('url');
  const [bulkImportOpen, setBulkImportOpen] = useState<Record<Tab, boolean>>({
    url: false,
    file: false,
    whatsapp: false,
  });
  const [url, setUrl] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [whatsappText, setWhatsappText] = useState('');
  const [catalogCursoId, setCatalogCursoId] = useState('');
  const [catalogProgramaId, setCatalogProgramaId] = useState('');
  const [catalogSedeId, setCatalogSedeId] = useState('');
  const [leadSourceSlug, setLeadSourceSlug] = useState('');
  const [leadCampaign, setLeadCampaign] = useState('');
  const [catalogOptions, setCatalogOptions] = useState<CatalogOptions>(EMPTY_CATALOG_OPTIONS);
  const [customSlug, setCustomSlug] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [datePeriod, setDatePeriod] = useState<DatePeriod>('30d');
  const [showArchived, setShowArchived] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileDropActive, setFileDropActive] = useState(false);
  const [links, setLinks] = useState<ShortLinkDto[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const pageSize = 25;
  const [listLoading, setListLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [qrModalLink, setQrModalLink] = useState<ShortLinkDto | null>(null);
  const [qrModalSavedStyle, setQrModalSavedStyle] = useState<QrStyleDto | null>(
    null,
  );
  const [editLink, setEditLink] = useState<EditLinkState | null>(null);
  const [statsLink, setStatsLink] = useState<ShortLinkDto | null>(null);
  const [defaultQrStyle, setDefaultQrStyle] = useState<QrStyleDto>({
    ...DEFAULT_QR_STYLE,
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkQrFormat, setBulkQrFormat] = useState<'png' | 'svg'>('png');
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [excelExporting, setExcelExporting] = useState(false);
  const [exportPanelOpen, setExportPanelOpen] = useState(false);
  const listRequestId = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDefaultQrStyle = useCallback(async () => {
    try {
      const style = await api.getQrDefaultStyle();
      setDefaultQrStyle(style);
    } catch {
      setDefaultQrStyle({ ...DEFAULT_QR_STYLE });
    }
  }, []);

  useEffect(() => {
    void loadDefaultQrStyle();
    void api.whatsappCatalogOptions()
      .then(setCatalogOptions)
      .catch(() => setCatalogOptions(EMPTY_CATALOG_OPTIONS));
  }, [loadDefaultQrStyle]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [datePeriod, debouncedSearch, showArchived, tagFilter, typeFilter]);

  function openQrDesigner(link: ShortLinkDto) {
    setQrModalSavedStyle(link.qrStyle ?? defaultQrStyle);
    setQrModalLink(link);
  }

  function closeQrDesigner() {
    setQrModalLink(null);
    setQrModalSavedStyle(null);
  }

  function toggleBulkImport(target: Tab) {
    setBulkImportOpen((current) => ({
      ...current,
      [target]: !current[target],
    }));
  }

  const loadLinks = useCallback(async () => {
    const requestId = ++listRequestId.current;
    setListLoading(true);
    setError('');
    try {
      const data = await api.listLinks({
        page,
        pageSize,
        search: debouncedSearch || undefined,
        tag: tagFilter || undefined,
        type: typeFilter,
        includeArchived: showArchived,
        ...getDatePeriodRange(datePeriod),
      });
      if (requestId !== listRequestId.current) return;
      setLinks(data.items);
      setAllTags(data.tags);
      setTotal(data.total);
      setTotalPages(data.totalPages);
      if (data.totalPages > 0 && page > data.totalPages) {
        setPage(data.totalPages);
      }
    } catch (e) {
      if (requestId !== listRequestId.current) return;
      const msg = e instanceof Error ? e.message : 'Error al cargar enlaces';
      setError(msg);
      toast.error(msg);
    } finally {
      if (requestId === listRequestId.current) setListLoading(false);
    }
  }, [datePeriod, debouncedSearch, page, showArchived, tagFilter, toast, typeFilter]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  function getTagsFromInput() {
    const tags = parseTagsInput(tagsInput);
    return tags.length ? tags : undefined;
  }

  async function handleShorten(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const data = await api.shortenUrl(
        url,
        customSlug || undefined,
        getTagsFromInput(),
      );
      setUrl('');
      setCustomSlug('');
      setTagsInput('');
      await loadLinks();
      toast.success('Enlace acortado correctamente');
      openQrDesigner(data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al acortar';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleWhatsapp(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const data = await api.createWhatsappLink(
        whatsappPhone,
        whatsappText || undefined,
        customSlug || undefined,
        getTagsFromInput(),
        {
          catalogCursoId: catalogCursoId || null,
          catalogProgramaId: catalogProgramaId || null,
          catalogSedeId: catalogSedeId || null,
          leadSourceSlug: leadSourceSlug || null,
          leadCampaign: leadCampaign.trim() || null,
        },
      );
      setWhatsappPhone('');
      setWhatsappText('');
      setCatalogCursoId('');
      setCatalogProgramaId('');
      setCatalogSedeId('');
      setLeadSourceSlug('');
      setLeadCampaign('');
      setCustomSlug('');
      setTagsInput('');
      await loadLinks();
      toast.success('Enlace de WhatsApp creado correctamente');
      openQrDesigner(data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al crear enlace de WhatsApp';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setSubmitting(true);
    setError('');
    try {
      const data = await api.uploadFile(
        file,
        customSlug || undefined,
        getTagsFromInput(),
      );
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setCustomSlug('');
      setTagsInput('');
      await loadLinks();
      toast.success('Archivo subido correctamente');
      openQrDesigner(data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al subir archivo';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  function openEdit(link: ShortLinkDto) {
    if (link.type === 'WHATSAPP') {
      const { phone, text } = parseWhatsappTarget(link.targetUrl);
      setEditLink({
        link,
        url: '',
        phone,
        text,
        tags: formatTagsInput(link.tags),
        catalogCursoId: link.catalogCurso?.id ?? '',
        catalogProgramaId: link.catalogPrograma?.id ?? '',
        catalogSedeId: link.catalogSede?.id ?? '',
        leadSourceSlug: link.leadSourceSlug ?? '',
        leadCampaign: link.leadCampaign ?? '',
        saving: false,
      });
      return;
    }

    setEditLink({
      link,
      url: link.type === 'URL' ? link.targetUrl : '',
      phone: '',
      text: '',
      tags: formatTagsInput(link.tags),
      catalogCursoId: '',
      catalogProgramaId: '',
      catalogSedeId: '',
      leadSourceSlug: '',
      leadCampaign: '',
      saving: false,
    });
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editLink) return;

    setEditLink((current) => (current ? { ...current, saving: true } : null));
    setError('');

    const body: UpdateShortLinkDto = {
      tags: parseTagsInput(editLink.tags),
    };

    if (editLink.link.type === 'WHATSAPP') {
      body.phone = editLink.phone;
      body.text = editLink.text;
      body.catalogCursoId = editLink.catalogCursoId || null;
      body.catalogProgramaId = editLink.catalogProgramaId || null;
      body.catalogSedeId = editLink.catalogSedeId || null;
      body.leadSourceSlug = editLink.leadSourceSlug || null;
      body.leadCampaign = editLink.leadCampaign.trim() || null;
    } else if (editLink.link.type === 'URL') {
      body.url = editLink.url;
    }

    try {
      await api.updateLink(editLink.link.id, body);
      toast.success('Enlace actualizado (URL corta y QR sin cambios)');
      setEditLink(null);
      await loadLinks();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al actualizar enlace';
      setError(msg);
      toast.error(msg);
      setEditLink((current) => (current ? { ...current, saving: false } : null));
    }
  }

  async function handleArchive(link: ShortLinkDto) {
    const archiving = !link.archivedAt;
    if (archiving) {
      const ok = await confirm({
        title:
          link.type === 'WHATSAPP'
            ? '¿Archivar este enlace de WhatsApp?'
            : '¿Archivar este enlace?',
        description:
          link.type === 'WHATSAPP'
            ? 'Deja de verse en la lista. La URL sigue funcionando y los mensajes nuevos se siguen atribuyendo a este enlace.'
            : 'Deja de verse en la lista. La URL y el QR siguen funcionando.',
        confirmLabel: 'Archivar',
      });
      if (!ok) return;
    }

    try {
      await api.setLinkArchived(link.id, archiving);
      toast.success(
        archiving
          ? 'Enlace archivado. Sigue activo, solo queda fuera de la lista.'
          : 'Enlace visible de nuevo en la lista',
      );
      await loadLinks();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'No se pudo actualizar el archivo';
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleDelete(link: ShortLinkDto) {
    const ok = await confirm({
      title:
        link.type === 'WHATSAPP'
          ? '¿Eliminar este enlace de WhatsApp?'
          : '¿Eliminar este enlace?',
      description:
        link.type === 'WHATSAPP'
          ? 'Eliminar apaga la URL. Ya no recibirás mensajes de este enlace. Si aún ingresan, entran como WhatsApp orgánico al CRM. Los leads ya guardados no cambian.'
          : 'Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteLink(link.id);
      if (qrModalLink?.id === link.id) closeQrDesigner();
      setSelectedIds((prev) => prev.filter((selectedId) => selectedId !== link.id));
      toast.success('Enlace eliminado');
      await loadLinks();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al eliminar';
      setError(msg);
      toast.error(msg);
    }
  }

  async function copyText(text: string, label = 'Enlace') {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado al portapapeles`);
    } catch {
      toast.error('No se pudo copiar al portapapeles');
    }
  }

  function toggleLinkSelection(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleAllVisibleLinks(visibleIds: string[]) {
    setSelectedIds((prev) => {
      const allSelected =
        visibleIds.length > 0 && visibleIds.every((id) => prev.includes(id));
      if (allSelected) {
        return prev.filter((id) => !visibleIds.includes(id));
      }
      return [...new Set([...prev, ...visibleIds])];
    });
  }

  function getExportTargets(visibleLinks: ShortLinkDto[]) {
    if (selectedIds.length > 0) {
      return visibleLinks.filter((link) => selectedIds.includes(link.id));
    }
    return visibleLinks;
  }

  async function handleBulkQrDownload(visibleLinks: ShortLinkDto[]) {
    const targets = getExportTargets(visibleLinks);
    if (targets.length === 0) {
      toast.error('No hay enlaces para descargar');
      return;
    }
    if (targets.length > 50) {
      toast.error('Máximo 50 QR por descarga. Reduce la selección.');
      return;
    }
    setBulkDownloading(true);
    try {
      await api.downloadQrBulk(
        targets.map((link) => link.id),
        bulkQrFormat,
      );
      toast.success(`ZIP con ${targets.length} QR descargado`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al descargar QR';
      toast.error(msg);
    } finally {
      setBulkDownloading(false);
    }
  }

  function handleExcelExport(visibleLinks: ShortLinkDto[]) {
    const targets = getExportTargets(visibleLinks);
    if (targets.length === 0) {
      toast.error('No hay enlaces para exportar');
      return;
    }
    setExcelExporting(true);
    try {
      downloadLinksExcel(targets);
      toast.success(
        `Excel con ${targets.length} enlace${targets.length === 1 ? '' : 's'} descargado`,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al exportar Excel';
      toast.error(msg);
    } finally {
      setExcelExporting(false);
    }
  }

  function handleQrSaved(updated: ShortLinkDto) {
    setQrModalLink(updated);
    setQrModalSavedStyle(updated.qrStyle ?? defaultQrStyle);
    void loadLinks();
  }

  const hasFilters = !!(
    debouncedSearch ||
    tagFilter ||
    typeFilter !== 'all' ||
    datePeriod !== '30d' ||
    showArchived
  );
  const visibleSelectedCount = links.filter((link) => selectedIds.includes(link.id)).length;
  const hiddenSelectedCount = selectedIds.length - visibleSelectedCount;
  function resetFilters() {
    setSearch('');
    setTagFilter('');
    setTypeFilter('all');
    setDatePeriod('30d');
    setShowArchived(false);
  }
  const exportTargets = getExportTargets(links);
  const exportScopeLabel =
    selectedIds.length > 0
      ? hiddenSelectedCount > 0
        ? `${visibleSelectedCount} visibles · ${hiddenSelectedCount} ocultos (no se exportan)`
        : `Exportar ${visibleSelectedCount} seleccionados`
      : `Exportar visibles: ${exportTargets.length}`;

  return (
    <div>
      <PageHeader
        title="Enlaces y QR"
        description="Acorta URLs, crea enlaces de WhatsApp, genera códigos QR y comparte archivos vía S3"
      />

      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as Tab)}
        className="mb-6"
      >
        <TabsList className="w-fit">
          <TabsTrigger value="url" className="flex-none px-4">
            URL
          </TabsTrigger>
          <TabsTrigger value="file" className="flex-none px-4">
            Archivo
          </TabsTrigger>
          <TabsTrigger value="whatsapp" className="flex-none px-4">
            WhatsApp
          </TabsTrigger>
        </TabsList>

        {error && (
          <AlertBanner onDismiss={() => setError('')}>{error}</AlertBanner>
        )}

        <TabsContent value="url">
          <Card className="mb-6">
          <form className="grid gap-3" onSubmit={handleShorten}>
            <label className="grid gap-2 text-sm">
              <span>URL de destino</span>
              <Input
                placeholder="https://ejemplo.com/pagina"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
            </label>
            <label className="grid gap-2 text-sm">
              <span>Identificador personalizado (opcional)</span>
              <Input
                placeholder="ej. mi-campana"
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
              />
            </label>
            <TagsField
              id="tags-url"
              value={tagsInput}
              onChange={setTagsInput}
            />
            <Button type="submit" className="w-fit justify-self-end" disabled={submitting}>
              {submitting ? (
                <span className="flex items-center gap-2">
                  <Spinner className="h-4 w-4" /> Procesando...
                </span>
              ) : (
                'Acortar y generar QR'
              )}
            </Button>
          </form>
          <ImportDisclosure
            id="bulk-import-url"
            open={bulkImportOpen.url}
            onToggle={() => toggleBulkImport('url')}
          >
            <LinksBulkImport
              mode="url"
              disabled={submitting}
              onSuccess={() => void loadLinks()}
            />
          </ImportDisclosure>
          </Card>
        </TabsContent>

        <TabsContent value="whatsapp">
          <Card className="mb-6">
          <form className="grid gap-3" onSubmit={handleWhatsapp}>
            <label className="grid gap-2 text-sm">
              <span>Número de WhatsApp con código de país</span>
              <Input
                placeholder="Número con código de país (ej. 51987654321 o +51 987 654 321)"
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                required
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm text-muted">
                Mensaje prellenado (opcional)
              </span>
              <Textarea
                placeholder="Hola, me gustaría obtener más información..."
                value={whatsappText}
                onChange={(e) => setWhatsappText(e.target.value)}
                rows={4}
              />
            </label>
            <CatalogFields
              options={catalogOptions}
              cursoId={catalogCursoId}
              programaId={catalogProgramaId}
              sedeId={catalogSedeId}
              fuenteId={leadSourceSlug}
              campaign={leadCampaign}
              onCurso={setCatalogCursoId}
              onPrograma={setCatalogProgramaId}
              onSede={setCatalogSedeId}
              onFuente={setLeadSourceSlug}
              onCampaign={setLeadCampaign}
            />
            <label className="grid gap-2 text-sm">
              <span>Identificador personalizado (opcional)</span>
              <Input
                placeholder="ej. mi-campana"
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
              />
            </label>
            <TagsField
              id="tags-whatsapp"
              value={tagsInput}
              onChange={setTagsInput}
            />
            <Button type="submit" className="w-fit justify-self-end" disabled={submitting}>
              {submitting ? (
                <span className="flex items-center gap-2">
                  <Spinner className="h-4 w-4" /> Procesando...
                </span>
              ) : (
                'Crear enlace y generar QR'
              )}
            </Button>
          </form>
          <ImportDisclosure
            id="bulk-import-whatsapp"
            open={bulkImportOpen.whatsapp}
            onToggle={() => toggleBulkImport('whatsapp')}
          >
            <LinksBulkImport
              mode="whatsapp"
              disabled={submitting}
              onSuccess={() => void loadLinks()}
            />
          </ImportDisclosure>
          </Card>
        </TabsContent>

        <TabsContent value="file">
          <Card className="mb-6">
          <form className="grid gap-3" onSubmit={handleUpload}>
            <div>
              <span className="mb-2 block text-sm text-muted">Seleccionar archivo</span>
              <div
                className={`flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center transition-colors ${
                  fileDropActive
                    ? 'border-primary bg-primary/5'
                    : 'border-border bg-muted/20'
                }`}
                onDragEnter={(event) => {
                  event.preventDefault();
                  if (!submitting) setFileDropActive(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setFileDropActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setFileDropActive(false);
                  if (submitting) return;
                  setFile(event.dataTransfer.files[0] ?? null);
                }}
              >
                <Upload className="size-5 text-primary" />
                <p className="text-sm font-medium">
                  Arrastra un archivo aquí o selecciónalo
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Elegir archivo
                </Button>
                {file && (
                  <p className="max-w-full truncate text-xs text-muted" title={file.name}>
                    {file.name}
                  </p>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                disabled={submitting}
              />
            </div>
            <label className="grid gap-2 text-sm">
              <span>Identificador personalizado (opcional)</span>
              <Input
                placeholder="ej. mi-campana"
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
              />
            </label>
            <TagsField
              id="tags-file"
              value={tagsInput}
              onChange={setTagsInput}
            />
            <Button type="submit" className="w-fit justify-self-end" disabled={submitting || !file}>
              {submitting ? (
                <span className="flex items-center gap-2">
                  <Spinner className="h-4 w-4" /> Subiendo...
                </span>
              ) : (
                'Subir a S3 y generar QR'
              )}
            </Button>
          </form>
          <ImportDisclosure
            id="bulk-import-file"
            open={bulkImportOpen.file}
            onToggle={() => toggleBulkImport('file')}
          >
            <LinksBulkImport
              mode="file-urls"
              disabled={submitting}
              onSuccess={() => void loadLinks()}
            />
            <LinksBulkFileUpload
              disabled={submitting}
              onSuccess={() => void loadLinks()}
            />
          </ImportDisclosure>
          </Card>
        </TabsContent>
      </Tabs>

      <Card className="overflow-hidden p-0">
        <div className="border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-semibold">Historial</h3>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="grid min-w-0 flex-1 basis-64 gap-1 text-sm">
              Buscar enlaces
              <Input type="search" placeholder="Enlace, destino, archivo o etiqueta" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <div className="grid gap-1 text-sm">
              <label htmlFor="link-type-filter">Tipo</label>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger id="link-type-filter" className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los tipos</SelectItem>
                  <SelectItem value="URL">URL</SelectItem>
                  <SelectItem value="FILE">Archivo</SelectItem>
                  <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1 text-sm">
              <label htmlFor="link-tag-filter">Etiquetas</label>
              <Select
                value={tagFilter || '__all_tags__'}
                onValueChange={(value) =>
                  setTagFilter(value === '__all_tags__' ? '' : value)
                }
              >
                <SelectTrigger id="link-tag-filter" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  <SelectItem value="__all_tags__">Todos</SelectItem>
                  {allTags.map((tag) => (
                    <SelectItem key={tag} value={tag}>
                      #{tag}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1 text-sm">
              <label htmlFor="link-date-filter">Periodo</label>
              <Select
                value={datePeriod}
                onValueChange={(value) => setDatePeriod(value as DatePeriod)}
              >
                <SelectTrigger id="link-date-filter" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7d">Últimos 7 días</SelectItem>
                  <SelectItem value="30d">Últimos 30 días</SelectItem>
                  <SelectItem value="90d">Últimos 90 días</SelectItem>
                  <SelectItem value="current-month">Mes actual</SelectItem>
                  <SelectItem value="previous-month">Mes anterior</SelectItem>
                  <SelectItem value="all">Todo el historial</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="mb-2 inline-flex items-center gap-2 self-end text-sm">
              <Checkbox
                checked={showArchived}
                onCheckedChange={(value) => setShowArchived(value === true)}
              />
              Mostrar archivados
            </label>
            {hasFilters && (
              <Button type="button" variant="ghost" className="mb-2 self-end" onClick={resetFilters}>
                Restablecer filtros
              </Button>
            )}
          </div>
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            {listLoading ? 'Cargando enlaces…' : `${links.length} de ${total} enlaces`}
          </p>
          {(links.length > 0 || selectedIds.length > 0) && (
            <div className="mt-3">
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setExportPanelOpen((open) => !open)}
                  aria-expanded={exportPanelOpen}
                  aria-controls="links-export-panel"
                >
                  <Download className="size-4" />
                  Exportar ({exportTargets.length})
                  <ChevronDown
                    className={`size-4 transition-transform ${exportPanelOpen ? 'rotate-180' : ''}`}
                  />
                </Button>
              </div>

              {exportPanelOpen && (
                <div
                  id="links-export-panel"
                  className="mt-3 grid gap-3 md:grid-cols-2"
                >
                  <div className="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
                    <div className="flex items-start gap-2">
                      <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div>
                        <p className="font-medium">Exportar enlaces</p>
                        <p className="text-xs text-muted">
                          {exportTargets.length}{' '}
                          {exportTargets.length === 1 ? 'enlace' : 'enlaces'} en el archivo Excel
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-auto w-full"
                      disabled={excelExporting || bulkDownloading || exportTargets.length === 0}
                      onClick={() => handleExcelExport(links)}
                    >
                      {excelExporting ? (
                        <>
                          <Spinner className="size-3.5" />
                          Exportando…
                        </>
                      ) : (
                        <>
                          <FileSpreadsheet className="size-3.5" />
                          Descargar Excel
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
                    <div className="flex items-start gap-2">
                      <QrCode className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div>
                        <p className="font-medium">Exportar QRs</p>
                        <p className="text-xs text-muted">
                          {exportTargets.length} {exportTargets.length === 1 ? 'QR' : 'QRs'} en el archivo ZIP
                        </p>
                      </div>
                    </div>
                    <div className="mt-auto flex gap-2">
                      <Select
                        value={bulkQrFormat}
                        onValueChange={(value) =>
                          setBulkQrFormat(value as 'png' | 'svg')
                        }
                        disabled={bulkDownloading || excelExporting}
                      >
                        <SelectTrigger aria-label="Formato de descarga de QR" className="h-8 w-24">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="png">PNG</SelectItem>
                          <SelectItem value="svg">SVG</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-w-0 flex-1"
                        disabled={
                          bulkDownloading ||
                          excelExporting ||
                          exportTargets.length === 0 ||
                          exportTargets.length > 50
                        }
                        onClick={() => void handleBulkQrDownload(links)}
                      >
                        {bulkDownloading ? (
                          <>
                            <Spinner className="size-3.5" />
                            Generando ZIP…
                          </>
                        ) : (
                          <>
                            <Download className="size-3.5" />
                            Descargar QRs
                          </>
                        )}
                      </Button>
                    </div>
                    {exportTargets.length > 50 && (
                      <span className="text-xs text-destructive">
                        Máximo 50 QR por descarga
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 md:col-span-2">
                    <span className="text-xs text-muted">{exportScopeLabel}</span>
                    {selectedIds.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={bulkDownloading || excelExporting}
                        onClick={() => setSelectedIds([])}
                      >
                        Limpiar selección
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <TableShell className="space-y-0" frameClassName="rounded-none border-0">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={
                      links.length > 0 &&
                      links.every((link) =>
                        selectedIds.includes(link.id),
                      )
                        ? true
                        : links.some((link) =>
                              selectedIds.includes(link.id),
                            )
                          ? 'indeterminate'
                          : false
                    }
                    onCheckedChange={() =>
                      toggleAllVisibleLinks(links.map((l) => l.id))
                    }
                    aria-label="Seleccionar todos los visibles"
                    disabled={listLoading || links.length === 0}
                  />
                </TableHead>
                <TableHead>Identificador</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Etiquetas</TableHead>
                <TableHead>Destino</TableHead>
                <TableHead>Clics</TableHead>
                <TableHead>Acciones</TableHead>
                <TableHead>Creación</TableHead>
              </TableRow>
            </TableHeader>
            {listLoading ? (
              <TableBody>
                <TableSkeleton rows={4} cols={8} />
              </TableBody>
            ) : links.length === 0 ? (
              <TableBody>
                <TableRow>
                  <TableCell colSpan={8}>
                    <EmptyState
                      title={hasFilters ? 'Sin coincidencias' : 'Sin enlaces todavía'}
                      description={
                        hasFilters
                          ? 'Prueba otra búsqueda o restablece los filtros.'
                          : 'Acorta una URL, crea un enlace de WhatsApp o sube un archivo para empezar.'
                      }
                    />
                  </TableCell>
                </TableRow>
              </TableBody>
            ) : (
              <TableBody>
                {links.map((link) => {
                  const dest = formatLinkDestination(link);
                  return (
                    <TableRow
                      key={link.id}
                      className={link.archivedAt ? 'border-border/60 opacity-80' : 'border-border/60'}
                    >
                      <TableCell>
                        <Checkbox
                          checked={selectedIds.includes(link.id)}
                          onCheckedChange={() => toggleLinkSelection(link.id)}
                          aria-label={`Seleccionar ${link.slug}`}
                        />
                      </TableCell>
                      <TableCell>
                        <a
                          href={link.shortUrl}
                          className="font-medium text-primary underline"
                          target="_blank"
                          rel="noreferrer"
                        >
                          {link.slug}
                        </a>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={
                              link.type === 'FILE'
                                ? 'rounded bg-primary/15 px-2 py-0.5 text-xs text-primary'
                                : link.type === 'WHATSAPP'
                                  ? 'rounded bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-600 dark:text-emerald-400'
                                  : 'rounded bg-border px-2 py-0.5 text-xs'
                            }
                          >
                            {link.type === 'FILE' ? 'Archivo' : link.type === 'WHATSAPP' ? 'WhatsApp' : 'URL'}
                          </span>
                          {link.archivedAt ? (
                            <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                              Archivado
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        {link.tags.length > 0 ? (
                          <div className="flex max-w-[10rem] flex-wrap gap-1">
                            {link.tags.map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                className="rounded-full border border-border bg-muted/30 px-2 py-0.5 text-xs hover:border-primary/40 hover:bg-muted/50"
                                aria-pressed={tagFilter === tag}
                                onClick={() => setTagFilter(tag)}
                              >
                                #{tag}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-xs" title={dest.secondary ?? dest.primary}>
                        <p className="truncate font-medium">{dest.primary}</p>
                        {dest.secondary && (
                          <p className="truncate text-xs text-muted">
                            {dest.secondary}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <button
                          type="button"
                          className="font-medium text-primary underline-offset-2 hover:underline"
                          onClick={() => setStatsLink(link)}
                        >
                          {link.clickCount}
                        </button>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <IconActionButton
                            label="Estadísticas"
                            onClick={() => setStatsLink(link)}
                          >
                            <BarChart3 className="size-4" />
                          </IconActionButton>
                          <IconActionButton
                            label="Editar"
                            onClick={() => openEdit(link)}
                          >
                            <Pencil className="size-4" />
                          </IconActionButton>
                          <IconActionButton
                            label="Ver QR"
                            onClick={() => openQrDesigner(link)}
                          >
                            <QrCode className="size-4" />
                          </IconActionButton>
                          <IconActionButton
                            label="Copiar enlace"
                            onClick={() => void copyText(link.shortUrl)}
                          >
                            <Copy className="size-4" />
                          </IconActionButton>
                          <IconActionButton
                            label={link.archivedAt ? 'Desarchivar' : 'Archivar'}
                            onClick={() => void handleArchive(link)}
                          >
                            {link.archivedAt ? (
                              <ArchiveRestore className="size-4" />
                            ) : (
                              <Archive className="size-4" />
                            )}
                          </IconActionButton>
                          <IconActionButton
                            label="Eliminar"
                            variant="danger"
                            onClick={() => void handleDelete(link)}
                          >
                            <Trash2 className="size-4" />
                          </IconActionButton>
                        </div>
                      </TableCell>
                      <TableCell
                        className="max-w-[15rem] text-xs text-muted"
                        title={link.createdBy?.email}
                      >
                        <p className="truncate">
                          {link.createdBy?.name ?? 'Sin identificar'}
                          <span aria-hidden="true"> · </span>
                          <span className="whitespace-nowrap">
                            {formatLimaDateTime(link.createdAt)}
                          </span>
                        </p>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            )}
          </Table>
        </TableShell>
        {!listLoading ? (
          <div className="border-t border-border px-4 py-3">
            <Pagination
              page={Math.max(1, page)}
              totalPages={Math.max(1, totalPages)}
              onPageChange={setPage}
              summary={`${total} enlaces`}
              showWhenSinglePage={total > 0}
            />
          </div>
        ) : null}
      </Card>

      <Dialog
        open={!!editLink}
        onOpenChange={(open) => {
          if (!open) setEditLink(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Editar enlace</DialogTitle>
            <DialogDescription>
              El identificador, URL corta y QR no cambian. Solo se actualiza el destino y
              las etiquetas.
            </DialogDescription>
          </DialogHeader>

          {editLink && (
              <form className="grid gap-3" onSubmit={handleSaveEdit}>
                {editLink.link.type === 'WHATSAPP' && (
                  <>
                    <label className="grid gap-2 text-sm">
                      <span>Número de WhatsApp con código de país</span>
                      <Input
                        placeholder="Número con código de país"
                        value={editLink.phone}
                        onChange={(e) =>
                          setEditLink((current) =>
                            current
                              ? { ...current, phone: e.target.value }
                              : null,
                          )
                        }
                        required
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-sm text-muted">
                        Mensaje prellenado
                      </span>
                      <Textarea
                        value={editLink.text}
                        onChange={(e) =>
                          setEditLink((current) =>
                            current
                              ? { ...current, text: e.target.value }
                              : null,
                          )
                        }
                        rows={4}
                      />
                      <p className="mt-1 text-xs text-muted">
                        Al guardar se añade ref:{editLink.link.slug} al inicio. El lead lo envía con el mensaje.
                      </p>
                    </label>
                    <CatalogFields
                      options={catalogOptions}
                      cursoId={editLink.catalogCursoId}
                      programaId={editLink.catalogProgramaId}
                      sedeId={editLink.catalogSedeId}
                      fuenteId={editLink.leadSourceSlug}
                      campaign={editLink.leadCampaign}
                      onFuente={(value) =>
                        setEditLink((current) =>
                          current ? { ...current, leadSourceSlug: value } : null,
                        )
                      }
                      onCampaign={(value) =>
                        setEditLink((current) =>
                          current ? { ...current, leadCampaign: value } : null,
                        )
                      }
                      onCurso={(value) =>
                        setEditLink((current) =>
                          current ? { ...current, catalogCursoId: value } : null,
                        )
                      }
                      onPrograma={(value) =>
                        setEditLink((current) =>
                          current ? { ...current, catalogProgramaId: value } : null,
                        )
                      }
                      onSede={(value) =>
                        setEditLink((current) =>
                          current ? { ...current, catalogSedeId: value } : null,
                        )
                      }
                    />
                  </>
                )}

                {editLink.link.type === 'URL' && (
                  <label className="grid gap-2 text-sm">
                    <span>URL de destino</span>
                    <Input
                      placeholder="https://ejemplo.com/pagina"
                      value={editLink.url}
                      onChange={(e) =>
                        setEditLink((current) =>
                          current ? { ...current, url: e.target.value } : null,
                        )
                      }
                      required
                    />
                  </label>
                )}

                {editLink.link.type === 'FILE' && (
                  <p className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-muted">
                    Archivo: {editLink.link.fileName ?? editLink.link.slug}. Solo
                    puedes editar las etiquetas.
                  </p>
                )}

                <TagsField
                  id="edit-tags"
                  value={editLink.tags}
                  onChange={(value) =>
                    setEditLink((current) =>
                      current ? { ...current, tags: value } : null,
                    )
                  }
                />

                <p className="text-xs text-muted">
                  Enlace corto:{' '}
                  <span className="font-medium">{editLink.link.shortUrl}</span>
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button type="submit" className="w-fit" disabled={editLink.saving}>
                    {editLink.saving ? (
                      <span className="flex items-center gap-2">
                        <Spinner className="h-4 w-4" /> Guardando...
                      </span>
                    ) : (
                      'Guardar cambios'
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditLink(null)}
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!qrModalLink}
      >
        <DialogContent
          className="flex h-[min(90vh,900px)] w-[min(calc(100vw-2rem),56rem)] max-w-none flex-col overflow-hidden p-0 sm:max-w-none"
          showCloseButton={false}
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <DialogHeader className="shrink-0 px-4 pt-4">
            <DialogTitle>Código QR personalizable</DialogTitle>
            {qrModalLink && (
              <DialogDescription className="break-all">
                {qrModalLink.shortUrl}
                {' · '}
                Personaliza el diseño y pulsa «Guardar diseño» para aplicarlo.
              </DialogDescription>
            )}
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pb-4">
            {qrModalLink && (
              <Suspense
                fallback={
                  <div className="flex items-center justify-center py-16">
                    <Spinner className="size-6" />
                  </div>
                }
              >
                <QrDesignerPanel
                  key={qrModalLink.id}
                  shortUrl={qrModalLink.shortUrl}
                  style={qrModalLink.qrStyle ?? defaultQrStyle}
                  savedStyle={qrModalSavedStyle ?? defaultQrStyle}
                  initialPreview={qrModalLink.qrBase64}
                  onChange={(style) =>
                    setQrModalLink((current) =>
                      current ? { ...current, qrStyle: style } : null,
                    )
                  }
                  linkId={qrModalLink.id}
                  onSaved={handleQrSaved}
                  onRequestClose={closeQrDesigner}
                />
              </Suspense>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!statsLink}
        onOpenChange={(open) => {
          if (!open) setStatsLink(null);
        }}
      >
        <DialogContent className="flex max-h-[min(90vh,900px)] w-[min(calc(100vw-2rem),48rem)] max-w-none flex-col overflow-hidden p-0 sm:max-w-none">
          <DialogHeader className="shrink-0 px-4 pt-4">
            <DialogTitle>Estadísticas del enlace</DialogTitle>
            <DialogDescription>
              Clics y escaneos por día, dispositivos y navegadores
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pb-4">
            {statsLink && (
              <Suspense
                fallback={
                  <div className="flex items-center justify-center py-16">
                    <Spinner className="size-6" />
                  </div>
                }
              >
                <LinkStatsPanel linkId={statsLink.id} slug={statsLink.slug} />
              </Suspense>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
