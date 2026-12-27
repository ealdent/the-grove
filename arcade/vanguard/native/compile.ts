import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { cwd, env, executable } from './tools.ts'

const options = { cwd, env, stdio: 'inherit' } as const
execFileSync('blood', ['pkg', 'fetch', '--frozen'], options)
mkdirSync(dirname(executable), { recursive: true })
if (process.argv.includes('--test')) execFileSync('blood', ['test'], options)
execFileSync('blood', ['build', '--dev', '--opt', '1', '-o', executable], options)
