import ExcelJS from 'exceljs';
import type { AiCaseInput, AiImportParseError } from '../../../../shared/types';
import { badRequest } from '../../lib/http-error';
import { GUIDE_SHEET_NAME, TEMPLATE_SHEET_NAME } from './excel-template';

export interface ParsedExcelRow extends AiCaseInput {
  rowNumber: number;
}

export interface ParsedExcelResult {
  fileName: string;
  sheetName: string;
  rows: ParsedExcelRow[];
  errors: AiImportParseError[];
}

type FieldKey = keyof Omit<AiCaseInput, 'extraHint'>;

const HEADER_ALIASES: Record<FieldKey, string[]> = {
  externalId: ['用例编号', '编号', '用例id', 'caseid', 'id', 'code', 'externalid'],
  module: ['所属模块', '模块', '功能模块', 'module', '模块名称'],
  name: ['用例名称', '标题', '名称', '用例标题', 'casename', 'title', 'name'],
  entry: ['入口页面', '页面地址', '目标页面', '入口', 'url', 'path', 'entry', '页面路径', 'startpath'],
  precondition: ['前置条件', '前置', '前提条件', 'precondition'],
  stepsText: ['测试步骤', '操作步骤', '步骤', 'steps', 'step'],
  testData: ['测试数据', '数据', '输入数据', 'testdata', 'data'],
  expected: ['预期结果', '期望结果', '预期', 'expected', 'expectedresult'],
  note: ['备注', '说明', '注意事项', 'note', 'remark']
};

const REQUIRED_FIELDS: Array<{ key: FieldKey; label: string }> = [
  { key: 'externalId', label: '用例编号' },
  { key: 'name', label: '用例名称' },
  { key: 'entry', label: '入口页面' },
  { key: 'stepsText', label: '测试步骤' },
  { key: 'expected', label: '预期结果' }
];

/**
 * 解析单表 Excel 测试用例，支持宽松表头别名、自动跳过空行与行级错误收集。
 */
export async function parseAiImportExcel(buffer: Buffer, fileName = 'import.xlsx'): Promise<ParsedExcelResult> {
  if (!buffer || buffer.length === 0) {
    throw badRequest('上传的 Excel 文件为空');
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw badRequest(`Excel 文件解析失败，请确认上传的是有效的 .xlsx 文件（${message}）`);
  }

  const sheet = selectTargetWorksheet(workbook);
  if (!sheet) {
    throw badRequest('Excel 中未找到可用的测试用例工作表');
  }

  const headerRow = sheet.getRow(1);
  const columnMap = resolveColumnMap(headerRow);
  const missingColumns = REQUIRED_FIELDS.filter((field) => !columnMap.has(field.key)).map((field) => field.label);

  if (missingColumns.length > 0) {
    return {
      fileName,
      sheetName: sheet.name,
      rows: [],
      errors: [
        {
          rowNumber: 1,
          message: `表头缺少必填列：${missingColumns.join('、')}`
        }
      ]
    };
  }

  const rows: ParsedExcelRow[] = [];
  const errors: AiImportParseError[] = [];
  const seenExternalIds = new Map<string, number>();

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }

    const values: Record<FieldKey, string> = {
      externalId: readMappedCell(row, columnMap.get('externalId')),
      module: readMappedCell(row, columnMap.get('module')),
      name: readMappedCell(row, columnMap.get('name')),
      entry: readMappedCell(row, columnMap.get('entry')),
      precondition: readMappedCell(row, columnMap.get('precondition')),
      stepsText: readMappedCell(row, columnMap.get('stepsText')),
      testData: readMappedCell(row, columnMap.get('testData')),
      expected: readMappedCell(row, columnMap.get('expected')),
      note: readMappedCell(row, columnMap.get('note'))
    };

    // 跳过全空行
    if (Object.values(values).every((val) => !val)) {
      return;
    }

    const rowMissing = REQUIRED_FIELDS.filter((field) => !values[field.key]).map((field) => field.label);
    if (rowMissing.length > 0) {
      errors.push({
        rowNumber,
        message: `第 ${rowNumber} 行缺少必填项：${rowMissing.join('、')}`
      });
      return;
    }

    const normalizedId = values.externalId.toLowerCase();
    const firstRow = seenExternalIds.get(normalizedId);
    if (firstRow !== undefined) {
      errors.push({
        rowNumber,
        message: `第 ${rowNumber} 行用例编号「${values.externalId}」与第 ${firstRow} 行重复`
      });
      return;
    }
    seenExternalIds.set(normalizedId, rowNumber);

    rows.push({
      rowNumber,
      externalId: values.externalId,
      module: values.module || undefined,
      name: values.name,
      entry: values.entry,
      precondition: values.precondition || undefined,
      stepsText: values.stepsText,
      testData: values.testData || undefined,
      expected: values.expected,
      note: values.note || undefined
    });
  });

  if (rows.length === 0 && errors.length === 0) {
    errors.push({
      rowNumber: 2,
      message: '工作表中没有可导入的测试用例数据行'
    });
  }

  return {
    fileName,
    sheetName: sheet.name,
    rows,
    errors
  };
}

function selectTargetWorksheet(workbook: ExcelJS.Workbook): ExcelJS.Worksheet | undefined {
  const exact = workbook.worksheets.find((ws) => ws.name.trim() === TEMPLATE_SHEET_NAME);
  if (exact) {
    return exact;
  }

  return workbook.worksheets.find((ws) => ws.name.trim() !== GUIDE_SHEET_NAME && ws.rowCount > 0);
}

function resolveColumnMap(headerRow: ExcelJS.Row): Map<FieldKey, number> {
  const map = new Map<FieldKey, number>();

  headerRow.eachCell((cell, colNumber) => {
    const normalized = normalizeHeader(extractCellText(cell.value));
    if (!normalized) {
      return;
    }

    for (const [fieldKey, aliases] of Object.entries(HEADER_ALIASES) as Array<[FieldKey, string[]]>) {
      if (map.has(fieldKey)) {
        continue;
      }
      if (aliases.some((alias) => normalizeHeader(alias) === normalized)) {
        map.set(fieldKey, colNumber);
        break;
      }
    }
  });

  return map;
}

function normalizeHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_*（）()：:]+/g, '');
}

function readMappedCell(row: ExcelJS.Row, colNumber: number | undefined): string {
  if (!colNumber) {
    return '';
  }
  return extractCellText(row.getCell(colNumber).value).trim();
}

function extractCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? '').join('');
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text;
    }
    if ('result' in value && value.result !== undefined && value.result !== null) {
      return extractCellText(value.result as ExcelJS.CellValue);
    }
  }
  return '';
}
