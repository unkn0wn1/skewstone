// Layer boundaries and the size caps in ARCHITECTURE.md. Style rules belong to ADR 0040.
import boundaries from 'eslint-plugin-boundaries'
import tseslint from 'typescript-eslint'
import vueParser from 'vue-eslint-parser'

const product = ['app/**/*.{ts,vue}', 'server/**/*.ts', 'shared/**/*.ts', 'scripts/**/*.ts']

const callRules = [
  {
    // can(actor, action) is the role table. A one-argument .can() is useCapabilities(), the list the server sent.
    selector: 'CallExpression[callee.name=/^(can|canOnSite|requireCan|atLeast|effectiveRole)$/], CallExpression[callee.property.name=/^(canOnSite|requireCan|atLeast|effectiveRole)$/], CallExpression[callee.property.name="can"][arguments.length!=1]',
    message: 'Permission checks belong in server/services/policy.',
  },
  {
    selector: 'MemberExpression[property.name="isOperator"]',
    message: 'isOperator is read only in server/services/policy.',
  },
  {
    selector: 'BinaryExpression[operator=/^(?:===|!==|==|!=)$/][left.property.name="role"][right.type="Literal"], BinaryExpression[operator=/^(?:===|!==|==|!=)$/][right.property.name="role"][left.type="Literal"]',
    message: 'Roles are compared only in server/services/policy.',
  },
]

const displayCalls = [
  ...callRules,
  {
    selector: 'CallExpression[callee.name=/^(api|\\$fetch|useFetch|fetch)$/], CallExpression[callee.property.name=/^(api|\\$fetch|useFetch|fetch)$/]',
    message: 'Pages and components go through a composable. The composable calls api().',
  },
]

const drizzleBan = {
  paths: [
    { name: 'drizzle-orm', message: 'drizzle-orm is imported by server/repos and server/db only.' },
    { name: 'drizzle-orm/better-sqlite3', message: 'The database driver is imported by server/db only.' },
  ],
  patterns: [
    { group: ['**/db/schema', '**/db/schema.ts', '**/db/client', '**/db/client.ts', '**/db/schema.js', '**/db/client.js'], message: 'The schema and the db client are imported by server/repos and server/db only.' },
  ],
}

const appBan = {
  patterns: [
    { group: ['**/app/**', '~/**', '\\#app', '\\#app/**', '@@/**', '@/**'], message: 'server and shared do not import app/.' },
  ],
}

const dynamicApp = {
  selector: 'ImportExpression[source.value=/^(?:\\.\\.\\/)+app\\/|^~\\/|^#app(?:\\/|$)|^@@\\/|^@\\//]',
  message: 'server and shared do not import app/.',
}

const dynamicDrizzle = {
  selector: 'ImportExpression[source.value=/^drizzle-orm(?:\\/|$)|(?:^|\\/)db\\/(?:schema|client)(?:\\.ts)?$/]',
  message: 'drizzle-orm, the schema and the db client are imported by server/repos and server/db only.',
}

const file = (type, pattern) => ({ type, pattern, mode: 'full' })

const elements = [
  file('api-client', 'app/utils/api.ts'),
  { type: 'composable', pattern: 'app/composables/**' },
  { type: 'page', pattern: 'app/pages/**' },
  { type: 'component', pattern: 'app/components/**' },
  { type: 'client', pattern: 'app/**' },
  file('http-helper', 'server/utils/api.ts'),
  file('rest-router', 'server/utils/rest-router.ts'),
  file('error-catalog', 'server/services/agent/error-catalog.ts'),
  { type: 'server-util', pattern: 'server/utils/**' },
  { type: 'repo', pattern: 'server/repos/**' },
  { type: 'db', pattern: 'server/db/**' },
  file('service-kernel', 'server/services/errors.ts'),
  file('service-kernel', 'server/services/context.ts'),
  { type: 'policy', pattern: 'server/services/policy/**' },
  { type: 'operation', pattern: 'server/services/ops/*/**' },
  { type: 'ops-core', pattern: 'server/services/ops/**' },
  file('principal', 'server/services/agent/principal.ts'),
  file('front-door', 'server/services/agent/operations.ts'),
  file('rest-routes', 'server/services/agent/rest-routes.ts'),
  file('openapi-doc', 'server/services/agent/openapi.ts'),
  file('agent-docs', 'server/services/agent/docs-gen.ts'),
  { type: 'theme', pattern: 'server/theme/**' },
  { type: 'oauth', pattern: 'server/services/oauth/**' },
  { type: 'domain', pattern: 'server/services/**' },
  { type: 'transport', pattern: 'server/{api,routes,middleware,plugins}/**' },
  { type: 'script', pattern: 'scripts/**' },
  { type: 'shared', pattern: 'shared/**' },
]

