// 工作坊場景的 manifest(規格 v3 第 4 節)。純資料,不依賴 three:registry、Worker、老師頁都可以讀。
export const manifest = Object.freeze({
  id: 'workshop',
  name: '生活科技工作坊',
  viewpoints: ['seat', 'board', 'gallery'],          // 座位、黑板前、作品櫃前
  board: { zones: ['left', 'center', 'right'] },
  table: { maxWorks: 4 },
  cabinet: { maxWorks: 12 },
  features: ['aids', 'works', 'quiz'],
});
