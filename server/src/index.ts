import { createApp } from './app';
import { recoverInterruptedImportBatches } from './lib/ai-import-store';
import { getAppConfig } from './lib/app-config';

const port = getAppConfig().server.port;
const app = createApp();

recoverInterruptedImportBatches()
  .then((count) => {
    if (count > 0) {
      console.log(`已恢复 ${count} 个因服务重启中断的 AI 导入批次`);
    }
  })
  .catch((error) => {
    console.error('恢复 AI 导入批次状态失败：', error);
  });

app.listen(port, () => {
  console.log(`本地服务已启动：http://localhost:${port}`);
});
