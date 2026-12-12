import './env.ts';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname,join } from 'node:path';
const root=dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));
execFileSync(process.execPath,[join(root,'cli.js'),'install','chromium','--only-shell'],{stdio:'inherit'});
