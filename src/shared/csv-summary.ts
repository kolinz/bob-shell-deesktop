type Column = { label: string; count: number; mean: number; min: number; max: number }

export function summarizeCsv(text: string) {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let state: 'plain' | 'quoted' | 'closed' = 'plain'
  text = text.replace(/^\uFEFF/, '')
  const field = () => {
    row.push(cell)
    if (row.length > 200) throw new Error('CSVの列数が集計上限を超えています。')
    cell = ''
    state = 'plain'
  }
  const line = () => {
    field()
    if (row.length > 1 || row[0].trim()) rows.push(row)
    row = []
  }
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (state === 'quoted') {
      if (char !== '"') cell += char
      else if (text[index + 1] === '"') { cell += '"'; index++ }
      else state = 'closed'
    } else if (char === ',') field()
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++
      line()
    } else if (char === '"' && !cell && state === 'plain') state = 'quoted'
    else if (char === '"' || state === 'closed') throw new Error('CSVの引用符を確認してください。')
    else cell += char
  }
  if (state === 'quoted') throw new Error('CSVの引用符を確認してください。')
  if (cell || row.length || state === 'closed') line()
  const [header, ...data] = rows
  if (!header || !header.some(value => value.trim())) throw new Error('CSVに見出し行がありません。')
  if (data.some(values => values.length !== header.length)) throw new Error('CSVの列数が行によって異なります。')
  const columns: Column[] = []
  for (const [index, label] of header.entries()) {
    const column: Column = { label: label.trim() || `列 ${index + 1}`, count: 0, mean: 0, min: Infinity, max: -Infinity }
    let numeric = true
    for (const values of data) {
      const value = values[index].trim()
      if (!value) continue
      const number = Number(value)
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(number)) {
        numeric = false
        break
      }
      column.count++
      column.mean = column.mean * ((column.count - 1) / column.count) + number / column.count
      column.min = Math.min(column.min, number)
      column.max = Math.max(column.max, number)
    }
    if (numeric && column.count && Number.isFinite(column.mean)) columns.push(column)
  }
  return { rows: data.length, columnCount: header.length, columns }
}
