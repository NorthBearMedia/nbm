// Loaded before every test file (see "test" in package.json). The lib
// modules open the database as they are imported, so the tests get an
// empty one in a throwaway folder and never touch real data. Nothing here
// starts the server or calls another service.
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pulse-test-'));
process.env.TIMEZONE = 'Europe/London';
