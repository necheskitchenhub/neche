
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Order } from '../types/admin';
import type { DateRange } from '../admin/components/DateRangePicker';

// ==========================================
// NECHE'S KITCHEN SALES BOOK PDF
// ==========================================

const GREEN: [number, number, number] = [18, 99, 68];
const LIGHT_GREEN: [number, number, number] = [234, 244, 239];
const TEXT: [number, number, number] = [38, 51, 44];
const MUTED: [number, number, number] = [105, 117, 109];
const BORDER: [number, number, number] = [218, 227, 221];
const WHITE: [number, number, number] = [255, 255, 255];
const ALTERNATE: [number, number, number] = [246, 249, 247];

// ==========================================
// FORMATTING HELPERS
// ==========================================

const money = (amount: number): string =>
  `NGN ${Number(amount || 0).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getOrderType = (order: Order): string => {
  if (String(order.channel || '').toUpperCase() === 'POS') {
    return 'POS';
  }

  return String(order.fulfilment || '').toLowerCase() === 'delivery'
    ? 'DELIVERY'
    : 'PICKUP';
};

const getPaymentMethod = (order: Order): string => {
  if (order.payment_method) {
    return String(order.payment_method)
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  return order.payment_status === 'paid'
    ? 'Not recorded'
    : 'Unpaid';
};

const getStaffInCharge = (order: Order): string => {
  // Map this to the actual cashier/chef/staff field
  // in the existing database if available.
  return order.rider_name || 'Not recorded';
};

const formatPeriod = (range: DateRange | null): string => {
  if (!range) return 'All dates';

  if (range.from === range.to) {
    return new Date(`${range.from}T00:00:00`).toLocaleDateString(
      'en-NG',
      {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }
    );
  }

  return `${range.from} to ${range.to}`;
};

// ==========================================
// MAIN PDF GENERATOR
// ==========================================

export function generateSalesBookPdf(
  orders: Order[],
  outlet: string,
  range: DateRange | null
): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const footerY = pageHeight - 9;
  const tableTop = 63;

  const now = new Date();

  const generatedDate = now.toLocaleDateString('en-NG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const generatedTime = now.toLocaleTimeString('en-NG', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const period = formatPeriod(range);

  // ==========================================
  // SALES CALCULATIONS
  // ==========================================

  const paidOrders = orders.filter(
    (order) => order.payment_status === 'paid'
  );

  const unpaidOrders = orders.filter(
    (order) => order.payment_status !== 'paid'
  );

  const totalPaid = paidOrders.reduce(
    (sum, order) => sum + Number(order.total || 0),
    0
  );

  const deliveryCount = orders.filter(
    (order) =>
      String(order.fulfilment || '').toLowerCase() === 'delivery' &&
      String(order.channel || '').toUpperCase() !== 'POS'
  ).length;

  const pickupCount = orders.filter(
    (order) =>
      String(order.fulfilment || '').toLowerCase() === 'pickup' &&
      String(order.channel || '').toUpperCase() !== 'POS'
  ).length;

  const posCount = orders.filter(
    (order) =>
      String(order.channel || '').toUpperCase() === 'POS'
  ).length;

  // ==========================================
  // TABLE DATA
  // ==========================================

  const rows = orders.map((order) => [
    order.customer || 'Not recorded',
    order.phone || '—',
    order.tracking_code || String(order.id),
    getPaymentMethod(order),

    order.payment_status === 'paid'
      ? money(Number(order.total || 0))
      : '—',

    getOrderType(order),

    Number(order.delivery_fee || 0) > 0
      ? money(Number(order.delivery_fee))
      : '—',

    getStaffInCharge(order),
  ]);

  if (rows.length === 0) {
    rows.push([
      'No sales records found',
      '—',
      '—',
      '—',
      '—',
      '—',
      '—',
      '—',
    ]);
  }

  // ==========================================
  // HEADER
  // ==========================================

  const drawHeader = () => {
    // Top green accent
    (doc as any).setFillColor(...GREEN);
    doc.rect(0, 0, pageWidth, 3, 'F');

    // Business name
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(23);
    (doc as any).setTextColor(...GREEN);

    doc.text("NECHE'S KITCHEN", margin, 17);

    // Subtitle
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    (doc as any).setTextColor(...MUTED);

    doc.text('DAILY SALES REGISTER', margin, 23);

    // Report label
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    (doc as any).setTextColor(...GREEN);

    doc.text('SALES REPORT', pageWidth - margin, 16, {
      align: 'right',
    });

    // Header divider
    (doc as any).setDrawColor(...GREEN);
    doc.setLineWidth(0.7);

    doc.line(
      margin,
      28,
      pageWidth - margin,
      28
    );

    // Report information
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    (doc as any).setTextColor(...MUTED);

    doc.text(`Outlet: ${outlet}`, margin, 35);

    doc.text(`Period: ${period}`, pageWidth / 2, 35, {
      align: 'center',
    });

    doc.text(
      `Generated: ${generatedDate}, ${generatedTime}`,
      pageWidth - margin,
      35,
      { align: 'right' }
    );

    // Information divider
    (doc as any).setDrawColor(...BORDER);
    doc.setLineWidth(0.3);

    doc.line(
      margin,
      39,
      pageWidth - margin,
      39
    );

    // ==========================================
    // SUMMARY CARDS
    // ==========================================

    const gap = 4;
    const cardWidth = (contentWidth - gap * 3) / 4;
    const cardHeight = 17;
    const cardY = 43;

    const cards = [
      {
        label: 'TOTAL PAID SALES',
        value: money(totalPaid),
      },
      {
        label: 'PAID ORDERS',
        value: `${paidOrders.length} / ${orders.length}`,
      },
      {
        label: 'TOTAL ORDERS',
        value: String(orders.length),
      },
      {
        label: 'UNPAID ORDERS',
        value: String(unpaidOrders.length),
      },
    ];

    cards.forEach((card, index) => {
      const x = margin + index * (cardWidth + gap);

      (doc as any).setFillColor(...LIGHT_GREEN);

      doc.roundedRect(
        x,
        cardY,
        cardWidth,
        cardHeight,
        1.5,
        1.5,
        'F'
      );

      (doc as any).setFillColor(...GREEN);

      doc.roundedRect(
        x,
        cardY,
        2,
        cardHeight,
        1,
        1,
        'F'
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      (doc as any).setTextColor(...MUTED);

      doc.text(card.label, x + 6, cardY + 6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      (doc as any).setTextColor(...GREEN);

      doc.text(card.value, x + 6, cardY + 13);
    });
  };

  // ==========================================
  // FOOTER
  // ==========================================

  const drawFooter = (
    page: number,
    totalPages: number
  ) => {
    (doc as any).setDrawColor(...BORDER);
    doc.setLineWidth(0.3);

    doc.line(
      margin,
      footerY - 5,
      pageWidth - margin,
      footerY - 5
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    (doc as any).setTextColor(...MUTED);

    doc.text(
      "Neche's Kitchen | Sales Report",
      margin,
      footerY
    );

    doc.text(
      `Page ${page} of ${totalPages}`,
      pageWidth / 2,
      footerY,
      { align: 'center' }
    );

    doc.text(
      `${outlet} | ${period}`,
      pageWidth - margin,
      footerY,
      { align: 'right' }
    );
  };

  // ==========================================
  // SALES TABLE WITH AUTOMATIC PAGINATION
  // ==========================================

  autoTable(doc, {
    startY: tableTop,

    head: [[
      'CUSTOMER NAME',
      'CONTACT',
      'ORDER NUMBER',
      'PAYMENT METHOD',
      'AMOUNT PAID',
      'TYPE',
      'DELIVERY FEE',
      'STAFF IN CHARGE',
    ]],

    body: rows,

    theme: 'grid',

    // Automatically move overflowing rows
    // to the next page.
    pageBreak: 'auto',

    // Keep individual rows together where possible.
    rowPageBreak: 'avoid',

    // Repeat table headings on every page.
    showHead: 'everyPage',

    margin: {
      top: tableTop,
      bottom: 19,
      left: margin,
      right: margin,
    },

    tableWidth: contentWidth,

    styles: {
      font: 'helvetica',
      fontSize: 8,
      textColor: TEXT,
      cellPadding: 3.5,
      lineColor: BORDER,
      lineWidth: 0.2,
      overflow: 'linebreak',
      valign: 'middle',
      minCellHeight: 9,
    },

    headStyles: {
      fillColor: GREEN,
      textColor: WHITE,
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
      valign: 'middle',
      cellPadding: 4,
      lineWidth: 0,
    },

    alternateRowStyles: {
      fillColor: ALTERNATE,
    },

    columnStyles: {
      0: { cellWidth: 35, halign: 'left' },
      1: { cellWidth: 31, halign: 'center' },
      2: { cellWidth: 34, halign: 'center' },
      3: { cellWidth: 36, halign: 'center' },
      4: { cellWidth: 31, halign: 'right' },
      5: { cellWidth: 27, halign: 'center' },
      6: { cellWidth: 31, halign: 'right' },
      7: { cellWidth: 48, halign: 'center' },
    },

    // Draw the report header on every page.
    // Table starts at 63mm, below the header.
    didDrawPage: () => {
      drawHeader();
    },
  });

  // ==========================================
  // FINANCIAL SUMMARY
  // ==========================================

  const lastTableY =
    (doc as any).lastAutoTable?.finalY ?? tableTop + 10;

  const summaryHeight = 42;

  let summaryY = lastTableY + 8;

  // If insufficient room remains on the final
  // table page, put the summary on a new page.
  if (summaryY + summaryHeight > pageHeight - 17) {
    doc.addPage();
    drawHeader();
    summaryY = tableTop;
  }

  // Summary top divider
  (doc as any).setDrawColor(...GREEN);
  doc.setLineWidth(0.8);

  doc.line(
    margin,
    summaryY,
    pageWidth - margin,
    summaryY
  );

  summaryY += 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  (doc as any).setTextColor(...GREEN);

  doc.text('FINANCIAL SUMMARY', margin, summaryY);

  summaryY += 8;

  const summaryItems = [
    {
      label: 'Total Paid Sales',
      value: money(totalPaid),
    },
    {
      label: 'Total Orders',
      value: String(orders.length),
    },
    {
      label: 'Paid Orders',
      value: String(paidOrders.length),
    },
    {
      label: 'Unpaid Orders',
      value: String(unpaidOrders.length),
    },
    {
      label: 'Delivery Orders',
      value: String(deliveryCount),
    },
    {
      label: 'Pickup Orders',
      value: String(pickupCount),
    },
    {
      label: 'POS Transactions',
      value: String(posCount),
    },
  ];

  const summaryColumns = 4;
  const summaryGap = 4;

  const summaryCardWidth =
    (contentWidth - summaryGap * 3) / summaryColumns;

  summaryItems.forEach((item, index) => {
    const column = index % summaryColumns;
    const row = Math.floor(index / summaryColumns);

    const x =
      margin + column * (summaryCardWidth + summaryGap);

    const y = summaryY + row * 14;

    (doc as any).setFillColor(...LIGHT_GREEN);

    doc.roundedRect(
      x,
      y,
      summaryCardWidth,
      12,
      1,
      1,
      'F'
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    (doc as any).setTextColor(...MUTED);

    doc.text(item.label, x + 4, y + 4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    (doc as any).setTextColor(...GREEN);

    doc.text(item.value, x + 4, y + 9);
  });

  // Bottom green divider
  const summaryRows = Math.ceil(
    summaryItems.length / summaryColumns
  );

  const bottomY =
    summaryY + summaryRows * 14 + 3;

  (doc as any).setDrawColor(...GREEN);
  doc.setLineWidth(0.8);

  doc.line(
    margin,
    bottomY,
    pageWidth - margin,
    bottomY
  );

  // ==========================================
  // FINAL PAGE FOOTERS AND PAGE NUMBERS
  // ==========================================

  const totalPages = doc.getNumberOfPages();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    drawFooter(page, totalPages);
  }

  return doc;
}

// ==========================================
// NECHE'S KITCHEN SALES SUMMARY PDF
// ==========================================

interface DailySalesRow {
  date: string;
  orderCount: number;
  totalTransfer: number;
  totalCash: number;
  totalCard: number;
  totalRevenue: number;
  totalDeliveryFee: number;
  creditSales: number;
}

function categorizePayment(order: Order): 'transfer' | 'cash' | 'card' | 'unknown' {
  const method = (order.payment_method || '').toLowerCase().trim();
  const status = (order.payment_status || '').toLowerCase().trim();

  if (status !== 'paid') return 'unknown';

  if (method.includes('cash')) return 'cash';
  if (method.includes('card') || method.includes('paystack')) return 'card';
  if (method.includes('transfer') || method.includes('bank')) return 'transfer';
  if (method === 'manual') return 'cash';

  // Unknown paid method — do NOT assume transfer
  return 'unknown';
}

function isCreditSale(order: Order): boolean {
  const status = (order.payment_status || '').toLowerCase().trim();
  return status !== 'paid';
}

function groupSalesByDay(orders: Order[]): DailySalesRow[] {
  const byDay = new Map<string, DailySalesRow>();

  for (const o of orders) {
    const day = o.date || '';
    if (!day) continue;

    let row = byDay.get(day);
    if (!row) {
      row = {
        date: day,
        orderCount: 0,
        totalTransfer: 0,
        totalCash: 0,
        totalCard: 0,
        totalRevenue: 0,
        totalDeliveryFee: 0,
        creditSales: 0,
      };
      byDay.set(day, row);
    }

    row.orderCount += 1;
    row.totalDeliveryFee += Number(o.delivery_fee) || 0;

    const category = categorizePayment(o);
    const total = Number(o.total) || 0;

    if (category === 'transfer') row.totalTransfer += total;
    if (category === 'cash') row.totalCash += total;
    if (category === 'card') row.totalCard += total;

    if (isCreditSale(o)) {
      row.creditSales += total;
    } else {
      row.totalRevenue += total;
    }
  }

  return Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function generateSalesSummaryPdf(
  orders: Order[],
  outlet: string,
  range: DateRange | null
): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();

  const M = 12;
  const CW = W - M * 2;

  const GREEN: [number, number, number] = [18, 99, 68];
  const LIGHT: [number, number, number] = [234, 244, 239];
  const DARK: [number, number, number] = [38, 51, 44];
  const MUTED: [number, number, number] = [105, 117, 109];
  const BORDER: [number, number, number] = [218, 227, 221];
  const WHITE: [number, number, number] = [255, 255, 255];
  const ALT: [number, number, number] = [246, 249, 247];

  const money = (n: number) =>
    `NGN ${Number(n || 0).toLocaleString('en-NG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const dailyRows = groupSalesByDay(orders);

  const totalRevenue = dailyRows.reduce((s, r) => s + r.totalRevenue, 0);
  const totalOrders = dailyRows.reduce((s, r) => s + r.orderCount, 0);
  const totalTransfer = dailyRows.reduce((s, r) => s + r.totalTransfer, 0);
  const totalCash = dailyRows.reduce((s, r) => s + r.totalCash, 0);
  const totalCard = dailyRows.reduce((s, r) => s + r.totalCard, 0);
  const totalDeliveryFee = dailyRows.reduce((s, r) => s + r.totalDeliveryFee, 0);
  const totalCredit = dailyRows.reduce((s, r) => s + r.creditSales, 0);

  const periodLabel = !range
    ? 'All dates'
    : range.from === range.to
      ? new Date(`${range.from}T00:00:00`).toLocaleDateString('en-NG', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : `${range.from} to ${range.to}`;

  const now = new Date();

  const generated = now.toLocaleString('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // ==========================================
  // HEADER
  // ==========================================

  const drawHeader = (firstPage: boolean) => {
    doc.setFillColor(...GREEN);
    doc.rect(0, 0, W, 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(firstPage ? 23 : 16);
    doc.setTextColor(...GREEN);

    doc.text("NECHE'S KITCHEN", M, firstPage ? 16 : 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(firstPage ? 9 : 7.5);
    doc.setTextColor(...MUTED);

    doc.text('DAILY SALES SUMMARY', M, firstPage ? 22 : 17);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...GREEN);

    doc.text('FINANCIAL REPORT', W - M, firstPage ? 15 : 12, {
      align: 'right',
    });

    const dividerY = firstPage ? 28 : 22;

    doc.setDrawColor(...GREEN);
    doc.setLineWidth(0.7);
    doc.line(M, dividerY, W - M, dividerY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);

    const metaY = firstPage ? 35 : 28;

    doc.text(`Outlet: ${outlet}`, M, metaY);

    doc.text(`Period: ${periodLabel}`, W / 2, metaY, {
      align: 'center',
    });

    doc.text(`Generated: ${generated}`, W - M, metaY, {
      align: 'right',
    });

    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.line(M, metaY + 4, W - M, metaY + 4);

    return firstPage ? 43 : 35;
  };

  // ==========================================
  // SIX SUMMARY CARDS — TWO ROWS
  // ==========================================

  const drawSummaryCards = (startY: number) => {
    const gap = 4;
    const columns = 3;
    const cardWidth = (CW - gap * (columns - 1)) / columns;
    const cardHeight = 17;
    const rowGap = 3;

    const cards = [
      { label: 'TOTAL REVENUE', value: money(totalRevenue) },
      { label: 'TOTAL ORDERS', value: String(totalOrders) },
      { label: 'CASH RECEIVED', value: money(totalCash) },
      { label: 'TRANSFER RECEIVED', value: money(totalTransfer) },
      { label: 'CARD PAYMENTS', value: money(totalCard) },
      { label: 'CREDIT SALES', value: money(totalCredit) },
    ];

    cards.forEach((card, index) => {
      const col = index % columns;
      const row = Math.floor(index / columns);

      const x = M + col * (cardWidth + gap);
      const y = startY + row * (cardHeight + rowGap);

      doc.setFillColor(...LIGHT);
      doc.roundedRect(x, y, cardWidth, cardHeight, 1.5, 1.5, 'F');

      doc.setFillColor(...GREEN);
      doc.roundedRect(x, y, 2, cardHeight, 1, 1, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...MUTED);
      doc.text(card.label, x + 6, y + 6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...GREEN);

      const value = card.value;
      const maxWidth = cardWidth - 10;

      // Reduce font size for large currency values.
      let fontSize = 12;
      while (fontSize > 8 && doc.getTextWidth(value) > maxWidth) {
        fontSize -= 0.5;
        doc.setFontSize(fontSize);
      }

      doc.text(value, x + 6, y + 13);
    });
  };

  // ==========================================
  // TABLE
  // ==========================================

  const firstHeaderY = drawHeader(true);
  drawSummaryCards(firstHeaderY + 7);

  const tableStartY = firstHeaderY + 7 + 37;

  const body = dailyRows.map((r) => [
    r.date,
    String(r.orderCount),
    money(r.totalTransfer),
    money(r.totalCash),
    money(r.totalCard),
    money(r.totalRevenue),
    money(r.totalDeliveryFee),
    money(r.creditSales),
  ]);

  if (body.length === 0) {
    body.push([
      'No sales records',
      '0',
      '—',
      '—',
      '—',
      '—',
      '—',
      '—',
    ]);
  }

  // Add the totals as a real table footer.
  // This keeps the totals attached to the table.
  const totalsRow = [[
    'TOTAL',
    String(totalOrders),
    money(totalTransfer),
    money(totalCash),
    money(totalCard),
    money(totalRevenue),
    money(totalDeliveryFee),
    money(totalCredit),
  ]];

  autoTable(doc, {
    startY: tableStartY,

    head: [[
      'DATE',
      'NO. OF ORDERS',
      'TRANSFER',
      'CASH RECEIVED',
      'CARD PAYMENTS',
      'TOTAL REVENUE',
      'DELIVERY FEES',
      'CREDIT SALES',
    ]],

    body,
    foot: totalsRow,

    theme: 'grid',

    showHead: 'everyPage',
    showFoot: 'lastPage',

    pageBreak: 'auto',
    rowPageBreak: 'avoid',

    tableWidth: 'auto',

    margin: {
      left: M,
      right: M,
      top: 35,
      bottom: 20,
    },

    styles: {
      font: 'helvetica',
      fontSize: 8,
      textColor: DARK,
      cellPadding: 4,
      lineColor: BORDER,
      lineWidth: 0.25,
      overflow: 'linebreak',
      valign: 'middle',
      minCellHeight: 10,
    },

    headStyles: {
      fillColor: GREEN,
      textColor: WHITE,
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
      valign: 'middle',
      cellPadding: 4,
      lineWidth: 0,
    },

    bodyStyles: {
      fillColor: WHITE,
    },

    alternateRowStyles: {
      fillColor: ALT,
    },

    footStyles: {
      fillColor: LIGHT,
      textColor: GREEN,
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: 4,
      lineColor: GREEN,
      lineWidth: 0.6,
      minCellHeight: 12,
    },

    columnStyles: {
      0: { cellWidth: 32, halign: 'left' },
      1: { cellWidth: 27, halign: 'center' },
      2: { cellWidth: 34, halign: 'right' },
      3: { cellWidth: 34, halign: 'right' },
      4: { cellWidth: 34, halign: 'right' },
      5: { cellWidth: 37, halign: 'right' },
      6: { cellWidth: 34, halign: 'right' },
      7: { cellWidth: 35, halign: 'right' },
    },

    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawHeader(false);
      }
    },
  });

  // ==========================================
  // FOOTERS AND FINAL PAGE NUMBERS
  // ==========================================

  const totalPages = doc.getNumberOfPages();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);

    const footerY = H - 9;

    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.line(M, footerY - 5, W - M, footerY - 5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);

    doc.text("Neche's Kitchen | Sales Summary", M, footerY);

    doc.text(`Page ${page} of ${totalPages}`, W / 2, footerY, {
      align: 'center',
    });

    doc.text(`${outlet} | ${periodLabel}`, W - M, footerY, {
      align: 'right',
    });
  }

  return doc;
}


