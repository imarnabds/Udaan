import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { BadRequestError } from '../../utils/errors.js';
import { PAN_REGEX } from '../../validators/applicationValidator.js';

export interface ParsedReportRow {
  rowNumber: number;
  pan: string | null;
  applicantName: string;
  upiId: string | null;
  outcome: 'ALLOTTED' | 'NOT_ALLOTTED' | 'RESULT_NOT_PUBLISHED' | 'AMBIGUOUS';
  allottedUnits: number | null;
  externalReference: string;
  rawRemarks: string;
}

export interface ParsedAllotmentReport {
  fileType: 'CSV' | 'XLSX';
  fileSha256: string;
  rows: ParsedReportRow[];
}

const MAX_REPORT_ROWS = 5000;

function sanitizeCellText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  // Guard against spreadsheet formula injection on persisted/exported fields
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function normalizeHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s\-./()]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const COLUMN_ALIASES = {
  pan: new Set([
    'pan',
    'pan_no',
    'pan_number',
    'panno',
    'pannumber',
    'applicant_pan',
    'permanent_account_number',
  ]),
  name: new Set([
    'applicant_name',
    'name',
    'investor_name',
    'account_holder',
    'sole_first_applicant',
    'applicant',
  ]),
  upi: new Set(['upi', 'upi_id', 'upiid', 'upi_handle']),
  status: new Set([
    'status',
    'allotment_status',
    'allotmentstatus',
    'result',
    'allotted_status',
    'application_status',
  ]),
  units: new Set([
    'allotted_shares',
    'allotted_units',
    'shares_allotted',
    'units_allotted',
    'shares',
    'units',
    'qty',
    'quantity',
  ]),
  reference: new Set([
    'application_no',
    'application_number',
    'caf_no',
    'ref_no',
    'reference_no',
    'external_reference',
    'bid_id',
  ]),
  remarks: new Set(['remarks', 'remark', 'reason', 'notes', 'note']),
};

function parseCsvMatrix(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (inQuotes) {
    throw new BadRequestError(
      'Malformed CSV: unclosed quoted cell detected',
      undefined,
      'INVALID_CSV',
    );
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((v) => v.trim().length > 0));
}

function cellValueToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    const record = val as Record<string, unknown>;
    if (Array.isArray(record.richText)) {
      return record.richText
        .map((part) =>
          typeof (part as { text?: unknown }).text === 'string'
            ? (part as { text: string }).text
            : '',
        )
        .join('');
    }
    if (record.result !== undefined) {
      return cellValueToString(record.result);
    }
    if (typeof record.text === 'string') {
      return record.text;
    }
  }
  return String(val);
}

async function parseXlsxMatrix(buffer: Buffer): Promise<string[][]> {
  // Verify ZIP PK signature for .xlsx files
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new BadRequestError('Invalid XLSX file format', undefined, 'INVALID_XLSX');
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new BadRequestError(
      'XLSX workbook does not contain any worksheet',
      undefined,
      'EMPTY_REPORT',
    );
  }

  const matrix: string[][] = [];
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const rawValues = row.values;
    const cells: string[] = [];
    if (Array.isArray(rawValues)) {
      // ExcelJS 1-indexes row.values (index 0 is empty)
      for (let idx = 1; idx < rawValues.length; idx += 1) {
        cells.push(cellValueToString(rawValues[idx]));
      }
    }
    if (cells.some((c) => c.trim().length > 0)) {
      matrix.push(cells);
    }
  });

  return matrix;
}

function resolveRowOutcome(
  rawStatus: string,
  allottedUnits: number | null,
): ParsedReportRow['outcome'] {
  const token = rawStatus
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (!token) {
    if (allottedUnits !== null && allottedUnits > 0) return 'ALLOTTED';
    if (allottedUnits === 0) return 'NOT_ALLOTTED';
    return 'RESULT_NOT_PUBLISHED';
  }

  if (
    [
      'ALLOTTED',
      'ALLOTED',
      'ALLOCATED',
      'PARTIAL_ALLOTTED',
      'PARTIALLY_ALLOTTED',
      'YES',
      'Y',
      'SUCCESS',
    ].includes(token)
  ) {
    return 'ALLOTTED';
  }

  if (['NOT_ALLOTTED', 'NOT_ALLOTED', 'UNALLOTTED', 'NIL', 'NO', 'N', 'REJECTED'].includes(token)) {
    return 'NOT_ALLOTTED';
  }

  if (
    [
      'PENDING',
      'APPLIED',
      'UNDER_PROCESS',
      'NOT_PUBLISHED',
      'RESULT_NOT_PUBLISHED',
      'AWAITING',
      'AWAITED',
      'PROCESSING',
    ].includes(token)
  ) {
    return 'RESULT_NOT_PUBLISHED';
  }

  return 'AMBIGUOUS';
}

