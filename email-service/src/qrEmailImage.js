export function createQrEmailImage(dataUri) {
  if (!dataUri) return null;
  if (typeof dataUri !== 'string') {
    throw new Error('Receipt QR code must be a PNG data URI');
  }

  const prefix = 'data:image/png;base64,';
  if (!dataUri.startsWith(prefix)) {
    throw new Error('Receipt QR code must be a PNG data URI');
  }

  const base64 = dataUri.slice(prefix.length);
  const content = Buffer.from(base64, 'base64');
  if (!base64 || content.toString('base64') !== base64) {
    throw new Error('Receipt QR code contains invalid base64 data');
  }

  // Return a data URI so it can be embedded directly in <img src=...> for Resend
  return { src: dataUri };
}