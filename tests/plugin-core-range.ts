// Fixture ranges that follow this checkout's core, so a package.json bump does not strand the tests.
import { coreRangeFor } from '../shared/plugins/semver'

export const fixtureCoreRange = coreRangeFor('0.1.0')
export const headingCoreRange = coreRangeFor('0.1.1')
export const syntaxCoreRange = coreRangeFor('0.3.1')
export const endpointCoreRange = coreRangeFor('0.4.0')
