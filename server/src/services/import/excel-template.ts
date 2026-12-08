import ExcelJS from 'exceljs';

export const TEMPLATE_SHEET_NAME = '测试用例';
export const GUIDE_SHEET_NAME = '填写说明';

export const TEMPLATE_COLUMNS = [
  { key: 'externalId', header: '用例编号', width: 16 },
  { key: 'module', header: '所属模块', width: 14 },
  { key: 'name', header: '用例名称', width: 28 },
  { key: 'entry', header: '入口页面', width: 32 },
  { key: 'precondition', header: '前置条件', width: 24 },
  { key: 'stepsText', header: '测试步骤', width: 42 },
  { key: 'testData', header: '测试数据', width: 36 },
  { key: 'expected', header: '预期结果', width: 40 },
  { key: 'note', header: '备注', width: 24 }
] as const;

/**
 * 生成新版 AI 导入单表 Excel 模板（含示例行与填写说明工作表）。
 */
export async function buildAiImportTemplateBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'playwright-auto';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(TEMPLATE_SHEET_NAME);
  sheet.columns = TEMPLATE_COLUMNS.map((col) => ({
    header: col.header,
    key: col.key,
    width: col.width
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  sheet.addRow({
    externalId: 'TC-DEMO-001',
    module: '工单管理',
    name: '新增工单并按编号查询验证',
    entry: '/dzhmpms-imms-f/web/BETE03',
    precondition: '已保存项目登录态。',
    stepsText:
      '1. 点击「新增工单」按钮打开弹窗。\n2. 填写工单编号、工单名称、设备分类、优先级、计划日期、预计工时和负责人。\n3. 点击「保存」提交。\n4. 在查询条件输入新建编号并点击「查询」。',
    testData: '工单编号与名称使用动态唯一后缀；设备分类：空压机；优先级：高；计划日期：2026-07-01；预计工时：6；负责人：测试员A',
    expected: '保存成功后弹窗关闭并提示新增成功；按新建编号查询后，列表中出现该工单且优先级为「高」、状态为「草稿」。',
    note: 'AI 将自动使用动态数据，确保脚本可重复运行'
  });

  sheet.addRow({
    externalId: 'TC-DEMO-002',
    module: '工单管理',
    name: '已批准工单不允许修改和删除',
    entry: '/dzhmpms-imms-f/web/BETE03',
    precondition: '列表中存在已批准状态的工单 WO-SEED-003。',
    stepsText: '1. 按工单编号 WO-SEED-003 查询。\n2. 勾选该行后分别点击「编辑工单」与「删除工单」。',
    testData: '工单编号：WO-SEED-003',
    expected: '均不会弹出编辑或删除确认弹窗，页面提示仅草稿状态允许修改/删除，且记录保留在列表中。',
    note: '验证业务规则拦截断言'
  });

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) {
      row.alignment = { vertical: 'top', wrapText: true };
    }
  });

  const guide = workbook.addWorksheet(GUIDE_SHEET_NAME);
  guide.columns = [
    { header: '说明项', key: 'item', width: 22 },
    { header: '填写规范', key: 'detail', width: 72 }
  ];
  guide.getRow(1).font = { bold: true };
  guide.addRows([
    { item: '必填列', detail: '用例编号、用例名称、入口页面、测试步骤、预期结果（其余列选填）。' },
    { item: '入口页面', detail: '建议填写相对路径（如 /web/BETE03），运行时自动拼接所选环境的 Base URL；也支持完整 URL。' },
    { item: '去重规则', detail: '导入时按项目内非回收站用例的「用例编号」自动去重，已存在正式用例的条目将自动跳过；如需重跑请先删除原正式用例。' },
    { item: '动态测试数据', detail: '涉及新增唯一编号/名称时，可在测试数据中说明“动态唯一值”，AI 生成脚本时会自动拼接随机后缀。' },
    { item: '预期结果写法', detail: '尽量描述可观察的业务结果（如状态变为「已批准」、提示保存成功、列表显示新记录），避免写死列表总条数。' }
  ]);
  guide.eachRow((row) => {
    row.alignment = { vertical: 'top', wrapText: true };
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
