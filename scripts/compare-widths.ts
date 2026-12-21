#!/usr/bin/env tsx
// Photograph one page, or compare a reference site with a Skewstone page, at fixed widths.
//
//   npm run compare-widths -- https://old.example.org/ https://new.example.org/
//   npm run compare-widths -- https://new.example.org/ --widths 390,1280 --height 0
//
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { defaultOutDir, parseCompareArgs, USAGE } from './compare-widths-args'
import { capturePage, composeStrip, launchBrowser } from './compare-widths-capture'
import { describeOverflow } from './compare-widths-overflow'

function fail(message: string): never {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

function isDirectRun(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  return import.meta.url === pathToFileURL(resolve(entry)).href
}

async function main(): Promise<void> {
  let args: ReturnType<typeof parseCompareArgs>
  try {
    args = parseCompareArgs(process.argv.slice(2))
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
  if (args.help) {
    process.stdout.write(`${USAGE}\n`)
    return
  }

  const outDir = resolve(args.out ?? defaultOutDir())
  mkdirSync(outDir, { recursive: true })
  const browser = await launchBrowser()
  let failed = false
  try {
    for (const width of args.widths) {
      process.stdout.write(`${width}px\n`)
      const shots: { url: string; png: Buffer }[] = []
      for (const url of args.urls) {
        const dismiss = url === args.urls[0] ? args.dismiss : null
        const captured = await capturePage(browser, url, width, args.height, dismiss)
        shots.push({ url, png: captured.png })
        process.stdout.write(`${describeOverflow(url, width, captured.overflow)}\n`)
      }
      const strip = await composeStrip(browser, shots, width, args.height)
      const path = resolve(outDir, `${width}.png`)
      writeFileSync(path, strip)
      process.stdout.write(`  wrote ${path}\n`)
    }
  } catch (error) {
    failed = true
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  } finally {
    await browser.close()
  }
  if (failed) process.exit(1)
}

if (isDirectRun()) {
  main().catch((error) => {
    fail(error instanceof Error ? error.message : String(error))
  })
}
