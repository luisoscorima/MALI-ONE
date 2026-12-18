import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Power, RotateCcw, Trash2 } from 'lucide-react';
import { MaterialIconPicker } from '@/components/material-icon-picker';
import { formatCoordinates, parseCoordinates } from '@/lib/coordinates';
import { api, type EducacionSigeOfertas, type EducationAreaAlias, type EducationLeadStatusDefinition } from '@/lib/api';
import { useToast } from '@/contexts/toast-context';
import { useConfirm } from '@/hooks/use-confirm';
import { PageHeader } from '@/components/page-header';
import { EmptyState, Spinner } from '@/components/feedback';
import {
  Button,
  Badge,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableShell,
  Tabs,
  Textarea,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';

type Oferta = {
  id: string;
  nombre: string;
  codigo?: string | null;
  crmDisponible?: boolean;
  precio: number | null;
  descuento: string | null;
  horario: string | null;
  activo: boolean;
  sortOrder: number;
  areaId: string | null;
  area: { id: string; nombre: string; parentNombre: string | null } | null;
  cursos?: { id: string; nombre: string }[];
};

type Area = {
  id: string;
  slug: string;
  nombre: string;
  parentId: string | null;
  whatsappArea: string | null;
  activo: boolean;
  sortOrder: number;
  lineas: number;
  cursos: number;
};

const WHATSAPP_AREA_LABEL: Record<string, string> = {
  educacion: 'Educación',
  educacion_ca: 'Educación CA',
  educacion_ep: 'Educación EP',
};

function areaPath(area: Area, areas: Area[]) {
  if (!area.parentId) return area.nombre;
  const parent = areas.find((item) => item.id === area.parentId);
  return parent ? `${parent.nombre} · ${area.nombre}` : area.nombre;
}

type Sede = {
  id: string;
  slug: string;
  nombre: string;
  direccion: string | null;
  whatsapp: string | null;
  correo: string | null;
  brochureUrl: string | null;
  icon: string;
  horarioHtml: string | null;
  lat: number | null;
  lng: number | null;
  districtId: string | null;
  distrito: { id: string; nombre: string } | null;
  showOnSelector: boolean;
  showOnMap: boolean;
  activo: boolean;
  sortOrder: number;
};

type Distrito = {
  id: string;
  nombre: string;
  slug: string;
  brochureUrl: string | null;
  sortOrder: number;
  sedes: number;
};

type OfertaKind = 'cursos' | 'programas';

function money(value: number | null) {
  if (value == null) return '—';
  return `S/ ${value.toFixed(2)}`;
}

export function CatalogEducacionPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [areas, setAreas] = useState<Area[]>([]);
  const [cursos, setCursos] = useState<Oferta[]>([]);
  const [programas, setProgramas] = useState<Oferta[]>([]);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [distritos, setDistritos] = useState<Distrito[]>([]);
  const [loading, setLoading] = useState(true);
  const [ofertaEdit, setOfertaEdit] = useState<{
    kind: OfertaKind;
    item: Oferta | null;
  } | null>(null);
  const [sedeEdit, setSedeEdit] = useState<Sede | null | undefined>(undefined);
  const [distritoEdit, setDistritoEdit] = useState<Distrito | null | undefined>(undefined);
  const [areaEdit, setAreaEdit] = useState<{ item: Area | null; parentId: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextAreas, nextCursos, nextProgramas, nextSedes, nextDistritos] = await Promise.all([
        api.listEducacionCatalogAreas(),
        api.listEducacionCatalogCursos(),
        api.listEducacionCatalogProgramas(),
        api.listEducacionCatalogSedes(),
        api.listEducacionCatalogDistritos(),
      ]);
      setAreas(nextAreas);
      setCursos(nextCursos);
      setProgramas(nextProgramas);
      setSedes(nextSedes);
      setDistritos(nextDistritos);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cargar el catálogo');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleCrm(kind: OfertaKind, item: Oferta, crmDisponible: boolean) {
    const setRows = kind === 'cursos' ? setCursos : setProgramas;
    setRows((rows) => rows.map((row) => (row.id === item.id ? { ...row, crmDisponible } : row)));
    try {
      await api.setEducacionCatalogCrm(kind, item.id, crmDisponible);
    } catch (error) {
      setRows((rows) => rows.map((row) => (row.id === item.id ? { ...row, crmDisponible: !crmDisponible } : row)));
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar');
    }
  }

  async function removeOferta(kind: OfertaKind, item: Oferta) {
    const label = kind === 'cursos' ? 'curso' : 'programa';
    const ok = await confirm({
      title: `¿Eliminar este ${label}?`,
      description: 'Los enlaces que lo usaban quedan sin esa atribución. La URL sigue funcionando.',
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      if (kind === 'cursos') await api.deleteEducacionCatalogCurso(item.id);
      else await api.deleteEducacionCatalogPrograma(item.id);
      toast.success(`${label[0].toUpperCase()}${label.slice(1)} eliminado`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar');
    }
  }

  async function removeArea(item: Area) {
    const label = item.parentId ? 'línea' : 'área';
    const ok = await confirm({
      title: `¿Eliminar esta ${label}?`,
      description: item.lineas > 0
        ? 'Tiene líneas. Elimínalas antes.'
        : item.cursos > 0
          ? 'Tiene cursos asignados. Cámbialos de área antes de eliminarla.'
          : 'Los cursos dejan de ofrecer esta opción al asignarse.',
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteEducacionCatalogArea(item.id);
      toast.success(`${label[0].toUpperCase()}${label.slice(1)} eliminada`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar');
    }
  }

  async function removeSede(item: Sede) {
    const ok = await confirm({
      title: '¿Eliminar esta sede?',
      description: 'Los enlaces que la usaban quedan sin sede. La URL sigue funcionando.',
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteEducacionCatalogSede(item.id);
      toast.success('Sede eliminada');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar');
    }
  }

  async function removeDistrito(item: Distrito) {
    const ok = await confirm({
      title: '¿Eliminar este distrito?',
      description: item.sedes > 0
        ? 'Tiene sedes asignadas. Cámbialas de distrito antes de eliminarlo.'
        : 'El mapa deja de ofrecer este distrito al crear una sede.',
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteEducacionCatalogDistrito(item.id);
      toast.success('Distrito eliminado');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar');
    }
  }

  return (
    <div>
      <PageHeader
        title="Catálogo Educación"
        description="Áreas, oferta, sedes y estados comerciales de Educación."
      />
      <Tabs defaultValue="cursos">
        <TabsList>
          <TabsTrigger value="cursos">Cursos</TabsTrigger>
          <TabsTrigger value="programas">Programas</TabsTrigger>
          <TabsTrigger value="ofertas-sige">Ofertas SIGE</TabsTrigger>
          <TabsTrigger value="areas">Áreas</TabsTrigger>
          <TabsTrigger value="sedes">Sedes</TabsTrigger>
          <TabsTrigger value="distritos">Distritos</TabsTrigger>
          <TabsTrigger value="estados-lead">Estados de lead</TabsTrigger>
        </TabsList>
        <TabsContent value="cursos">
          <OfertaPanel
            kind="cursos"
            rows={cursos}
            programas={programas}
            loading={loading}
            showArea
            onCreate={() => setOfertaEdit({ kind: 'cursos', item: null })}
            onEdit={(item) => setOfertaEdit({ kind: 'cursos', item })}
            onDelete={(item) => void removeOferta('cursos', item)}
            onToggleCrm={(item, value) => void toggleCrm('cursos', item, value)}
          />
        </TabsContent>
        <TabsContent value="programas">
          <OfertaPanel
            kind="programas"
            rows={programas}
            loading={loading}
            showCursos
            onCreate={() => setOfertaEdit({ kind: 'programas', item: null })}
            onEdit={(item) => setOfertaEdit({ kind: 'programas', item })}
            onDelete={(item) => void removeOferta('programas', item)}
            onToggleCrm={(item, value) => void toggleCrm('programas', item, value)}
          />
        </TabsContent>
        <TabsContent value="ofertas-sige">
          <SigeOfertasPanel sedes={sedes} />
        </TabsContent>
        <TabsContent value="areas">
          <AreasPanel
            areas={areas}
            loading={loading}
            onCreate={() => setAreaEdit({ item: null, parentId: '' })}
            onCreateLinea={(parentId) => setAreaEdit({ item: null, parentId })}
            onEdit={(item) => setAreaEdit({ item, parentId: item.parentId ?? '' })}
            onDelete={(item) => void removeArea(item)}
          />
        </TabsContent>
        <TabsContent value="sedes">
          <Card className="mt-4 overflow-hidden p-0">
            <div className="flex justify-end border-b border-border px-4 py-3">
              <Button type="button" onClick={() => setSedeEdit(null)}>
                <Plus className="size-4" /> Nueva sede
              </Button>
            </div>
            {loading ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : sedes.length === 0 ? (
              <EmptyState title="Sin sedes" description="Agrega la primera sede del catálogo." />
            ) : (
              <TableShell>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nombre</TableHead>
                      <TableHead>Distrito</TableHead>
                      <TableHead>Dirección</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sedes.map((sede) => (
                      <TableRow key={sede.id}>
                        <TableCell className="font-medium">{sede.nombre}</TableCell>
                        <TableCell className="text-sm">{sede.distrito?.nombre || '—'}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{sede.direccion || '—'}</TableCell>
                        <TableCell className="text-sm">{sede.activo ? 'Activa' : 'Inactiva'}</TableCell>
                        <TableCell>
                          <div className="flex gap-2">
                            <Button type="button" size="sm" variant="outline" onClick={() => setSedeEdit(sede)}>
                              <Pencil className="size-4" /> Editar
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => void removeSede(sede)}>
                              <Trash2 className="size-4" /> Eliminar
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableShell>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="distritos">
          <Card className="mt-4 overflow-hidden p-0">
            <div className="flex justify-end border-b border-border px-4 py-3">
              <Button type="button" onClick={() => setDistritoEdit(null)}>
                <Plus className="size-4" /> Nuevo distrito
              </Button>
            </div>
            {loading ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : distritos.length === 0 ? (
              <EmptyState title="Sin distritos" description="Agrega el primer distrito." />
            ) : (
              <TableShell>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nombre</TableHead>
                      <TableHead>Brochure</TableHead>
                      <TableHead>Sedes</TableHead>
                      <TableHead>Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {distritos.map((distrito) => (
                      <TableRow key={distrito.id}>
                        <TableCell className="font-medium">{distrito.nombre}</TableCell>
                        <TableCell className="max-w-xs truncate text-sm text-muted-foreground">{distrito.brochureUrl || '—'}</TableCell>
                        <TableCell className="text-sm">{distrito.sedes}</TableCell>
                        <TableCell>
                          <div className="flex gap-2">
                            <Button type="button" size="sm" variant="outline" onClick={() => setDistritoEdit(distrito)}>
                              <Pencil className="size-4" /> Editar
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => void removeDistrito(distrito)}>
                              <Trash2 className="size-4" /> Eliminar
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableShell>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="estados-lead">
          <LeadStatusesPanel />
        </TabsContent>
      </Tabs>

      <OfertaDialog
        state={ofertaEdit}
        areas={areas}
        cursos={cursos}
        onClose={() => setOfertaEdit(null)}
        onSaved={() => void load()}
      />
      <AreaDialog
        state={areaEdit}
        areas={areas}
        onClose={() => setAreaEdit(null)}
        onSaved={() => void load()}
      />
      <SedeDialog
        sede={sedeEdit}
        distritos={distritos}
        onClose={() => setSedeEdit(undefined)}
        onSaved={() => void load()}
      />
      <DistritoDialog
        distrito={distritoEdit}
        onClose={() => setDistritoEdit(undefined)}
        onSaved={() => void load()}
      />
    </div>
  );
}

function statusSlug(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50);
}

function LeadStatusesPanel() {
  const toast = useToast();
  const confirm = useConfirm();
  const [statuses, setStatuses] = useState<EducationLeadStatusDefinition[]>([]);
  const [area, setArea] = useState<EducationAreaAlias>('educacion_ep');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EducationLeadStatusDefinition | null | undefined>(undefined);

  const loadStatuses = useCallback(async () => {
    setLoading(true);
    try {
      setStatuses(await api.listEducacionLeadStatuses());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron cargar los estados');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void loadStatuses(); }, [loadStatuses]);

  const rows = statuses
    .filter((status) => status.area === area)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  const nextOrder = rows.length ? Math.max(...rows.map((status) => status.sort_order)) + 10 : 0;

  async function toggleActive(status: EducationLeadStatusDefinition) {
    if (status.active) {
      if (status.is_default) {
        toast.error('Define otro estado inicial antes de desactivar este estado');
        return;
      }
      const ok = await confirm({
        title: `¿Desactivar “${status.label}”?`,
        description: 'Dejará de aparecer en los selectores, pero se conservará en el historial de oportunidades.',
        confirmLabel: 'Desactivar',
        variant: 'destructive',
      });
      if (!ok) return;
    }
    try {
      await api.updateEducacionLeadStatus(status.id, {
        area: status.area,
        active: !status.active,
      });
      toast.success(status.active ? 'Estado desactivado' : 'Estado reactivado');
      await loadStatuses();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar el estado');
    }
  }

  return (
    <>
      <Card className="mt-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
          <div className="space-y-1">
            <label className="text-sm font-medium">Número de Educación</label>
            <Select value={area} onValueChange={(value) => setArea(value as EducationAreaAlias)}>
              <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(WHATSAPP_AREA_LABEL) as EducationAreaAlias[]).map((value) => (
                  <SelectItem key={value} value={value}>{WHATSAPP_AREA_LABEL[value]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" onClick={() => setEditing(null)}>
            <Plus className="size-4" /> Nuevo estado
          </Button>
        </div>
        <p className="border-b border-border px-4 py-3 text-sm text-muted-foreground">
          El estado inicial se asigna a las oportunidades nuevas. Los estados terminales cierran el ciclo.
          Desactivar conserva el historial y oculta la opción para nuevas asignaciones.
        </p>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState title="Sin estados" description="Agrega el primer estado para este número." />
        ) : (
          <TableShell>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Orden</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Identificador</TableHead>
                  <TableHead>Comportamiento</TableHead>
                  <TableHead>Disponibilidad</TableHead>
                  <TableHead>Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((status) => (
                  <TableRow key={status.id} className={!status.active ? 'opacity-60' : undefined}>
                    <TableCell className="tabular-nums">{status.sort_order}</TableCell>
                    <TableCell className="font-medium">{status.label}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{status.slug}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {status.is_default ? <Badge>Inicial</Badge> : null}
                        {status.is_terminal ? <Badge variant="secondary">Cierra ciclo</Badge> : null}
                        {!status.is_default && !status.is_terminal ? <span className="text-sm text-muted-foreground">En curso</span> : null}
                      </div>
                    </TableCell>
                    <TableCell>{status.active ? 'Activo' : 'Inactivo'}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(status)}>
                          <Pencil className="size-4" /> Editar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={status.active && status.is_default}
                          onClick={() => void toggleActive(status)}
                        >
                          {status.active ? <Power className="size-4" /> : <RotateCcw className="size-4" />}
                          {status.active ? 'Desactivar' : 'Reactivar'}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableShell>
        )}
      </Card>
      <LeadStatusDialog
        state={editing}
        area={area}
        defaultOrder={nextOrder}
        onClose={() => setEditing(undefined)}
        onSaved={() => void loadStatuses()}
      />
    </>
  );
}

function LeadStatusDialog({
  state,
  area,
  defaultOrder,
  onClose,
  onSaved,
}: {
  state: EducationLeadStatusDefinition | null | undefined;
  area: EducationAreaAlias;
  defaultOrder: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [label, setLabel] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [sortOrder, setSortOrder] = useState('0');
  const [isDefault, setIsDefault] = useState(false);
  const [isTerminal, setIsTerminal] = useState(false);
  const [saving, setSaving] = useState(false);
  const open = state !== undefined;

  useEffect(() => {
    setLabel(state?.label ?? '');
    setSlug(state?.slug ?? '');
    setSlugTouched(Boolean(state));
    setSortOrder(String(state?.sort_order ?? defaultOrder));
    setIsDefault(state?.is_default ?? false);
    setIsTerminal(state?.is_terminal ?? false);
  }, [state, defaultOrder]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      if (state) {
        await api.updateEducacionLeadStatus(state.id, {
          area: state.area,
          label,
          sort_order: Number(sortOrder),
          is_default: isDefault,
          is_terminal: isTerminal,
        });
      } else {
        await api.createEducacionLeadStatus({
          area,
          slug,
          label,
          sort_order: Number(sortOrder),
          is_default: isDefault,
          is_terminal: isTerminal,
        });
      }
      toast.success(state ? 'Estado actualizado' : 'Estado creado');
      onClose();
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar el estado');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{state ? 'Editar estado de lead' : 'Nuevo estado de lead'}</DialogTitle>
          <DialogDescription>
            {WHATSAPP_AREA_LABEL[state?.area ?? area]}. El identificador no puede cambiarse después de crear el estado.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => void save(event)}>
          <label className="grid gap-2 text-sm">
            Etiqueta
            <Input
              value={label}
              maxLength={120}
              required
              onChange={(event) => {
                const value = event.target.value;
                setLabel(value);
                if (!state && !slugTouched) setSlug(statusSlug(value));
              }}
            />
          </label>
          <label className="grid gap-2 text-sm">
            Identificador
            <Input
              value={slug}
              maxLength={50}
              required
              disabled={Boolean(state)}
              onChange={(event) => {
                setSlug(statusSlug(event.target.value));
                setSlugTouched(true);
              }}
            />
          </label>
          <label className="grid gap-2 text-sm">
            Orden
            <Input type="number" value={sortOrder} required onChange={(event) => setSortOrder(event.target.value)} />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
            <span>
              <span className="block font-medium">Estado inicial</span>
              <span className="text-muted-foreground">Se asigna automáticamente a ciclos nuevos.</span>
            </span>
            <Switch
              checked={isDefault}
              disabled={Boolean(state?.is_default || (state && !state.active))}
              onCheckedChange={(value) => setIsDefault(value === true)}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
            <span>
              <span className="block font-medium">Estado terminal</span>
              <span className="text-muted-foreground">Al seleccionarlo, el ciclo se cierra.</span>
            </span>
            <Switch checked={isTerminal} onCheckedChange={(value) => setIsTerminal(value === true)} />
          </label>
          {state?.is_default ? (
            <p className="text-xs text-muted-foreground">
              Para reemplazar el estado inicial, edita otro estado y actívalo como inicial.
            </p>
          ) : null}
          <Button type="submit" className="justify-self-end" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Ofertas vigentes de Cursos de Arte que ONE copia de SIGE cada 15 minutos. Solo lectura. */
function SigeOfertasPanel({ sedes }: { sedes: Sede[] }) {
  const toast = useToast();
  const [sedeId, setSedeId] = useState('');
  const [periodo, setPeriodo] = useState('');
  const [data, setData] = useState<EducacionSigeOfertas | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await api.listEducacionCatalogOfertasSige({ sedeId }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron cargar las ofertas');
    }
  }, [sedeId, toast]);
  useEffect(() => { void load(); }, [load]);

  async function sync() {
    setBusy(true);
    try {
      const result = await api.syncEducacionCatalogOfertasSige();
      toast.success(result.skipped ? 'SIGE no devolvió ofertas; no se cambió nada'
        : `${result.total} ofertas: ${result.created} nuevas, ${result.updated} actualizadas, ${result.closed} cerradas`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo sincronizar');
    } finally {
      setBusy(false);
    }
  }

  const items = data?.items ?? [];
  const periodos = [...new Set(items.map((item) => item.periodo))];
  const rows = periodo ? items.filter((item) => item.periodo === periodo) : items;
  return (
    <Card className="mt-4 overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <Select value={sedeId || '__all__'} onValueChange={(value) => setSedeId(value === '__all__' ? '' : value)}>
          <SelectTrigger className="w-60" aria-label="Sede"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">Todas las sedes</SelectItem>
            {sedes.map((sede) => <SelectItem key={sede.id} value={sede.id}>{sede.nombre}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={periodo || '__all__'} onValueChange={(value) => setPeriodo(value === '__all__' ? '' : value)}>
          <SelectTrigger className="w-44" aria-label="Período"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">Todos los períodos</SelectItem>
            {periodos.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">
          {rows.length} ofertas{data?.syncedAt ? ` · leído de SIGE ${new Date(data.syncedAt).toLocaleString('es-PE')}` : ''}
        </span>
        <Button type="button" variant="outline" className="ml-auto" disabled={busy || !data?.enabled} onClick={() => void sync()}>
          <RotateCcw className="size-4" /> {busy ? 'Sincronizando…' : 'Sincronizar ahora'}
        </Button>
      </div>
      {!data ? <div className="flex justify-center py-10"><Spinner /></div>
        : rows.length === 0 ? <EmptyState title="Sin ofertas" description={data.enabled
          ? 'Sincroniza para traer las ofertas vigentes de SIGE.' : 'Falta configurar la conexión a SIGE.'} />
          : <TableShell>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Código</TableHead>
                  <TableHead>Curso</TableHead>
                  <TableHead>Sede</TableHead>
                  <TableHead>Período</TableHead>
                  <TableHead>Edad</TableHead>
                  <TableHead>Horario</TableHead>
                  <TableHead>Inicio</TableHead>
                  <TableHead>Vacantes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono text-xs">{row.codigo ?? '—'}</TableCell>
                    <TableCell className="font-medium">{row.curso}</TableCell>
                    <TableCell>{row.sede ?? '—'}</TableCell>
                    <TableCell>{row.periodo}</TableCell>
                    <TableCell className="text-sm">{row.edad ?? '—'}</TableCell>
                    <TableCell className="text-sm">{row.horario}</TableCell>
                    <TableCell className="whitespace-nowrap">{row.fechaInicio}</TableCell>
                    <TableCell>
                      {row.libres > 0 ? row.libres : <Badge variant="secondary">Llena</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableShell>}
    </Card>
  );
}

const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const isEp = (row: Oferta) => row.area?.parentNombre === 'Extensión Profesional';

function FilterSelect({ label, value, onChange, options }: {
  label: string; value: string; onChange: (value: string) => void; options: [string, string][];
}) {
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger className="w-60" aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent>{options.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
  </Select>;
}

function OfertaPanel({
  kind,
  rows: allRows,
  programas = [],
  loading,
  showArea = false,
  showCursos = false,
  onCreate,
  onEdit,
  onDelete,
  onToggleCrm,
}: {
  kind: OfertaKind;
  rows: Oferta[];
  /** Para filtrar los cursos que pertenecen a un programa. */
  programas?: Oferta[];
  loading: boolean;
  showArea?: boolean;
  showCursos?: boolean;
  onCreate: () => void;
  onEdit: (item: Oferta) => void;
  onDelete: (item: Oferta) => void;
  onToggleCrm: (item: Oferta, value: boolean) => void;
}) {
  const label = kind === 'cursos' ? 'curso' : 'programa';
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [offer, setOffer] = useState('all');
  const [status, setStatus] = useState('all');
  const programasDe = (id: string) => programas.filter((programa) => programa.cursos?.some((curso) => curso.id === id));
  const areas = new Map(allRows.flatMap((row) => (row.area ? [[row.area.id, row.area] as const] : [])));
  const words = fold(query.trim()).split(/\s+/);
  const rows = allRows.filter((row) => words.every((word) => fold(`${row.codigo ?? ''} ${row.nombre}`).includes(word))
    && (group === 'all' || (group === 'ep' ? isEp(row) : row.area?.id === group || programasDe(row.id).some((programa) => programa.id === group)))
    && (offer === 'all' || (offer === 'sige' ? !isEp(row) : isEp(row) && Boolean(row.crmDisponible) === (offer === 'on')))
    && (status === 'all' || row.activo === (status === 'active')));
  return (
    <Card className="mt-4 overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        {kind === 'cursos' && <>
          <Input type="search" aria-label="Buscar curso" placeholder="Nombre o código" className="w-56" value={query}
            onChange={(event) => setQuery(event.target.value)} />
          <FilterSelect label="Línea o programa" value={group} onChange={setGroup} options={[
            ['all', 'Todas las líneas'], ['ep', 'Extensión Profesional (todo)'],
            ...[...areas.values()].map((area): [string, string] => [area.id, area.parentNombre ? `EP · ${area.nombre}` : area.nombre]),
            ...programas.map((programa): [string, string] => [programa.id, `Cursos de: ${programa.nombre}`]),
          ]} />
          <FilterSelect label="Disponibilidad en el CRM" value={offer} onChange={setOffer} options={[
            ['all', 'Cualquier disponibilidad'], ['on', 'EP encendidos en CRM'], ['off', 'EP apagados en CRM'], ['sige', 'Según SIGE'],
          ]} />
          <FilterSelect label="Estado en la web" value={status} onChange={setStatus} options={[
            ['all', 'Activos e inactivos'], ['active', 'Activos'], ['inactive', 'Inactivos'],
          ]} />
          <span className="text-sm text-muted-foreground" role="status">{rows.length} de {allRows.length}</span>
        </>}
        <Button type="button" className="ml-auto" onClick={onCreate}>
          <Plus className="size-4" /> {kind === 'cursos' ? 'Nuevo curso' : 'Nuevo programa'}
        </Button>
      </div>
      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : rows.length === 0 ? (
        <EmptyState title={`Sin ${kind}`} description={allRows.length ? 'Prueba con otros filtros.' : `Agrega el primer ${label}.`} />
      ) : (
        <TableShell>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Código</TableHead>
                <TableHead>Nombre</TableHead>
                {showArea ? <TableHead>Área</TableHead> : null}
                {showCursos ? <TableHead>Cursos</TableHead> : null}
                <TableHead>Precio</TableHead>
                <TableHead>Descuento</TableHead>
                <TableHead>Horario</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>En CRM</TableHead>
                <TableHead>Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-mono text-xs">{row.codigo ?? '—'}</TableCell>
                  <TableCell className="font-medium">{row.nombre}</TableCell>
                  {showArea ? (
                    <TableCell className="text-sm text-muted-foreground">
                      {row.area
                        ? row.area.parentNombre
                          ? `${row.area.parentNombre} · ${row.area.nombre}`
                          : row.area.nombre
                        : '—'}
                      {programasDe(row.id).map((programa) => <span key={programa.id} className="block text-xs">Parte de: {programa.nombre}</span>)}
                    </TableCell>
                  ) : null}
                  {showCursos ? (
                    <TableCell className="max-w-xs text-sm text-muted-foreground">
                      {row.cursos?.length ? row.cursos.map((curso) => curso.nombre).join(', ') : '—'}
                    </TableCell>
                  ) : null}
                  <TableCell>{money(row.precio)}</TableCell>
                  <TableCell>{row.descuento || '—'}</TableCell>
                  <TableCell>{row.horario || '—'}</TableCell>
                  <TableCell>{row.activo ? 'Activo' : 'Inactivo'}</TableCell>
                  <TableCell>
                    {/* Cursos de Arte: la disponibilidad viene de las ofertas de SIGE. */}
                    {kind === 'cursos' && !isEp(row)
                      ? <span className="text-xs text-muted-foreground">SIGE</span>
                      : <Switch checked={Boolean(row.crmDisponible)} aria-label={`Disponible en CRM: ${row.nombre}`}
                          onCheckedChange={(value) => onToggleCrm(row, value)} />}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => onEdit(row)}>
                        <Pencil className="size-4" /> Editar
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => onDelete(row)}>
                        <Trash2 className="size-4" /> Eliminar
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableShell>
      )}
    </Card>
  );
}

function OfertaDialog({
  state,
  areas,
  cursos,
  onClose,
  onSaved,
}: {
  state: { kind: OfertaKind; item: Oferta | null } | null;
  areas: Area[];
  cursos: Oferta[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const item = state?.item;
  const [nombre, setNombre] = useState('');
  const [precio, setPrecio] = useState('');
  const [descuento, setDescuento] = useState('');
  const [horario, setHorario] = useState('');
  const [areaId, setAreaId] = useState('');
  const [cursoIds, setCursoIds] = useState<string[]>([]);
  const [cursoQuery, setCursoQuery] = useState('');
  const [activo, setActivo] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNombre(item?.nombre ?? '');
    setPrecio(item?.precio == null ? '' : String(item.precio));
    setDescuento(item?.descuento ?? '');
    setHorario(item?.horario ?? '');
    setAreaId(item?.areaId ?? '');
    setCursoIds(item?.cursos?.map((curso) => curso.id) ?? []);
    setCursoQuery('');
    setActivo(item?.activo ?? true);
  }, [item, state?.kind]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!state) return;
    setSaving(true);
    const body = {
      nombre,
      precio: precio.trim() === '' ? null : Number(precio),
      descuento,
      horario,
      activo,
      sortOrder: item?.sortOrder ?? 0,
      ...(state.kind === 'cursos' ? { areaId: areaId || null } : { cursoIds }),
    };
    try {
      if (state.kind === 'cursos') {
        if (item) await api.updateEducacionCatalogCurso(item.id, body);
        else await api.createEducacionCatalogCurso(body);
      } else if (item) {
        await api.updateEducacionCatalogPrograma(item.id, body);
      } else {
        await api.createEducacionCatalogPrograma(body);
      }
      toast.success('Guardado');
      onClose();
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  const title = state?.kind === 'programas'
    ? item ? 'Editar programa' : 'Nuevo programa'
    : item ? 'Editar curso' : 'Nuevo curso';

  const cursoQueryNorm = cursoQuery.trim().toLocaleLowerCase('es');
  const cursosVisibles = [...cursos]
    .filter((curso) => curso.nombre.toLocaleLowerCase('es').includes(cursoQueryNorm))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return (
    <Dialog open={!!state} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={state?.kind === 'programas' ? 'max-h-[85vh] overflow-y-auto' : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {state?.kind === 'programas'
              ? 'El programa puede quedar sin cursos. Si marcas alguno, agrupa esas ofertas.'
              : 'El precio, el descuento y el horario describen la oferta. El pago de una persona no se registra aquí.'}
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(event) => void save(event)}>
          <label className="grid gap-2 text-sm">
            Nombre
            <Input value={nombre} onChange={(event) => setNombre(event.target.value)} required />
          </label>
          {state?.kind === 'cursos' ? (
            <label className="grid gap-2 text-sm">
              Área o línea
              <Select value={areaId || '__none__'} onValueChange={(value) => setAreaId(value === '__none__' ? '' : value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Sin área" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Sin área</SelectItem>
                  {areas.map((area) => (
                    <SelectItem key={area.id} value={area.id}>{areaPath(area, areas)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          ) : (
            <div className="grid gap-2 text-sm">
              <span>Cursos (opcional)</span>
              <Input
                value={cursoQuery}
                onChange={(event) => setCursoQuery(event.target.value)}
                placeholder="Buscar curso"
              />
              <p className="text-muted">{cursoIds.length === 1 ? '1 seleccionado' : `${cursoIds.length} seleccionados`}</p>
              <div className="grid max-h-48 gap-2 overflow-y-auto rounded-md border border-border p-3">
                {cursosVisibles.length === 0 ? (
                  <p className="text-muted">Ningún curso coincide.</p>
                ) : cursosVisibles.map((curso) => (
                  <label key={curso.id} className="flex items-center gap-2">
                    <Checkbox
                      checked={cursoIds.includes(curso.id)}
                      onCheckedChange={(value) => {
                        setCursoIds((current) => (
                          value === true
                            ? current.includes(curso.id) ? current : [...current, curso.id]
                            : current.filter((id) => id !== curso.id)
                        ));
                      }}
                    />
                    <span>{curso.nombre}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <label className="grid gap-2 text-sm">
            Precio (S/, opcional)
            <Input type="number" min="0" step="0.01" value={precio} onChange={(event) => setPrecio(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm">
            Descuento (opcional)
            <Input placeholder="10% o S/ 50" value={descuento} onChange={(event) => setDescuento(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm">
            Horario (opcional)
            <Input value={horario} onChange={(event) => setHorario(event.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={activo} onCheckedChange={(value) => setActivo(value === true)} />
            Activo en los enlaces de WhatsApp
          </label>
          <Button type="submit" className="justify-self-end" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SedeDialog({
  sede,
  distritos,
  onClose,
  onSaved,
}: {
  sede: Sede | null | undefined;
  distritos: Distrito[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const open = sede !== undefined;
  const [nombre, setNombre] = useState('');
  const [direccion, setDireccion] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [correo, setCorreo] = useState('');
  const [brochureUrl, setBrochureUrl] = useState('');
  const [icon, setIcon] = useState('location_on');
  const [horarioHtml, setHorarioHtml] = useState('');
  const [coords, setCoords] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [showOnSelector, setShowOnSelector] = useState(true);
  const [showOnMap, setShowOnMap] = useState(false);
  const [activo, setActivo] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNombre(sede?.nombre ?? '');
    setDireccion(sede?.direccion ?? '');
    setWhatsapp(sede?.whatsapp ?? '');
    setCorreo(sede?.correo ?? '');
    setBrochureUrl(sede?.brochureUrl ?? '');
    setIcon(sede?.icon || 'location_on');
    setHorarioHtml(sede?.horarioHtml ?? '');
    setCoords(formatCoordinates(sede?.lat, sede?.lng));
    setDistrictId(sede?.districtId ?? '');
    setShowOnSelector(sede?.showOnSelector ?? true);
    setShowOnMap(sede?.showOnMap ?? false);
    setActivo(sede?.activo ?? true);
  }, [sede]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const parsed = parseCoordinates(coords);
    const body = {
      nombre,
      direccion,
      whatsapp,
      correo,
      brochureUrl,
      icon,
      horarioHtml,
      lat: parsed.lat,
      lng: parsed.lng,
      districtId: districtId || null,
      showOnSelector,
      showOnMap,
      activo,
      sortOrder: sede?.sortOrder ?? 0,
    };
    try {
      if (sede?.id) await api.updateEducacionCatalogSede(sede.id, body);
      else await api.createEducacionCatalogSede(body);
      toast.success('Sede guardada');
      onClose();
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{sede?.id ? 'Editar sede' : 'Nueva sede'}</DialogTitle>
          <DialogDescription>
            Dirección, WhatsApp, correo, brochure, horario y distrito se editan aquí. El ícono también se puede cambiar en el selector de sedes: es el mismo dato.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(event) => void save(event)}>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={activo} onCheckedChange={(value) => setActivo(value === true)} />
            Activa en los enlaces de WhatsApp
          </label>
          <label className="grid gap-2 text-sm">
            Nombre
            <Input value={nombre} onChange={(event) => setNombre(event.target.value)} required />
          </label>
          <label className="grid gap-2 text-sm">
            Distrito
            <Select value={districtId || '__none__'} onValueChange={(value) => setDistrictId(value === '__none__' ? '' : value)}>
              <SelectTrigger>
                <SelectValue placeholder="Sin distrito" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Sin distrito</SelectItem>
                {distritos.map((distrito) => (
                  <SelectItem key={distrito.id} value={distrito.id}>{distrito.nombre}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-2 text-sm">
            Dirección (opcional)
            <Input value={direccion} onChange={(event) => setDireccion(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm">
            Número de WhatsApp (opcional)
            <Input
              value={whatsapp}
              onChange={(event) => setWhatsapp(event.target.value)}
              placeholder="Vacío: se usa el WhatsApp general del mapa"
            />
          </label>
          <label className="grid gap-2 text-sm">
            Correo (opcional)
            <Input
              type="email"
              value={correo}
              onChange={(event) => setCorreo(event.target.value)}
              placeholder="Vacío: se usa el correo general del mapa"
            />
          </label>
          <label className="grid gap-2 text-sm">
            Brochure (opcional)
            <Input value={brochureUrl} onChange={(event) => setBrochureUrl(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm">
            Horario (opcional)
            <Textarea rows={3} value={horarioHtml} onChange={(event) => setHorarioHtml(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm">
            Coordenadas (lat, lng)
            <Input value={coords} onChange={(event) => setCoords(event.target.value)} placeholder="-12.08, -77.03" />
          </label>
          <label className="grid gap-2 text-sm">
            Ícono
            <MaterialIconPicker value={icon} onChange={setIcon} />
          </label>
          <Button type="submit" className="justify-self-end" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DistritoDialog({
  distrito,
  onClose,
  onSaved,
}: {
  distrito: Distrito | null | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const open = distrito !== undefined;
  const [nombre, setNombre] = useState('');
  const [brochureUrl, setBrochureUrl] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNombre(distrito?.nombre ?? '');
    setBrochureUrl(distrito?.brochureUrl ?? '');
  }, [distrito]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      if (distrito?.id) {
        await api.updateEducacionCatalogDistrito(distrito.id, {
          nombre,
          brochureUrl,
          sortOrder: distrito.sortOrder,
        });
      } else {
        await api.createEducacionCatalogDistrito({ nombre, brochureUrl });
      }
      toast.success('Distrito guardado');
      onClose();
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{distrito?.id ? 'Editar distrito' : 'Nuevo distrito'}</DialogTitle>
          <DialogDescription>El mapa de sedes usa esta misma lista.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(event) => void save(event)}>
          <label className="grid gap-2 text-sm">
            Nombre
            <Input value={nombre} onChange={(event) => setNombre(event.target.value)} required />
          </label>
          <label className="grid gap-2 text-sm">
            Brochure (opcional)
            <Input value={brochureUrl} onChange={(event) => setBrochureUrl(event.target.value)} />
          </label>
          <Button type="submit" className="justify-self-end" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AreasPanel({
  areas,
  loading,
  onCreate,
  onCreateLinea,
  onEdit,
  onDelete,
}: {
  areas: Area[];
  loading: boolean;
  onCreate: () => void;
  onCreateLinea: (parentId: string) => void;
  onEdit: (item: Area) => void;
  onDelete: (item: Area) => void;
}) {
  const roots = areas.filter((area) => !area.parentId);
  return (
    <Card className="mt-4 overflow-hidden p-0">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <p className="text-sm text-muted">
          El área separa Cursos de Arte y Extensión Profesional. La línea vive dentro de un área.
        </p>
        <Button type="button" onClick={onCreate}>
          <Plus className="size-4" /> Nueva área
        </Button>
      </div>
      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : roots.length === 0 ? (
        <EmptyState
          title="Sin áreas"
          description="Crea Cursos de Arte y Extensión Profesional. Dentro de esta última van las líneas."
        />
      ) : (
        <div>
          {roots.map((area) => {
            const lineas = areas.filter((item) => item.parentId === area.id);
            return (
              <section key={area.id} className="border-b border-border last:border-b-0">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{area.nombre}</p>
                    <p className="text-sm text-muted">
                      {WHATSAPP_AREA_LABEL[area.whatsappArea ?? ''] ?? 'Sin línea de WhatsApp'}
                      {' · '}
                      {area.cursos} {area.cursos === 1 ? 'curso' : 'cursos'}
                      {area.activo ? '' : ' · Inactiva'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => onCreateLinea(area.id)}>
                      <Plus className="size-4" /> Línea
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => onEdit(area)}>
                      <Pencil className="size-4" /> Editar
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => onDelete(area)}>
                      <Trash2 className="size-4" /> Eliminar
                    </Button>
                  </div>
                </div>
                {lineas.length === 0 ? (
                  <p className="px-4 pb-3 text-sm text-muted">Sin líneas. Los cursos pueden asignarse directo a esta área.</p>
                ) : lineas.map((linea) => (
                  <div key={linea.id} className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3 pl-8">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{linea.nombre}</p>
                      <p className="text-sm text-muted">
                        Línea · {linea.cursos} {linea.cursos === 1 ? 'curso' : 'cursos'}
                        {linea.activo ? '' : ' · Inactiva'}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => onEdit(linea)}>
                        <Pencil className="size-4" /> Editar
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => onDelete(linea)}>
                        <Trash2 className="size-4" /> Eliminar
                      </Button>
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function AreaDialog({
  state,
  areas,
  onClose,
  onSaved,
}: {
  state: { item: Area | null; parentId: string } | null;
  areas: Area[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const item = state?.item;
  const roots = areas.filter((area) => !area.parentId && area.id !== item?.id);
  const lockedAsArea = (item?.lineas ?? 0) > 0;
  const [nombre, setNombre] = useState('');
  const [parentId, setParentId] = useState('');
  const [whatsappArea, setWhatsappArea] = useState('educacion_ep');
  const [activo, setActivo] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNombre(item?.nombre ?? '');
    setParentId(lockedAsArea ? '' : (item?.parentId ?? state?.parentId ?? ''));
    setWhatsappArea(item?.whatsappArea || 'educacion_ep');
    setActivo(item?.activo ?? true);
  }, [item, state?.parentId, lockedAsArea]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const isLinea = !lockedAsArea && parentId !== '';
    const body = {
      nombre,
      parentId: isLinea ? parentId : null,
      whatsappArea: isLinea ? null : whatsappArea,
      activo,
      ...(item ? { sortOrder: item.sortOrder } : {}),
    };
    try {
      if (item) await api.updateEducacionCatalogArea(item.id, body);
      else await api.createEducacionCatalogArea(body);
      toast.success('Guardado');
      onClose();
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  const isLinea = !lockedAsArea && parentId !== '';
  const title = item
    ? item.parentId ? 'Editar línea' : 'Editar área'
    : parentId ? 'Nueva línea' : 'Nueva área';

  return (
    <Dialog open={!!state} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Una línea pertenece a un área. La línea de WhatsApp se define en el área.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(event) => void save(event)}>
          <label className="grid gap-2 text-sm">
            Nombre
            <Input value={nombre} onChange={(event) => setNombre(event.target.value)} required />
          </label>
          <label className="grid gap-2 text-sm">
            Pertenece a
            <Select
              value={parentId || '__area__'}
              onValueChange={(value) => setParentId(value === '__area__' ? '' : value)}
              disabled={lockedAsArea}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__area__">Es un área</SelectItem>
                {roots.map((area) => (
                  <SelectItem key={area.id} value={area.id}>{area.nombre}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          {isLinea ? null : (
            <label className="grid gap-2 text-sm">
              WhatsApp
              <Select value={whatsappArea} onValueChange={setWhatsappArea}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="educacion_ca">Educación CA</SelectItem>
                  <SelectItem value="educacion_ep">Educación EP</SelectItem>
                </SelectContent>
              </Select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={activo} onCheckedChange={(value) => setActivo(value === true)} />
            Activa
          </label>
          <Button type="submit" className="justify-self-end" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
