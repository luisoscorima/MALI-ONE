export type ScreenCastTelemetry = {
  model: string | null;
  firmware: string | null;
  ip: string | null;
  mac: string | null;
  isTizenShell: boolean;
};

type TizenWindow = Window & {
  tizen?: {
    systeminfo?: {
      getPropertyValue: (
        property: string,
        success: (data: Record<string, unknown>) => void,
        error?: (err: unknown) => void,
      ) => void;
    };
    power?: {
      request: (resource: string, state: string) => void;
      setScreenStateChangeListener?: (cb: (prev: string, curr: string) => void) => void;
    };
  };
  webapis?: {
    productinfo?: {
      getModel?: () => string;
      getFirmware?: () => string;
      getDuid?: () => string;
    };
  };
};

function readProp(
  win: TizenWindow,
  property: string,
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    try {
      win.tizen?.systeminfo?.getPropertyValue(
        property,
        (data) => resolve(data ?? null),
        () => resolve(null),
      );
    } catch {
      resolve(null);
    }
  });
}

/** Soft anti-sleep + inventory when running inside a Tizen shell / browser. */
export async function initTizenHardware(): Promise<ScreenCastTelemetry> {
  const win = window as TizenWindow;
  const isTizenShell = typeof win.tizen === 'object' && win.tizen != null;

  if (isTizenShell) {
    try {
      win.tizen?.power?.request?.('SCREEN', 'SCREEN_NORMAL');
      win.tizen?.power?.setScreenStateChangeListener?.((_prev, curr) => {
        if (curr !== 'SCREEN_NORMAL') {
          try {
            win.tizen?.power?.request?.('SCREEN', 'SCREEN_NORMAL');
          } catch {
            /* ignore */
          }
        }
      });
    } catch {
      /* ignore */
    }
  }

  let model: string | null = null;
  let firmware: string | null = null;
  try {
    model = win.webapis?.productinfo?.getModel?.() ?? null;
    firmware = win.webapis?.productinfo?.getFirmware?.() ?? null;
  } catch {
    /* ignore */
  }

  let ip: string | null = null;
  let mac: string | null = null;
  if (isTizenShell) {
    const net = await readProp(win, 'NETWORK');
    if (net) {
      const rawIp =
        (typeof net.ipAddress === 'string' && net.ipAddress) ||
        (typeof net.ip === 'string' && net.ip) ||
        null;
      ip = rawIp;
      const rawMac =
        (typeof net.macAddress === 'string' && net.macAddress) ||
        (typeof net.mac === 'string' && net.mac) ||
        null;
      mac = rawMac;
    }
    if (!model) {
      const build = await readProp(win, 'BUILD');
      if (typeof build?.model === 'string') model = build.model;
      if (typeof build?.buildVersion === 'string') firmware = build.buildVersion;
    }
  }

  return { model, firmware, ip, mac, isTizenShell };
}
