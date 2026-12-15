import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Flashlight, Image as ImageIcon, QrCode, X } from 'lucide-react';

export interface ParsedUpiQr {
  name: string;
  vpa: string;
  amount?: string;
}

export function parseUpiQrUri(rawText: string): ParsedUpiQr | null {
  const text = rawText.trim();
  if (!text) return null;

  // Handle standard NPCI UPI URI: upi://pay?pa=merchant@bank&pn=Merchant%20Name&am=450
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

  // Handle plain VPA inside QR payload
  if (/^[a-z0-9._-]{2,40}@[a-z0-9.-]{3,20}$/i.test(text)) {
    const vpa = text.toLowerCase();
    const name = vpa.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
    return { name, vpa };
  }

  return null;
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
  const rawId = useId().replace(/:/g, '');
  const readerElementId = `rupyo-qr-${rawId}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const stopCamera = async () => {
    const inst = scannerRef.current;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // Ignore teardown errors
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
    setFlashOn(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleDecodedRaw = async (decodedText: string) => {
    const parsed = parseUpiQrUri(decodedText);
    if (!parsed) {
      setCameraError('QR code scanned, but it does not contain a valid UPI payment address (upi://pay?pa=...).');
      onErrorToast('Invalid UPI QR code');
      return;
    }
    await stopCamera();
    onDecoded(parsed);
  };

  const startLiveCamera = async () => {
    if (!cameraPermissionGranted) {
      setCameraError('Camera access permission is turned off in DPDP Privacy Settings.');
      return;
    }
    setCameraError('');
    setStartingCamera(true);
    try {
      await stopCamera();
      const scanner = new Html5Qrcode(readerElementId);
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 200, height: 200 } },
        (decodedText) => {
          void handleDecodedRaw(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Allow camera permission or upload a QR image from Gallery.`
          : 'Unable to start camera. Upload a QR image from Gallery or enter a UPI ID below.'
      );
      await stopCamera();
    } finally {
      setStartingCamera(false);
    }
  };

  const handleToggleFlash = async () => {
    const inst = scannerRef.current;
    if (!inst || !cameraActive) {
      onErrorToast('Start the live camera before toggling the flashlight.');
      return;
    }
    try {
      const next = !flashOn;
      await inst.applyVideoConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setFlashOn(next);
    } catch {
      onErrorToast('Hardware flashlight control is not supported on this device camera.');
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError('');

    try {
      await stopCamera();
      const fileScanner = new Html5Qrcode(readerElementId);
      const decodedText = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      await handleDecodedRaw(decodedText);
    } catch {
      setCameraError('Could not detect a valid UPI QR code in the uploaded image.');
      onErrorToast('No valid QR code found in selected image');
    }
  };

  return (
    <div className="relative rounded-3xl overflow-hidden border border-[#2C2C32] p-5 flex flex-col items-center justify-between min-h-[280px] text-[#F5F5F7] bg-[#0F1012]">
      <div className="w-full flex items-center justify-between gap-2 z-10">
        <span className="text-xs text-[#A1A1AA]">
          {cameraActive ? 'Live Camera QR Scanner Active' : 'UPI & BharatQR Scanner'}
        </span>
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-label="Toggle flashlight"
            onClick={handleToggleFlash}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center border ${
              flashOn
                ? 'bg-[#FFB800]/20 border-[#FFB800] text-[#FFB800]'
                : 'bg-[#18181C] border-[#2C2C2C] text-[#A1A1AA]'
            }`}
          >
            <Flashlight className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label="Upload QR from gallery"
            onClick={() => fileInputRef.current?.click()}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#18181C] border border-[#2C2C2C] text-[#A1A1AA] hover:text-[#F5F5F7] flex items-center justify-center"
          >
            <ImageIcon className="w-4 h-4" />
          </button>

          {cameraActive && (
            <button
              type="button"
              aria-label="Close camera scanner"
              onClick={() => void stopCamera()}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#FF3B30]/20 border border-[#FF3B30]/40 text-[#FF3B30] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleGalleryUpload}
        className="hidden"
      />

      {/* Html5Qrcode mount container */}
      <div
        id={readerElementId}
        className={`w-full rounded-2xl overflow-hidden my-3 ${cameraActive ? 'min-h-[210px]' : 'hidden'}`}
      />

      {!cameraActive && (
        <div className="flex flex-col items-center justify-center my-4 space-y-3 text-center">
          <div className="w-28 h-28 rounded-2xl border-2 border-dashed border-[#7BFF00]/65 bg-[#00E54F]/5 flex items-center justify-center">
            <QrCode className="w-12 h-12 text-[#7BFF00]" />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={startingCamera}
              onClick={startLiveCamera}
              className="min-h-[44px] px-4 rounded-xl neo-button-volt text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Camera className="w-4 h-4" />
              <span>{startingCamera ? 'Starting Camera...' : 'Open Camera Scanner'}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 rounded-xl bg-[#18181C] border border-[#2C2C2C] text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5"
            >
              <ImageIcon className="w-4 h-4 text-[#7BFF00]" />
              <span>Upload QR Image</span>
            </button>
          </div>
        </div>
      )}

      {cameraError ? (
        <p className="text-xs text-[#FF3B30] text-center leading-relaxed z-10">{cameraError}</p>
      ) : (
        <p className="text-xs text-[#A1A1AA] text-center z-10">
          Scan any standard <span className="font-mono-tabular">upi://pay</span> QR via camera or gallery image
        </p>
      )}
    </div>
  );
};
