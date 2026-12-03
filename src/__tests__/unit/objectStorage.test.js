// SEC-22: a URL de PUT não pode assinar checksum do corpo vazio (o R2/S3 recusaria o arquivo real).
const { createStorage } = require('../../integrations/storage/objectStorage');

test('URL pré-assinada sem checksum do corpo', async () => {
  const storage = createStorage({ R2_ACCESS_KEY_ID: 'a', R2_SECRET_ACCESS_KEY: 'b', R2_BUCKET: 'bucket', R2_ACCOUNT_ID: 'conta' });
  const url = await storage.presignPut('k.png', { contentType: 'image/png', size: 5 });
  expect(url).toContain('r2.cloudflarestorage.com');
  expect(url).not.toMatch(/checksum/i);
});
