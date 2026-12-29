import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export type ReceiptPdfData = {
  orderId: string;
  trackingCode: string;
  customerName: string;
  phone: string;
  email?: string;
  outlet: string;
  fulfilment: string;
  address?: string;
  paymentReference?: string;
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  createdAt: string;
  qrCode?: string;
};

const BRAND_GREEN: [number, number, number] = [23, 76, 53];
const GOLD: [number, number, number] = [197, 161, 90];
const CREAM: [number, number, number] = [250, 248, 243];
const SOFT_GREEN: [number, number, number] = [240, 247, 243];
const TEXT: [number, number, number] = [37, 42, 38];
const MUTED: [number, number, number] = [119, 126, 120];
const BORDER: [number, number, number] = [233, 230, 222];
const WHITE: [number, number, number] = [255, 255, 255];

const pdfMoney = (amount: number): string =>
  `NGN ${Number(amount || 0).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

async function loadImageDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateReceiptPdf(receipt: ReceiptPdfData): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 14;

  // Top brand accent strip
  doc.setFillColor(...BRAND_GREEN);
  doc.rect(0, 0, pageWidth, 4, 'F');

  // Header panel
  doc.setFillColor(...CREAM);
  doc.roundedRect(margin, y, contentWidth, 34, 3, 3, 'F');
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentWidth, 34, 3, 3, 'S');

  const logoData = await loadImageDataUrl('/logo.png');
  if (logoData) {
    try {
      doc.addImage(logoData, 'PNG', margin + 6, y + 6, 18, 18);
    } catch { /* ignore unsupported logo encoding */ }
  }
  const textX = logoData ? margin + 28 : margin + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...BRAND_GREEN);
  doc.text("NECHE'S KITCHEN", textX, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text('Deliciously Made, Beautifully Served', textX, y + 19);
  doc.text(`${receipt.outlet} · University of Ibadan`, textX, y + 25);

  // PAID badge
  doc.setFillColor(...BRAND_GREEN);
  doc.roundedRect(pageWidth - margin - 26, y + 9, 20, 8, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...WHITE);
  doc.text('PAID', pageWidth - margin - 16, y + 14.3, { align: 'center' });

  y += 40;

  // Payment success banner
  doc.setFillColor(...SOFT_GREEN);
  doc.roundedRect(margin, y, contentWidth, 18, 3, 3, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(margin, y, 2.5, 18, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...BRAND_GREEN);
  doc.text('PAYMENT SUCCESSFUL', margin + 7, y + 7.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text('Your payment has been received and your order is confirmed.', margin + 7, y + 13);

  y += 24;

  // Tracking code highlight
  doc.setFillColor(...CREAM);
  doc.roundedRect(margin, y, contentWidth, 14, 2, 2, 'F');
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, y, contentWidth, 14, 2, 2, 'S');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text('TRACKING CODE', margin + 5, y + 5.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...BRAND_GREEN);
  doc.text(receipt.trackingCode || receipt.orderId, margin + 5, y + 10.8);

  if (receipt.paymentReference) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text('PAYMENT REF', pageWidth - margin - 5, y + 5.2, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT);
    doc.text(receipt.paymentReference, pageWidth - margin - 5, y + 10.6, { align: 'right' });
  }

  y += 20;

  // Order metadata grid
  const orderDate = new Date(receipt.createdAt);
  const formattedDate = Number.isNaN(orderDate.getTime())
    ? receipt.createdAt
    : orderDate.toLocaleString('en-NG');

  const metaRows: [string, string][] = [
    ['Order reference', receipt.orderId],
    ['Date & time', formattedDate],
    ['Customer', receipt.customerName || '—'],
    ['Phone', receipt.phone || '—'],
    ...(receipt.email ? [['Email', receipt.email] as [string, string]] : []),
    ['Outlet', receipt.outlet || '—'],
    ['Fulfilment', receipt.fulfilment || '—'],
    ...(receipt.fulfilment === 'Delivery' && receipt.address
      ? [['Delivery address', receipt.address] as [string, string]]
      : []),
  ];

  autoTable(doc, {
    startY: y,
    body: metaRows.map(([label, value]) => [label.toUpperCase(), value]),
    theme: 'plain',
    margin: { left: margin, right: margin },
    tableWidth: contentWidth,
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: { top: 2.3, bottom: 2.3, left: 2, right: 2 },
      textColor: TEXT,
      lineColor: BORDER,
      lineWidth: { bottom: 0.15 },
    },
    columnStyles: {
      0: { cellWidth: 42, textColor: MUTED, fontStyle: 'bold', fontSize: 7.5 },
      1: { textColor: TEXT },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 20) + 8;

  // Ordered items table
  const itemRows = receipt.items.length
    ? receipt.items.map((item) => [
        item.name,
        String(item.qty),
        pdfMoney(item.price),
        pdfMoney(item.qty * item.price),
      ])
    : [['No items recorded', '—', '—', '—']];

  autoTable(doc, {
    startY: y,
    head: [['ITEM', 'QTY', 'UNIT PRICE', 'TOTAL']],
    body: itemRows,
    theme: 'grid',
    margin: { left: margin, right: margin },
    tableWidth: contentWidth,
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: TEXT,
      cellPadding: 3.5,
      lineColor: BORDER,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: BRAND_GREEN,
      textColor: WHITE,
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'left',
    },
    columnStyles: {
      0: { halign: 'left' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 36, halign: 'right' },
      3: { cellWidth: 38, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 20) + 8;

  // Payment totals box
  const summaryWidth = 86;
  const summaryX = pageWidth - margin - summaryWidth;
  const drawTotalRow = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 10.5 : 9);
    doc.setTextColor(...(bold ? BRAND_GREEN : MUTED));
    doc.text(label, summaryX + 3, y);
    doc.setTextColor(...(bold ? BRAND_GREEN : TEXT));
    doc.text(value, pageWidth - margin - 3, y, { align: 'right' });
    y += bold ? 8 : 6;
  };

  drawTotalRow('Subtotal', pdfMoney(receipt.subtotal));
  drawTotalRow('Delivery fee', pdfMoney(receipt.deliveryFee));
  if (Number(receipt.discount) > 0) {
    drawTotalRow('Discount', `-${pdfMoney(receipt.discount)}`);
  }
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.6);
  doc.line(summaryX, y - 3, pageWidth - margin, y - 3);
  y += 2;
  drawTotalRow('TOTAL PAID', pdfMoney(receipt.total), true);

  // Order confirmation QR code (if available)
  if (receipt.qrCode && receipt.qrCode.startsWith('data:image/')) {
    if (y + 44 > pageHeight - 24) {
      doc.addPage();
      y = 20;
    }
    const qrBoxY = Math.max(y + 4, y);
    doc.setFillColor(...CREAM);
    doc.roundedRect(margin, qrBoxY, contentWidth, 38, 3, 3, 'F');
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, qrBoxY, contentWidth, 38, 3, 3, 'S');
    try {
      const format = receipt.qrCode.includes('image/jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(receipt.qrCode, format, margin + 5, qrBoxY + 4, 30, 30);
    } catch { /* ignore invalid QR image data */ }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...BRAND_GREEN);
    doc.text('ORDER CONFIRMATION QR', margin + 40, qrBoxY + 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text('Present this QR code for pickup or delivery confirmation.', margin + 40, qrBoxY + 21.5);
    y = qrBoxY + 44;
  }

  // Footer
  const footerY = pageHeight - 14;
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(margin, footerY - 6, pageWidth - margin, footerY - 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...BRAND_GREEN);
  doc.text("Thank you for choosing Neche's Kitchen!", pageWidth / 2, footerY - 1.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text('Please retain this receipt for order tracking.', pageWidth / 2, footerY + 3, { align: 'center' });

  return doc;
}

export async function downloadReceiptPdf(receipt: ReceiptPdfData): Promise<void> {
  const doc = await generateReceiptPdf(receipt);
  const safeRef = String(receipt.trackingCode || receipt.orderId || 'order').replace(/[^a-zA-Z0-9_-]/g, '-');
  doc.save(`neches-kitchen-receipt-${safeRef}.pdf`);
}