function mapColumns(headerRow: string[]): Record<keyof typeof COLUMN_ALIASES, number> {
  const map: Record<keyof typeof COLUMN_ALIASES, number> = {
    pan: -1,
    name: -1,
    upi: -1,
    status: -1,
    units: -1,
    reference: -1,
    remarks: -1,
  };

  headerRow.forEach((cell, idx) => {
    const normalized = normalizeHeader(cell);
    for (const key of Object.keys(COLUMN_ALIASES) as Array<keyof typeof COLUMN_ALIASES>) {
      if (map[key] === -1 && COLUMN_ALIASES[key].has(normalized)) {
        map[key] = idx;
      }
    }
  });

  if (map.pan === -1 && map.name === -1) {
    throw new BadRequestError(
      'Report must contain a PAN column (e.g. PAN / PAN Number) or Applicant Name column.',
      undefined,
      'MISSING_REPORT_COLUMNS',
    );
  }
  if (map.status === -1 && map.units === -1) {
    throw new BadRequestError(
      'Report must include an Allotment Status or Allotted Shares/Units column.',
      undefined,
      'MISSING_STATUS_COLUMN',
    );
  }

  return map;
}

export async function parseAllotmentReportBuffer(params: {
  buffer: Buffer;
  originalName: string;
}): Promise<ParsedAllotmentReport> {
  const lower = params.originalName.trim().toLowerCase();
  const isCsv = lower.endsWith('.csv');
  const isXlsx = lower.endsWith('.xlsx');

  if (!isCsv && !isXlsx) {
    throw new BadRequestError(
      'Only .csv and .xlsx allotment report files are supported',
      undefined,
      'UNSUPPORTED_FILE_TYPE',
    );
  }

  if (params.buffer.length === 0) {
    throw new BadRequestError('Uploaded report file is empty', undefined, 'EMPTY_REPORT');
  }

  const fileSha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  let matrix: string[][];
  if (isCsv) {
    if (params.buffer.includes(0x00)) {
      throw new BadRequestError('CSV file contains binary NUL bytes', undefined, 'INVALID_CSV');
    }
    matrix = parseCsvMatrix(params.buffer.toString('utf8'));
  } else {
    matrix = await parseXlsxMatrix(params.buffer);
  }

  if (matrix.length < 2) {
    throw new BadRequestError(
      'Report must include a header row and at least one applicant data row.',
      undefined,
      'EMPTY_REPORT_ROWS',
    );
  }

  const headerRow = matrix[0]!;
  const colMap = mapColumns(headerRow);
  const dataRows = matrix.slice(1);

  if (dataRows.length > MAX_REPORT_ROWS) {
    throw new BadRequestError(
      `Report exceeds maximum supported limit of ${MAX_REPORT_ROWS} rows per import batch.`,
      undefined,
      'REPORT_ROW_LIMIT_EXCEEDED',
    );
  }

  const parsedRows: ParsedReportRow[] = dataRows.map((cells, idx) => {
    const rawPan = colMap.pan >= 0 ? (cells[colMap.pan] ?? '').trim().toUpperCase() : '';
    const validPan = rawPan && PAN_REGEX.test(rawPan) ? rawPan : null;

    const applicantNameRaw = colMap.name >= 0 ? (cells[colMap.name] ?? '') : '';
    const applicantName = sanitizeCellText(applicantNameRaw).slice(0, 140);

    const upiRaw = colMap.upi >= 0 ? (cells[colMap.upi] ?? '').trim() : '';
    const upiId = upiRaw ? upiRaw.toLowerCase() : null;

    const unitsRaw = colMap.units >= 0 ? (cells[colMap.units] ?? '').trim().replace(/,/g, '') : '';
    const parsedUnitsNum = unitsRaw !== '' ? Number(unitsRaw) : Number.NaN;
    const allottedUnits =
      Number.isFinite(parsedUnitsNum) && parsedUnitsNum >= 0 ? Math.floor(parsedUnitsNum) : null;

    const statusRaw = colMap.status >= 0 ? (cells[colMap.status] ?? '') : '';
    const outcome = resolveRowOutcome(statusRaw, allottedUnits);

    const externalReference =
      colMap.reference >= 0 ? sanitizeCellText(cells[colMap.reference] ?? '').slice(0, 120) : '';
    const rawRemarks =
      colMap.remarks >= 0 ? sanitizeCellText(cells[colMap.remarks] ?? '').slice(0, 240) : '';

    return {
      rowNumber: idx + 2,
      pan: validPan,
      applicantName,
      upiId,
      outcome,
      allottedUnits,
      externalReference,
      rawRemarks,
    };
  });

  return {
    fileType: isCsv ? 'CSV' : 'XLSX',
    fileSha256,
    rows: parsedRows,
  };
}
