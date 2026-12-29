import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  Flashlight,
  Image as ImageIcon,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react';

export interface ParsedUpiQr {
  name: string;
  vpa: string;
  amount?: string;
}

export type DecodedQrPayload =
  | { kind: 'upi'; name: string; vpa: string; amount?: string; raw: string }
  | { kind: 'url'; url: string; raw: string }
  | { kind: 'text'; text: string; raw: string };

export function parseUpiQrUri(rawText: string): ParsedUpiQr | null {
  const text = rawText.trim();
  if (!text) return null;

  // Standard NPCI UPI URI: upi://pay?pa=merchant@bank&pn=Merchant%20Name&am=450
  if (text.toLowerCase().startsWith('upi://pay')) {
    try {
      const normalized = text.replace(/^upi:\/\/pay/i, 'https://upi.local/pay');
      const url = new URL(normalized);
      const pa = (url.searchParams.get('pa') || '').trim().toLowerCase();
      if (!pa || !pa.includes('@')) return null;
      const pn = (url.searchParams.get('pn') || pa.split('@')[0]).replace(/[._]/g, ' ').trim();
      const am = url.searchParams.get('am') || undefined;
      return { name: pn, vpa: pa, amount: am && Number(am) > 0 ? am : undefined };
    } catch {
      return null;
    }
  }

  // Plain VPA address embedded inside a QR code
  if (/^[a-z0-9._-]{2,40}@[a-z0-9.-]{3,20}$/i.test(text)) {
    const vpa = text.toLowerCase();
    const name = vpa
      .split('@')[0]
      .replace(/[._]/g, ' ')
      .replace(/\b\w/g, (l) => l.toUpperCase());
    return { name, vpa };
  }

  return null;
}

export function getSafeHttpUrl(rawText: string): string | null {
  const candidate = rawText.trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function classifyDecodedQr(rawText: string): DecodedQrPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const upi = parseUpiQrUri(trimmed);
  if (upi) {
    return { kind: 'upi', ...upi, raw: trimmed };
  }

  const safeUrl = getSafeHttpUrl(trimmed);
  if (safeUrl) {
    return { kind: 'url', url: safeUrl, raw: trimmed };
  }

  return { kind: 'text', text: trimmed, raw: trimmed };
}

function mapCameraError(err: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Live camera requires HTTPS (or localhost). Upload a QR image from your gallery instead.';
  }
  if (!navigator?.mediaDevices?.getUserMedia) {
    return 'Camera access is not supported in this browser. Upload a QR image from your gallery instead.';
  }
  const domErr = err as DOMException | undefined;
  const name = domErr?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in your browser settings and try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was detected on this device. You can still upload a QR image from your gallery.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera is currently in use by another app or tab. Close it and tap Open Camera.';
  }
  if (name === 'SecurityError') {
    return 'Camera access was blocked by browser security settings. Upload a QR image instead.';
  }
  if (name === 'OverconstrainedError') {
    return 'Could not open the rear camera with the requested resolution. Try again or upload a QR image.';
  }
  return err instanceof Error && err.message
    ? `Unable to start camera (${err.message}). Upload a QR image from your gallery or enter a UPI ID below.`
    : 'Unable to start camera. Upload a QR image from your gallery or enter a UPI ID below.';
}

interface QrScannerViewportProps {
  cameraPermissionGranted: boolean;
  onDecoded: (parsed: ParsedUpiQr) => void;
  onErrorToast: (msg: string) => void;
}

