/**
 * Export tableur en CSV (UTF-8 avec BOM, separateur `;`) : Excel en France
 * l'ouvre directement, accents compris. Choisi plutot que `xlsx` : le paquet
 * npm 0.18.5 porte des CVE non corrigees sur npm, et un CSV ne coute aucun
 * octet de bundle.
 */
export interface CsvSheet {
  readonly name: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (string | number | null | undefined)[])[];
}

const cell = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'number' ? String(value).replace('.', ',') : value;
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = (sheets: readonly CsvSheet[]): string =>
  sheets
    .map((sheet) =>
      [sheets.length > 1 ? `# ${sheet.name}` : null, sheet.columns.map(cell).join(';'), ...sheet.rows.map((row) => row.map(cell).join(';'))]
        .filter((line): line is string => line !== null)
        .join('\r\n'),
    )
    .join('\r\n\r\n');

export const exportCsv = (fileName: string, sheets: readonly CsvSheet[]): void => {
  const blob = new Blob(['﻿', toCsv(sheets)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};
