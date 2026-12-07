/**
 * Dependency-free PDF writer for the buyer invoice.
 * Builds a single A4 page with the PDF core fonts (Helvetica, Helvetica-Bold,
 * Courier, Courier-Bold) plus the Fayrly logo rasterized from the SVG asset,
 * so the frontend never ships a PDF library.
 */

export interface InvoicePdfData {
  invoiceNumber: string;
  statusLabel: string;
  paidAtLabel: string;
  buyerName: string;
  buyerEmail: string;
  eventTitle: string;
  eventWhen: string;
  eventVenue: string;
  eventAddress: string;
  ticketName: string;
  quantity: number;
  unitPrice: string;
  subtotal: string;
  total: string;
  methodLabel: string;
  methodDetail: string;
  note: string;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const RIGHT = PAGE_WIDTH - MARGIN;
const CONTENT_WIDTH = RIGHT - MARGIN;
const LOGO_URL = '/brandlogo-black.svg';
const LOGO_WIDTH = 104;

const encoder = new TextEncoder();

type FontName = 'F1' | 'F2' | 'F3' | 'F4';

interface PdfImage {
  width: number;
  height: number;
  rgb: Uint8Array;
}

const HELVETICA_UNITS: Record<string, number> = {
  ' ': 278,
  '!': 278,
  '"': 355,
  '#': 556,
  $: 556,
  '%': 889,
  '&': 667,
  "'": 191,
  '(': 333,
  ')': 333,
  '*': 389,
  '+': 584,
  ',': 278,
  '-': 333,
  '.': 278,
  '/': 278,
  ':': 278,
  ';': 278,
  '<': 584,
  '=': 584,
  '>': 584,
  '?': 556,
  '@': 1015,
  A: 667,
  B: 667,
  C: 722,
  D: 722,
  E: 667,
  F: 611,
  G: 778,
  H: 722,
  I: 278,
  J: 500,
  K: 667,
  L: 556,
  M: 833,
  N: 722,
  O: 778,
  P: 667,
  Q: 778,
  R: 722,
  S: 667,
  T: 611,
  U: 722,
  V: 667,
  W: 944,
  X: 667,
  Y: 667,
  Z: 611,
  a: 556,
  b: 556,
  c: 500,
  d: 556,
  e: 556,
  f: 278,
  g: 556,
  h: 556,
  i: 222,
  j: 222,
  k: 500,
  l: 222,
  m: 833,
  n: 556,
  o: 556,
  p: 556,
  q: 556,
  r: 333,
  s: 500,
  t: 278,
  u: 556,
  v: 500,
  w: 722,
  x: 500,
  y: 500,
  z: 500,
};

function toAscii(value: string): string {
  return value
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014\u00b7\u2022]/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '');
}

function pdfString(value: string): string {
  return toAscii(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function textWidth(value: string, size: number, font: FontName): number {
  const text = toAscii(value);
  const fixed = font === 'F3' || font === 'F4';
  let units = 0;
  for (const char of text) {
    if (fixed) {
      units += 600;
      continue;
    }
    const width = HELVETICA_UNITS[char];
    if (width) {
      units += width;
      continue;
    }
    if (char >= '0' && char <= '9') {
      units += 556;
    } else if (char >= 'A' && char <= 'Z') {
      units += 667;
    } else {
      units += 556;
    }
  }
  return (units / 1000) * size;
}

function wrapText(value: string, size: number, font: FontName, maxWidth: number): string[] {
  const words = toAscii(value).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && textWidth(candidate, size, font) > maxWidth) {
      lines.push(current);
      current = word;
      continue;
    }
    current = candidate;
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

async function loadLogo(): Promise<PdfImage | null> {
  try {
    const response = await fetch(LOGO_URL);
    if (!response.ok) {
      return null;
    }
    const svg = await response.text();
    const objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const image = new Image();
      image.decoding = 'sync';
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('logo could not be decoded'));
        image.src = objectUrl;
      });
      const width = Math.round(IMAGE_RENDER_WIDTH);
      const height = Math.max(1, Math.round((image.height / image.width) * width));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) {
        return null;
      }
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);

      let left = width;
      let right = -1;
      let top = height;
      let bottom = -1;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = (y * width + x) * 4;
          const isInk = data[index] < 245 || data[index + 1] < 245 || data[index + 2] < 245;
          if (!isInk) {
            continue;
          }
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
        }
      }
      if (right < 0 || bottom < 0) {
        return { width: width, height, rgb: new Uint8Array(width * height * 3) };
      }

      const cropWidth = right - left + 1;
      const cropHeight = bottom - top + 1;
      const rgb = new Uint8Array(cropWidth * cropHeight * 3);
      for (let y = 0; y < cropHeight; y += 1) {
        for (let x = 0; x < cropWidth; x += 1) {
          const source = ((y + top) * width + (x + left)) * 4;
          const target = (y * cropWidth + x) * 3;
          rgb[target] = data[source];
          rgb[target + 1] = data[source + 1];
          rgb[target + 2] = data[source + 2];
        }
      }
      return { width: cropWidth, height: cropHeight, rgb };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

