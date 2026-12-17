import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import {
  sanitizeFileName,
  replaceFileName,
  getFolderName,
  getUniqueName
} from './fileName'

/** 给 Promise 加超时保护：JSBridge 调用挂起时不至于让整批任务卡死。 */
function withTimeout<T>(promise: Promise<T>, ms: number, label = ''): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label || '操作'}超时（${Math.round(ms / 1000)}s）`)), ms)
    promise.then(
      (v) => { clearTimeout(timer); resolve(v) },
      (e) => { clearTimeout(timer); reject(e) }
    )
  })
}

export interface DownloadConfig {
  tableId: string
  viewId: string
  attachmentFieldIds: string[]
  fileNameType: 'original' | 'field'
  fileNameFieldIds: string[]
  fileNameOrderIds?: string[]
  nameDelimiter: string
  downloadMode: 'zip' | 'individual'
  folderClassification: boolean
  /** 多级目录字段，顺序即目录层级 */
  folderLevels: { fieldId: string }[]
  /** 是否同时导出记录内容文本文件 */
  recordContent: boolean
  /** 记录内容导出格式 */
  exportFormat: 'txt' | 'md' | 'json'
  /** 要导出到记录内容中的字段 */
  exportFieldIds: string[]
  /** 是否在记录内容中显示字段名 */
  showFieldName: boolean
  /** 字段之间是否保留空行 */
  keepBlankLine: boolean
  /** 是否忽略空字段 */
  ignoreEmptyField: boolean
  /** 空字段处理方式 */
  emptyFieldHandling: 'ignore' | 'keep'
  /** 同时下载的文件并发数 */
  concurrency: number
  /** 下载执行方式：browser=浏览器 / desktop=本机客户端 */
  downloadExecution: 'browser' | 'desktop' | 'client'
  /** 导出 ef2 队列文件时，IDM 保存附件的基础本地路径 */
  ef2BasePath: string
  /** 公式字段（返回附件），会作为额外附件来源扫描 */
  formulaFieldId?: string
  /** 下载后标记：成功后写入标记字段的值 */
  markValue?: any
  /** 下载后标记 / 仅下载未标记记录 使用的字段 ID */
  markFieldId?: string
  /** 是否仅下载未标记记录 */
  onlyUnmarked?: boolean
  /** 是否下载成功后标记记录 */
  markAfterDownload?: boolean
}

export interface AttachmentItem {
  token: string
  name: string
  size: number
  type: string
  recordId: string
  fieldId: string
  order: number
  path: string
  displayName: string
  fileUrl?: string
}

export interface RecordExportItem {
  recordId: string
  path: string
  displayName: string
  order: number
  content: string
  ext: string
}

export interface FileProgress {
  index: number
  name: string
  size: number
  loaded: number
  status: 'pending' | 'downloading' | 'success' | 'failed' | 'cancelled'
  message?: string
}

export type DownloadEvent =
  | { type: 'pending'; total: number; totalBytes: number }
  | { type: 'fileProgress'; item: FileProgress }
  | { type: 'packaging'; percentage: number }
  | { type: 'error'; index: number; message: string }
  | { type: 'warn'; message: string }
  | { type: 'info'; message: string }
  | { type: 'cancelled'; partialSaved: boolean }
  | { type: 'finished' }

export type EventCallback = (event: DownloadEvent) => void

export interface IRecord {
  recordId: string
  fields: Record<string, any>
}

export interface BitableApis {
  fetchRecords: (tableId: string, viewId: string, selectedRecordIds?: string[]) => Promise<IRecord[]>
  getCellString: (tableId: string, fieldId: string, recordId: string) => Promise<string>
  getAttachmentUrl: (tableId: string, token: string, fieldId: string, recordId: string) => Promise<string>
  getCellValue?: (tableId: string, fieldId: string, recordId: string) => Promise<any>
  setCellValue?: (tableId: string, fieldId: string, recordId: string, value: any) => Promise<boolean>
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2, delayMs = 800): Promise<T> {
  let lastErr: any
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (i < retries) await new Promise((r) => setTimeout(r, delayMs))
    }
  }
  throw lastErr
}

/**
 * 并发执行：最多同时运行 limit 个异步任务，保持结果顺序与输入一致。
 * 用于把「串行下载」改为「并行下载」，大幅提升多文件场景的吞吐。
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  iterator: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let cursor = 0
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++
      results[i] = await iterator(items[i], i)
    }
  }
  const n = Math.max(1, Math.min(limit || 1, items.length))
  await Promise.all(Array.from({ length: n }, () => worker()))
  return results
}

export class AttachmentDownloader {
  private config: DownloadConfig
  private apis: BitableApis
  private listeners: EventCallback[] = []
  private cellList: AttachmentItem[] = []
  private recordList: RecordExportItem[] = []
  private usedNames = new Set<string>()
  private zipName: string
  private fieldMap: Map<string, string> = new Map()
  /** 取消标志：cancel() 后所有正在进行的任务应尽快停止 */
  private cancelled = false
  /** 预览阶段已拉取的记录缓存，导出阶段直接复用，避免重复请求飞书接口拖慢速度 */
  private recordsCache?: { key: string; records: any[] }
  /** 已成功下载的字节缓存（按 order），供失败项重试后重新打包 ZIP */
  private blobCache = new Map<number, Blob>()

  constructor(config: DownloadConfig, apis: BitableApis, zipName: string, fieldMap?: Map<string, string>) {
    this.config = config
    this.apis = apis
    this.zipName = zipName
    if (fieldMap) this.fieldMap = fieldMap
  }

  on(event: EventCallback) {
    this.listeners.push(event)
  }

  /** 请求取消当前下载/导出。已发起的取链/拉取会尽快中止。 */
  cancel() {
    this.cancelled = true
  }

  private emit(event: DownloadEvent) {
    this.listeners.forEach((fn) => fn(event))
  }

  private isCancelled() {
    return this.cancelled
  }

  async start(selectedRecordIds?: string[]) {
    this.usedNames.clear()
    this.blobCache.clear()
    this.cellList = []
    this.recordList = []
    this.emit({ type: 'info', message: '正在读取记录...' })

    const records = await this.apis.fetchRecords(
      this.config.tableId,
      this.config.viewId,
      selectedRecordIds
    )
    if (this.isCancelled()) {
      this.emit({ type: 'cancelled', partialSaved: false })
      this.emit({ type: 'finished' })
      return
    }

    // 「仅下载未标记记录」过滤
    const filtered = await this.filterUnmarkedRecords(records)
    this.buildLists(filtered)
    await this.applyFileNames()
    await this.applyFolderPath()

    const total = this.cellList.length + this.recordList.length
    if (total === 0) {
      this.emit({ type: 'info', message: '没有需要下载的内容。' })
      this.emit({ type: 'finished' })
      return
    }

    const totalBytes =
      this.cellList.reduce((sum, c) => sum + (c.size || 0), 0) +
      this.recordList.reduce((sum, r) => sum + this.recordSize(r.content), 0)

    this.emit({ type: 'pending', total, totalBytes })

    try {
      if (this.config.downloadMode === 'zip') {
        await this.downloadAsZip()
      } else {
        await this.downloadIndividual()
      }
      // 下载成功后写回标记字段
      await this.markDownloadedRecords()
    } catch (err: any) {
      this.emit({ type: 'warn', message: err?.message || '下载过程出现错误' })
    } finally {
      if (this.cancelled) {
        this.emit({ type: 'cancelled', partialSaved: true })
      }
      this.emit({ type: 'finished' })
    }
  }

  private buildCells(records: IRecord[]) {
    // 公式字段（返回附件）作为额外附件来源，去重后一并扫描
    const fieldIds = [...this.config.attachmentFieldIds]
    if (this.config.formulaFieldId && !fieldIds.includes(this.config.formulaFieldId)) {
      fieldIds.push(this.config.formulaFieldId)
    }
    for (const record of records) {
      for (const fieldId of fieldIds) {
        const cell = record.fields[fieldId]
        if (!Array.isArray(cell)) continue
        for (const att of cell) {
          if (!att?.token || !att?.name) continue
          this.cellList.push({
            token: att.token,
            name: sanitizeFileName(att.name),
            size: att.size || 0,
            type: att.type || '',
            recordId: record.recordId,
            fieldId,
            order: 0,
            path: '',
            displayName: sanitizeFileName(att.name)
          })
        }
      }
    }
  }

  private buildRecordExports(records: IRecord[]) {
    if (!this.config.recordContent || this.config.exportFieldIds.length === 0) return
    let order = 1
    for (const record of records) {
      const content = this.buildRecordContent(record)
      if (!content) continue
      const ext =
        this.config.exportFormat === 'md' ? '.md' : this.config.exportFormat === 'json' ? '.json' : '.txt'
      this.recordList.push({
        recordId: record.recordId,
        path: '',
        displayName: `记录内容${ext}`,
        order: order++,
        content,
        ext
      })
    }
  }

  private buildLists(records: IRecord[]) {
    this.cellList = []
    this.recordList = []
    this.buildCells(records)
    this.buildRecordExports(records)
    // 分配稳定且唯一的序号，便于并发下载时进度/日志定位
    let i = 1
    for (const c of this.cellList) c.order = i++
    for (const r of this.recordList) r.order = i++
  }

  /** 判断标记字段的值是否表示「已标记」 */
  private isMarked(value: any): boolean {
    if (value === true) return true
    if (typeof value === 'string') return value.trim().length > 0
    if (typeof value === 'number') return value !== 0
    if (Array.isArray(value)) return value.length > 0
    if (value && typeof value === 'object') {
      if ('text' in value) return String((value as any).text || '').trim().length > 0
      if ('checked' in value) return !!(value as any).checked
      return true
    }
    return false
  }

  /**
   * 「仅下载未标记记录」：按标记字段过滤掉已标记的记录。
   * 通过 getCellValue 读取每个记录的标记值（API 不可用时不过滤）。
   */
  private async filterUnmarkedRecords(records: IRecord[]): Promise<IRecord[]> {
    const { onlyUnmarked, markFieldId } = this.config
    if (!onlyUnmarked || !markFieldId || !this.apis.getCellValue) return records
    const kept = await Promise.all(
      records.map(async (r) => {
        try {
          const value = await this.apis.getCellValue!(this.config.tableId, markFieldId, r.recordId)
          return this.isMarked(value) ? null : r
        } catch {
          return r // 读取失败时保守处理：保留记录
        }
      })
    )
    return kept.filter((r): r is IRecord => !!r)
  }

  /** 「下载后标记」：对有成功下载附件的记录写入标记值 */
  private async markDownloadedRecords() {
    const { markAfterDownload, markFieldId, markValue } = this.config
    if (!markAfterDownload || !markFieldId || !this.apis.setCellValue) return
    const markedRecordIds = new Set<string>()
    for (const cell of this.cellList) {
      if (this.blobCache.has(cell.order)) markedRecordIds.add(cell.recordId)
    }
    if (markedRecordIds.size === 0) return
    this.emit({ type: 'info', message: `正在标记 ${markedRecordIds.size} 条已下载记录...` })
    for (const recordId of markedRecordIds) {
      try {
        await this.apis.setCellValue(this.config.tableId, markFieldId, recordId, markValue ?? true)
      } catch {
        /* 单条标记失败不影响整体 */
      }
    }
  }

  private buildRecordContent(record: IRecord): string {
    const { exportFormat, exportFieldIds, showFieldName, keepBlankLine, ignoreEmptyField, emptyFieldHandling } = this.config
    const lines: string[] = []
    const jsonObj: Record<string, string> = {}

    for (const fieldId of exportFieldIds) {
      const fieldName = this.fieldMap.get(fieldId) || fieldId
      const rawValue = record.fields[fieldId]
      // 简单文本化：数组取第一个文本，对象取 name，其他直接 toString
      let value = ''
      if (Array.isArray(rawValue) && rawValue.length > 0) {
        value = String(rawValue[0]?.text ?? rawValue[0]?.name ?? rawValue[0] ?? '')
      } else if (rawValue && typeof rawValue === 'object') {
        value = String(rawValue.text ?? rawValue.name ?? '')
      } else if (rawValue != null) {
        value = String(rawValue)
      }

      const isEmpty = value.trim() === ''
      if (isEmpty && ignoreEmptyField && emptyFieldHandling === 'ignore') {
        continue
      }

      if (exportFormat === 'json') {
        jsonObj[fieldName] = value
      } else {
        // txt / md
        if (showFieldName) {
          lines.push(`${fieldName}：${value}`)
        } else {
          lines.push(value)
        }
        if (keepBlankLine) {
          lines.push('')
        }
      }
    }

    if (exportFormat === 'json') {
      return JSON.stringify(jsonObj, null, 2)
    }
    // 如果最后多了一个空行，去掉
    if (keepBlankLine && lines.length > 0 && lines[lines.length - 1] === '') {
      lines.pop()
    }
    return lines.join('\n')
  }

  private async applyFileNames() {
    const { fileNameType, fileNameFieldIds, fileNameOrderIds, nameDelimiter } = this.config
    if (fileNameType === 'original') {
      // 记录内容文件仍需按记录重命名
      await this.applyRecordDisplayNames()
      return
    }

    if (fileNameFieldIds.length === 0) {
      await this.applyRecordDisplayNames()
      return
    }

    const orderedIds =
      fileNameOrderIds && fileNameOrderIds.length > 0
        ? fileNameOrderIds.filter((id) => fileNameFieldIds.includes(id))
        : fileNameFieldIds

    // 先给每个记录计算一次文件名，避免重复请求
    const recordNameMap = new Map<string, string>()
    const records = new Set([...this.cellList, ...this.recordList].map((i) => i.recordId))
    for (const recordId of records) {
      const names = await Promise.all(
        orderedIds.map((fieldId) =>
          this.apis.getCellString(this.config.tableId, fieldId, recordId)
        )
      )
      const joined = names.filter(Boolean).join(nameDelimiter || '-')
      recordNameMap.set(recordId, joined)
    }

    for (const cell of this.cellList) {
      const base = recordNameMap.get(cell.recordId)
      if (base) {
        cell.displayName = replaceFileName(cell.name, base, '未命名')
      }
    }

    for (const rec of this.recordList) {
      const base = recordNameMap.get(rec.recordId)
      if (base) {
        rec.displayName = `${sanitizeFileName(base)}${rec.ext}`
      }
    }
  }

  private async applyRecordDisplayNames() {
    for (const rec of this.recordList) {
      // 如果没有字段命名，使用记录 ID 后缀避免同名
      rec.displayName = `记录内容_${rec.recordId.slice(-6)}${rec.ext}`
    }
  }

  private async applyFolderPath() {
    if (this.config.downloadMode !== 'zip' || !this.config.folderClassification) return
    if (!this.config.folderLevels || this.config.folderLevels.length === 0) return

    const items = [...this.cellList, ...this.recordList]
    await Promise.all(
      items.map(async (item) => {
        const parts: string[] = []
        for (const level of this.config.folderLevels) {
          if (!level.fieldId) continue
          const raw = await this.apis.getCellString(this.config.tableId, level.fieldId, item.recordId)
          const folder = getFolderName(raw)
          if (folder) parts.push(folder)
        }
        item.path = parts.filter(Boolean).map((p) => `${p}/`).join('')
      })
    )
  }

  private async resolveUrl(cell: AttachmentItem) {
    // 关键：单个附件的 JSBridge 调用若不返回（飞书侧偶发挂起），
    // 没有超时就会让整批 mapWithConcurrency 永远等待，表现为进度卡在 0%。
    // 这里加超时，超时按失败处理并继续下一个，保证批次能推进完。
    const url = await withTimeout(
      this.apis.getAttachmentUrl(
        this.config.tableId,
        cell.token,
        cell.fieldId,
        cell.recordId
      ),
      60000,
      '获取下载链接'
    )
    if (!url) throw new Error('无法获取附件下载链接')
    cell.fileUrl = url
  }

  private async downloadBlob(
    url: string,
    totalSize: number,
    onProgress: (percentage: number, loaded: number) => void
  ): Promise<{ blob: Blob; loaded: number }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('GET', url, true)
      xhr.responseType = 'blob'
      xhr.onprogress = (e) => {
        const total = e.lengthComputable ? e.total : totalSize
        if (total > 0) {
          onProgress(Math.round((e.loaded * 100) / total), e.loaded)
        }
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          const blob: Blob = xhr.response
          resolve({ blob, loaded: blob.size })
        } else {
          reject(new Error(`下载失败，HTTP ${xhr.status}`))
        }
      }
      xhr.onerror = () => reject(new Error('网络请求失败，可能被跨域策略拦截'))
      xhr.ontimeout = () => reject(new Error('下载超时'))
      xhr.send()
    })
  }

  private recordSize(content: string): number {
    return new TextEncoder().encode(content).length
  }

  private emitFileProgress(
    index: number,
    name: string,
    size: number,
    loaded: number,
    status: FileProgress['status'],
    message?: string
  ) {
    this.emit({ type: 'fileProgress', item: { index, name, size, loaded, status, message } })
  }

  private async fetchFile(cell: AttachmentItem): Promise<Blob | null> {
    this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'downloading')
    if (this.isCancelled()) {
      this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'cancelled', '已取消')
      this.emit({ type: 'error', index: cell.order, message: '已取消' })
      return null
    }
    try {
      await withRetry(() => this.resolveUrl(cell))
      const { blob, loaded } = await withRetry(() =>
        this.downloadBlob(cell.fileUrl!, cell.size || 0, (_percentage, loadedBytes) => {
          this.emitFileProgress(cell.order, cell.displayName, cell.size, loadedBytes, 'downloading')
        })
      )
      this.emitFileProgress(cell.order, cell.displayName, cell.size, loaded, 'success')
      return blob
    } catch (err: any) {
      const msg = err?.message || '下载失败'
      this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'failed', msg)
      this.emit({ type: 'error', index: cell.order, message: msg })
      return null
    }
  }

  private async downloadIndividual() {
    const limit = Math.max(1, this.config.concurrency || 6)
    // 并发拉取所有附件字节（网络瓶颈在此并行化），下载本身仍按顺序触发以免浏览器拦截
    const blobs = await mapWithConcurrency(this.cellList, limit, (cell) => this.fetchFile(cell))

    for (let i = 0; i < this.cellList.length; i++) {
      const cell = this.cellList[i]
      const blob = blobs[i]
      if (!blob) continue
      // 缓存成功字节，供失败项重试后只用新的 blob 重新打包
      this.blobCache.set(cell.order, blob)
      const finalName = getUniqueName(cell.displayName, '', this.usedNames)
      this.triggerDownload(blob, finalName)
      // 触发浏览器下载后标记为最终成功（fetchFile 里已 success，这里不必重复）
      await new Promise((r) => setTimeout(r, 120))
    }

    for (const rec of this.recordList) {
      const blob = new Blob([rec.content], { type: 'text/plain;charset=utf-8' })
      const finalName = getUniqueName(rec.displayName, '', this.usedNames)
      this.triggerDownload(blob, finalName)
      const size = this.recordSize(rec.content)
      this.emitFileProgress(rec.order, rec.displayName, size, size, 'success')
      await new Promise((r) => setTimeout(r, 120))
    }
  }

  /** 单个 ZIP 分卷上限：超过后切成多个 ZIP，避免一次性构造超大 Blob 失败 */
  private static readonly ZIP_PART_LIMIT = 350 * 1024 * 1024

  /**
   * 分卷打包并下载。
   * 飞书 webview 内存有限，一次性把数 GB 内容构造成单个 Blob 会报
   * "Bug: can't construct the Blob"（JSZip generateAsync type:blob），
   * 因此按累计大小拆成多个 ZIP，每卷单独生成，保证都能落盘。
   */
  private async saveZipParts(entries: { path: string; blob: Blob }[], baseName: string) {
    const LIMIT = AttachmentDownloader.ZIP_PART_LIMIT
    const packs: { entries: { path: string; blob: Blob }[]; size: number }[] = []
    let current: { path: string; blob: Blob }[] = []
    let size = 0

    for (const entry of entries) {
      // 单个文件就超过上限时不塞进 ZIP，直接单独下载，避免撑爆内存
      if (entry.blob.size > LIMIT) {
        this.emit({ type: 'warn', message: `${entry.path} 超过单卷上限，已改为单独下载` })
        this.triggerDownload(entry.blob, entry.path.split('\\').pop() || '附件')
        continue
      }
      if (size > 0 && size + entry.blob.size > LIMIT) {
        packs.push({ entries: current, size })
        current = []
        size = 0
      }
      current.push(entry)
      size += entry.blob.size
    }
    if (current.length > 0) packs.push({ entries: current, size })

    if (packs.length === 0) {
      this.emit({ type: 'warn', message: '没有可打包的内容，未生成 ZIP。' })
      return
    }

    const total = packs.length
    let done = 0
    for (let i = 0; i < total; i++) {
      const name = total === 1 ? `${baseName}.zip` : `${baseName}_part${i + 1}.zip`
      this.emit({
        type: 'info',
        message: total > 1 ? `正在生成 ${name}（第 ${i + 1}/${total} 卷）...` : '正在生成 ZIP...'
      })
      await this.generateZipSafe(packs[i].entries, name, (p) => {
        const percent = ((done + p / 100) / total) * 100
        this.emit({ type: 'packaging', percentage: Number(percent.toFixed(1)) })
      })
      done++
      // 多个下载之间留出间隔，避免浏览器/飞书拦截连续下载
      if (i < total - 1) await new Promise((r) => setTimeout(r, 400))
    }
    if (total > 1) {
      this.emit({ type: 'info', message: `共生成 ${total} 个分卷，请全部保存并分别解压` })
    }
  }

  /** 生成一卷 ZIP；若浏览器仍无法构造 Blob，自动拆半重试，最后降级为单独下载 */
  private async generateZipSafe(
    entries: { path: string; blob: Blob }[],
    name: string,
    onProgress: (percent: number) => void
  ) {
    if (entries.length === 0) return
    const zip = new JSZip()
    for (const e of entries) zip.file(e.path, e.blob)
    try {
      // STORE 不压缩，速度最快；每卷单独构造 Blob，内存峰值可控
      const content = await zip.generateAsync(
        { type: 'blob', compression: 'STORE' },
        (metadata) => onProgress(metadata.percent)
      )
      saveAs(content, name)
    } catch (err: any) {
      this.emit({
        type: 'warn',
        message: `${name} 生成失败（${err?.message || '未知错误'}），正在自动拆分重试...`
      })
      if (entries.length === 1) {
        this.emit({ type: 'warn', message: `${entries[0].path} 无法打包，已改为单独下载` })
        this.triggerDownload(entries[0].blob, entries[0].path.split('\\').pop() || '附件')
        return
      }
      const mid = Math.ceil(entries.length / 2)
      const dot = name.lastIndexOf('.')
      const stem = dot > 0 ? name.slice(0, dot) : name
      const ext = dot > 0 ? name.slice(dot) : '.zip'
      await this.generateZipSafe(entries.slice(0, mid), `${stem}_a${ext}`, (p) => onProgress(p / 2))
      await new Promise((r) => setTimeout(r, 400))
      await this.generateZipSafe(entries.slice(mid), `${stem}_b${ext}`, (p) => onProgress(50 + p / 2))
    }
  }

  private async downloadAsZip() {
    const limit = Math.max(1, this.config.concurrency || 6)
    // 并发拉取所有附件字节；取消后仍把已成功拉取的部分打包
    const blobs = await mapWithConcurrency(this.cellList, limit, (cell) => this.fetchFile(cell))

    const entries: { path: string; blob: Blob }[] = []
    let added = 0

    for (let i = 0; i < this.cellList.length; i++) {
      const cell = this.cellList[i]
      const blob = blobs[i]
      if (!blob) continue
      this.blobCache.set(cell.order, blob)
      const finalName = getUniqueName(cell.displayName, cell.path, this.usedNames)
      entries.push({ path: `${cell.path}${finalName}`, blob })
      added++
    }
    for (const rec of this.recordList) {
      const blob = new Blob([rec.content], { type: 'text/plain;charset=utf-8' })
      const finalName = getUniqueName(rec.displayName, rec.path, this.usedNames)
      entries.push({ path: `${rec.path}${finalName}`, blob })
      added++
      const size = this.recordSize(rec.content)
      this.emitFileProgress(rec.order, rec.displayName, size, size, 'success')
    }

    if (added === 0) {
      this.emit({ type: 'info', message: '没有成功下载的内容，未生成 ZIP。' })
      return
    }

    await this.saveZipParts(entries, this.zipName)
  }

  /**
   * 单独重试下载失败的文件（按序号）。复用上一次构建的 cellList 与已成功的 blob 缓存，
   * 只重新拉取指定文件；ZIP 模式下会把重试成功的文件与之前成功的一起重新打包。
   */
  async retryFailed(indices: number[]) {
    if (!indices || indices.length === 0 || this.cellList.length === 0) return
    this.cancelled = false
    const targets = this.cellList.filter((c) => indices.includes(c.order))
    if (targets.length === 0) return

    this.emit({ type: 'info', message: `正在重新下载 ${targets.length} 个失败文件...` })
    const limit = Math.max(1, this.config.concurrency || 10)
    const results = await mapWithConcurrency(targets, limit, (cell) => this.fetchFile(cell))

    let retried = 0
    for (let i = 0; i < targets.length; i++) {
      const cell = targets[i]
      const blob = results[i]
      if (!blob) continue
      retried++
      if (this.config.downloadMode === 'zip') {
        this.blobCache.set(cell.order, blob)
      } else {
        const finalName = getUniqueName(cell.displayName, '', this.usedNames)
        this.triggerDownload(blob, finalName)
        await new Promise((r) => setTimeout(r, 120))
      }
    }

    if (this.config.downloadMode === 'zip' && retried > 0) {
      // 重新打包：已成功的 blob + 本次重试成功的 blob，同样按大小分卷
      const entries: { path: string; blob: Blob }[] = []
      for (const cell of this.cellList) {
        const blob = this.blobCache.get(cell.order)
        if (!blob) continue
        const finalName = getUniqueName(cell.displayName, cell.path, this.usedNames)
        entries.push({ path: `${cell.path}${finalName}`, blob })
      }
      for (const rec of this.recordList) {
        const blob = new Blob([rec.content], { type: 'text/plain;charset=utf-8' })
        const finalName = getUniqueName(rec.displayName, rec.path, this.usedNames)
        entries.push({ path: `${rec.path}${finalName}`, blob })
      }
      if (entries.length > 0) await this.saveZipParts(entries, this.zipName)
    }

    await this.markDownloadedRecords()
    this.emit({ type: 'info', message: `重试完成，成功 ${retried} / ${targets.length}` })
    this.emit({ type: 'finished' })
  }

  /**
   * 收集所有附件的「当前有效下载直链 + 本地目录层级」，供生成 IDM ef2 队列文件。
   * 注意：飞书签名链接有时效，应在导出后尽快使用。
   */
  async collectEf2Items(
    selectedRecordIds?: string[]
  ): Promise<{ displayName: string; url: string; recordId: string; folderPath: string }[]> {
    this.cellList = []
    // 复用预览阶段已拉取的记录（key 一致才复用），省去一次飞书接口往返
    const cacheKey = JSON.stringify(selectedRecordIds ?? [])
    let records: any[]
    if (this.recordsCache && this.recordsCache.key === cacheKey) {
      records = this.recordsCache.records
    } else {
      records = await this.apis.fetchRecords(
        this.config.tableId,
        this.config.viewId,
        selectedRecordIds
      )
    }
    if (this.isCancelled()) {
      this.emit({ type: 'cancelled', partialSaved: false })
      return []
    }
    this.buildCells(records)
    if (this.cellList.length === 0) return []

    // 先按用户配置的字段命名规则生成文件名
    await this.applyFileNames()

    // 预计算每条记录对应的 ef2 本地文件夹路径
    const ef2FolderPathMap = new Map<string, string>()
    if (this.config.folderClassification && this.config.folderLevels.length > 0) {
      const recordIds = Array.from(new Set(this.cellList.map((c) => c.recordId)))
      await Promise.all(
        recordIds.map(async (recordId) => {
          const path = await this.buildEf2FolderPath(recordId)
          ef2FolderPathMap.set(recordId, path)
        })
      )
    }

    const linkTotalBytes = this.cellList.reduce((sum, c) => sum + (c.size || 0), 0)
    this.emit({ type: 'pending', total: this.cellList.length, totalBytes: linkTotalBytes })
    this.emit({ type: 'info', message: `正在获取 ${this.cellList.length} 个附件的下载直链...` })

    // 解析直链时控制并发（提高并发上限以加快 ef2 生成；飞书有限流，故上限 15）
    // 换直链是逐条 JSBridge 调用，文件多时是主要耗时点；
    // 并发过低会导致几千个文件等很久。这里提高上限（受飞书侧稳定性约束，取 30）。
    const limit = Math.max(1, Math.min(this.config.concurrency || 10, 30))
    await mapWithConcurrency(this.cellList, limit, async (cell) => {
      if (this.isCancelled()) {
        this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'cancelled', '已取消')
        this.emit({ type: 'error', index: cell.order, message: '已取消' })
        return
      }
      try {
        await this.resolveUrl(cell)
        this.emitFileProgress(cell.order, cell.displayName, cell.size, cell.size, 'success')
      } catch (err: any) {
        cell.fileUrl = undefined
        this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'failed', err?.message || '获取链接失败')
        this.emit({ type: 'error', index: cell.order, message: err?.message || '获取链接失败' })
      }
    })

    if (this.isCancelled()) {
      this.emit({ type: 'cancelled', partialSaved: false })
      this.emit({ type: 'finished' })
      return []
    }

    this.emit({ type: 'finished' })

    return this.cellList
      .filter((c) => c.fileUrl)
      .map((c) => ({
        displayName: c.displayName,
        url: c.fileUrl as string,
        recordId: c.recordId,
        folderPath: ef2FolderPathMap.get(c.recordId) || ''
      }))
  }

  /**
   * 供本机客户端模式调用：按成功的记录 ID 写回标记字段。
   * desktop 模式附件字节不进浏览器，故用记录 ID 直接标记。
   */
  async markRecordsByIds(recordIds: string[]) {
    if (!this.config.markAfterDownload || !this.config.markFieldId || recordIds.length === 0) return
    const field = { id: this.config.markFieldId }
    const value = this.config.markValue ?? true
    this.emit({ type: 'info', message: `正在标记 ${recordIds.length} 条记录...` })
    for (const recordId of Array.from(new Set(recordIds))) {
      try {
        await this.apis.setCellValue?.(this.config.tableId, field.id, recordId, value)
      } catch {
        /* 单条失败不影响整体 */
      }
    }
  }

  /**
   * 收集「本机客户端」下载任务：直链 + 相对目录层级 + 去重后的文件名。
   * 与 ef2 区别：folder 为相对路径（客户端自己管理输出根目录），且做同目录去重。
   */
  async collectDesktopItems(
    selectedRecordIds?: string[]
  ): Promise<{ index: number; name: string; url: string; folder: string; size: number; recordId: string }[]> {
    this.cellList = []
    const cacheKey = JSON.stringify(selectedRecordIds ?? [])
    let records: any[]
    if (this.recordsCache && this.recordsCache.key === cacheKey) {
      records = this.recordsCache.records
    } else {
      records = await this.apis.fetchRecords(this.config.tableId, this.config.viewId, selectedRecordIds)
      this.recordsCache = { key: cacheKey, records }
    }
    if (this.isCancelled()) return []

    this.buildCells(records)
    if (this.cellList.length === 0) return []
    await this.applyFileNames()
    // 关键修复：buildCells 中 order 恒为 0，这里分配唯一序号，
    // 使准备阶段的进度气泡和最终的 index 一一对应、不互相覆盖。
    let cellOrder = 1
    for (const c of this.cellList) c.order = cellOrder++

    // 每条记录的相对目录（不含 ef2BasePath）
    const folderMap = new Map<string, string>()
    if (this.config.folderClassification && this.config.folderLevels.length > 0) {
      const recordIds = Array.from(new Set(this.cellList.map((c) => c.recordId)))
      await Promise.all(
        recordIds.map(async (recordId) => {
          const parts: string[] = []
          for (const level of this.config.folderLevels) {
            if (!level.fieldId) continue
            const raw = await this.apis.getCellString(this.config.tableId, level.fieldId, recordId)
            const folder = getFolderName(raw)
            if (folder) parts.push(folder)
          }
          folderMap.set(recordId, parts.join('\\'))
        })
      )
    }

    const totalBytes = this.cellList.reduce((sum, c) => sum + (c.size || 0), 0)
    this.emit({ type: 'pending', total: this.cellList.length, totalBytes })
    this.emit({
      type: 'info',
      message: `准备阶段：正在插件内获取 ${this.cellList.length} 个附件的飞书直链（此步骤需飞书登录态，必须在插件中完成；随后文件会转到本机客户端下载）...`
    })

    // 换直链是逐条 JSBridge 调用，文件多时是主要耗时点；
    // 并发过低会导致几千个文件等很久。这里提高上限（受飞书侧稳定性约束，取 30）。
    const limit = Math.max(1, Math.min(this.config.concurrency || 10, 6))
    await mapWithConcurrency(this.cellList, limit, async (cell) => {
      if (this.isCancelled()) {
        this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'cancelled', '已取消')
        return
      }
      try {
        // 换链加重试：飞书侧偶发失败/超时很常见，重试一次大多能成功
        await withRetry(() => this.resolveUrl(cell), 2, 600)
        // 桌面模式：这里只是拿到直链，字节并未下载到浏览器。
        // 用 pending + 0 字节，避免进度条/速度/剩余时间显示假的"下载完成"。
        this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'pending', '直链已获取，等待本机客户端下载')
      } catch (err: any) {
        cell.fileUrl = undefined
        this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'failed', err?.message || '获取链接失败')
        this.emit({ type: 'error', index: cell.order, message: err?.message || '获取链接失败' })
      }
    })

    // 同目录文件名去重
    const usedByFolder = new Map<string, Set<string>>()
    const result: { index: number; name: string; url: string; folder: string; size: number; recordId: string }[] = []
    for (const cell of this.cellList) {
      if (!cell.fileUrl) continue
      const folder = folderMap.get(cell.recordId) || ''
      let name = cell.displayName || 'attachment'
      const set = usedByFolder.get(folder) || new Set<string>()
      if (set.has(name)) {
        const dot = name.lastIndexOf('.')
        const stem = dot > 0 ? name.slice(0, dot) : name
        const ext = dot > 0 ? name.slice(dot) : ''
        let i = 1
        while (set.has(`${stem}-${i}${ext}`)) i++
        name = `${stem}-${i}${ext}`
      }
      set.add(name)
      usedByFolder.set(folder, set)
      result.push({ index: cell.order, name, url: cell.fileUrl, folder, size: cell.size || 0, recordId: cell.recordId })
    }

    this.emit({ type: 'finished' })
    return result
  }

  /**
   * 分批换取直链并回调每批结果（分批流水线）。
   *
   * 背景：几千个附件时，逐条 JSBridge 换直链可能要很久；若等全部换完再下发，
   * 客户端就得干等半天。这里把附件按批切分，每批换完立刻回调给调用方下发，
   * 客户端边下载边等下一批，整体耗时大幅缩短。
   *
   * @param batchSize 每批附件数
   * @param onBatch 每批回调：(batch, doneCount, totalCount) => void | Promise<void>
   * @param selectedRecordIds 仅下载选中的记录
   */
  async collectDesktopItemsInBatches(
    batchSize: number,
    onBatch: (batch: { index: number; name: string; url: string; folder: string; size: number; recordId: string }[],
                done: number, total: number) => Promise<void> | void,
    selectedRecordIds?: string[]
  ): Promise<{ index: number; name: string; url: string; folder: string; size: number; recordId: string }[]> {
    this.cellList = []
    const cacheKey = JSON.stringify(selectedRecordIds ?? [])
    let records: any[]
    if (this.recordsCache && this.recordsCache.key === cacheKey) {
      records = this.recordsCache.records
    } else {
      records = await this.apis.fetchRecords(this.config.tableId, this.config.viewId, selectedRecordIds)
      this.recordsCache = { key: cacheKey, records }
    }
    if (this.isCancelled()) return []

    this.buildCells(records)
    if (this.cellList.length === 0) return []
    await this.applyFileNames()
    let cellOrder = 1
    for (const c of this.cellList) c.order = cellOrder++

    // 每条记录的相对目录
    const folderMap = new Map<string, string>()
    if (this.config.folderClassification && this.config.folderLevels.length > 0) {
      const recordIds = Array.from(new Set(this.cellList.map((c) => c.recordId)))
      await Promise.all(
        recordIds.map(async (recordId) => {
          const parts: string[] = []
          for (const level of this.config.folderLevels) {
            if (!level.fieldId) continue
            const raw = await this.apis.getCellString(this.config.tableId, level.fieldId, recordId)
            const folder = getFolderName(raw)
            if (folder) parts.push(folder)
          }
          folderMap.set(recordId, parts.join('\\'))
        })
      )
    }

    const total = this.cellList.length
    const totalBytes = this.cellList.reduce((sum, c) => sum + (c.size || 0), 0)
    this.emit({ type: 'pending', total, totalBytes })
    this.emit({
      type: 'info',
      message: `准备阶段：共 ${total} 个附件，正在分批换取飞书直链（每批 ${batchSize} 个，换好一批即开始下载）...`
    })

    // 同目录文件名去重（跨批次保持唯一）
    const usedByFolder = new Map<string, Set<string>>()
    const all: { index: number; name: string; url: string; folder: string; size: number; recordId: string }[] = []

    const size = Math.max(1, batchSize)
    for (let start = 0; start < total; start += size) {
      if (this.isCancelled()) break
      const slice = this.cellList.slice(start, start + size)
      const limit = Math.max(1, Math.min(this.config.concurrency || 12, 16))
      await mapWithConcurrency(slice, limit, async (cell) => {
        if (this.isCancelled()) {
          this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'cancelled', '已取消')
          return
        }
        try {
          await withRetry(() => this.resolveUrl(cell), 2, 600)
          this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'pending', '直链已获取')
        } catch (err: any) {
          cell.fileUrl = undefined
          this.emitFileProgress(cell.order, cell.displayName, cell.size, 0, 'failed', err?.message || '获取链接失败')
        }
      })

      const batch: typeof all = []
      for (const cell of slice) {
        if (!cell.fileUrl) continue
        const folder = folderMap.get(cell.recordId) || ''
        let name = cell.displayName || 'attachment'
        const set = usedByFolder.get(folder) || new Set<string>()
        if (set.has(name)) {
          const dot = name.lastIndexOf('.')
          const stem = dot > 0 ? name.slice(0, dot) : name
          const ext = dot > 0 ? name.slice(dot) : ''
          let i = 1
          while (set.has(`${stem}-${i}${ext}`)) i++
          name = `${stem}-${i}${ext}`
        }
        set.add(name)
        usedByFolder.set(folder, set)
        batch.push({ index: cell.order, name, url: cell.fileUrl, folder, size: cell.size || 0, recordId: cell.recordId })
      }
      all.push(...batch)
      if (batch.length > 0) {
        await onBatch(batch, all.length, total)
      }
    }

    this.emit({ type: 'finished' })
    return all
  }

  /**
   * 预览 ef2 导出结构（不取直链、不下载），用于「确认导出」弹窗。
   * 统计记录数 / 预计文件数 / 同目录重名条数，并返回前 limit 条记录的目录树。
   */
  async previewEf2Structure(
    selectedRecordIds?: string[],
    detailLimit = 5
  ): Promise<{
    totalRecords: number
    totalFiles: number
    duplicateWarnings: number
    preview: { folder: string; files: string[] }[]
  }> {
    this.cellList = []
    const records = await this.apis.fetchRecords(
      this.config.tableId,
      this.config.viewId,
      selectedRecordIds
    )
    // 缓存记录，供后续「确认导出」阶段复用，避免重复拉取
    this.recordsCache = { key: JSON.stringify(selectedRecordIds ?? []), records }
    const totalRecords = records.length
    this.buildCells(records)
    if (this.cellList.length === 0) {
      return { totalRecords, totalFiles: 0, duplicateWarnings: 0, preview: [] }
    }

    // 复用命名与目录层级逻辑（与正式导出一致，但不解析 URL）
    await this.applyFileNames()

    const ef2FolderPathMap = new Map<string, string>()
    if (this.config.folderClassification && this.config.folderLevels.length > 0) {
      const recordIds = Array.from(new Set(this.cellList.map((c) => c.recordId)))
      await Promise.all(
        recordIds.map(async (recordId) => {
          ef2FolderPathMap.set(recordId, await this.buildEf2FolderPath(recordId))
        })
      )
    }

    // 计算最终文件名（含同目录去重 -1/-2），与正式导出逻辑一致
    const usedNamesByFolder = new Map<string, Set<string>>()
    const finalNames = new Map<AttachmentItem, string>()
    let duplicateWarnings = 0
    for (const cell of this.cellList) {
      let fileName = cell.displayName
      if (!fileName) fileName = 'attachment'
      const folder = ef2FolderPathMap.get(cell.recordId) || ''
      const usedSet = usedNamesByFolder.get(folder) || new Set<string>()
      if (usedSet.has(fileName)) {
        const dot = fileName.lastIndexOf('.')
        const namePart = dot > 0 ? fileName.slice(0, dot) : fileName
        const extPart = dot > 0 ? fileName.slice(dot) : ''
        let idx = 1
        let candidate = `${namePart}-${idx}${extPart}`
        while (usedSet.has(candidate)) {
          idx += 1
          candidate = `${namePart}-${idx}${extPart}`
        }
        fileName = candidate
        duplicateWarnings += 1
      }
      usedSet.add(fileName)
      usedNamesByFolder.set(folder, usedSet)
      finalNames.set(cell, fileName)
    }

    // 仅取前 detailLimit 条记录做目录树预览
    const recordIdsForPreview = Array.from(new Set(this.cellList.map((c) => c.recordId))).slice(0, detailLimit)
    const preview = recordIdsForPreview.map((recordId) => {
      const folder = ef2FolderPathMap.get(recordId) || '(保存到 IDM 默认目录)'
      const files = this.cellList
        .filter((c) => c.recordId === recordId)
        .map((c) => finalNames.get(c) || c.displayName)
      return { folder, files }
    })

    return { totalRecords, totalFiles: this.cellList.length, duplicateWarnings, preview }
  }

  /**
   * 根据 folderLevels 配置，为指定记录生成 ef2 用的 Windows 本地文件夹路径。
   * 已包含 ef2BasePath 前缀，末尾带反斜杠；如未开启文件夹分类则返回空字符串。
   */
  private async buildEf2FolderPath(recordId: string): Promise<string> {
    if (!this.config.folderClassification || !this.config.folderLevels?.length) return ''
    const parts: string[] = []
    for (const level of this.config.folderLevels) {
      if (!level.fieldId) continue
      const raw = await this.apis.getCellString(this.config.tableId, level.fieldId, recordId)
      const folder = getFolderName(raw)
      if (folder) parts.push(folder)
    }
    if (parts.length === 0) return ''
    const base = (this.config.ef2BasePath || '').trim().replace(/\\+$/, '')
    const joined = base ? [base, ...parts].join('\\') : parts.join('\\')
    return `${joined}\\`
  }

  private triggerDownload(blob: Blob, fileName: string) {
    const objectUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = objectUrl
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(objectUrl)
  }
}
