export const maxDustPower = 15

// Look back for a straight tile if the next repeater would land on a corner.
export function planRailRepeaters(tiles, initialPower = maxDustPower) {
  const repeaters = new Set()
  let start = 0
  let range = initialPower
  while (tiles.length - start > range) {
    let index = start + range
    while (index >= start && tiles[index].shape === 'corner')
      index--
    if (index < start)
      throw new RangeError('No straight cell available to restore redstone power')
    repeaters.add(index)
    start = index + 1
    range = maxDustPower
  }
  return repeaters
}

// Each side torch occupies two consecutive cells: its support and the torch.
// Invert twice so the following gate sees the same input on every viewport.
export function planRailDevices(tiles, initialPower = maxDustPower) {
  const first = tiles.findIndex(tile => tile.shape === 'vertical')
  const length = tiles.findLastIndex(tile => tile.shape === 'vertical') - first + 1
  const inverters = new Set()
  if (length < 10)
    return { inverters, repeaters: planRailRepeaters(tiles, initialPower) }

  // Leave dust between each torch and its neighbors, including on narrow screens.
  const inset = Math.floor((length - 1) / 5)
  let upper = first + inset
  const lower = first + length - inset - 2
  const repeaters = planRailRepeaters(tiles.slice(0, upper), initialPower)
  // A torch can already restore a weak signal. If a repeater would touch
  // its support, put the support there instead and leave the dust connected.
  if (repeaters.delete(upper - 1))
    upper--
  inverters.add(upper)
  inverters.add(lower)

  // Recompute attenuation from each torch. Center a repeater on shorter
  // inverted runs, and space them by the normal dust limit on longer ones.
  const middleStart = upper + 2
  const middleLength = lower - middleStart
  const count = Math.max(1, Math.floor(middleLength / (maxDustPower + 1)))
  for (let i = 1; i <= count; i++) {
    // Space the supports evenly, including the two partial runs at either end.
    repeaters.add(middleStart + Math.floor(i * middleLength / (count + 1)))
  }
  for (const i of planRailRepeaters(tiles.slice(lower + 2))) {
    repeaters.add(lower + 2 + i)
  }
  return { inverters, repeaters }
}

export function railPower(tiles, repeaters, initialPower, inverters = new Set()) {
  let power = initialPower
  let previous = initialPower
  return tiles.map((_, index) => {
    // The solid block receives power without the extra attenuation of dust.
    if (inverters.has(index))
      return previous
    const torch = inverters.has(index - 1)
    if (torch || repeaters.has(index)) {
      const active = torch ? previous === 0 : previous > 0
      power = active ? maxDustPower : 0
      previous = power
    }
    else {
      previous = power
      power = Math.max(0, power - 1)
    }
    return previous
  })
}

// Anchor positions are measured from the same overlay, so a vertical run across
// two sections is rounded to cells just once. Corners each consume one cell.
export function layoutRail(points, width, tile) {
  const lamp = points.at(-1)
  const edge = Math.round((lamp.left + lamp.right) / 2)
  const half = tile / 2
  return points.slice(1).map((end, index) => {
    const start = points[index]
    const left = index % 2 === 0
    const x = left ? edge : width - edge
    const y1 = Math.round(start.y)
    const y2 = Math.round(end.y)
    const tiles = []
    function straight(from, to, rowY) {
      const horizontal = rowY !== undefined
      const length = Math.abs(to - from)
      const count = Math.max(1, Math.round(length / tile))
      const angle = horizontal ? (to < from ? 180 : 0) : 90
      for (let i = 0; i < count; i++) {
        const a = Math.round(from + (to - from) * i / count)
        const b = Math.round(from + (to - from) * (i + 1) / count)
        const pos = Math.min(a, b)
        const size = Math.abs(b - a)
        tiles.push(horizontal
          ? { shape: 'across', angle, left: pos, top: rowY - half, width: size, height: tile }
          : { shape: 'vertical', angle, left: x - half, top: pos, width: tile, height: size })
      }
    }
    const corner = (y, angle) => tiles.push({ shape: 'corner', angle, left: x - half, top: y - half, width: tile, height: tile })
    const inside = x + (left ? half : -half)
    straight(left ? start.left : start.right, inside, y1)
    corner(y1, left ? 0 : 90)
    const terminal = end === lamp
    straight(y1 + half, y2 - half)
    if (!terminal) {
      corner(y2, left ? -90 : 180)
      straight(inside, left ? end.left : end.right, y2)
    }
    return tiles
  })
}
