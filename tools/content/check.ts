// Checks the content folder and prints the report, without building the site.
//
//     npx tsx tools/content/check.ts            (checks my-site/)
//     npx tsx tools/content/check.ts some/dir   (checks another folder)
//
// Ends with exit code 1 when there is a mistake that would stop the build.

import { resolve } from 'node:path';
import { loadSite } from './loadSite.ts';
import { countMessages, printReport } from './report.ts';

const dir = resolve(process.argv[2] ?? 'my-site');

loadSite(dir)
  .then(({ site, messages }) => {
    printReport(messages, site, dir);
    process.exitCode = countMessages(messages).error > 0 ? 1 : 0;
  })
  .catch((error: unknown) => {
    // Reaching this line means a fault in the checker, not in the content.
    console.error(
      `The content check itself stopped working: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 2;
  });
