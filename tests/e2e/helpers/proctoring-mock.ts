import type { Page } from '@playwright/test';

export interface ProctoringMockOptions {
  readonly cameraBehavior?: 'allow' | 'deny' | 'not_found';
  readonly screenSurfaces?: readonly ('monitor' | 'browser' | 'window' | 'deny')[];
}

/**
 * Installs deterministic browser MediaDevices mocks for Playwright E2E tests.
 * Uses a real HTMLCanvasElement stream so <video> elements play valid frames
 * and canvas snapshot capture produces genuine JPEG bytes.
 */
export async function installProctoringMediaMock(
  page: Page,
  options: ProctoringMockOptions = {}
): Promise<void> {
  const cameraBehavior = options.cameraBehavior ?? 'allow';
  const screenSurfaces = options.screenSurfaces ?? ['monitor'];

  await page.addInitScript(
    ({ initialCameraBehavior, initialScreenSurfaces }) => {
      const state = {
        cameraBehavior: initialCameraBehavior,
        screenQueue: [...initialScreenSurfaces],
        cameraTracks: [] as MediaStreamTrack[],
        screenTracks: [] as MediaStreamTrack[],
      };

      function createCanvasStream(color: string): MediaStream {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(110, 60, 100, 120);
        }
        return canvas.captureStream(15);
      }

      const mediaDevicesObj = navigator.mediaDevices ?? ({} as MediaDevices);

      Object.defineProperty(mediaDevicesObj, 'getUserMedia', {
        configurable: true,
        value: async () => {
          if (state.cameraBehavior === 'deny') {
            throw new DOMException('Permission denied', 'NotAllowedError');
          }
          if (state.cameraBehavior === 'not_found') {
            throw new DOMException('Requested device not found', 'NotFoundError');
          }

          const stream = createCanvasStream('#1e293b');
          const track = stream.getVideoTracks()[0];
          if (track) {
            state.cameraTracks.push(track);
          }
          return stream;
        },
      });

      Object.defineProperty(mediaDevicesObj, 'getDisplayMedia', {
        configurable: true,
        value: async () => {
          const surface =
            state.screenQueue.length > 1
              ? (state.screenQueue.shift() ?? 'monitor')
              : (state.screenQueue[0] ?? 'monitor');

          if (surface === 'deny') {
            throw new DOMException('Permission denied', 'NotAllowedError');
          }

          const stream = createCanvasStream('#0f172a');
          const track = stream.getVideoTracks()[0];
          if (track) {
            const origGetSettings = track.getSettings.bind(track);
            track.getSettings = () => ({
              ...origGetSettings(),
              displaySurface: surface,
            });
            state.screenTracks.push(track);
          }
          return stream;
        },
      });

      if (!navigator.mediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: mediaDevicesObj,
        });
      }

      (window as unknown as Record<string, unknown>).__njTestMedia = {
        setCameraBehavior(next: 'allow' | 'deny' | 'not_found') {
          state.cameraBehavior = next;
        },
        pushScreenSurfaces(
          next: Array<'monitor' | 'browser' | 'window' | 'deny'>
        ) {
          state.screenQueue = [...next];
        },
        interruptScreenShare() {
          for (const track of state.screenTracks) {
            track.stop();
            track.dispatchEvent(new Event('ended'));
          }
        },
        interruptCamera() {
          for (const track of state.cameraTracks) {
            track.stop();
            track.dispatchEvent(new Event('ended'));
          }
        },
      };
    },
    {
      initialCameraBehavior: cameraBehavior,
      initialScreenSurfaces: screenSurfaces,
    }
  );
}
