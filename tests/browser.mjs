import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
export const launch = () =>
  chromium.launch({
    executablePath:
      process.env.CHROME_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless: process.env.SHOW !== '1',
  })
