import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const cwd = fileURLToPath(new URL('.', import.meta.url))
export const env = {
  ...process.env,
  PATH: [process.env.PATH, join(homedir(), '.blood/bin'), join(homedir(), '.systole/bin')].join(delimiter)
}
export const executable = join(cwd, '.systole', process.platform === 'win32' ? 'host.exe' : 'host')
