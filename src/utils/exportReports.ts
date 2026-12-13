import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(headers: string[], rows: Array<Array<string | number>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  // Include UTF-8 BOM so Excel opens Bengali Unicode customer names properly!
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export async function downloadOrShareCsv(filename: string, csvContent: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const saved = await Filesystem.writeFile({
      path: filename,
      data: csvContent,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: filename,
      url: saved.uri,
      dialogTitle: 'Export CSV Report',
    });
    return;
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface PdfReportOptions {
  title: string;
  subtitle: string;
  summaryRows: Array<[string, string]>;
  tableHeaders: string[];
  tableRows: Array<Array<string | number>>;
  filename: string;
}

export function createPdfReportDocument(options: PdfReportOptions): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });

  // Header band
  doc.setFillColor(20, 83, 45); // #14532D Dark Green
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 72, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('Milk Khata — ' + options.title, 40, 34);
  doc.setFontSize(10);
  doc.text(options.subtitle + ' | Poran Studio', 40, 54);

  // Summary block
  let y = 96;
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  for (const [label, value] of options.summaryRows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, 40, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value, 200, y);
    y += 18;
  }

  autoTable(doc, {
    startY: y + 10,
    head: [options.tableHeaders],
    body: options.tableRows,
    headStyles: { fillColor: [20, 83, 45], textColor: [255, 255, 255], fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 40, right: 40 },
  });

  return doc;
}

export async function exportPdfReport(options: PdfReportOptions): Promise<void> {
  const doc = createPdfReportDocument(options);
  if (Capacitor.isNativePlatform()) {
    const base64 = doc.output('datauristring').split(',')[1];
    const saved = await Filesystem.writeFile({
      path: options.filename,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({
      title: options.title,
      url: saved.uri,
      dialogTitle: 'Export PDF Report',
    });
    return;
  }
  doc.save(options.filename);
}
