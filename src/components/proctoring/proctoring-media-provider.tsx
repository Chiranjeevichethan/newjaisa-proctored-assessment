'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'active'
  | 'denied'
  | 'missing'
  | 'disconnected'
  | 'error';

export type ScreenShareStatus =
  | 'idle'
  | 'requesting'
  | 'active'
  | 'wrong_surface'
  | 'denied'
  | 'stopped'
  | 'error';

export interface MediaInterruptionListener {
  onScreenShareStopped?: (reason: string) => void;
  onCameraStopped?: (reason: string) => void;
}

interface ProctoringMediaContextValue {
  readonly cameraStream: MediaStream | null;
  readonly screenStream: MediaStream | null;
  readonly cameraStatus: CameraStatus;
  readonly cameraError: string | null;
  readonly screenStatus: ScreenShareStatus;
  readonly screenError: string | null;
  readonly screenDisplaySurface: string | null;
  readonly requestCamera: () => Promise<boolean>;
  readonly trySilentCameraResume: () => Promise<boolean>;
  readonly requestScreenShare: () => Promise<boolean>;
  readonly stopAllMedia: () => void;
  readonly setInterruptionListeners: (
    listeners: MediaInterruptionListener | null
  ) => void;
  readonly captureCameraSnapshot: () => Promise<Blob | null>;
  readonly attachVideoElement: (video: HTMLVideoElement | null) => void;
}

const ProctoringMediaContext =
  createContext<ProctoringMediaContextValue | null>(null);

function mapCameraError(error: unknown): {
  readonly status: CameraStatus;
  readonly message: string;
} {
  if (error instanceof DOMException) {
    if (
      error.name === 'NotAllowedError' ||
      error.name === 'PermissionDeniedError'
    ) {
      return {
        status: 'denied',
        message:
          'Camera permission was denied. Allow webcam access in your browser site settings and try again.',
      };
    }

    if (
      error.name === 'NotFoundError' ||
      error.name === 'DevicesNotFoundError'
    ) {
      return {
        status: 'missing',
        message:
          'No webcam was detected. Connect a working camera and try again.',
      };
    }

    if (
      error.name === 'NotReadableError' ||
      error.name === 'TrackStartError'
    ) {
      return {
        status: 'disconnected',
        message:
          'Your webcam is unavailable or in use by another application. Close other camera apps and try again.',
      };
    }
  }

  return {
    status: 'error',
    message: 'Could not start the webcam. Check your browser permissions and device.',
  };
}

function describeSurface(surface: string): string {
  switch (surface) {
    case 'browser':
      return 'a browser tab';
    case 'window':
      return 'an application window';
    case 'application':
      return 'an application';
    default:
      return `"${surface}"`;
  }
}

