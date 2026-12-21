const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r\n]/;

export type CsvCellValue = string | number | boolean | Date | null | undefined;

function toStringValue(value: CsvCellValue): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
}

/**
 * Neutralizes spreadsheet formula injection by prefixing values that start
 * with =, +, -, @, tab, carriage return, or newline with a single quote.
 */
export function sanitizeCsvCell(value: CsvCellValue): string {
  const str = toStringValue(value);
  if (str.length === 0) {
    return "";
  }
  if (FORMULA_PREFIX_REGEX.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Sanitizes and escapes a single value according to RFC 4180 CSV rules.
 */
export function escapeCsvCell(value: CsvCellValue): string {
  const sanitized = sanitizeCsvCell(value);
  if (
    sanitized.includes(",") ||
    sanitized.includes('"') ||
    sanitized.includes("\n") ||
    sanitized.includes("\r")
  ) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

/**
 * Builds a single comma-separated CSV row from an array of cell values.
 */
export function buildCsvRow(values: readonly CsvCellValue[]): string {
  return values.map(escapeCsvCell).join(",");
}

/**
 * Generates a full CSV document with CRLF line endings.
 */
export function generateCsv(
  headers: readonly string[],
  rows: readonly (readonly CsvCellValue[])[]
): string {
  const lines = [buildCsvRow(headers), ...rows.map(buildCsvRow)];
  return lines.join("\r\n");
}

/**
 * Builds a dated CSV download filename using the provided UTC server date.
 */
export function buildLeadsCsvFilename(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `leaddesk-leads-${year}-${month}-${day}.csv`;
}
