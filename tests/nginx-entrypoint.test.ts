import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, type TestContext } from 'vitest'
import { renderPublicSiteConf } from '../server/services/multisite/public-site-conf'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const deploy = join(root, 'deploy')
const image = 'nginx:1.27-alpine'
const maps = ['redirects.map', 'redirect-status.map', 'cache-tags.map', 'csp.map']
const siteId = 'site_A'
const v2Current = `/var/lib/sitebuilder/sites/${siteId}/current`
const v2Media = `/var/lib/sitebuilder/sites/${siteId}/media`

const containers = new Set<string>()
process.once('exit', () => {
  for (const name of containers) spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
})

let dockerReason: string | null | undefined

function dockerSkipReason(): string | null {
  if (dockerReason === undefined) {
    try {
      execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 20_000 })
      dockerReason = null
    } catch {
      dockerReason = 'Docker is not available; skipping the nginx image cases'
    }
  }
  return dockerReason
}

function skipWithoutDocker(ctx: TestContext): void {
  const reason = dockerSkipReason()
  if (reason) ctx.skip(true, reason)
}

interface Tree {
  root: string
  site: string
  media: string
  sites: string
  edge: string
}

function makeTree(): Tree {
  const dir = mkdtempSync(join(tmpdir(), 'sb-nginx-entry-'))
  const tree = {
    root: dir,
    site: join(dir, 'site'),
    media: join(dir, 'media'),
    sites: join(dir, 'sites'),
    edge: join(dir, 'edge'),
  }
  mkdirSync(tree.site)
  mkdirSync(tree.media)
  mkdirSync(tree.sites)
  mkdirSync(tree.edge)
  return tree
}

function writeMaps(dir: string): void {
  mkdirSync(dir, { recursive: true })
  for (const name of maps) writeFileSync(join(dir, name), '')
}

function containerName(): string {
  return `sb-nginx-entry-${randomBytes(4).toString('hex')}`
}

function docker(args: string[]): string {
  try {
    return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 })
  } catch (error) {
    const failed = error as { stderr?: string; stdout?: string; message?: string }
    const detail = `${failed.stderr ?? ''}${failed.stdout ?? ''}`.trim()
    throw new Error(`docker ${args[0] ?? ''} failed: ${detail || failed.message}`)
  }
}

function startNginx(tree: Tree, name: string, siteReadOnly: boolean): void {
  const siteMount = siteReadOnly ? `${tree.site}:/var/lib/sitebuilder/site:ro` : `${tree.site}:/var/lib/sitebuilder/site`
  const volumes = [
    siteMount,
    `${tree.media}:/var/lib/sitebuilder/media:ro`,
    `${tree.sites}:/var/lib/sitebuilder/sites:ro`,
    `${tree.edge}:/etc/nginx/sites-edge:ro`,
    `${join(deploy, 'nginx.conf.template')}:/etc/nginx/templates/default.conf.template:ro`,
    `${join(deploy, 'public-site.default.conf')}:/etc/nginx/public-site.default.conf:ro`,
    `${join(deploy, 'cloudflare-real-ip.conf')}:/etc/nginx/cloudflare-real-ip.conf:ro`,
    `${join(deploy, 'nginx-entrypoint.sh')}:/nginx-entrypoint.sh:ro`,
  ]
  containers.add(name)
  docker([
    'run', '-d', '--name', name,
    '--add-host', 'builder:127.0.0.1',
    '-e', 'PUBLIC_HOST=_',
    '-e', 'BUILDER_HOST=builder.localhost',
    '-e', 'PREVIEW_HOST=preview.localhost',
    ...volumes.flatMap((spec) => ['-v', spec]),
    '--entrypoint', '/bin/sh',
    image,
    '/nginx-entrypoint.sh',
  ])
}

function removeContainer(name: string): void {
  spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
  containers.delete(name)
}

function removeTree(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true })
    return
  } catch {
    // A writable bootstrap is created as root, so the test user cannot delete it.
  }
  const uid = process.getuid?.() ?? 0
  const gid = process.getgid?.() ?? 0
  const result = spawnSync(
    'docker',
    ['run', '--rm', '--entrypoint', '/bin/sh', '-v', `${dir}:/clean`, image, '-c', `chown -R ${uid}:${gid} /clean`],
    { encoding: 'utf8' },
  )
  if (result.status !== 0) throw new Error(`could not reclaim ${dir}: ${result.stderr ?? ''}`)
  rmSync(dir, { recursive: true, force: true })
}

function stateOf(name: string): { status: string; code: number } {
  const out = docker(['inspect', '-f', '{{.State.Status}} {{.State.ExitCode}}', name]).trim()
  const [status, code] = out.split(' ')
  return { status: status ?? '', code: Number(code) }
}

function logsOf(name: string): string {
  const result = spawnSync('docker', ['logs', name], { encoding: 'utf8' })
  return `${result.stdout ?? ''}${result.stderr ?? ''}`
}

async function expectStillRunning(name: string): Promise<void> {
  await sleep(3000)
  const state = stateOf(name)
  if (state.status !== 'running') {
    throw new Error(`container ${name} is ${state.status} (exit ${state.code})\n${logsOf(name)}`)
  }
}

