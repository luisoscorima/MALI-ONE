import { PetalSpinnerCustomizer } from '@/modules/petal-spinner';

export function PetalSpinnerPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Spinner de pétalos</h1>
        <p className="text-sm text-muted-foreground">
          Configuración global del spinner de pétalos para toda MALI ONE (app y screen cast).
          Guarda para aplicar el cambio en los loaders; también puedes copiar el CSS.
        </p>
      </header>
      <PetalSpinnerCustomizer />
    </div>
  );
}
