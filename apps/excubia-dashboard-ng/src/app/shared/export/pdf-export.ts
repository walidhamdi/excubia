/**
 * Export PDF — jsPDF et autotable sont importes DYNAMIQUEMENT, au clic : ils
 * pesent ~120 kB gz et n'ont rien a faire dans le chunk d'une page.
 */
export interface PdfSection {
  readonly title?: string;
  /** Paragraphes libres, avant le tableau. */
  readonly lines?: readonly string[];
  readonly columns?: readonly string[];
  readonly rows?: readonly (readonly (string | number)[])[];
  /** Image PNG en data URL (ex. `chart.toBase64Image()`). */
  readonly image?: string;
}

export const exportPdf = async (fileName: string, title: string, sections: readonly PdfSection[]): Promise<void> => {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  let y = margin;

  doc.setFontSize(16);
  doc.text(title, margin, y);
  y += 14;
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(`Excubia — généré le ${new Date().toLocaleString('fr-FR')}`, margin, y);
  doc.setTextColor(0);
  y += 20;

  const ensureSpace = (needed: number) => {
    if (y + needed > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      y = margin;
    }
  };

  for (const section of sections) {
    if (section.title) {
      ensureSpace(24);
      doc.setFontSize(12);
      doc.text(section.title, margin, y);
      y += 16;
    }
    doc.setFontSize(9);
    for (const line of section.lines ?? []) {
      const wrapped = doc.splitTextToSize(line, width) as string[];
      ensureSpace(wrapped.length * 12);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 12;
    }
    if (section.image) {
      ensureSpace(200);
      doc.addImage(section.image, 'PNG', margin, y, width, 180);
      y += 190;
    }
    if (section.columns && section.rows) {
      autoTable(doc, {
        startY: y,
        head: [section.columns as string[]],
        body: section.rows.map((row) => row.map(String)),
        margin: { left: margin, right: margin },
        styles: { fontSize: 8 },
        headStyles: { fillColor: [55, 65, 81] },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
    }
    y += 6;
  }

  doc.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
};