const allow = [
  { from: 'shared', allow: ['shared'] },
  { from: 'api-client', allow: ['client', 'shared'] },
  { from: 'composable', allow: ['composable', 'api-client', 'client', 'shared'] },
  { from: 'page', allow: ['page', 'component', 'composable', 'client', 'shared'] },
  { from: 'component', allow: ['component', 'composable', 'client', 'shared'] },
  { from: 'client', allow: ['client', 'composable', 'component', 'api-client', 'shared'] },
  { from: 'transport', allow: ['transport', 'front-door', 'http-helper', 'principal', 'rest-router', 'openapi-doc', 'oauth', 'shared'] },
  { from: 'http-helper', allow: ['http-helper', 'server-util', 'shared'] },
  { from: 'server-util', allow: ['server-util', 'http-helper', 'shared'] },
  { from: 'rest-router', allow: ['rest-router', 'front-door', 'principal', 'service-kernel', 'error-catalog', 'rest-routes'] },
  { from: 'repo', allow: ['repo', 'db', 'shared'] },
  { from: 'db', allow: ['db', 'shared'] },
  { from: 'service-kernel', allow: ['service-kernel', 'shared'] },
  { from: 'policy', allow: ['policy', 'repo', 'service-kernel', 'principal', 'ops-core', 'shared'] },
  { from: 'operation', allow: ['operation', 'domain', 'oauth', 'repo', 'ops-core', 'shared'] },
  { from: 'ops-core', allow: ['ops-core', 'operation', 'policy', 'domain', 'service-kernel', 'principal', 'shared'] },
  { from: 'principal', allow: ['principal', 'domain', 'service-kernel', 'db', 'shared'] },
  { from: 'front-door', allow: ['front-door', 'ops-core', 'principal', 'service-kernel', 'error-catalog', 'shared'] },
  { from: 'rest-routes', allow: ['rest-routes', 'front-door', 'ops-core'] },
  { from: 'error-catalog', allow: ['error-catalog', 'service-kernel'] },
  { from: 'openapi-doc', allow: ['openapi-doc', 'front-door', 'rest-routes', 'domain', 'shared'] },
  { from: 'agent-docs', allow: ['agent-docs', 'front-door', 'openapi-doc', 'domain', 'shared'] },
  { from: 'theme', allow: ['theme', 'shared'] },
  { from: 'oauth', allow: ['oauth', 'domain', 'repo', 'service-kernel', 'principal', 'shared', 'server-util'] },
  { from: 'domain', allow: ['domain', 'oauth', 'repo', 'policy', 'service-kernel', 'principal', 'error-catalog', 'theme', 'shared'] },
  { from: 'script', allow: ['script', 'shared'] },
]

