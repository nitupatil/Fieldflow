export type PdfDocument = { filename: string; title: string; subtitle?: string; lines: string[] };

/** Generates a compact, branded Aquanic PDF locally in the browser. */
export function downloadPdf({ filename, title, subtitle, lines }: PdfDocument) {
  const ascii = (value: unknown) => String(value ?? "")
    .replace(/₹/g, "INR ")
    .replace(/[–—]/g, "-")
    .replace(/×/g, "x")
    .replace(/[•·]/g, "-")
    .replace(/[^\x20-\x7E]/g, "?");
  const wrap = (value: string, width = 88) => {
    const words = ascii(value).split(/\s+/);
    const result: string[] = [];
    let line = "";
    for (const word of words) {
      if (line && (line + " " + word).length > width) { result.push(line); line = word; }
      else line = line ? line + " " + word : word;
    }
    if (line) result.push(line);
    return result.length ? result : [""];
  };
  const bodyLines = lines.flatMap(line => wrap(line));
  const pages: string[][] = [];
  for (let i = 0; i < bodyLines.length; i += 39) pages.push(bodyLines.slice(i, i + 39));
  if (!pages.length) pages.push([]);
  const objects: string[] = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
  const pageRefs: number[] = [];
  pages.forEach((page, index) => {
    const contentId = 5 + index * 2, pageId = contentId + 1;
    pageRefs.push(pageId);
    let stream = "";
    // Branded header with a simple vector water-drop mark.
    stream += "q 0.035 0.20 0.34 rg 0 740 595 102 re f Q\n";
    stream += "q 0.12 0.72 0.83 rg 48 774 34 34 re f Q\n";
    stream += "BT /F2 17 Tf 0.035 0.20 0.34 rg 56 784 Td (A) Tj ET\n";
    stream += "BT /F2 19 Tf 1 1 1 rg 94 798 Td (AQUANIC) Tj ET\n";
    stream += "BT /F1 8 Tf 0.82 0.93 0.97 rg 95 781 Td (FRESHNESS IN EVERY DROP) Tj ET\n";
    const safeTitle = ascii(title).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    const safeSubtitle = ascii(subtitle || "Aquanic Water").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    stream += `BT /F2 14 Tf 1 1 1 rg 330 797 Td (${safeTitle}) Tj ET\n`;
    stream += `BT /F1 8 Tf 0.82 0.93 0.97 rg 330 779 Td (${safeSubtitle}) Tj ET\n`;
    stream += "BT /F1 8 Tf 0.82 0.93 0.97 rg 48 755 Td (Generated " + ascii(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })) + ") Tj ET\n";
    stream += "q 0.12 0.72 0.83 RG 1.4 w 48 724 m 547 724 l S Q\n";
    let y = 704;
    page.forEach((line, lineIndex) => {
      const safe = ascii(line).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      const isHeading = /^[A-Z0-9 /&().:-]{3,48}$/.test(ascii(line)) && !/^[- ]+$/.test(ascii(line));
      if (isHeading && lineIndex > 0) {
        stream += `BT /F2 9 Tf 0.035 0.36 0.48 rg 48 ${y} Td (${safe}) Tj ET\n`;
      } else {
        stream += `BT /F1 9 Tf 0.12 0.17 0.22 rg 48 ${y} Td (${safe}) Tj ET\n`;
      }
      y -= 15;
    });
    stream += "q 0.90 0.94 0.96 rg 0 0 595 42 re f Q\n";
    stream += "BT /F2 8 Tf 0.035 0.20 0.34 rg 48 25 Td (AQUANIC WATER  |  THANK YOU FOR CHOOSING US) Tj ET\n";
    stream += "BT /F1 8 Tf 0.30 0.37 0.42 rg 500 25 Td (" + (index + 1) + "/" + pages.length + ") Tj ET\n";
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
  });
  objects[2] = `<< /Type /Pages /Kids [${pageRefs.map(id => `${id} 0 R`).join(" ")}] /Count ${pageRefs.length} >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let id = 1; id < objects.length; id++) { offsets[id] = pdf.length; pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`; }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) pdf += String(offsets[id]).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  const blob = new Blob([pdf], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = filename.toLowerCase().endsWith(".pdf") ? filename : filename + ".pdf";
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
