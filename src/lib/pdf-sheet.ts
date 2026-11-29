function bytesOf(value: string) {
  return new TextEncoder().encode(value);
}

export function jpegToPdf(dataUrl: string, width: number, height: number) {
  const raw = dataUrl.split(",")[1] ?? "";
  const image = Uint8Array.from(atob(raw), (char) => char.charCodeAt(0));
  const pageWidth = 595;
  const pageHeight = Math.max(200, Math.round((height / Math.max(1, width)) * pageWidth));
  const stream = `q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`;
  const parts = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>\nendobj\n`,
    `4 0 obj\n<< /Length ${bytesOf(stream).length} >>\nstream\n${stream}endstream\nendobj\n`,
    `5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`,
  ];
  const head = bytesOf("%PDF-1.3\n");
  const encoded = parts.map((part) => bytesOf(part));
  const tailMark = bytesOf("\nendstream\nendobj\n");
  const offsets: number[] = [];
  let cursor = head.length;
  encoded.forEach((part, index) => {
    offsets.push(cursor);
    cursor += part.length;
    if (index === 4) cursor += image.length + tailMark.length;
  });
  const xrefBody = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const xref = bytesOf(`xref\n0 6\n0000000000 65535 f \n${xrefBody}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF`);
  const total = cursor + xref.length;
  const out = new Uint8Array(total);
  let at = 0;
  const write = (chunk: Uint8Array) => {
    out.set(chunk, at);
    at += chunk.length;
  };
  write(head);
  encoded.forEach((part, index) => {
    write(part);
    if (index === 4) {
      write(image);
      write(tailMark);
    }
  });
  write(xref);
  let binary = "";
  for (const value of out) binary += String.fromCharCode(value);
  return `data:application/pdf;base64,${btoa(binary)}`;
}
