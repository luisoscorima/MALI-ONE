import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ScreenCastPlayerPage } from '@/pages/screen-cast-player-page';
import { startScreenCastNetworkWorker } from '@/lib/screen-cast-offline';
import { BrandSpinnerProvider } from '@/modules/petal-spinner';
import './index.css';

void startScreenCastNetworkWorker();

const container = document.getElementById('root')!;
const startup = container.firstElementChild as HTMLElement;
const bootUrl = new URL(window.location.href);
if (bootUrl.searchParams.has('__sc_boot')) {
  bootUrl.searchParams.delete('__sc_boot');
  window.history.replaceState(window.history.state, '', bootUrl.href);
}

createRoot(container, {
  onUncaughtError(error) {
    console.error('Screen Cast no pudo iniciar', error);
    startup.querySelector('.screen-cast-boot-msg')!.textContent =
      'No se pudo iniciar la pantalla';
    container.replaceChildren(startup);
  },
}).render(
  <StrictMode>
    <BrandSpinnerProvider>
      <ScreenCastPlayerPage />
    </BrandSpinnerProvider>
  </StrictMode>,
);
