import path from 'node:path';
import { KnowledgeService } from '../src/main/enterprise/knowledge-service';

const defaultRoot = path.join(
  process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming'),
  'yuma-agent',
  'enterprise-knowledge'
);
const storageRoot = path.resolve(process.argv[2] || defaultRoot);
const shouldRepair = process.argv.includes('--repair');
const service = new KnowledgeService({ storageRoot });

if (shouldRepair) {
  const result = await service.repairIndex();
  process.stdout.write(`${JSON.stringify({ storageRoot, mode: 'repair', result }, null, 2)}\n`);
} else {
  const audit = service.auditIndex();
  process.stdout.write(`${JSON.stringify({ storageRoot, mode: 'audit-only', audit }, null, 2)}\n`);
}
