import fs from "node:fs";

/**
 * Wraps a baseline JPEG buffer in a minimal, spec-compliant PDF 1.4 document
 * sized exactly to (widthPx / dpi * 72) × (heightPx / dpi * 72) points with zero margins.
 * Ensures 100% accurate 4x6 edge-to-edge output when printed via SumatraPDF / pdf-to-printer.
 */
export function buildJpegPdfBuffer(params: {
  jpegBuffer: Buffer;
  widthPx: number;
  heightPx: number;
  dpi: number;
}): Buffer {
  const { jpegBuffer, widthPx, heightPx, dpi } = params;
  const pageWidthPt = ((widthPx / dpi) * 72).toFixed(3);
  const pageHeightPt = ((heightPx / dpi) * 72).toFixed(3);

  const chunks: Buffer[] = [];
  const offsets: number[] = [0]; // object 0 is free
  let cursor = 0;

  const push = (buf: Buffer | string) => {
    const b = typeof buf === "string" ? Buffer.from(buf, "latin1") : buf;
    chunks.push(b);
    cursor += b.length;
  };

  const beginObj = (id: number) => {
    offsets[id] = cursor;
    push(`${id} 0 obj\n`);
  };

  const endObj = () => {
    push(`\nendobj\n`);
  };

  // Header (with binary comment per PDF 1.4 spec)
  push("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  // 1: Catalog
  beginObj(1);
  push("<< /Type /Catalog /Pages 2 0 R >>");
  endObj();

  // 2: Pages
  beginObj(2);
  push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  endObj();

  // 3: Single 4x6 (or custom DPI-sized) Page
  beginObj(3);
  push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`
  );
  endObj();

  // 4: Embedded JPEG Image XObject (DCTDecode preserves exact quality & 300 DPI)
  beginObj(4);
  push(
    `<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBuffer.length} >>\nstream\n`
  );
  push(jpegBuffer);
  push("\nendstream");
  endObj();

  // 5: Content stream placing image edge-to-edge across the page
  const contentStr = `q ${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm /Im0 Do Q`;
  beginObj(5);
  push(`<< /Length ${Buffer.byteLength(contentStr, "latin1")} >>\nstream\n${contentStr}\nendstream`);
  endObj();

  // Cross-reference table
  const xrefPos = cursor;
  push(`xref\n0 ${offsets.length}\n`);
  push("0000000000 65535 f \n");
  for (let i = 1; i < offsets.length; i++) {
    push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }

  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  return Buffer.concat(chunks);
}

export async function writePrintPdfFromJpegFile(
  jpegPath: string,
  pdfPath: string,
  widthPx: number,
  heightPx: number,
  dpi = 300
): Promise<void> {
  const jpegBuffer = await fs.promises.readFile(jpegPath);
  const pdfBuffer = buildJpegPdfBuffer({ jpegBuffer, widthPx, heightPx, dpi });
  await fs.promises.writeFile(pdfPath, pdfBuffer);
}
