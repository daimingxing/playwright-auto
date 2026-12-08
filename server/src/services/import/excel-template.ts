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
    { header: '填写规范', key: 'detail', width: 58 },
    { header: '好写法 / 坏写法示例', key: 'example', width: 56 }
  ];
  guide.getRow(1).font = { bold: true };
  guide.addRows([
    {
      item: '必填列',
      detail: '用例编号、用例名称、入口页面、测试步骤、预期结果（其余列选填；表头支持常见别名如“编号 / 步骤 / 预期”）。',
      example: '保持首行为表头即可，列顺序可自由调整，空行会自动跳过。'
    },
    {
      item: '入口页面',
      detail: '写清测试起始页面。推荐填写以 / 开头的相对路径（若系统部署在子路径下，需保留子路径前缀），也支持完整 URL。',
      example: '✅ /dzhmpms-imms-f/web/BETE03\n✅ http://localhost:8082/dzhmpms-imms-f/web/BETE03'
    },
    {
      item: '预期结果写法',
      detail: '描述页面上肉眼可观察的业务变化（提示文案、记录出现/消失、字段状态、按钮禁用等），不要只写“操作成功/正常”，也不要写死列表总条数。',
      example:
        '❌ 坏写法：保存成功，列表显示正常，总数为 5 条。\n✅ 好写法：保存后弹窗关闭并提示新增成功；按新建编号查询，列表出现该工单且状态为「草稿」。'
    },
    {
      item: '前置条件与数据依赖',
      detail: '依赖特定状态数据时，请在「前置条件」写明固定种子数据，或让用例步骤先新建再操作，避免依赖他人临时手工造的数据。',
      example:
        '❌ 坏写法：勾选列表第一条已批准工单并点击删除。\n✅ 好写法：前置条件写明固定种子工单 WO-SEED-003，或先新建并审批后再验证删除拦截。'
    },
    {
      item: '用例粒度',
      detail: '一条用例尽量只测一个独立业务闭环，不要把新增、编辑、审批、导出、删除等超长流程全塞进同一行。',
      example: '✅ 拆分为「新增工单并查询」「编辑草稿工单」「已批准工单禁止修改删除」等独立条目。'
    },
    {
      item: '动态测试数据',
      detail: '涉及新增唯一编号、名称等字段时，在「测试数据」说明使用动态唯一值即可，AI 生成脚本时会自动拼接随机后缀以支持重复运行。',
      example: '✅ 工单编号与名称使用动态唯一后缀；设备分类：空压机；优先级：高；计划日期：2026-07-01。'
    },
    {
      item: '不需要写的内容',
      detail: '只需用正常业务语言写清操作与预期，无需写页面元素选择器（CSS/XPath）、无需写“等待 loading 消失”或任何代码语法。',
      example: '✅ 直接写“点击「新增工单」按钮，填写表单后点击「保存」”即可。'
    },
    {
      item: '去重规则',
      detail: '导入时按项目内非回收站用例的「用例编号」自动去重，已存在正式用例的条目将自动跳过；如需重跑，请先将原用例移入回收站。',
      example: '同一份 Excel 重复上传时，已通过入库的编号会自动跳过，未通过的可在报告页单条重试。'
    }
  ]);
  guide.eachRow((row) => {
    row.alignment = { vertical: 'top', wrapText: true };
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
