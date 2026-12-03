import { createApp } from './app.js';
import { closeDb } from './db.js';
import { clientCount } from './hub.js';

const PORT = Number(process.env.PORT ?? 3000);
const { server, wss } = createApp();

server.listen(PORT, () => {
  console.log(`龙舟排座系统已启动: http://localhost:${PORT}`);
  console.log(`  队员报名:  http://localhost:${PORT}/signup`);
  console.log(`  教练排座:  http://localhost:${PORT}/coach`);
  console.log(`  座位公示:  http://localhost:${PORT}/board`);
  console.log(`  WebSocket 在线数: ${clientCount()}`);
});

function shutdown() {
  console.log('\n正在关闭…');
  wss.close();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