export function ProctoringMediaProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [screenStatus, setScreenStatus] = useState<ScreenShareStatus>('idle');
  const [screenError, setScreenError] = useState<string | null>(null);
  const [screenDisplaySurface, setScreenDisplaySurface] = useState<
    string | null
  >(null);

  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const listenersRef = useRef<MediaInterruptionListener | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const lastFrameBlobRef = useRef<Blob | null>(null);
  const intentionalStopRef = useRef(false);

  const stopStream = useCallback((stream: MediaStream | null) => {
    if (!stream) {
      return;
    }

    for (const track of stream.getTracks()) {
      track.stop();
    }
  }, []);

  const stopAllMedia = useCallback(() => {
    intentionalStopRef.current = true;
    stopStream(cameraStreamRef.current);
    stopStream(screenStreamRef.current);
    cameraStreamRef.current = null;
    screenStreamRef.current = null;
    lastFrameBlobRef.current = null;
    setCameraStream(null);
    setScreenStream(null);
    setCameraStatus('idle');
    setScreenStatus('idle');
    setCameraError(null);
    setScreenError(null);
    setScreenDisplaySurface(null);
  }, [stopStream]);

  const attachVideoElement = useCallback((video: HTMLVideoElement | null) => {
    videoElementRef.current = video;
  }, []);

  // Keep a recent single JPEG frame in memory only while the webcam is live so
  // a sudden camera disconnect can still preserve an interruption snapshot.
  useEffect(() => {
    if (!cameraStream) {
      lastFrameBlobRef.current = null;
      return;
    }

    const intervalId = window.setInterval(() => {
      const video = videoElementRef.current;
      if (
        !video ||
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        video.videoHeight === 0
      ) {
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.min(640, video.videoWidth);
      canvas.height = Math.round(
        (canvas.width / video.videoWidth) * video.videoHeight
      );
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return;
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) {
            lastFrameBlobRef.current = blob;
          }
        },
        'image/jpeg',
        0.8
      );
    }, 1_500);

    return () => window.clearInterval(intervalId);
  }, [cameraStream]);

  const captureCameraSnapshot = useCallback(async (): Promise<Blob | null> => {
    const video = videoElementRef.current;

    if (
      video &&
      video.readyState >= 2 &&
      video.videoWidth > 0 &&
      video.videoHeight > 0
    ) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(640, video.videoWidth);
      canvas.height = Math.round(
        (canvas.width / video.videoWidth) * video.videoHeight
      );
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const captured = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.82);
        });
        if (captured && captured.size > 0) {
          lastFrameBlobRef.current = captured;
          if (process.env.NODE_ENV === 'development') {
            console.debug(
              `[Proctoring] Snapshot captured (${canvas.width}x${canvas.height}, ${captured.size} bytes)`
            );
          }
          return captured;
        }
      }
    }

    if (process.env.NODE_ENV === 'development') {
      console.debug(
        `[Proctoring] Snapshot capture fallback (readyState=${video?.readyState ?? 'none'}, width=${video?.videoWidth ?? 0}, hasBuffer=${Boolean(lastFrameBlobRef.current)})`
      );
    }

    return lastFrameBlobRef.current;
  }, []);

  const requestCamera = useCallback(async (): Promise<boolean> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraStatus('missing');
      setCameraError(
        'Webcam access is not supported in this browser context.'
      );
      return false;
    }

    intentionalStopRef.current = false;
    setCameraStatus('requesting');
    setCameraError(null);

    try {
      stopStream(cameraStreamRef.current);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];

      if (!videoTrack) {
        stopStream(stream);
        setCameraStatus('missing');
        setCameraError('No active video track was returned by the camera.');
        return false;
      }

      videoTrack.addEventListener('ended', () => {
        if (intentionalStopRef.current) {
          return;
        }

        cameraStreamRef.current = null;
        setCameraStream(null);
        setCameraStatus('disconnected');
        setCameraError(
          'Your webcam disconnected or stopped. Re-enable your camera to continue.'
        );
        listenersRef.current?.onCameraStopped?.('Camera track ended');
      });

      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setCameraStatus('active');
      setCameraError(null);
      return true;
    } catch (error) {
      const mapped = mapCameraError(error);
      cameraStreamRef.current = null;
      setCameraStream(null);
      setCameraStatus(mapped.status);
      setCameraError(mapped.message);
      return false;
    }
  }, [stopStream]);

  const trySilentCameraResume = useCallback(async (): Promise<boolean> => {
    if (cameraStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')) {
      return true;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.permissions ||
      typeof navigator.permissions.query !== 'function'
    ) {
      return false;
    }

    try {
      const permission = await navigator.permissions.query({
        name: 'camera' as PermissionName,
      });

      if (permission.state === 'granted') {
        return await requestCamera();
      }
    } catch {
      // Permissions query for camera is not supported on all browsers.
    }

    return false;
  }, [requestCamera]);

  const requestScreenShare = useCallback(async (): Promise<boolean> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      setScreenStatus('error');
      setScreenError(
        'Screen sharing is not supported in this browser context.'
      );
      return false;
    }

    intentionalStopRef.current = false;
    setScreenStatus('requesting');
    setScreenError(null);

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          displaySurface: 'monitor',
        } as MediaTrackConstraints,
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];

      if (!videoTrack) {
        stopStream(stream);
        setScreenStatus('error');
        setScreenError('No screen video track was returned.');
        return false;
      }

      const settings = videoTrack.getSettings() as MediaTrackSettings & {
        displaySurface?: string;
      };
      const displaySurface = settings.displaySurface ?? null;

      if (displaySurface !== null && displaySurface !== 'monitor') {
        stopStream(stream);
        setScreenDisplaySurface(displaySurface);
        setScreenStatus('wrong_surface');
        setScreenError(
          `You shared ${describeSurface(displaySurface)} instead of your entire screen. Select "Entire Screen" in the browser picker and try again. Note: browser APIs check this after selection when supported and cannot always restrict the picker ahead of time.`
        );
        return false;
      }

      stopStream(screenStreamRef.current);

      videoTrack.addEventListener('ended', () => {
        if (intentionalStopRef.current) {
          return;
        }

        screenStreamRef.current = null;
        setScreenStream(null);
        setScreenDisplaySurface(null);
        setScreenStatus('stopped');
        setScreenError(
          'Entire-screen sharing stopped. Re-share your entire screen to restore proctoring.'
        );
        listenersRef.current?.onScreenShareStopped?.(
          'Screen share track ended'
        );
      });

      screenStreamRef.current = stream;
      setScreenStream(stream);
      setScreenDisplaySurface(displaySurface ?? 'unknown');
      setScreenStatus('active');
      setScreenError(null);
      return true;
    } catch (error) {
      if (
        error instanceof DOMException &&
        (error.name === 'NotAllowedError' ||
          error.name === 'PermissionDeniedError' ||
          error.name === 'AbortError')
      ) {
        setScreenStatus('denied');
        setScreenError(
          'Entire-screen sharing was cancelled or denied. Please select your Entire Screen to proceed.'
        );
        return false;
      }

      setScreenStatus('error');
      setScreenError('Could not start screen sharing. Try again.');
      return false;
    }
  }, [stopStream]);

  const setInterruptionListeners = useCallback(
    (listeners: MediaInterruptionListener | null) => {
      listenersRef.current = listeners;
    },
    []
  );

  return (
    <ProctoringMediaContext.Provider
      value={{
        cameraStream,
        screenStream,
        cameraStatus,
        cameraError,
        screenStatus,
        screenError,
        screenDisplaySurface,
        requestCamera,
        trySilentCameraResume,
        requestScreenShare,
        stopAllMedia,
        setInterruptionListeners,
        captureCameraSnapshot,
        attachVideoElement,
      }}
    >
      {children}
    </ProctoringMediaContext.Provider>
  );
}

export function useProctoringMedia(): ProctoringMediaContextValue {
  const ctx = useContext(ProctoringMediaContext);

  if (!ctx) {
    throw new Error(
      'useProctoringMedia must be used within a ProctoringMediaProvider'
    );
  }

  return ctx;
}
