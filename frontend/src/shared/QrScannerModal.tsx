import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

type Props = {
  title: string;
  description: string;
  onClose: () => void;
  onScan: (payload: string) => Promise<void> | void;
};

function cameraError(err: unknown) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'Live camera scanning on phones requires a trusted HTTPS address. Open the secure site and allow camera access.';
  }
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access for this site in your phone browser settings, then reopen the scanner.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is already in use by another app. Close it and try again.';
  }
  return err instanceof Error ? err.message : 'Camera access is unavailable.';
}

export function QrScannerModal({ title, description, onClose, onScan }: Props) {
  const regionId = useRef(`qr-scanner-${Math.random().toString(36).slice(2)}`);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handledRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const onScanRef = useRef(onScan);
  onCloseRef.current = onClose;
  onScanRef.current = onScan;
  const [error, setError] = useState('');
  const [validating, setValidating] = useState(false);

  const stopScanner = useCallback(async () => {
    if (!scannerRef.current) return;
    try {
      await scannerRef.current.stop();
    } catch {
      /* ignore */
    }
  }, []);

  const scanPhoto = async (file: File | null) => {
    if (!file || !scannerRef.current || handledRef.current) return;
    handledRef.current = true;
    setValidating(true);
    setError('');
    try {
      await stopScanner();
      const payload = await scannerRef.current.scanFile(file, true);
      await onScanRef.current(payload);
      onCloseRef.current();
    } catch (err) {
      handledRef.current = false;
      setValidating(false);
      setError(err instanceof Error ? err.message : 'This photo did not contain a valid QR code.');
    }
  };

  useEffect(() => {
    let mounted = true;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError(cameraError(null));
      return () => { mounted = false; };
    }

    const scanner = new Html5Qrcode(regionId.current);
    scannerRef.current = scanner;
    scanner.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: { width: 240, height: 240 }, aspectRatio: 1 },
      async (payload) => {
        if (!mounted || handledRef.current) return;
        handledRef.current = true;
        setValidating(true);
        setError('');
        scanner.pause(true);
        try {
          await onScanRef.current(payload);
          await stopScanner();
          if (mounted) onCloseRef.current();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'This QR code could not be verified.');
          handledRef.current = false;
          setValidating(false);
          if (mounted) scanner.resume();
        }
      },
      () => {}
    ).catch((err) => {
      if (mounted) setError(cameraError(err));
    });

    return () => {
      mounted = false;
      handledRef.current = true;
      if (scannerRef.current) {
        void stopScanner();
        try { scannerRef.current.clear(); } catch { /* ignore */ }
      }
      // Explicitly remove the portal container from the DOM so no stale overlay remains.
      if (containerRef.current && containerRef.current.parentNode) {
        containerRef.current.parentNode.removeChild(containerRef.current);
      }
    };
  }, [stopScanner]);

  const handleBackdropClick = () => {
    handledRef.current = true;
    onClose();
  };

  return createPortal(
    <div ref={containerRef} className="qr-scanner-overlay" role="dialog" aria-modal="true" aria-labelledby="qr-scanner-title" onClick={handleBackdropClick}>
      <section className="qr-scanner-modal" onClick={(e) => e.stopPropagation()}>
        <div className="qr-scanner-head">
          <div><span><Camera size={15} /> QR CONFIRMATION</span><h2 id="qr-scanner-title">{title}</h2><p>{description}</p></div>
          <button type="button" onClick={(e) => { e.stopPropagation(); onClose(); }} aria-label="Close QR scanner"><X size={18} /></button>
        </div>
        <div id={regionId.current} className="qr-scanner-view" />
        {validating && <p className="qr-scanner-status">Validating QR code...</p>}
        {error && <p className="qr-scanner-error" role="alert">{error}</p>}
        <label className="qr-scanner-photo">
          <Camera size={14} /> Use camera photo instead
          <input type="file" accept="image/*" capture="environment" onChange={(event) => {
            const file = event.target.files?.[0] || null;
            event.currentTarget.value = '';
            void scanPhoto(file);
          }} />
        </label>
        <small className="qr-scanner-note">Keep the customer's QR code inside the camera frame.</small>
      </section>
    </div>,
    document.body
  );
}
