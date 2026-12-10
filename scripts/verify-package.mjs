import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, symlinkSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = process.cwd();
const audit = resolve('.audit');
mkdirSync(audit, { recursive: true });
writeFileSync(resolve(audit, 'empty-npmrc'), '');
const npmCli = process.env.npm_execpath;
assert.ok(npmCli, 'Run via npm run verify:package');
const env = { PATH: process.env.PATH, npm_config_userconfig: '/dev/null', npm_config_globalconfig: resolve(audit, 'empty-npmrc'), npm_config_cache: resolve('.npm-cache') };
const packed = JSON.parse(execFileSync(process.execPath, [npmCli, 'pack', '--ignore-scripts', '--json', '--pack-destination', audit], { env, encoding: 'utf8' }))[0];
for (const file of packed.files) {
  assert.match(file.path, /^(dist\/[\w/.-]+\.(js|d\.ts)|package\.json|README\.md|LICENSE|SECURITY\.md|CHANGELOG\.md)$/);
  assert.ok(!file.path.includes('..'));
}
const consumer = mkdtempSync(resolve(audit, 'consumer-')); 
const target = resolve(consumer, 'node_modules/loop-idempotency');
mkdirSync(target, { recursive: true });
execFileSync('tar', ['-xzf', resolve(audit, packed.filename), '-C', target, '--strip-components=1'], { env });
for (const name of ['openloops', 'nanosaas']) {
  const link = resolve(consumer, 'node_modules', name);
  if (!existsSync(link)) symlinkSync(resolve('node_modules', name), link, 'dir');
}
writeFileSync(resolve(consumer, 'package.json'), '{"type":"module","private":true}');
writeFileSync(resolve(consumer, 'consumer.ts'), `import { IdempotencyExecutor, InMemoryIdempotencyStore, withIdempotency } from 'loop-idempotency';
import { Tool } from 'openloops/tools';
const executor = new IdempotencyExecutor({ store: new InMemoryIdempotencyStore(), hashSecret: 'synthetic-consumer-secret-32-characters' });
const result: number = await executor.execute({ tenantId: 't', operation: 'o', operationId: 'i' }, {}, async () => 42);
if (result !== 42 || typeof withIdempotency !== 'function') throw Error('Bad export');
const tool: Tool = withIdempotency<{id: string}>(new Tool({name: 't', description: 'd', parameters: {type:'object', properties:{}, required:[]}, handler: async () => ({data: 1})}), {store:new InMemoryIdempotencyStore(), hashSecret:'synthetic-consumer-secret-32-characters', key: a => ({tenantId:'t',operation:'o',operationId:a.id})});
`);
execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '--ignoreConfig', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'NodeNext', '--outDir', resolve(consumer, 'out'), resolve(consumer, 'consumer.ts')], { env, stdio: 'inherit' });
execFileSync(process.execPath, ['--permission', `--allow-fs-read=${root}`, resolve(consumer, 'out/consumer.js')], { env, stdio: 'inherit' });
const metadata = JSON.parse(readFileSync(resolve(target, 'package.json'), 'utf8'));
assert.equal(metadata.name, 'loop-idempotency');
console.log(`Verified packed exports, declarations and runtime: ${packed.files.length} files, ${packed.size} bytes (${packed.filename}).`);