function answer(name: string): { status: number; body: string } {
  const result = spawnSync('docker', ['exec', name, 'wget', '-q', '-S', '-O', '-', 'http://127.0.0.1/'], { encoding: 'utf8' })
  const headers = result.stderr ?? ''
  const match = headers.match(/HTTP\/\d(?:\.\d)?\s+(\d+)/)
  if (!match?.[1]) throw new Error(`nginx did not answer on port 80 (exit ${result.status}): ${headers}\n${result.stdout ?? ''}`)
  return { status: Number(match[1]), body: result.stdout ?? '' }
}

async function withNginx(siteReadOnly: boolean, prepare: (tree: Tree) => void, check: (tree: Tree, name: string) => Promise<void>): Promise<void> {
  const tree = makeTree()
  const name = containerName()
  try {
    prepare(tree)
    startNginx(tree, name, siteReadOnly)
    await check(tree, name)
  } finally {
    removeContainer(name)
    removeTree(tree.root)
  }
}

describe('nginx entrypoint', () => {
  it('bootstraps site/current only when the generated public-site include is absent', () => {
    const entry = readFileSync(join(deploy, 'nginx-entrypoint.sh'), 'utf8')
    const header = entry.slice(0, entry.indexOf('set -eu'))
    expect(header).toContain('pre-move')
    expect(entry.match(/^PUBLIC_SITE_SRC=\S+$/gm)).toEqual(['PUBLIC_SITE_SRC=/etc/nginx/sites-edge/public-site.conf'])
    const defined = entry.indexOf('PUBLIC_SITE_SRC=/etc/nginx/sites-edge/public-site.conf')
    const bootstrap = entry.indexOf('mkdir -p "$SITE/releases/.bootstrap"')
    expect(defined).toBeGreaterThan(-1)
    expect(defined).toBeLessThan(bootstrap)
    expect(entry.slice(defined, bootstrap)).toContain('[ ! -e "$CURRENT" ] && [ ! -f "$PUBLIC_SITE_SRC" ]')
    expect(entry).toContain('if [ -f "$PUBLIC_SITE_SRC" ]; then src=$PUBLIC_SITE_SRC; fi')
    // The rest of the script already tolerates a missing site/current.
    expect(entry).toContain('readlink "$CURRENT" 2>/dev/null || true')
    expect(entry).toContain("stat -c '%i %Y %s' \"$CURRENT/$name\" 2>/dev/null")
  })

  it('starts after the move when site/current is gone and the site dir is read-only', async (ctx) => {
    skipWithoutDocker(ctx)
    await withNginx(true, (tree) => {
      writeMaps(join(tree.sites, siteId, 'current'))
      writeFileSync(join(tree.sites, siteId, 'current', 'index.html'), 'multisite-ok\n')
      mkdirSync(join(tree.sites, siteId, 'media'), { recursive: true })
      writeFileSync(join(tree.edge, 'public-site.conf'), renderPublicSiteConf({ current: v2Current, media: v2Media }))
    }, async (tree, name) => {
      await expectStillRunning(name)
      docker(['exec', name, 'nginx', '-t'])
      const conf = docker(['exec', name, 'cat', '/etc/nginx/public-site.conf'])
      expect(conf).toContain(`root ${v2Current};`)
      expect(conf).not.toContain('/var/lib/sitebuilder/site/current')
      const page = answer(name)
      expect(page.status).toBe(200)
      expect(page.body).toBe('multisite-ok\n')
      expect(readdirSync(tree.site)).toEqual([])
    })
  }, 60_000)

  it('starts a pre-move site when site/current is already present', async (ctx) => {
    skipWithoutDocker(ctx)
    await withNginx(true, (tree) => {
      const release = join(tree.site, 'releases', 'live')
      writeMaps(release)
      writeFileSync(join(release, 'index.html'), 'legacy-ok\n')
      symlinkSync('releases/live', join(tree.site, 'current'))
    }, async (_tree, name) => {
      await expectStillRunning(name)
      const page = answer(name)
      expect(page.status).toBe(200)
      expect(page.body).toBe('legacy-ok\n')
    })
  }, 60_000)

  it('exits when the pre-move site/current is missing on a read-only site dir', async (ctx) => {
    skipWithoutDocker(ctx)
    await withNginx(true, () => {}, async (tree, name) => {
      const start = Date.now()
      let state = stateOf(name)
      while (state.status !== 'exited' && Date.now() - start < 8000) {
        await sleep(200)
        state = stateOf(name)
      }
      expect(state.status).toBe('exited')
      expect(state.code).not.toBe(0)
      const logs = logsOf(name)
      expect(logs).toContain('site/current is missing and the site volume is not writable.')
      expect(logs).toContain('The installer should create an empty bootstrap release (see prepareInstallDir).')
      expect(readdirSync(tree.site)).toEqual([])
    })
  }, 60_000)

  it('bootstraps a pre-move site/current on a writable site dir and starts', async (ctx) => {
    skipWithoutDocker(ctx)
    await withNginx(false, () => {}, async (tree, name) => {
      await expectStillRunning(name)
      expect(readlinkSync(join(tree.site, 'current'))).toBe('releases/.bootstrap')
      for (const map of maps) expect(readFileSync(join(tree.site, 'releases', '.bootstrap', map), 'utf8')).toBe('')
      // An empty release has no index, so the directory request is refused. The status line is nginx answering.
      expect(answer(name).status).toBe(403)
    })
  }, 60_000)
})