export const QrScannerViewport: React.FC<QrScannerViewportProps> = ({
  cameraPermissionGranted,
  onDecoded,
  onErrorToast,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detectedLockRef = useRef(false);
  const lastScanTimeRef = useRef(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [flashSupported, setFlashSupported] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [decodedResult, setDecodedResult] = useState<DecodedQrPayload | null>(null);
  const [copied, setCopied] = useState(false);
  const [readingImage, setReadingImage] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors during teardown
        }
      });
      streamRef.current = null;
    }

    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }

    setCameraActive(false);
    setFlashSupported(false);
    setFlashOn(false);
  }, []);

  const handleDecodedPayload = useCallback(
    (rawText: string) => {
      if (detectedLockRef.current) return;
      const payload = classifyDecodedQr(rawText);
      if (!payload) return;

      detectedLockRef.current = true;
      stopCamera();
      setCameraError('');

      if (payload.kind === 'upi') {
        onDecoded({ name: payload.name, vpa: payload.vpa, amount: payload.amount });
        return;
      }

      setDecodedResult(payload);
      setCopied(false);
    },
    [onDecoded, stopCamera]
  );

  const scanVideoFrame = useCallback(
    (now: number) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (!streamRef.current || !video || !canvas || detectedLockRef.current) {
        return;
      }

      // Throttle decoding slightly (~12 fps) to keep mobile batteries cool while staying snappy
      if (now - lastScanTimeRef.current >= 80 && video.readyState >= video.HAVE_CURRENT_DATA) {
        lastScanTimeRef.current = now;
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        if (vw > 0 && vh > 0) {
          // Scale very large frames down to max 960px on the long edge for crisp + fast QR detection
          const maxEdge = 960;
          const scale = Math.min(1, maxEdge / Math.max(vw, vh));
          const cw = Math.max(1, Math.floor(vw * scale));
          const ch = Math.max(1, Math.floor(vh * scale));

          if (canvas.width !== cw || canvas.height !== ch) {
            canvas.width = cw;
            canvas.height = ch;
          }

          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch);
            const imageData = ctx.getImageData(0, 0, cw, ch);
            // jsQR is strictly QR-code-only and handles dark-mode / screen-inverted QRs via attemptBoth
            const code = jsQR(imageData.data, cw, ch, { inversionAttempts: 'attemptBoth' });
            if (code && code.data && code.data.trim().length > 0) {
              handleDecodedPayload(code.data);
              return;
            }
          }
        }
      }

      rafRef.current = requestAnimationFrame(scanVideoFrame);
    },
    [handleDecodedPayload]
  );

  const startLiveCamera = useCallback(async () => {
    if (!cameraPermissionGranted) {
      setCameraError('Camera access permission is turned off in DPDP Privacy Settings.');
      return;
    }

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraError('Live camera requires HTTPS (or localhost). Upload a QR image from your gallery instead.');
      return;
    }

    if (!navigator?.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Upload a QR image from your gallery instead.');
      return;
    }

    stopCamera();
    setDecodedResult(null);
    setCameraError('');
    setStartingCamera(true);
    detectedLockRef.current = false;

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (constraintErr) {
        const name = (constraintErr as DOMException | undefined)?.name;
        if (name === 'OverconstrainedError' || name === 'NotFoundError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw constraintErr;
        }
      }

      streamRef.current = stream;

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
        const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
        setFlashSupported(Boolean(caps.torch));
      } else {
        setFlashSupported(false);
      }

      const video = videoRef.current;
      if (!video) {
        stopCamera();
        setCameraError('Camera preview container could not be initialized.');
        return;
      }

      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      await video.play();

      setCameraActive(true);
      lastScanTimeRef.current = 0;
      rafRef.current = requestAnimationFrame(scanVideoFrame);
    } catch (err) {
      stopCamera();
      setCameraError(mapCameraError(err));
    } finally {
      setStartingCamera(false);
    }
  }, [cameraPermissionGranted, scanVideoFrame, stopCamera]);

  // Strict cleanup on unmount and when browser tab is hidden
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && streamRef.current) {
        stopCamera();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopCamera();
    };
  }, [stopCamera]);

  const handleToggleFlash = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !cameraActive) {
      onErrorToast('Open the live camera before toggling the flashlight.');
      return;
    }
    try {
      const next = !flashOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setFlashOn(next);
    } catch {
      setFlashSupported(false);
      onErrorToast('Flashlight control is not supported on this camera.');
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    stopCamera();
    setDecodedResult(null);
    setCameraError('');
    setReadingImage(true);
    detectedLockRef.current = false;

    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Invalid image file'));
          el.src = objectUrl;
        });

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas unavailable');

        // Try native resolution (capped at 1400px) and a smaller pass for dense/high-res screenshots
        const maxEdges = [1400, 720];
        let foundText: string | null = null;

        for (const maxEdge of maxEdges) {
          const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.floor(img.naturalWidth * scale));
          const h = Math.max(1, Math.floor(img.naturalHeight * scale));
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(img, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const decoded = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
          if (decoded && decoded.data && decoded.data.trim().length > 0) {
            foundText = decoded.data;
            break;
          }
        }

        if (!foundText) {
          setCameraError('No QR code was detected in that image. Make sure the QR code is clear and well-lit.');
          onErrorToast('No QR code found in image');
          return;
        }

        handleDecodedPayload(foundText);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      setCameraError('Could not read the selected image. Choose a PNG, JPEG, or WebP containing a QR code.');
      onErrorToast('Unable to decode image');
    } finally {
      setReadingImage(false);
    }
  };

  const handleCopyDecoded = async () => {
    if (!decodedResult) return;
    try {
      await navigator.clipboard?.writeText(decodedResult.raw);
      setCopied(true);
      onErrorToast('Copied QR content to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onErrorToast('Clipboard permission blocked');
    }
  };

  const handleScanAgain = () => {
    detectedLockRef.current = false;
    setDecodedResult(null);
    setCameraError('');
    void startLiveCamera();
  };

  return (
    <div className="relative rounded-[20px] overflow-hidden border border-[var(--rupyo-border)] bg-[#0F0F10] text-[#F5F3EF]">
      {/* Hidden offscreen canvas used strictly for jsQR frame decoding */}
      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleGalleryUpload}
        className="hidden"
      />

      {/* Compact Top Overlay Toolbar */}
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-[#141416] border-b border-white/[0.06]">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[#F5F3EF] tracking-[-0.01em] truncate">
            {cameraActive
              ? 'Scanning UPI QR'
              : decodedResult
              ? 'Unsupported QR Code'
              : 'QR Code Scanner'}
          </p>
          <p className="text-[11px] text-[#929292] truncate">
            {cameraActive
              ? 'Align the QR code inside the frame'
              : 'Scan UPI QR codes to pay'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {cameraActive && flashSupported && (
            <button
              type="button"
              aria-label="Toggle flashlight"
              onClick={() => void handleToggleFlash()}
              className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center border transition-colors ${
                flashOn
                  ? 'bg-[#D6C28A]/15 border-[#D6C28A] text-[#D6C28A]'
                  : 'bg-[#1D1D20] border-[#2C2C2C] text-[#C9C5BD]'
              }`}
            >
              <Flashlight className="w-4 h-4" />
            </button>
          )}

          {cameraActive && (
            <button
              type="button"
              aria-label="Close camera scanner"
              onClick={stopCamera}
              className="min-w-[36px] min-h-[36px] rounded-xl bg-[#1D1D20] border border-[#3A3A3A] text-[#F5F3EF] hover:border-[#D6C28A]/50 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Live Preview Stage — ~18% more compact than before; <video> stays mounted */}
      <div className="relative w-full aspect-[16/10] max-h-[228px] bg-[#0B0B0C] overflow-hidden">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
            cameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />

        {/* Active Scanning Frame & Restrained Champagne-Gold Scanline */}
        {cameraActive && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/15">
            <div className="relative w-[168px] h-[168px]">
              <span className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-[#D6C28A] rounded-tl-xl" />
              <span className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-[#D6C28A] rounded-tr-xl" />
              <span className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-[#D6C28A] rounded-bl-xl" />
              <span className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-[#D6C28A] rounded-br-xl" />
              <div className="qr-scanline absolute left-2.5 right-2.5 top-1 h-[1.5px] rounded-full bg-gradient-to-r from-transparent via-[#D6C28A] to-transparent" />
            </div>
          </div>
        )}

        {/* Non-UPI QR Rejection Panel */}
        {!cameraActive && decodedResult && (decodedResult.kind === 'url' || decodedResult.kind === 'text') && (
          <div className="absolute inset-0 flex flex-col justify-between p-4 bg-[#121213]">
            <div className="space-y-2">
              <p className="text-[11px] font-medium text-[#D6C28A]">
                {decodedResult.kind === 'url'
                  ? 'Not a UPI payment QR (website link detected)'
                  : 'Not a supported UPI payment QR code'}
              </p>
              <div className="p-2.5 rounded-xl bg-[#1A1A1C] border border-[#2C2C2C] max-h-[82px] overflow-y-auto">
                <p className="text-xs font-mono-tabular text-[#C9C5BD] break-all leading-relaxed">
                  {decodedResult.raw}
                </p>
              </div>
              <p className="text-[11px] text-[#929292]">
                Only valid UPI payment QR codes can be used to initiate a transfer.
              </p>
            </div>

            <div className="flex items-center gap-2 pt-2">
              {decodedResult.kind === 'url' && (
                <a
                  href={decodedResult.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-3 rounded-xl bg-[#1D1D20] border border-[#323232] text-xs font-medium text-[#F5F3EF] flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#D6C28A]" />
                  <span>Open</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => void handleCopyDecoded()}
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#1D1D20] border border-[#323232] text-xs font-medium text-[#F5F3EF] flex items-center justify-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#D6C28A]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleScanAgain}
                className="flex-1 min-h-[40px] px-3 rounded-xl btn-primary text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Scan Again</span>
              </button>
            </div>
          </div>
        )}

        {/* Refined Idle State */}
        {!cameraActive && !decodedResult && (
          <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center space-y-4">
            <div className="relative w-[76px] h-[76px] flex items-center justify-center">
              <span className="absolute top-0 left-0 w-3.5 h-3.5 border-t-[1.5px] border-l-[1.5px] border-[#D6C28A]/75 rounded-tl-md" />
              <span className="absolute top-0 right-0 w-3.5 h-3.5 border-t-[1.5px] border-r-[1.5px] border-[#D6C28A]/75 rounded-tr-md" />
              <span className="absolute bottom-0 left-0 w-3.5 h-3.5 border-b-[1.5px] border-l-[1.5px] border-[#D6C28A]/75 rounded-bl-md" />
              <span className="absolute bottom-0 right-0 w-3.5 h-3.5 border-b-[1.5px] border-r-[1.5px] border-[#D6C28A]/75 rounded-br-md" />
              <div className="w-[60px] h-[60px] rounded-xl bg-[#161618] border border-white/[0.06] flex items-center justify-center">
                <QrCode className="w-8 h-8 text-[#D6C28A]" strokeWidth={1.4} />
              </div>
            </div>

            <div className="flex items-center justify-center gap-2.5 w-full max-w-[300px]">
              <button
                type="button"
                disabled={startingCamera || readingImage}
                onClick={() => void startLiveCamera()}
                className="flex-1 min-h-[44px] px-3.5 rounded-xl btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{startingCamera ? 'Starting...' : 'Open Camera'}</span>
              </button>
              <button
                type="button"
                disabled={readingImage}
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#19191B] border border-[#323232] hover:border-[#D6C28A]/45 text-xs font-medium text-[#F5F3EF] flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#D6C28A]" />
                <span>{readingImage ? 'Reading...' : 'Upload QR'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Status / Error Footer (renders only when needed to keep height lean) */}
      {(cameraError || cameraActive) && (
        <div className="px-4 py-2.5 bg-[#141416] border-t border-white/[0.06] flex items-center justify-between gap-3">
          {cameraError ? (
            <p className="text-[11.5px] text-[#E66B6B] leading-snug">{cameraError}</p>
          ) : (
            <>
              <p className="text-[11.5px] text-[#929292]">Scanning QR codes only...</p>
              <button
                type="button"
                onClick={stopCamera}
                className="text-xs font-medium text-[#D6C28A] hover:opacity-80 shrink-0"
              >
                Close
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
