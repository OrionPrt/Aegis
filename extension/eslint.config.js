import { globalIgnores } from 'eslint/config'
import frontendConfig from '../frontend/eslint.config.js'

export default [globalIgnores(['dist-e2e', 'test-results']), ...frontendConfig]
