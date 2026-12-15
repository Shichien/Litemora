import { isAxiomBlueprint } from './schematic-extra-formats.js'
import { encodeRendererBlockStates, encodeRendererPalette, encodeRendererSpongeBlocks } from './schematic-renderer-encode.js'

// Nucleation expects the older field names. Replace only the palette payloads
// in the renderer's copy, preserving inventory, entities and pending ticks.
function adaptLitematicPalettes(raw, parsed, regions, schematic) {
  const chunks = []
  for (const [name, region] of Object.entries(regions)) {
    const restored = schematic?.regions[name]
    if (restored && schematic.restoredRedstoneRegions.has(restored)) {
      for (const [tag, data] of [
        ['BlockStatePalette', encodeRendererPalette(Object.values(restored.palette).map(state => ({ Name: state.name, Properties: state.properties })))],
        ['BlockStates', encodeRendererBlockStates(restored.blockData)],
      ]) {
        const [start, end] = parsed.value.Regions.value[name].value[tag].range
        chunks.push({ start, end, data })
      }
      continue
    }
    const entries = region.BlockStatePalette
    if (!entries?.some(entry => typeof entry === 'string' || entry.id !== undefined))
      continue
    const [start, end] = parsed.value.Regions.value[name].value.BlockStatePalette.range
    chunks.push({ start, end, data: encodeRendererPalette(entries) })
  }
  return replacePayloads(raw, chunks)
}

function replacePayloads(raw, chunks) {
  let offset = 0
  if (!chunks.length)
    return raw
  const result = new Uint8Array(chunks.reduce((size, { start, end, data }) => size + data.length - (end - start), raw.length))
  let written = 0
  for (const { start, end, data } of chunks.sort((a, b) => a.start - b.start)) {
    result.set(raw.subarray(offset, start), written)
    written += start - offset
    result.set(data, written)
    written += data.length
    offset = end
  }
  result.set(raw.subarray(offset), written)
  return result
}

/** Adapt formats unsupported by nucleation, preserving the original upload. */
export async function prepareSchematicRendererBuffer(buffer) {
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength)
    return buffer
  const pakoModule = await import('pako')
  const pako = pakoModule.default || pakoModule
  let raw = new Uint8Array(buffer)
  let needsConversion = isAxiomBlueprint(buffer)
  if (!needsConversion) {
    if (raw[0] !== 0x0A)
      raw = pako.inflate(raw)
    const { parseNbt, simplifyNbt } = await import('./nbt-browser.js')
    const { parsed } = await parseNbt(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), { trackTag: ['BlockStatePalette', 'BlockStates', 'Palette', 'BlockData', 'Data'] })
    const parsedRoot = simplifyNbt(parsed)
    const root = parsedRoot.Schematic || parsedRoot
    if (parsedRoot.Regions) {
      const hasWire = Object.values(parsedRoot.Regions).some(region => region.BlockStatePalette?.some(state => (typeof state === 'string' ? state : state.Name ?? state.id) === 'minecraft:redstone_wire'))
      let schematic
      if (hasWire) {
        const { default: service } = await import('./schematic-service.js')
        schematic = await service.parseArrayBuffer(buffer, { remember: false })
      }
      raw = adaptLitematicPalettes(raw, parsed, parsedRoot.Regions, schematic)
    }
    if (root.Palette || root.Blocks?.Palette) {
      const entries = root.Palette || root.Blocks.Palette
      if (Object.keys(entries).some(state => state.startsWith('minecraft:redstone_wire'))) {
        const { default: service } = await import('./schematic-service.js')
        const schematic = await service.parseArrayBuffer(buffer, { remember: false })
        if (schematic.restoredRedstoneRegions.size) {
          const region = Object.values(schematic.regions)[0]
          const encoded = encodeRendererSpongeBlocks(region)
          const tags = parsed.value.Schematic?.value || parsed.value
          const blockTags = tags.Blocks?.value.Palette ? tags.Blocks.value : tags
          const chunks = [['Palette', encoded.palette], [blockTags.Data ? 'Data' : 'BlockData', encoded.data]].map(([key, data]) => {
            const [start, end] = blockTags[key].range
            return { start, end, data }
          })
          raw = replacePayloads(raw, chunks)
        }
      }
    }
    needsConversion = Boolean((root.Blocks && root.Data && !root.Palette) || (root.Palette && root.Version === 1))
  }
  if (needsConversion) {
    const { default: service } = await import('./schematic-service.js')
    const { encodeRendererLitematic } = await import('./schematic-renderer-encode.js')
    const schematic = await service.parseArrayBuffer(buffer, { remember: false })
    // Sponge's origin is applied by the runtime bridge; the renderer uses zero.
    if (schematic.format === 'schem') {
      for (const region of Object.values(schematic.regions))
        region.position = { x: 0, y: 0, z: 0 }
    }
    raw = encodeRendererLitematic(schematic)
  }
  const compressed = pako.gzip(raw)
  return compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength)
}
