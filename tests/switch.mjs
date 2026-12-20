import { readFileSync, writeFileSync } from 'node:fs'
import { variants } from '../mutations.mjs'
const names = process.argv
  .slice(2)
  .flatMap((a) => a.split(','))
  .filter((k) => k !== 'clean')
for (const k of names) {
  if (!Object.hasOwn(variants, k)) throw Error('Select clean or ' + Object.keys(variants).join(', '))
  const [file, from] = variants[k]
  if (readFileSync('public/' + file, 'utf8').split(from).length !== 2)
    throw Error('Patch missing or ambiguous: ' + k)
}
writeFileSync('.variant', names.join(','))
console.log('Lab only · ' + (names.join(', ') || 'clean') + ' · reload clients')
