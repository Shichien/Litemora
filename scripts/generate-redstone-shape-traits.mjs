import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

// Reports emitted by the vanilla BlockTraitsReport oracle and data generator.
const directory = process.argv[2]
if (!directory)
  throw new Error('Usage: node scripts/generate-redstone-shape-traits.mjs <reports-directory>')
const blocks = JSON.parse(await readFile(path.join(directory, 'blocks.json'), 'utf8'))
const traits = JSON.parse(await readFile(path.join(directory, 'block-traits.json'), 'utf8'))
const result = {}
for (const [name, block] of Object.entries(blocks)) {
  const value = state => Number(traits.states[state.id].redstone_conductor) | (traits.states[state.id].full_support << 1)
  let keys = Object.keys(block.properties || {})
  for (const key of [...keys]) {
    const remaining = keys.filter(candidate => candidate !== key)
    const groups = new Map()
    let removable = true
    for (const state of block.states) {
      const signature = remaining.map(key => state.properties[key]).join(',')
      if (groups.has(signature) && groups.get(signature) !== value(state)) {
        removable = false
        break
      }
      groups.set(signature, value(state))
    }
    if (removable)
      keys = remaining
  }
  const defaults = block.states.find(state => state.default)?.properties || {}
  result[name.replace('minecraft:', '')] = keys.length
    ? [keys, keys.map(key => defaults[key]), Object.fromEntries(block.states.map(state => [keys.map(key => state.properties[key]).join(','), value(state)]))]
    : value(block.states[0])
}
await writeFile(new URL('../src/js/generated/redstone-shape-traits.js', import.meta.url), `// Generated from vanilla ${traits.version} blocks.json and block-traits.json.\n// Bits: conductor, then full support in west/east/down/up/north/south order.\nexport default ${JSON.stringify(result)}\n`)