const IMAGE_RENDER_WIDTH = 480;

async function deflate(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const stream = new Blob([bytes as unknown as BlobPart])
      .stream()
      .pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

class InvoicePage {
  private readonly ops: string[] = [];

  text(x: number, y: number, size: number, font: FontName, value: string, gray = 0): void {
    const text = toAscii(value);
    if (!text) {
      return;
    }
    const color = gray > 0 ? `${gray} ${gray} ${gray} rg` : '0 0 0 rg';
    this.ops.push(
      `BT ${color} /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${(PAGE_HEIGHT - y).toFixed(2)} Tm (${pdfString(text)}) Tj ET`,
    );
  }

  textRight(
    xRight: number,
    y: number,
    size: number,
    font: FontName,
    value: string,
    gray = 0,
  ): void {
    this.text(xRight - textWidth(value, size, font), y, size, font, value, gray);
  }

  image(x: number, y: number, width: number, height: number, name: string): void {
    this.ops.push(
      `q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${(PAGE_HEIGHT - y - height).toFixed(2)} cm /${name} Do Q`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, gray = 0.8, width = 0.7): void {
    const color = `${gray} ${gray} ${gray} RG`;
    this.ops.push(
      `${color} ${width} w ${x1.toFixed(2)} ${(PAGE_HEIGHT - y1).toFixed(2)} m ${x2.toFixed(2)} ${(PAGE_HEIGHT - y2).toFixed(2)} l S`,
    );
  }

  fill(x: number, y: number, width: number, height: number, gray: number): void {
    this.ops.push(
      `${gray} ${gray} ${gray} rg ${x.toFixed(2)} ${(PAGE_HEIGHT - y - height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`,
    );
  }

  content(): string {
    return this.ops.join('\n');
  }
}

function drawInvoice(data: InvoicePdfData, logo: PdfImage | null): string {
  const page = new InvoicePage();

  const logoHeight = logo ? (LOGO_WIDTH * logo.height) / logo.width : 0;
  if (logo) {
    page.image(MARGIN, 40, LOGO_WIDTH, logoHeight, 'Im1');
  } else {
    page.text(MARGIN, 70, 18, 'F2', 'FAYRLY');
  }
  page.text(MARGIN, logo ? logoHeight + 60 : 84, 8, 'F1', 'PT Fatamorgana Abadi Indah Harapan Angkasa', 0.45);
  page.text(430, 70, 22, 'F2', 'INVOICE');
  page.textRight(RIGHT, 84, 11, 'F4', data.invoiceNumber, 0.2);
  page.line(MARGIN, 118, RIGHT, 118, 0.75);

  page.text(MARGIN, 142, 7.5, 'F2', 'NOMOR INVOICE', 0.45);
  page.text(MARGIN, 156, 12, 'F4', data.invoiceNumber);
  page.text(MARGIN, 178, 7.5, 'F2', 'STATUS', 0.45);
  page.text(MARGIN, 192, 11, 'F2', data.statusLabel);

  page.text(330, 142, 7.5, 'F2', 'TANGGAL PEMBAYARAN', 0.45);
  page.text(330, 156, 9, 'F1', data.paidAtLabel);
  page.text(330, 178, 7.5, 'F2', 'METODE PEMBAYARAN', 0.45);
  page.text(330, 192, 9, 'F1', data.methodLabel);
  if (data.methodDetail) {
    page.text(330, 204, 9, 'F3', data.methodDetail, 0.35);
  }

  page.text(MARGIN, 232, 7.5, 'F2', 'DITAGIHKAN KEPADA', 0.45);
  page.text(MARGIN, 246, 10, 'F2', data.buyerName);
  page.text(MARGIN, 259, 9, 'F1', data.buyerEmail, 0.35);

  page.text(MARGIN, 290, 7.5, 'F2', 'DETAIL ACARA', 0.45);
  page.text(MARGIN, 304, 11, 'F2', data.eventTitle);
  page.text(MARGIN, 318, 9, 'F1', data.eventWhen);
  page.text(MARGIN, 331, 9, 'F1', data.eventVenue);
  page.text(MARGIN, 344, 9, 'F1', data.eventAddress, 0.35);

  const headerY = 384;
  page.text(MARGIN, headerY, 7.5, 'F2', 'TIKET', 0.45);
  page.textRight(360, headerY, 7.5, 'F2', 'JUMLAH', 0.45);
  page.textRight(455, headerY, 7.5, 'F2', 'HARGA SATUAN', 0.45);
  page.textRight(RIGHT, headerY, 7.5, 'F2', 'SUBTOTAL', 0.45);
  page.line(MARGIN, headerY + 8, RIGHT, headerY + 8, 0.75);

  const rowY = headerY + 28;
  page.text(MARGIN, rowY, 9.5, 'F1', data.ticketName);
  page.textRight(360, rowY, 9.5, 'F3', String(data.quantity));
  page.textRight(455, rowY, 9.5, 'F3', data.unitPrice);
  page.textRight(RIGHT, rowY, 9.5, 'F3', data.subtotal);
  page.line(MARGIN, rowY + 14, RIGHT, rowY + 14, 0.9);

  const totalY = rowY + 40;
  page.text(MARGIN, totalY, 10, 'F2', 'Total dibayar');
  page.textRight(RIGHT, totalY, 12, 'F4', data.total);

  const noteTop = totalY + 40;
  const noteLines = wrapText(data.note, 8.5, 'F1', CONTENT_WIDTH - 28);
  const noteHeight = 20 + noteLines.length * 12;
  page.fill(MARGIN, noteTop, CONTENT_WIDTH, noteHeight, 0.96);
  noteLines.forEach((line, index) => {
    page.text(MARGIN + 14, noteTop + 20 + index * 12, 8.5, 'F1', line, 0.3);
  });

  page.line(MARGIN, 780, RIGHT, 780, 0.88);
  page.text(
    MARGIN,
    796,
    7.5,
    'F1',
    'Dokumen ini dibuat otomatis oleh Fayrly dan tidak memerlukan tanda tangan.',
    0.5,
  );

  return page.content();
}

class PdfWriter {
  private readonly parts: Uint8Array[] = [];
  private size = 0;

  get offset(): number {
    return this.size;
  }

  write(value: string | Uint8Array): void {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value;
    this.parts.push(bytes);
    this.size += bytes.length;
  }

  toBlob(): Blob {
    return new Blob(this.parts as unknown as BlobPart[], { type: 'application/pdf' });
  }
}

export async function buildInvoicePdf(data: InvoicePdfData): Promise<Blob> {
  const logo = await loadLogo();
  const content = drawInvoice(data, logo);
  const compressed = logo ? await deflate(logo.rgb) : null;
  const useLogo = !!logo && !!compressed;

  const pageResources = useLogo
    ? `<< /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> /XObject << /Im1 9 0 R >> >>`
    : `<< /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> >>`;

  const objects: (string | Uint8Array)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${PAGE_HEIGHT.toFixed(2)}] /Resources ${pageResources} /Contents 8 0 R >>`,
    ],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>'],
    [`<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream`],
  ];

  if (useLogo && logo && compressed) {
    objects.push([
      `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
      compressed,
      '\nendstream',
    ]);
  }

  const writer = new PdfWriter();
  writer.write('%PDF-1.4\n');
  const offsets: number[] = [];
  objects.forEach((parts, index) => {
    offsets.push(writer.offset);
    writer.write(`${index + 1} 0 obj\n`);
    parts.forEach((part) => writer.write(part));
    writer.write('\nendobj\n');
  });

  const xrefStart = writer.offset;
  writer.write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach((offset) => {
    writer.write(`${String(offset).padStart(10, '0')} 00000 n \n`);
  });
  writer.write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  return writer.toBlob();
}

export async function downloadInvoicePdf(data: InvoicePdfData): Promise<void> {
  const blob = await buildInvoicePdf(data);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `invoice-${data.invoiceNumber}.pdf`;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
