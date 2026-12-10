import { rmSync } from 'node:fs';
const directory = process.argv[2];
if (!['dist', '.build'].includes(directory)) throw new Error('Only generated output directories may be cleaned');
rmSync(directory, { recursive: true, force: true });