/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    ignores: ['node_modules/**', '.nuxt/**', '.output/**', 'dist/**', 'docs-site/**', 'vendor/**', 'spikes/**', 'packages/**', 'tests/**', 'coverage/**', 'playwright-report/**', 'test-results/**', '**/*.d.ts', 'server/services/fonts-data.ts'],
  },
  {
    files: product,
    plugins: { boundaries },
    settings: {
      'boundaries/elements': elements,
      'boundaries/dependency-nodes': ['import', 'dynamic-import', 'export'],
      'import/resolver': { typescript: { alwaysTryTypes: true, project: './tsconfig.tools.json' } },
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { sourceType: 'module', ecmaVersion: 'latest' },
    },
    rules: {
      'boundaries/element-types': ['error', { default: 'disallow', rules: allow }],
    },
  },
  {
    files: product,
    rules: {
      'max-lines': ['error', { max: 400, skipBlankLines: false, skipComments: false }],
      'max-lines-per-function': ['error', { max: 80 }],
      complexity: ['error', { max: 20 }],
    },
  },
  {
    files: ['**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        sourceType: 'module',
        extraFileExtensions: ['.vue'],
      },
    },
  },
  {
    files: ['server/**/*.ts', 'shared/**/*.ts'],
    ignores: ['server/repos/**', 'server/db/**', 'server/services/policy/**', 'shared/roles.ts', 'shared/blocks/fields.ts'],
    rules: { 'no-restricted-syntax': ['error', ...callRules, dynamicApp, dynamicDrizzle] },
  },
  {
    files: ['server/services/policy/**', 'shared/roles.ts'],
    rules: { 'no-restricted-syntax': ['error', dynamicApp, dynamicDrizzle] },
  },
  {
    files: ['server/repos/**', 'server/db/**'],
    rules: { 'no-restricted-syntax': ['error', ...callRules, dynamicApp] },
  },
  {
    files: ['shared/blocks/fields.ts'],
    rules: { 'no-restricted-syntax': ['error', ...callRules, dynamicApp, dynamicDrizzle, { selector: 'ImportExpression[source.value=/^vue(?:\\/|$)/]', message: 'shared/blocks/fields.ts does not import vue.' }] },
  },
  {
    files: ['app/**/*.{ts,vue}', 'scripts/**/*.ts'],
    ignores: ['app/pages/**', 'app/components/**', 'app/layouts/**', 'app/app.vue', 'app/error.vue'],
    rules: { 'no-restricted-syntax': ['error', ...callRules, dynamicDrizzle] },
  },
  {
    files: ['app/pages/**', 'app/components/**', 'app/layouts/**', 'app/app.vue', 'app/error.vue'],
    rules: { 'no-restricted-syntax': ['error', ...displayCalls, dynamicDrizzle] },
  },
  {
    files: ['app/**', 'scripts/**'],
    rules: { 'no-restricted-imports': ['error', drizzleBan] },
  },
  {
    files: ['app/**'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [
          ...drizzleBan.paths,
          { name: '#shared/roles', importNames: ['can', 'canOnSite', 'atLeast', 'effectiveRole', 'actorOf'], allowTypeImports: true, message: 'The browser reads the capability list the server sends. Use useCapabilities().' },
        ],
        patterns: [
          ...drizzleBan.patterns,
          { group: ['**/shared/roles', '**/shared/roles.ts'], importNames: ['can', 'canOnSite', 'atLeast', 'effectiveRole', 'actorOf'], allowTypeImports: true, message: 'The browser reads the capability list the server sends. Use useCapabilities().' },
        ],
      }],
    },
  },
  {
    files: ['server/**', 'shared/**'],
    ignores: ['server/repos/**', 'server/db/**', 'shared/blocks/fields.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: drizzleBan.paths, patterns: [...drizzleBan.patterns, ...appBan.patterns] }] },
  },
  {
    files: ['server/repos/**', 'server/db/**'],
    rules: { 'no-restricted-imports': ['error', appBan] },
  },
  {
    files: ['shared/blocks/fields.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [...drizzleBan.paths, { name: 'vue', message: 'shared/blocks/fields.ts does not import vue.' }],
        patterns: [...drizzleBan.patterns, ...appBan.patterns, { group: ['vue', 'vue/**'], message: 'shared/blocks/fields.ts does not import vue.' }],
      }],
    },
  },
]
